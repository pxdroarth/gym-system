// Verificacao diaria dos logs (22/12/2026): olha as ultimas 24 horas e avisa o
// que foge do normal. Tambem apaga tentativas de login com mais de 30 dias e
// erros com mais de 90; a trilha de auditoria nunca e apagada.
const { runQuery, runExecute } = require('../dbHelper');
const { diaHoraLocal } = require('../utils/dataLocal');

const DIA_MS = 24 * 60 * 60 * 1000;
const FALHAS_CONTA = 10;
const FALHAS_ENDERECO = 30;
const MADRUGADA = (hora) => hora >= 23 || hora < 5;

const SENSIVEIS = [
  'alterar_papel_usuario', 'alterar_status_usuario', 'alterar_unidades_usuario', 'criar_usuario_interno', 'definir_senha_temporaria',
  'executar_estorno_pagamento', 'executar_estorno_venda', 'executar_estorno_baixa_conta', 'registrar_autorizacao_externa_estorno_pagamento',
  'registrar_autorizacao_externa_estorno_venda', 'registrar_autorizacao_externa_estorno_baixa_conta', 'reabrir_periodo',
  'conceder_desconto_excepcional', 'remover_mensalidade_logicamente', 'remover_conta_financeira_logicamente', 'alterar_politica_unidade',
  'cadastrar_equipamento', 'trocar_chave_equipamento', 'conectar_computador_recepcao', 'desconectar_computador_recepcao', 'criar_unidade',
];

async function verificar(referencia = Date.now()) {
  const desde = new Date(referencia - DIA_MS).toISOString();
  const desdeAuditoria = desde.slice(0, 19).replace('T', ' ');
  const achados = [];
  const achar = (id, titulo, criticidade, total, descricao) => { if (total > 0) achados.push({ id, titulo, criticidade, total, descricao }); };

  const contas = await runQuery('SELECT login, COUNT(*) AS n FROM login_tentativa WHERE sucesso = 0 AND criada_em >= ? GROUP BY login HAVING COUNT(*) >= ? ORDER BY n DESC LIMIT 20', [desde, FALHAS_CONTA]);
  achar('login_conta', 'Muitas senhas erradas na mesma conta', 'alta', contas.length, contas.map((c) => `${c.login}: ${c.n}`).join('; '));
  const enderecos = await runQuery('SELECT ip, COUNT(*) AS n FROM login_tentativa WHERE sucesso = 0 AND ip IS NOT NULL AND criada_em >= ? GROUP BY ip HAVING COUNT(*) >= ? ORDER BY n DESC LIMIT 20', [desde, FALHAS_ENDERECO]);
  achar('login_endereco', 'Muitas senhas erradas do mesmo endereço', 'alta', enderecos.length, enderecos.map((c) => `${c.ip}: ${c.n}`).join('; '));

  const [reuso] = await runQuery("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth_refresh_reuse_detected' AND created_at >= ?", [desdeAuditoria]);
  achar('sessao_reusada', 'Sessão antiga usada de novo', 'alta', Number(reuso.n), 'Pode ser cópia da sessão de alguém. As sessões da pessoa já foram encerradas.');

  const acoes = await runQuery(`SELECT action, created_at FROM audit_log WHERE created_at >= ? AND action IN (${SENSIVEIS.map(() => '?').join(', ')})`, [desdeAuditoria, ...SENSIVEIS]);
  const noite = acoes.filter((a) => MADRUGADA(diaHoraLocal(String(a.created_at)).hora));
  const porAcao = Object.entries(noite.reduce((m, a) => ({ ...m, [a.action]: (m[a.action] || 0) + 1 }), {}));
  achar('fora_de_hora', 'Ações sensíveis entre 23h e 5h', 'atenção', noite.length, porAcao.map(([acao, n]) => `${acao}: ${n}`).join('; '));

  const erros = await runQuery('SELECT metodo, rota, COUNT(*) AS n FROM erro_sistema WHERE criado_em >= ? GROUP BY metodo, rota ORDER BY n DESC LIMIT 10', [desde]);
  achar('erros', 'Erros do sistema', 'alta', erros.reduce((t, e) => t + Number(e.n), 0), erros.map((e) => `${e.metodo} ${e.rota}: ${e.n}`).join('; '));

  // Sem falar com o sistema ha um dia, o computador da recepcao ja nao decide nada.
  const parados = await runQuery("SELECT u.nome AS unidade, p.nome, p.pendentes FROM programa_local p JOIN unit u ON u.id = p.unit_id WHERE p.status = 'ativo' AND COALESCE(p.visto_em, p.criado_em) < ? ORDER BY u.nome, p.nome LIMIT 20", [desde]);
  achar('computador_parado', 'Computador da recepção sem sinal há mais de 24 horas', 'alta', parados.length, parados.map((p) => `${p.unidade}: ${p.nome}${Number(p.pendentes) ? ` (${p.pendentes} a enviar)` : ''}`).join('; '));

  const antigas = await runExecute('DELETE FROM login_tentativa WHERE criada_em < ?', [new Date(referencia - 30 * DIA_MS).toISOString()]);
  const velhos = await runExecute('DELETE FROM erro_sistema WHERE criado_em < ?', [new Date(referencia - 90 * DIA_MS).toISOString()]);
  return { achados, apagados: Number(antigas.changes || 0) + Number(velhos.changes || 0) };
}

module.exports = { verificar, SENSIVEIS };
