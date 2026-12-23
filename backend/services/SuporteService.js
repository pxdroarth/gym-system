// Conta master no dinheiro de uma academia (decisao do dono, 22/12/2026): antes
// de ver ou mexer, informa o motivo. Vale 1 hora, para aquela sessao e aquela
// Rede, e fica no historico que o dono da academia enxerga.
const { runGet, runExecute } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const { USER_ROLES } = require('../constants/userRoles');

const DURACAO_MS = 60 * 60 * 1000;
const MINIMO = 10;
const ehMaster = (operador) => operador?.papel === USER_ROLES.PLATFORM_ADMIN;
const sessaoDe = (req) => Number(req.authSession?.id) || 0;

const vigente = (req) => runGet(
  'SELECT id, motivo, criado_em, expira_em FROM suporte_acesso WHERE session_id = ? AND usuario_id = ? AND tenant_id = ? AND expira_em > ? ORDER BY id DESC LIMIT 1',
  [sessaoDe(req), req.operator.id, req.scope.tenant_id, new Date().toISOString()]
);

async function registrar(req) {
  if (!ehMaster(req.operator)) throw new AppError('So a conta master informa motivo de acesso', 403, 'PERMISSAO_NEGADA');
  if (!req.scope?.tenant_id) throw new AppError('Escolha a unidade', 403, 'SCOPE_NOT_RESOLVED');
  const motivo = String(req.body?.motivo || '').trim();
  if (motivo.length < MINIMO || motivo.length > 300) throw new AppError(`Conte o motivo com pelo menos ${MINIMO} letras`, 400, 'MOTIVO_OBRIGATORIO');
  const agora = Date.now();
  const expira = new Date(agora + DURACAO_MS).toISOString();
  const r = await runExecute(
    'INSERT INTO suporte_acesso (usuario_id, session_id, tenant_id, motivo, criado_em, expira_em) VALUES (?, ?, ?, ?, ?, ?)',
    [req.operator.id, sessaoDe(req), req.scope.tenant_id, motivo, new Date(agora).toISOString(), expira]
  );
  await AuditService.logAction({
    actor: AuditService.getActorFromRequest(req), action: 'acesso_da_conta_master', module: 'suporte', recordType: 'suporte_acesso', recordId: r.lastID,
    after: { motivo, expira_em: expira }, tenant_id: req.scope.tenant_id, unit_id: req.scope.unit_id,
  });
  return { motivo, expira_em: expira };
}

// Rotas com dinheiro da academia. Configuracao (politicas) fica de fora.
const CONFIGURACAO = /^\/(politica|estornos\/politica|estornos-baixa\/politica)$/;
async function exigirMotivo(req, _res, next) {
  try {
    if (!ehMaster(req.operator) || req.operator.blocked || !req.scope || CONFIGURACAO.test(req.path)) return next();
    if (await vigente(req)) return next();
    throw new AppError('Informe o motivo para ver o financeiro desta academia', 428, 'MOTIVO_DO_ACESSO');
  } catch (erro) { return next(erro); }
}

module.exports = { registrar, vigente, exigirMotivo, ehMaster };
