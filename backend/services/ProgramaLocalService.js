// Computador da recepcao (23/12/2026): chave propria e cancelavel, copia de
// acesso valida por 24 horas e entradas decididas la que sobem uma unica vez.
const { runQuery, runGet, runExecute, runTransaction } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const AccessService = require('./AccessService');
const CopiaAcessoService = require('./CopiaAcessoService');
const ErroService = require('./ErroService');
const IntegracaoService = require('./IntegracaoService');
const PoliticaService = require('./PoliticaService');
const { hashToken, generateToken } = require('../utils/passwordHash');
const { METODOS, SENTIDOS, BIOMETRIA } = require('../integracoes/conectores');

const INTERVALO_S = Math.max(5, Number(process.env.PROGRAMA_LOCAL_INTERVALO_S) || 120);
const NO_AR_MS = Math.max(3 * INTERVALO_S, 300) * 1000;
const MAX_ENTRADAS = 200;
const MAX_ATIVOS = 5;
const ANTIGA_MS = 60 * 24 * 60 * 60 * 1000;
const ADIANTADA_MS = 5 * 60 * 1000;

const agora = () => new Date().toISOString();
const escopo = (s) => [s.tenant_id, s.unit_id];
const erro = (mensagem, status, code) => new AppError(mensagem, status, code);
const texto = (v, max) => String(v ?? '').trim().slice(0, max);

const publicar = (p) => ({
  id: Number(p.id), nome: p.nome, status: p.status, chave_final: p.chave_final,
  conexao: p.status !== 'ativo' ? 'cancelado' : !p.visto_em ? 'sem_sinal' : Date.now() - Date.parse(p.visto_em) < NO_AR_MS ? 'online' : 'fora_do_ar',
  visto_em: p.visto_em || null, copia_em: p.copia_em || null, pendentes: Number(p.pendentes || 0),
  versao: p.versao || null, sistema: p.sistema || null, criado_em: p.criado_em, criado_por: p.criado_por_nome || null,
});

const auditar = (tx, actor, scope, action, p) => AuditService.logAction({
  actor, action, module: 'integracoes', recordType: 'programa_local', recordId: p.id, after: { nome: p.nome, status: p.status, chave_final: p.chave_final }, ...scope,
}, tx);

// ---------- Tela ----------

async function listar(scope) {
  const linhas = await runQuery("SELECT * FROM programa_local WHERE tenant_id = ? AND unit_id = ? AND status = 'ativo' ORDER BY id", escopo(scope));
  return { computadores: linhas.map(publicar), instalador_url: /^https:\/\//.test(process.env.INSTALADOR_URL || '') ? process.env.INSTALADOR_URL : null };
}

async function criar(payload = {}, actor, scope) {
  const nome = texto(payload.nome, 60);
  if (nome.length < 2) throw erro('Informe o nome do computador (2 a 60 letras)', 400, 'PROGRAMA_NOME_INVALIDO');
  const chave = `gp_${generateToken()}`;
  return runTransaction(async (tx) => {
    const { n } = await tx.get("SELECT COUNT(*) AS n FROM programa_local WHERE tenant_id = ? AND unit_id = ? AND status = 'ativo'", escopo(scope));
    if (Number(n) >= MAX_ATIVOS) throw erro(`A unidade já tem ${MAX_ATIVOS} computadores conectados. Desconecte um antes.`, 409, 'PROGRAMAS_DEMAIS');
    const { lastID } = await tx.run(
      "INSERT INTO programa_local (tenant_id, unit_id, nome, chave_hash, chave_final, status, criado_por_nome, criado_em) VALUES (?, ?, ?, ?, ?, 'ativo', ?, ?)",
      [...escopo(scope), nome, hashToken(chave), chave.slice(-4), actor.name || null, agora()]
    );
    const p = await tx.get('SELECT * FROM programa_local WHERE id = ?', [lastID]);
    await auditar(tx, actor, scope, 'conectar_computador_recepcao', p);
    // A chave aparece so nesta resposta e vai direto para o aplicativo.
    return { ...publicar(p), chave };
  });
}

async function cancelar(id, actor, scope) {
  return runTransaction(async (tx) => {
    const p = await tx.get("SELECT * FROM programa_local WHERE id = ? AND tenant_id = ? AND unit_id = ? AND status = 'ativo'", [Number(id) || 0, ...escopo(scope)]);
    if (!p) throw erro('Computador nao encontrado', 404, 'PROGRAMA_NAO_ENCONTRADO');
    await tx.run("UPDATE programa_local SET status = 'cancelado', cancelado_em = ? WHERE id = ?", [agora(), p.id]);
    await auditar(tx, actor, scope, 'desconectar_computador_recepcao', { ...p, status: 'cancelado' });
    return { ok: true };
  });
}

// ---------- Programa ----------

// Codigos diferentes de proposito: com a chave cancelada, o programa apaga a
// copia; nos outros casos ele guarda e tenta de novo.
async function porChave(chave) {
  const p = typeof chave === 'string' && chave.startsWith('gp_') ? await runGet('SELECT * FROM programa_local WHERE chave_hash = ?', [hashToken(chave)]) : null;
  if (!p) throw erro('Chave do computador invalida', 401, 'PROGRAMA_CHAVE_INVALIDA');
  if (p.status !== 'ativo') throw erro('Este computador foi desconectado', 401, 'PROGRAMA_CANCELADO');
  const ativa = await runGet("SELECT u.id FROM unit u JOIN tenant t ON t.id = u.tenant_id WHERE u.id = ? AND u.status = 'ativa' AND t.status = 'ativo'", [p.unit_id]);
  if (!ativa) throw erro('Unidade inativa', 403, 'UNIDADE_INATIVA');
  return p;
}

const escopoDe = (p) => ({ tenant_id: Number(p.tenant_id), unit_id: Number(p.unit_id) });

async function montarCopia(scope) {
  const [unidade, metodos, equipamentos, credenciais, alunos] = await Promise.all([
    runGet('SELECT u.id, u.nome, t.nome AS rede FROM unit u JOIN tenant t ON t.id = u.tenant_id WHERE u.id = ?', [scope.unit_id]),
    PoliticaService.obter(scope, 'acesso.metodos'),
    runQuery("SELECT id, nome, provider AS conector, tipo, sentido, ip, porta, chave_hash FROM access_devices WHERE tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND status = 'ativo' ORDER BY id", escopo(scope)),
    runQuery('SELECT aluno_id, tipo, identificador_hash FROM access_credentials WHERE tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL ORDER BY id', escopo(scope)),
    CopiaAcessoService.montarAlunos(scope),
  ]);
  return {
    unidade: { id: Number(unidade.id), nome: unidade.nome, rede: unidade.rede },
    metodos, chave_credencial: IntegracaoService.chaveDaUnidade(scope),
    equipamentos: equipamentos.map((e) => ({ ...e, id: Number(e.id) })),
    // Biometria e o codigo do aluno; cartao antigo entra depois de passar uma vez.
    credenciais: credenciais.map((c) => [c.tipo, BIOMETRIA.includes(c.tipo) ? IntegracaoService.digerir(scope, c.tipo, String(c.aluno_id)) : c.identificador_hash, Number(c.aluno_id)]).filter(([, h]) => String(h).startsWith('u1:')),
    alunos,
  };
}

async function sincronizar(p, corpo = {}) {
  const scope = escopoDe(p);
  const quando = agora();
  await runExecute('UPDATE programa_local SET visto_em = ?, versao = ?, sistema = ?, pendentes = ? WHERE id = ?',
    [quando, texto(corpo.versao, 40) || null, texto(corpo.sistema, 80) || null, Math.min(1e6, Math.max(0, Math.trunc(Number(corpo.pendentes)) || 0)), p.id]);
  for (const e of (Array.isArray(corpo.equipamentos) ? corpo.equipamentos : []).slice(0, 50)) {
    const sinal = Date.parse(e?.sinal_em);
    if (!Number.isFinite(sinal) || sinal > Date.now() + ADIANTADA_MS) continue;
    const iso = new Date(Math.min(sinal, Date.now())).toISOString();
    await runExecute('UPDATE access_devices SET last_seen_at = ? WHERE id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND (last_seen_at IS NULL OR last_seen_at < ?)', [iso, Number(e.id) || 0, ...escopo(scope), iso]);
  }
  const copia = await montarCopia(scope);
  const versao = CopiaAcessoService.versaoDe(copia);
  await runExecute('UPDATE programa_local SET copia_em = ? WHERE id = ?', [quando, p.id]);
  return {
    servidor_agora: quando, valida_ate: new Date(Date.parse(quando) + CopiaAcessoService.VALIDADE_MS).toISOString(),
    intervalo_s: INTERVALO_S, programa: { id: Number(p.id), nome: p.nome }, versao_copia: versao,
    ...(corpo.versao_copia === versao ? { mudou: false } : { mudou: true, copia }),
  };
}

async function consultarAluno(p, alunoId) {
  const aluno = await CopiaAcessoService.montarUmAluno(escopoDe(p), alunoId);
  if (!aluno) throw erro('Aluno nao encontrado', 404, 'ALUNO_NAO_ENCONTRADO');
  return { aluno, servidor_agora: agora() };
}

// Uma entrada decidida na academia. A central nao decide de novo: o registro
// local e a fonte da verdade (ADR-001). O reenvio devolve "repetida".
async function registrarEntrada(p, e) {
  const scope = escopoDe(p);
  const recusar = (motivo) => ({ id: e?.id ?? null, situacao: 'recusada', motivo });
  const id = texto(e?.id, 64);
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) return recusar('id_invalido');
  const em = Date.parse(e.em);
  if (!Number.isFinite(em) || em > Date.now() + ADIANTADA_MS || em < Date.now() - ANTIGA_MS) return recusar('data_invalida');
  if (!['liberado', 'negado'].includes(e.decisao)) return recusar('decisao_invalida');
  const naTela = e.origem === 'recepcao';
  const tipo = String(e.tipo || '');
  if (naTela ? !['recepcao', 'manual', ...Object.keys(METODOS)].includes(tipo) : !Object.hasOwn(METODOS, tipo)) return recusar('tipo_invalido');
  const sentido = naTela || !Object.hasOwn(SENTIDOS, String(e.sentido)) ? 'entrada' : e.sentido;
  const manual = e.manual ? { motivo: texto(e.manual.motivo, 500) } : null;
  if (manual && (manual.motivo.length < 5 || e.decisao !== 'liberado')) return recusar('liberacao_sem_motivo');

  return runTransaction(async (tx) => {
    const aluno = e.aluno_id ? await tx.get('SELECT id, nome FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [Number(e.aluno_id) || 0, ...escopo(scope)]) : null;
    if ((e.aluno_id || naTela) && !aluno) return recusar('aluno_de_fora');
    const d = naTela ? null : await tx.get('SELECT id, provider FROM access_devices WHERE id = ? AND tenant_id = ? AND unit_id = ?', [Number(e.equipamento_id) || 0, ...escopo(scope)]);
    if (!naTela && !d) return recusar('equipamento_de_fora');
    // Mesma identificacao que o equipamento usaria falando direto com a central.
    const correlacao = naTela ? `${p.id}:${id}` : `${d.id}:${texto(e.id_passagem, 80) || id}`;
    const iso = new Date(em).toISOString();
    const operador = texto(e.operador, 80) || null;
    const motivo = texto(e.motivo, 60) || null;
    const credencial = aluno && Object.hasOwn(METODOS, tipo)
      ? await tx.get('SELECT id, status FROM access_credentials WHERE aluno_id = ? AND tipo = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL', [aluno.id, tipo, ...escopo(scope)]) : null;
    const { changes, lastID } = await tx.run(
      `INSERT INTO access_events (tenant_id, unit_id, device_id, credential_id, provider, credential_type, external_identifier_masked, correlation_id, received_at, decision_status, decision_reason, aluno_id, sentido, teste, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?) ON CONFLICT DO NOTHING`,
      [...escopo(scope), d?.id || null, credencial?.id || null, d?.provider || 'programa_local', tipo, /^[A-Z0-9]{1,4}$/.test(e.final || '') ? `****${e.final}` : null, correlacao, iso, e.decisao, motivo, aluno?.id || null, sentido,
        JSON.stringify({ origem: 'programa_local', programa_id: Number(p.id), programa: p.nome, copia_de: texto(e.copia_de, 40) || null, operador, recebido_em: agora() })]
    );
    if (changes !== 1) return { id, situacao: 'repetida' };
    if (credencial?.status === 'pendente') await tx.run("UPDATE access_credentials SET status = 'ativo', updated_at = datetime('now') WHERE id = ?", [credencial.id]);
    if (aluno && sentido !== 'saida') {
      const acesso = await AccessService.registrarAcesso({
        aluno_id: Number(aluno.id), data_hora: iso, resultado: e.decisao === 'liberado' ? 'permitido' : 'negado', motivo_bloqueio: motivo,
        operador_nome: naTela ? `${operador || 'Recepção'} (sem internet)` : null,
      }, scope, null, tx);
      await tx.run('UPDATE access_events SET acesso_id = ? WHERE id = ?', [acesso.id, lastID]);
      if (manual) {
        await AuditService.logAction({
          actor: { id: `programa_local:${p.id}`, name: `${operador || 'Recepção'} (sem internet)` }, action: 'acesso_liberado_manual', module: 'acessos', recordType: 'acesso', recordId: acesso.id,
          before: { resultado_anterior: 'negado', motivo_bloqueio_original: motivo }, after: { acesso },
          metadata: { operador_nome: operador, aluno_id: Number(aluno.id), motivo: manual.motivo, resultado_anterior: 'bloqueado', motivo_bloqueio_original: motivo, sem_internet: true, computador: p.nome, liberado_em: iso, ...scope },
          ...scope,
        }, tx);
      }
    }
    return { id, situacao: 'registrada' };
  });
}

async function receberEntradas(p, corpo = {}, req = null) {
  const lista = Array.isArray(corpo.entradas) ? corpo.entradas : null;
  if (!lista || lista.length > MAX_ENTRADAS) throw erro(`Envie de 1 a ${MAX_ENTRADAS} entradas`, 400, 'ENTRADAS_INVALIDAS');
  const resultados = [];
  for (const e of lista) {
    // Uma entrada com defeito nao segura as outras: ela volta no proximo envio.
    try { resultados.push(await registrarEntrada(p, e)); } catch (falha) {
      ErroService.registrar(falha, req);
      resultados.push({ id: e?.id ?? null, situacao: 'tente_de_novo' });
    }
  }
  await runExecute('UPDATE programa_local SET visto_em = ? WHERE id = ?', [agora(), p.id]);
  return { resultados };
}

module.exports = { MAX_ENTRADAS, listar, criar, cancelar, porChave, sincronizar, consultarAluno, receberEntradas };
