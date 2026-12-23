// Rotinas diarias do sistema (bloco de 22/12/2026): contas recorrentes, copia
// do banco com teste de restauracao, conferencia de consistencia, conferencia do
// caixa do dia anterior e verificacao dos logs.
//
// A API verifica de cinco em cinco minutos. Depois do horario (3h no fuso da
// academia, ROTINAS_HORA), roda o que ainda nao rodou no dia; se o computador
// estava desligado, roda quando a API subir. Falha tenta de novo, ate tres vezes.
// ROTINAS_DESATIVADAS=true desliga o agendamento (testes).
const { runQuery, runGet, runExecute } = require('../dbHelper');
const AppError = require('../errors/AppError');
const BackupService = require('./BackupService');
const ContasPagarService = require('./ContasPagarService');
const ConferenciaCaixaService = require('./ConferenciaCaixaService');
const VerificacaoLogsService = require('./VerificacaoLogsService');
const { runConsistencyDiagnostics } = require('./ConsistencyDiagnosticService');
const { diaHoraLocal } = require('../utils/dataLocal');
const { somarDias } = require('../utils/calendario');
const { lerPaginacao } = require('../utils/paginacao');

const HORA = Math.min(23, Math.max(0, Number.parseInt(process.env.ROTINAS_HORA ?? '3', 10) || 0));
const MAX_TENTATIVAS = 3;
const PRESA_MS = 60 * 60 * 1000;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

const ROTINAS = Object.freeze({
  contas_recorrentes: {
    titulo: 'Contas recorrentes',
    descricao: 'Cria as contas mensais até o fim do mês seguinte.',
    async executar() {
      const r = await ContasPagarService.gerarRecorrentes();
      return { status: 'ok', resumo: `${plural(r.contas_criadas, 'conta criada', 'contas criadas')} em ${plural(r.series, 'recorrência ativa', 'recorrências ativas')}`, detalhe: r };
    },
  },
  backup: {
    titulo: 'Cópia do banco',
    descricao: 'Copia o banco e restaura a cópia num arquivo separado, para ter certeza de que ela abre.',
    async executar() {
      const r = await BackupService.gerar();
      const conferida = r.verificacao === 'restauracao' ? 'restauração conferida' : 'arquivo conferido, sem restaurar';
      return { status: 'ok', resumo: `${r.nome} · ${(r.tamanho / 1024 / 1024).toFixed(1).replace('.', ',')} MB · ${conferida}${r.segunda_copia ? ' · segunda cópia cifrada' : ''}`, detalhe: r };
    },
  },
  consistencia: {
    titulo: 'Conferência dos dados',
    descricao: 'Procura vínculos quebrados, valores que não batem e registros fora da unidade. Só lê, não corrige.',
    async executar() {
      const { payload } = await runConsistencyDiagnostics({ db: { all: runQuery } });
      const achados = payload.checks.filter((c) => c.status !== 'ok' && c.criticidade !== 'informativo')
        .map(({ id, titulo, criticidade, descricao, total, status, erro }) => ({ id, titulo, criticidade, descricao, total, status, erro }));
      const graves = achados.filter((c) => c.status === 'erro' || payload.metadata.blocking_criticidades.includes(c.criticidade));
      return {
        status: graves.length ? 'achados' : 'ok',
        resumo: `${payload.checks.length} conferências · ${graves.length ? plural(graves.length, 'achado grave', 'achados graves') : 'nenhum achado grave'}${achados.length > graves.length ? ` · ${plural(achados.length - graves.length, 'aviso', 'avisos')}` : ''}`,
        detalhe: { achados },
      };
    },
  },
  conferencia_caixa: {
    titulo: 'Conferência do caixa',
    descricao: 'Olha o dia anterior de cada unidade: caixa sem encerrar, diferença sem conferência, movimento sem meio e recebimento fora do caixa.',
    async executar() {
      const dia = somarDias(diaHoraLocal().dia, -1);
      const { unidades, achados } = await ConferenciaCaixaService.conferirTodas(dia);
      const data = dia.split('-').reverse().join('/');
      return {
        status: achados.length ? 'achados' : 'ok',
        resumo: `${data} · ${plural(unidades, 'unidade', 'unidades')} · ${achados.length ? `${plural(achados.length, 'unidade', 'unidades')} com pendência` : 'nenhuma pendência'}`,
        detalhe: { dia, achados },
      };
    },
  },
  verificacao_logs: {
    titulo: 'Verificação dos logs',
    descricao: 'Procura nas últimas 24 horas senhas erradas em série, sessão reutilizada, ações sensíveis de madrugada e erros do sistema.',
    async executar() {
      const { achados, apagados } = await VerificacaoLogsService.verificar();
      return {
        status: achados.length ? 'achados' : 'ok',
        resumo: achados.length ? achados.map((a) => `${a.titulo} (${a.total})`).join(' · ') : 'Nada fora do normal nas últimas 24 horas',
        detalhe: { achados, registros_antigos_apagados: apagados },
      };
    },
  },
});

const agora = () => new Date().toISOString();

async function rodar(id, chave) {
  const inicio = Date.now();
  let fim;
  try {
    const r = await ROTINAS[chave].executar();
    fim = [r.status, r.resumo, JSON.stringify(r.detalhe || null)];
  } catch (erro) {
    console.error(`[ROTINA ${chave}]`, erro.message);
    fim = ['falhou', String(erro.message).slice(0, 500), null];
  }
  await runExecute('UPDATE rotina_execucao SET status = ?, resumo = ?, detalhe_json = ?, terminada_em = ?, duracao_ms = ? WHERE id = ?', [...fim, agora(), Date.now() - inicio, id]);
  return publicar(await runGet('SELECT * FROM rotina_execucao WHERE id = ?', [id]));
}

function publicar(e) {
  if (!e) return null;
  const { detalhe_json: detalhe, ...resto } = e;
  return { ...resto, detalhe: detalhe ? JSON.parse(detalhe) : null };
}

// Reserva a execucao do dia. Quem perder a corrida (outra API) nao roda.
async function reservar(chave, dia) {
  const r = await runExecute(
    "INSERT INTO rotina_execucao (rotina, origem, dia, status, iniciada_em) VALUES (?, 'agendada', ?, 'executando', ?) ON CONFLICT DO NOTHING", [chave, dia, agora()]
  );
  if (r.changes === 1) return (await runGet("SELECT id FROM rotina_execucao WHERE rotina = ? AND dia = ? AND origem = 'agendada'", [chave, dia])).id;
  const presa = new Date(Date.now() - PRESA_MS).toISOString();
  const de = await runExecute(
    `UPDATE rotina_execucao SET status = 'executando', tentativas = tentativas + 1, iniciada_em = ?
     WHERE rotina = ? AND dia = ? AND origem = 'agendada' AND tentativas < ? AND (status = 'falhou' OR (status = 'executando' AND iniciada_em < ?))`,
    [agora(), chave, dia, MAX_TENTATIVAS, presa]
  );
  if (de.changes !== 1) return null;
  return (await runGet("SELECT id FROM rotina_execucao WHERE rotina = ? AND dia = ? AND origem = 'agendada'", [chave, dia])).id;
}

async function verificar(referencia = new Date()) {
  const { dia, hora } = diaHoraLocal(referencia);
  if (hora < HORA) return [];
  const feitas = [];
  for (const chave of Object.keys(ROTINAS)) {
    const id = await reservar(chave, dia);
    if (id) feitas.push(await rodar(id, chave));
  }
  return feitas;
}

let temporizador = null;
let ocupado = false;
function agendar() {
  if (String(process.env.ROTINAS_DESATIVADAS || '').toLowerCase() === 'true' || temporizador) return false;
  const passo = async () => {
    if (ocupado) return;
    ocupado = true;
    try { await verificar(); } catch (erro) { console.error('[ROTINAS]', erro.message); } finally { ocupado = false; }
  };
  setTimeout(passo, 30 * 1000).unref();
  temporizador = setInterval(passo, 5 * 60 * 1000);
  temporizador.unref();
  return true;
}

async function executarAgora(chave, actor) {
  if (!Object.hasOwn(ROTINAS, chave)) throw new AppError('Rotina nao encontrada', 404, 'ROTINA_NAO_ENCONTRADA');
  const presa = new Date(Date.now() - PRESA_MS).toISOString();
  const emCurso = await runGet("SELECT id FROM rotina_execucao WHERE rotina = ? AND status = 'executando' AND iniciada_em >= ?", [chave, presa]);
  if (emCurso) throw new AppError('Esta rotina ja esta em execucao', 409, 'ROTINA_EM_EXECUCAO');
  const r = await runExecute("INSERT INTO rotina_execucao (rotina, origem, dia, status, iniciada_em, executada_por_nome) VALUES (?, 'manual', ?, 'executando', ?, ?)",
    [chave, diaHoraLocal().dia, agora(), actor?.name || null]);
  return rodar(r.lastID, chave);
}

async function situacao() {
  const rotinas = [];
  for (const [chave, r] of Object.entries(ROTINAS)) {
    const ultima = await runGet('SELECT * FROM rotina_execucao WHERE rotina = ? ORDER BY id DESC LIMIT 1', [chave]);
    const boa = await runGet("SELECT terminada_em FROM rotina_execucao WHERE rotina = ? AND status IN ('ok', 'achados') ORDER BY id DESC LIMIT 1", [chave]);
    rotinas.push({ chave, titulo: r.titulo, descricao: r.descricao, ultima: publicar(ultima), ultima_conclusao: boa?.terminada_em || null });
  }
  return {
    rotinas, hora: HORA, agendamento_ligado: Boolean(temporizador), copias: BackupService.listar(), retencao: BackupService.MANTER,
    segunda_copia: Boolean(process.env.BACKUP_COPIA_DIR),
  };
}

// Avisos para a conta master ao entrar (decisao do dono, 22/12/2026): falha,
// achado grave ou rotina parada ha mais de um dia. WhatsApp entra com o
// conector de mensagens (bloco 5).
const ATRASO_MS = 27 * 60 * 60 * 1000;
async function alertas(referencia = Date.now()) {
  const avisos = [];
  for (const { chave, titulo, ultima, ultima_conclusao: conclusao } of (await situacao()).rotinas) {
    if (ultima?.status === 'falhou') avisos.push({ rotina: chave, titulo, tipo: 'falhou', mensagem: `falhou: ${ultima.resumo}` });
    else if (ultima?.status === 'achados') avisos.push({ rotina: chave, titulo, tipo: 'achados', mensagem: ultima.resumo });
    else if (temporizador && conclusao && referencia - Date.parse(conclusao) > ATRASO_MS) avisos.push({ rotina: chave, titulo, tipo: 'atrasada', mensagem: 'não roda há mais de um dia' });
  }
  return avisos;
}

async function historico(filtros = {}) {
  const pag = lerPaginacao({ pagina: 1, ...filtros });
  const por = Object.hasOwn(ROTINAS, filtros.rotina || '') ? { sql: 'WHERE rotina = ?', params: [filtros.rotina] } : { sql: '', params: [] };
  const { total } = await runGet(`SELECT COUNT(*) AS total FROM rotina_execucao ${por.sql}`, por.params);
  const data = await runQuery(`SELECT id, rotina, origem, dia, status, tentativas, iniciada_em, terminada_em, duracao_ms, resumo, executada_por_nome FROM rotina_execucao ${por.sql} ORDER BY id DESC LIMIT ? OFFSET ?`, [...por.params, pag.limite, pag.offset]);
  return { data, total: Number(total), pagina: pag.pagina, limite: pag.limite };
}

module.exports = { ROTINAS, agendar, verificar, executarAgora, situacao, alertas, historico };
