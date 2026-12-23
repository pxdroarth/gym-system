const { runQuery, runGet, runExecute, runTransaction } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const UnitService = require('./UnitService');
const LoginProtecaoService = require('./LoginProtecaoService');
const { USER_STATUS } = require('../constants/userRoles');
const { hashPassword, verifyPassword, hashToken, generateToken } = require('../utils/passwordHash');
const { validarSenhaNova } = require('../utils/senha');

const DEFAULT_DEV_SESSION_MINUTES = 12 * 60;
const DEFAULT_PROD_SESSION_MINUTES = 30;
const REFRESH_COOKIE_NAME = 'academia_sa_refresh';
const USUARIO_SEM_UNIDADE = 'USUARIO_SEM_UNIDADE_AUTORIZADA';
const DEFAULT_REFRESH_DAYS = 30;

function readPositiveNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function getSessionTtlMinutes() {
  return (
    readPositiveNumber(process.env.AUTH_ACCESS_TOKEN_TTL_MINUTES) ||
    readPositiveNumber(process.env.AUTH_SESSION_MINUTES) ||
    (readPositiveNumber(process.env.AUTH_SESSION_HOURS) ? readPositiveNumber(process.env.AUTH_SESSION_HOURS) * 60 : null) ||
    (process.env.NODE_ENV === 'production' ? DEFAULT_PROD_SESSION_MINUTES : DEFAULT_DEV_SESSION_MINUTES)
  );
}

function getRefreshTtlDays() {
  return readPositiveNumber(process.env.AUTH_REFRESH_TOKEN_TTL_DAYS) || DEFAULT_REFRESH_DAYS;
}

function readBoolean(value) {
  if (value === undefined || value === null || value === '') return null;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'sim'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'nao'].includes(normalized)) return false;
  return null;
}

function getCookieSameSite() {
  const configured = String(process.env.COOKIE_SAME_SITE || '').trim().toLowerCase();
  if (['strict', 'lax', 'none'].includes(configured)) return configured;
  return 'lax';
}

function getCookieSecure(sameSite) {
  if (sameSite === 'none') return true;
  if (process.env.NODE_ENV === 'production') return true;
  const configured = readBoolean(process.env.COOKIE_SECURE);
  return configured === true;
}

function sanitizeUser(user) {
  if (!user) return user;
  const { senha_hash, ...safe } = user;
  return safe;
}

function getClientInfo(req) {
  return {
    ip: req?.ip || req?.socket?.remoteAddress || null,
    user_agent: req?.headers?.['user-agent'] || null,
  };
}

function sessionExpiry() {
  const expires = new Date();
  expires.setMinutes(expires.getMinutes() + getSessionTtlMinutes());
  return expires.toISOString();
}

function refreshExpiry() {
  const expires = new Date();
  expires.setDate(expires.getDate() + getRefreshTtlDays());
  return expires.toISOString();
}

function tokenFingerprint(token) {
  return hashToken(token).slice(0, 12);
}

function getRefreshCookieOptions(expiresAt = null) {
  const sameSite = getCookieSameSite();
  const options = {
    httpOnly: true,
    secure: getCookieSecure(sameSite),
    sameSite,
    path: process.env.COOKIE_PATH || '/auth',
  };

  if (expiresAt) {
    const expires = new Date(expiresAt);
    options.expires = expires;
    options.maxAge = Math.max(0, expires.getTime() - Date.now());
  }
  return options;
}

function parseCookies(req) {
  const header = req?.headers?.cookie || '';
  return header.split(';').reduce((cookies, part) => {
    const index = part.indexOf('=');
    if (index === -1) return cookies;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    // Cookie malformado ("%") nao pode virar erro do servidor.
    if (key) { try { cookies[key] = decodeURIComponent(value); } catch { cookies[key] = value; } }
    return cookies;
  }, {});
}

function extractRefreshToken(req) {
  return parseCookies(req)[REFRESH_COOKIE_NAME] || null;
}

function setRefreshCookie(res, refreshCookie) {
  if (!refreshCookie?.token) return;
  res.cookie(REFRESH_COOKIE_NAME, refreshCookie.token, getRefreshCookieOptions(refreshCookie.expires_at));
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions());
}

async function createAccessSession(user, req, tx) {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const expiresAt = sessionExpiry();
  const client = getClientInfo(req);

  const sessionResult = await tx.run(
    `INSERT INTO auth_session
      (usuario_id, token_hash, status, expires_at, ip, user_agent, created_at, last_used_at)
     VALUES (?, ?, 'ativo', ?, ?, ?, datetime('now'), datetime('now'))`,
    [user.id, tokenHash, expiresAt, client.ip, client.user_agent]
  );

  return {
    id: sessionResult.lastID,
    token,
    expires_at: expiresAt,
  };
}

async function rotateAccessSession(sessionId, req, tx) {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const expiresAt = sessionExpiry();
  const client = getClientInfo(req);

  const result = await tx.run(
    `UPDATE auth_session
     SET token_hash = ?,
         expires_at = ?,
         last_used_at = datetime('now'),
         ip = ?,
         user_agent = ?
     WHERE id = ?
       AND status = 'ativo'
       AND revoked_at IS NULL`,
    [tokenHash, expiresAt, client.ip, client.user_agent, sessionId]
  );

  if (!result.changes) {
    throw new AppError('Sessao nao encontrada ou revogada', 401, 'SESSAO_INVALIDA');
  }

  return {
    id: sessionId,
    token,
    expires_at: expiresAt,
  };
}

async function createRefreshToken({ sessionId, userId, familyId, req, tx }) {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const expiresAt = refreshExpiry();
  const client = getClientInfo(req);
  const resolvedFamilyId = familyId || generateToken();

  const result = await tx.run(
    `INSERT INTO auth_refresh_token
      (session_id, usuario_id, family_id, token_hash, status, created_at, expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, 'ativo', datetime('now'), ?, ?, ?)`,
    [sessionId, userId, resolvedFamilyId, tokenHash, expiresAt, client.ip, client.user_agent]
  );

  return {
    id: result.lastID,
    token,
    expires_at: expiresAt,
    family_id: resolvedFamilyId,
  };
}

let hashFixo = null;
const hashDeComparacao = () => { hashFixo = hashFixo || hashPassword(generateToken()); return hashFixo; };

async function login(payload = {}, req = null) {
  const identifier = String(payload.login || payload.email || '').trim().toLowerCase();
  const senha = payload.senha || payload.password;

  if (!identifier || !senha) {
    throw new AppError('login/email e senha sao obrigatorios', 400, 'AUTH_PAYLOAD_INVALIDO');
  }

  const { ip } = getClientInfo(req);
  const user = await runGet(
    `SELECT *
     FROM usuario_interno
     WHERE LOWER(login) = ? OR LOWER(email) = ?
     LIMIT 1`,
    [identifier, identifier]
  );

  // Login e e-mail da mesma conta somam no mesmo limite.
  const tentativa = await LoginProtecaoService.reservar(user ? String(user.login || user.email).toLowerCase() : identifier, ip);

  // Conta inexistente gasta o mesmo tempo de uma senha errada, e a situacao da
  // conta so aparece para quem acertou a senha: o login nao revela quem existe.
  const senhaOk = await verifyPassword(senha, user?.senha_hash || await hashDeComparacao());
  if (!user || !senhaOk) {
    throw new AppError('Credenciais invalidas', 401, 'CREDENCIAIS_INVALIDAS');
  }

  if (user.status !== USER_STATUS.ATIVO) {
    throw new AppError('Usuario inativo ou bloqueado nao pode autenticar', 403, 'USUARIO_INATIVO_OU_BLOQUEADO');
  }

  // GS-03: login nao cria vinculo de unidade. Sem unidade autorizada, nao ha sessao.
  const unitsAtLogin = await UnitService.listAllowedUnits(user.id);
  if (!unitsAtLogin.length) {
    throw new AppError('Usuario sem unidade autorizada', 403, USUARIO_SEM_UNIDADE);
  }
  await LoginProtecaoService.acertou(tentativa);

  return runTransaction(async (tx) => {
    const client = getClientInfo(req);
    const accessSession = await createAccessSession(user, req, tx);
    const refreshToken = await createRefreshToken({
      sessionId: accessSession.id,
      userId: user.id,
      req,
      tx,
    });

    await tx.run(
      'UPDATE usuario_interno SET ultimo_acesso_em = datetime(\'now\'), updated_at = datetime(\'now\') WHERE id = ?',
      [user.id]
    );

    const loginUnits = await UnitService.listAllowedUnits(user.id, tx);
    const loginUnit = loginUnits.find((unit) => Number(unit.is_default) === 1) || loginUnits[0] || null;

    await AuditService.logAction({
      actor: { id: String(user.id), name: user.nome || user.login, role: user.papel },
      action: 'auth_login',
      module: 'auth',
      recordType: 'usuario_interno',
      recordId: user.id,
      before: null,
      after: sanitizeUser(user),
      metadata: { session_id: accessSession.id, refresh_family_id: refreshToken.family_id, ip: client.ip, user_agent: client.user_agent },
      tenant_id: loginUnit?.tenant_id || null,
      unit_id: loginUnit?.id || null,
    }, tx);

    const updatedUser = await tx.get('SELECT * FROM usuario_interno WHERE id = ?', [user.id]);
    const allowedUnits = loginUnits;
    const currentUnit = allowedUnits.find((unit) => Number(unit.is_default) === 1) || allowedUnits[0] || null;

    return {
      data: {
        token: accessSession.token,
        expires_at: accessSession.expires_at,
        usuario: {
          ...sanitizeUser(updatedUser),
          tenant: currentUnit ? { id: currentUnit.tenant_id } : null,
          currentUnit,
          allowedUnits,
        },
      },
      refreshCookie: {
        token: refreshToken.token,
        expires_at: refreshToken.expires_at,
      },
    };
  });
}

async function resolveSessionToken(token) {
  if (!token) return null;

  const tokenHash = hashToken(token);
  const row = await runGet(
    `SELECT s.*, u.nome, u.email, u.login, u.papel, u.trocar_senha, u.status AS usuario_status
     FROM auth_session s
     JOIN usuario_interno u ON u.id = s.usuario_id
     WHERE s.token_hash = ?
       AND s.status = 'ativo'
       AND s.revoked_at IS NULL
       AND (s.expires_at IS NULL OR datetime(s.expires_at) > datetime('now'))
     LIMIT 1`,
    [tokenHash]
  );

  if (!row) return null;
  if (row.usuario_status !== USER_STATUS.ATIVO) return null;

  await runExecute('UPDATE auth_session SET last_used_at = datetime(\'now\') WHERE id = ?', [row.id]);
  const allowedUnits = await UnitService.listAllowedUnits(row.usuario_id);
  const currentUnit = allowedUnits.find((unit) => Number(unit.is_default) === 1) || allowedUnits[0] || null;

  return {
    session: {
      id: row.id,
      usuario_id: row.usuario_id,
      expires_at: row.expires_at,
    },
    operator: {
      id: row.usuario_id,
      nome: row.nome,
      email: row.email,
      login: row.login,
      papel: row.papel,
      status: row.usuario_status,
      trocar_senha: Number(row.trocar_senha) === 1,
      tenant_id: currentUnit?.tenant_id || null,
      unit_id: currentUnit?.id || null,
      tenant: currentUnit ? { id: currentUnit.tenant_id } : null,
      currentUnit,
      allowedUnits,
      authSource: 'auth',
    },
  };
}

async function getSessionTokenFailure(token) {
  if (!token) {
    return { code: 'TOKEN_AUSENTE', reason: 'ausente', session: null };
  }

  const tokenHash = hashToken(token);
  const session = await runGet(
    `SELECT s.*, u.nome, u.email, u.login, u.papel, u.status AS usuario_status
     FROM auth_session s
     LEFT JOIN usuario_interno u ON u.id = s.usuario_id
     WHERE s.token_hash = ?
     LIMIT 1`,
    [tokenHash]
  );

  if (!session) {
    return { code: 'TOKEN_INVALIDO', reason: 'nao_encontrado', session: null };
  }

  if (session.status !== 'ativo' || session.revoked_at) {
    return { code: 'TOKEN_REVOGADO', reason: 'revogado', session };
  }

  if (session.expires_at && new Date(session.expires_at).getTime() <= Date.now()) {
    return { code: 'TOKEN_EXPIRADO', reason: 'expirado', session };
  }

  if (session.usuario_status !== USER_STATUS.ATIVO) {
    return { code: 'USUARIO_INATIVO_OU_BLOQUEADO', reason: 'usuario_inativo', session };
  }

  return { code: 'TOKEN_INVALIDO', reason: 'nao_resolvido', session };
}

// Token desconhecido qualquer um manda, sem conta nenhuma: no maximo 20 registros
// por endereco a cada 15 minutos, para nao encherem a auditoria.
const REGISTROS_POR_ENDERECO = 20;
let recusas = { inicio: 0, porIp: new Map() };
function registrarRecusa(ip) {
  if (Date.now() - recusas.inicio > LoginProtecaoService.JANELA_MS) recusas = { inicio: Date.now(), porIp: new Map() };
  const n = (recusas.porIp.get(ip) || 0) + 1;
  if (recusas.porIp.size < 10000 || recusas.porIp.has(ip)) recusas.porIp.set(ip, n);
  return n <= REGISTROS_POR_ENDERECO && recusas.porIp.size < 10000;
}

async function auditTokenFailure(token, req = null, failure = null) {
  const resolvedFailure = failure || await getSessionTokenFailure(token);
  const client = getClientInfo(req);
  if (!resolvedFailure.session && !registrarRecusa(client.ip)) return;
  const session = resolvedFailure.session;
  const actor = session?.usuario_id
    ? {
        id: String(session.usuario_id),
        name: session.nome || session.login || `usuario_${session.usuario_id}`,
        role: session.papel,
      }
    : { id: 'sistema', name: 'sistema' };

  await AuditService.logAction({
    actor,
    action: 'auth_token_rejected',
    module: 'auth',
    recordType: session ? 'auth_session' : 'auth_token',
    recordId: session?.id || null,
    before: null,
    after: null,
    metadata: {
      code: resolvedFailure.code,
      reason: resolvedFailure.reason,
      token_fingerprint: token ? tokenFingerprint(token) : null,
      ip: client.ip,
      user_agent: client.user_agent,
    },
    tenant_id: actor.tenant_id,
    unit_id: actor.unit_id,
  });
}

async function revokeRefreshTokensForSession(sessionId, tx = null) {
  const db = tx || { run: runExecute };
  await db.run(
    `UPDATE auth_refresh_token
     SET status = 'revogado', revoked_at = datetime('now')
     WHERE session_id = ?
       AND revoked_at IS NULL
       AND status IN ('ativo', 'rotacionado')`,
    [sessionId]
  );
}

async function revokeRefreshTokensForUser(userId, tx = null) {
  const db = tx || { run: runExecute };
  await db.run(
    `UPDATE auth_refresh_token
     SET status = 'revogado', revoked_at = datetime('now')
     WHERE usuario_id = ?
       AND revoked_at IS NULL
       AND status IN ('ativo', 'rotacionado')`,
    [userId]
  );
}

async function revokeRefreshFamily(familyId, actor, options = {}, tx = null) {
  if (!familyId) return { ok: true, revoked_family_id: null };

  const db = tx || { run: runExecute };
  await db.run(
    `UPDATE auth_refresh_token
     SET status = CASE WHEN status = 'ativo' THEN 'revogado' ELSE status END,
         revoked_at = COALESCE(revoked_at, datetime('now'))
     WHERE family_id = ?`,
    [familyId]
  );

  await db.run(
    `UPDATE auth_session
     SET status = 'revogado', revoked_at = datetime('now')
     WHERE status = 'ativo'
       AND id IN (
         SELECT session_id
         FROM auth_refresh_token
         WHERE family_id = ?
       )`,
    [familyId]
  );

  await AuditService.logAction({
    actor,
    action: options.action || 'auth_refresh_family_revoked',
    module: 'auth',
    recordType: 'auth_refresh_token',
    recordId: familyId,
    before: null,
    after: { family_id: familyId, revoked: true },
    metadata: {
      family_id: familyId,
      reason: options.reason || null,
      ...options.metadata,
    },
    tenant_id: actor?.tenant_id,
    unit_id: actor?.unit_id,
  }, tx);

  return { ok: true, revoked_family_id: familyId };
}

async function refresh(req = null) {
  const refreshToken = extractRefreshToken(req);
  if (!refreshToken) throw new AppError('Refresh token ausente', 401, 'REFRESH_TOKEN_AUSENTE');

  const tokenHash = hashToken(refreshToken);

  const result = await runTransaction(async (tx) => {
    const row = await tx.get(
      `SELECT rt.*,
              u.nome, u.email, u.login, u.papel, u.status AS usuario_status,
              s.status AS session_status, s.revoked_at AS session_revoked_at
       FROM auth_refresh_token rt
       JOIN usuario_interno u ON u.id = rt.usuario_id
       JOIN auth_session s ON s.id = rt.session_id
       WHERE rt.token_hash = ?
       LIMIT 1`,
      [tokenHash]
    );

    if (!row) {
      throw new AppError('Refresh token invalido', 401, 'REFRESH_TOKEN_INVALIDO');
    }

    const actor = {
      id: String(row.usuario_id),
      name: row.nome || row.login || `usuario_${row.usuario_id}`,
      role: row.papel,
    };

    if (row.status !== 'ativo' || row.revoked_at || row.used_at || row.rotated_at) {
      await tx.run(
        "UPDATE auth_refresh_token SET status = 'reutilizado' WHERE id = ? AND status != 'reutilizado'",
        [row.id]
      );
      await revokeRefreshFamily(row.family_id, actor, {
        action: 'auth_refresh_reuse_detected',
        reason: 'refresh_token_reutilizado',
        metadata: { refresh_token_id: row.id },
      }, tx);
      return { error: new AppError('Refresh token reutilizado', 401, 'REFRESH_TOKEN_REUTILIZADO') };
    }

    if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
      await tx.run(
        "UPDATE auth_refresh_token SET status = 'revogado', revoked_at = datetime('now') WHERE id = ?",
        [row.id]
      );
      return { error: new AppError('Refresh token expirado', 401, 'REFRESH_TOKEN_EXPIRADO') };
    }

    if (row.usuario_status !== USER_STATUS.ATIVO) {
      await revokeRefreshFamily(row.family_id, actor, {
        action: 'auth_refresh_family_revoked',
        reason: 'usuario_inativo_ou_bloqueado',
        metadata: { refresh_token_id: row.id },
      }, tx);
      return { error: new AppError('Usuario inativo ou bloqueado nao pode renovar sessao', 403, 'USUARIO_INATIVO_OU_BLOQUEADO') };
    }

    if (row.session_status !== 'ativo' || row.session_revoked_at) {
      await revokeRefreshFamily(row.family_id, actor, {
        action: 'auth_refresh_family_revoked',
        reason: 'sessao_revogada',
        metadata: { refresh_token_id: row.id, session_id: row.session_id },
      }, tx);
      return { error: new AppError('Sessao revogada nao pode renovar token', 401, 'SESSAO_REVOGADA') };
    }

    // GS-03: refresh nao cria vinculo; sem unidade autorizada a sessao nao renova.
    const allowedUnits = await UnitService.listAllowedUnits(row.usuario_id, tx);
    if (!allowedUnits.length) {
      return { error: new AppError('Usuario sem unidade autorizada', 403, USUARIO_SEM_UNIDADE) };
    }

    const accessSession = await rotateAccessSession(row.session_id, req, tx);
    const nextRefresh = await createRefreshToken({
      sessionId: accessSession.id,
      userId: row.usuario_id,
      familyId: row.family_id,
      req,
      tx,
    });

    await tx.run(
      `UPDATE auth_refresh_token
       SET status = 'rotacionado',
           used_at = datetime('now'),
           rotated_at = datetime('now'),
           replaced_by_id = ?
       WHERE id = ?`,
      [nextRefresh.id, row.id]
    );

    await tx.run(
      'UPDATE usuario_interno SET ultimo_acesso_em = datetime(\'now\'), updated_at = datetime(\'now\') WHERE id = ?',
      [row.usuario_id]
    );

    const updatedUser = await tx.get('SELECT * FROM usuario_interno WHERE id = ?', [row.usuario_id]);
    const currentUnit = allowedUnits.find((unit) => Number(unit.is_default) === 1) || allowedUnits[0] || null;
    const client = getClientInfo(req);

    await AuditService.logAction({
      actor,
      action: 'auth_refresh',
      module: 'auth',
      recordType: 'auth_session',
      recordId: accessSession.id,
      before: null,
      after: null,
      metadata: {
        session_id: accessSession.id,
        refresh_token_id: nextRefresh.id,
        previous_refresh_token_id: row.id,
        refresh_family_id: row.family_id,
        ip: client.ip,
        user_agent: client.user_agent,
      },
    }, tx);

    return {
      data: {
        token: accessSession.token,
        expires_at: accessSession.expires_at,
        usuario: {
          ...sanitizeUser(updatedUser),
          tenant: currentUnit ? { id: currentUnit.tenant_id } : null,
          currentUnit,
          allowedUnits,
        },
      },
      refreshCookie: {
        token: nextRefresh.token,
        expires_at: nextRefresh.expires_at,
      },
    };
  });

  if (result.error) throw result.error;
  return result;
}

async function revokeSession(sessionId, actor, req = null, tx = null, acao = 'auth_logout') {
  if (!sessionId) throw new AppError('Sessao ausente', 401, 'SESSAO_AUSENTE');

  const db = tx || { get: runGet, run: runExecute };
  const session = await db.get('SELECT * FROM auth_session WHERE id = ? LIMIT 1', [sessionId]);
  if (!session || session.status !== 'ativo') {
    throw new AppError('Sessao nao encontrada ou ja encerrada', 401, 'SESSAO_INVALIDA');
  }

  await db.run(
    "UPDATE auth_session SET status = 'revogado', revoked_at = datetime('now') WHERE id = ?",
    [session.id]
  );
  await revokeRefreshTokensForSession(session.id, tx);

  await AuditService.logAction({
    actor,
    action: acao,
    module: 'auth',
    recordType: 'auth_session',
    recordId: session.id,
    before: { id: session.id, status: session.status },
    after: { id: session.id, status: 'revogado' },
    metadata: getClientInfo(req),
    tenant_id: actor?.tenant_id,
    unit_id: actor?.unit_id,
  }, tx);

  return { ok: true };
}

async function revokeCurrentSession(token, actor, req = null, tx = null) {
  if (!token) throw new AppError('Token ausente', 401, 'TOKEN_AUSENTE');

  const tokenHash = hashToken(token);
  const session = tx
    ? await tx.get('SELECT * FROM auth_session WHERE token_hash = ? LIMIT 1', [tokenHash])
    : await runGet('SELECT * FROM auth_session WHERE token_hash = ? LIMIT 1', [tokenHash]);

  return revokeSession(session?.id, actor, req, tx);
}

async function revokeActiveSessionsForUser(userId, actor, options = {}, tx = null) {
  const usuarioId = Number(userId);
  if (!usuarioId) throw new AppError('usuario_id invalido', 400, 'USUARIO_ID_INVALIDO');

  const db = tx || { all: runQuery, run: runExecute };
  const sessions = await db.all(
    `SELECT id
     FROM auth_session
     WHERE usuario_id = ?
       AND status = 'ativo'
       AND revoked_at IS NULL`,
    [usuarioId]
  );
  // `exceto`: a sessao de quem trocou a propria senha continua.
  const sessionIds = sessions.map((session) => session.id).filter((id) => Number(id) !== Number(options.exceto));

  if (sessionIds.length) {
    const placeholders = sessionIds.map(() => '?').join(', ');
    await db.run(
      `UPDATE auth_session
       SET status = 'revogado', revoked_at = datetime('now')
       WHERE id IN (${placeholders})`,
      sessionIds
    );
  }
  if (options.exceto) for (const id of sessionIds) await revokeRefreshTokensForSession(id, tx);
  else await revokeRefreshTokensForUser(usuarioId, tx);

  const client = getClientInfo(options.req);
  await AuditService.logAction({
    actor,
    action: options.action || 'auth_sessions_revoked',
    module: 'auth',
    recordType: 'usuario_interno',
    recordId: usuarioId,
    before: null,
    after: { revoked_count: sessionIds.length },
    metadata: {
      affected_user_id: usuarioId,
      revoked_session_ids: sessionIds,
      revoked_count: sessionIds.length,
      reason: options.reason || null,
      ip: client.ip,
      user_agent: client.user_agent,
      ...options.metadata,
    },
    tenant_id: actor?.tenant_id,
    unit_id: actor?.unit_id,
  }, tx);

  return {
    ok: true,
    revoked_count: sessionIds.length,
    revoked_session_ids: sessionIds,
  };
}

// Sessoes que ainda podem ser renovadas, da mais recente para a mais antiga.
async function listarSessoes(usuarioId, sessaoAtual = null) {
  const linhas = await runQuery(
    `SELECT s.id, s.ip, s.user_agent, s.created_at, s.last_used_at
     FROM auth_session s
     WHERE s.usuario_id = ? AND s.status = 'ativo' AND s.revoked_at IS NULL
       AND EXISTS (SELECT 1 FROM auth_refresh_token rt WHERE rt.session_id = s.id AND rt.status = 'ativo'
                   AND rt.revoked_at IS NULL AND datetime(rt.expires_at) > datetime('now'))
     ORDER BY datetime(s.last_used_at) DESC, s.id DESC LIMIT 100`,
    [usuarioId]
  );
  return linhas.map((s) => ({ ...s, atual: Number(s.id) === Number(sessaoAtual) }));
}

// Encerra uma sessao da propria conta. Sessao de outra pessoa responde 404.
async function encerrarSessao(id, operador, req = null) {
  const sessao = await runGet("SELECT id FROM auth_session WHERE id = ? AND usuario_id = ? AND status = 'ativo'", [Number(id) || 0, operador.id]);
  if (!sessao) throw new AppError('Sessao nao encontrada', 404, 'SESSAO_NAO_ENCONTRADA');
  const ator = { id: String(operador.id), name: operador.nome || operador.login, role: operador.papel, tenant_id: operador.tenant_id, unit_id: operador.unit_id };
  return runTransaction((tx) => revokeSession(sessao.id, ator, req, tx, 'auth_sessao_encerrada'));
}

// Troca da propria senha: exige a atual, encerra as outras sessoes e audita.
async function trocarSenha({ senha_atual: atual, senha_nova: nova } = {}, operador, sessaoId, req = null) {
  const { ip } = getClientInfo(req);
  const usuario = await runGet('SELECT * FROM usuario_interno WHERE id = ?', [operador.id]);
  if (!usuario) throw new AppError('Usuario nao encontrado', 404, 'USUARIO_NAO_ENCONTRADO');
  const chave = `senha:${usuario.id}`;
  const tentativa = await LoginProtecaoService.reservar(chave, ip);
  if (!await verifyPassword(atual, usuario.senha_hash)) {
    throw new AppError('Senha atual incorreta', 400, 'SENHA_ATUAL_INCORRETA');
  }
  await LoginProtecaoService.esquecer(tentativa);
  validarSenhaNova(nova, usuario);
  if (String(atual) === String(nova)) throw new AppError('A senha nova precisa ser diferente da atual', 400, 'SENHA_REPETIDA');
  const hash = await hashPassword(nova);
  const ator = { id: String(usuario.id), name: usuario.nome || usuario.login, role: usuario.papel, tenant_id: operador.tenant_id, unit_id: operador.unit_id };
  return runTransaction(async (tx) => {
    await tx.run("UPDATE usuario_interno SET senha_hash = ?, trocar_senha = 0, updated_by = ?, updated_at = datetime('now') WHERE id = ?", [hash, String(usuario.id), usuario.id]);
    const r = await revokeActiveSessionsForUser(usuario.id, ator, { action: 'auth_senha_trocada', reason: 'troca_da_propria_senha', exceto: sessaoId, req }, tx);
    return { ok: true, sessoes_encerradas: r.revoked_count };
  });
}

async function logoutAll(actor, req = null) {
  if (!actor?.id) throw new AppError('Operador nao autenticado', 401, 'OPERADOR_NAO_AUTENTICADO');

  return runTransaction(async (tx) => revokeActiveSessionsForUser(
    actor.id,
    actor,
    {
      action: 'auth_logout_all',
      reason: 'usuario_solicitou_logout_all',
      req,
    },
    tx
  ));
}

async function logout(token, actor, req = null) {
  if (!token) throw new AppError('Token ausente', 401, 'TOKEN_AUSENTE');

  return runTransaction(async (tx) => {
    return revokeCurrentSession(token, actor, req, tx);
  });
}

function extractBearerToken(req) {
  const authHeader = req?.headers?.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  return match ? match[1].trim() : null;
}

module.exports = {
  login,
  refresh,
  logout,
  resolveSessionToken,
  getSessionTtlMinutes,
  getSessionTokenFailure,
  auditTokenFailure,
  revokeSession,
  revokeCurrentSession,
  revokeActiveSessionsForUser,
  logoutAll,
  listarSessoes,
  encerrarSessao,
  trocarSenha,
  extractRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  extractBearerToken,
  sanitizeUser,
};
