const { runExecute, runGet, runQuery, runTransaction } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const { DEFAULT_UNIT, TENANT_STATUS, UNIT_STATUS, USER_SCOPE_STATUS } = require('../constants/scope');
const TenantService = require('./TenantService');

async function ensureDefaultUnit(client = null) {
  const db = client || { get: runGet, run: runExecute };
  const tenant = await TenantService.ensureDefaultTenant(db);

  const existing = await db.get(
    `SELECT * FROM unit
     WHERE tenant_id = ? AND codigo = ?
     LIMIT 1`,
    [tenant.id, DEFAULT_UNIT.codigo]
  );
  if (existing) return existing;

  const result = await db.run(
    `INSERT INTO unit (tenant_id, nome, codigo, status, is_matriz, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, datetime('now'), datetime('now'))`,
    [tenant.id, DEFAULT_UNIT.nome, DEFAULT_UNIT.codigo, UNIT_STATUS.ATIVA]
  );

  return db.get('SELECT * FROM unit WHERE id = ?', [result.lastID]);
}

// GS-03: nao existe mais vinculo automatico com a Matriz. Uma unidade so e
// valida para o usuario quando: o vinculo usuario_unit esta ativo, a unidade
// esta ativa, a Rede (tenant) esta ativa e o usuario tem vinculo ativo com a Rede.
const ALLOWED_UNITS_SELECT = `
  SELECT
    u.id,
    u.tenant_id,
    u.nome,
    u.codigo,
    u.status,
    u.is_matriz,
    uu.is_default
  FROM usuario_unit uu
  JOIN unit u ON u.id = uu.unit_id
  JOIN tenant t ON t.id = u.tenant_id
  JOIN usuario_tenant ut ON ut.usuario_id = uu.usuario_id AND ut.tenant_id = u.tenant_id
  WHERE uu.usuario_id = ?
    AND uu.status = ?
    AND u.status = ?
    AND t.status = ?
    AND ut.status = ?
`;

async function listAllowedUnits(usuarioId, client = null) {
  const db = client || { all: runQuery };
  return db.all(
    `${ALLOWED_UNITS_SELECT}
     ORDER BY uu.is_default DESC, u.nome COLLATE NOCASE`,
    [usuarioId, USER_SCOPE_STATUS.ATIVO, UNIT_STATUS.ATIVA, TENANT_STATUS.ATIVO, USER_SCOPE_STATUS.ATIVO]
  );
}

async function getDefaultUnitForUser(usuarioId) {
  const rows = await listAllowedUnits(usuarioId);
  return rows.find((unit) => Number(unit.is_default) === 1) || rows[0] || null;
}

async function getUnitForUser(usuarioId, unitId) {
  const id = Number(unitId);
  if (!id) return null;

  return runGet(
    `${ALLOWED_UNITS_SELECT}
       AND uu.unit_id = ?
     LIMIT 1`,
    [usuarioId, USER_SCOPE_STATUS.ATIVO, UNIT_STATUS.ATIVA, TENANT_STATUS.ATIVO, USER_SCOPE_STATUS.ATIVO, id]
  );
}

async function listUnitsByTenant(tenantId) {
  return runQuery(
    `SELECT * FROM unit
     WHERE tenant_id = ?
     ORDER BY is_matriz DESC, nome COLLATE NOCASE`,
    [tenantId]
  );
}

function normalizeUnitUpdate(payload = {}) {
  return {
    nome: String(payload.nome || '').trim(),
    codigo: payload.codigo ? String(payload.codigo).trim().toLowerCase() : null,
    status: String(payload.status || '').trim(),
  };
}

async function getUnitById(id) {
  const unitId = Number(id);
  if (!unitId) throw new AppError('unit_id invalido', 400, 'UNIT_ID_INVALIDO');
  const unit = await runGet(
    'SELECT id, tenant_id, nome, codigo, status, is_matriz, created_at, updated_at FROM unit WHERE id = ?',
    [unitId]
  );
  if (!unit) throw new AppError('Unidade nao encontrada', 404, 'UNIT_NAO_ENCONTRADA');
  return unit;
}

// Unidade nova na Rede de quem cria (dono ou conta master). Planos e plano de
// contas sao da Rede; produtos, politicas e caixa comecam vazios na unidade.
async function criarUnidade({ nome, codigo } = {}, scope, actor) {
  const titulo = String(nome || '').trim();
  const semAcento = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const chave = semAcento(codigo || titulo).slice(0, 40);
  if (titulo.length < 3 || titulo.length > 80) throw new AppError('Informe o nome da unidade (3 a 80 letras)', 400, 'UNIT_NOME_OBRIGATORIO');
  if (!chave) throw new AppError('Informe um codigo com letras ou numeros', 400, 'UNIT_CODIGO_OBRIGATORIO');
  return runTransaction(async (tx) => {
    if (await tx.get('SELECT id FROM unit WHERE tenant_id = ? AND codigo = ?', [scope.tenant_id, chave])) {
      throw new AppError('Ja existe uma unidade com este codigo', 409, 'UNIT_CODIGO_DUPLICADO');
    }
    const { lastID } = await tx.run(
      "INSERT INTO unit (tenant_id, nome, codigo, status, is_matriz, created_at, updated_at) VALUES (?, ?, ?, ?, 0, datetime('now'), datetime('now'))",
      [scope.tenant_id, titulo, chave, UNIT_STATUS.ATIVA]
    );
    // Quem criou ja pode entrar nela, e os outros donos da Rede tambem.
    const donos = await tx.all(
      `SELECT u.id FROM usuario_interno u JOIN usuario_tenant ut ON ut.usuario_id = u.id AND ut.tenant_id = ? AND ut.status = ?
       WHERE u.papel = 'owner'`, [scope.tenant_id, USER_SCOPE_STATUS.ATIVO]
    );
    for (const id of new Set([Number(actor.id), ...donos.map((d) => Number(d.id))])) {
      await tx.run(
        "INSERT INTO usuario_unit (usuario_id, unit_id, is_default, status, origem, created_by, created_at) VALUES (?, ?, 0, ?, 'unidade_nova', ?, datetime('now'))",
        [id, lastID, USER_SCOPE_STATUS.ATIVO, String(actor.id)]
      );
    }
    const unidade = await tx.get('SELECT id, tenant_id, nome, codigo, status, is_matriz FROM unit WHERE id = ?', [lastID]);
    await AuditService.logAction({ actor, action: 'criar_unidade', module: 'unidades', recordType: 'unit', recordId: lastID, after: unidade, tenant_id: scope.tenant_id, unit_id: lastID }, tx);
    return unidade;
  });
}

async function atualizarUnitBasica(id, payload = {}, actor) {
  const unitId = Number(id);
  const data = normalizeUnitUpdate(payload);
  if (!unitId) throw new AppError('unit_id invalido', 400, 'UNIT_ID_INVALIDO');
  if (!data.nome) throw new AppError('nome da unidade e obrigatorio', 400, 'UNIT_NOME_OBRIGATORIO');
  if (!data.codigo) throw new AppError('codigo da unidade e obrigatorio', 400, 'UNIT_CODIGO_OBRIGATORIO');
  if (!Object.values(UNIT_STATUS).includes(data.status)) throw new AppError('status da unidade invalido', 400, 'UNIT_STATUS_INVALIDO');

  return runTransaction(async (tx) => {
    const before = await tx.get('SELECT * FROM unit WHERE id = ?', [unitId]);
    if (!before) throw new AppError('Unidade nao encontrada', 404, 'UNIT_NAO_ENCONTRADA');

    const sameCode = await tx.get(
      'SELECT id FROM unit WHERE tenant_id = ? AND codigo = ? AND id <> ? LIMIT 1',
      [before.tenant_id, data.codigo, unitId]
    );
    if (sameCode) throw new AppError('Ja existe unidade com este codigo neste tenant', 409, 'UNIT_CODIGO_DUPLICADO');

    await tx.run(
      `UPDATE unit
       SET nome = ?, codigo = ?, status = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [data.nome, data.codigo, data.status, unitId]
    );

    const after = await tx.get('SELECT * FROM unit WHERE id = ?', [unitId]);
    await AuditService.logAction({
      actor,
      action: 'atualizar_unit_basica',
      module: 'unit',
      recordType: 'unit',
      recordId: unitId,
      before,
      after,
      metadata: { is_matriz_editavel_nesta_sprint: false },
      tenant_id: before.tenant_id,
      unit_id: unitId,
    }, tx);

    return after;
  });
}

module.exports = {
  ensureDefaultUnit,
  listAllowedUnits,
  getDefaultUnitForUser,
  getUnitForUser,
  getUnitById,
  listUnitsByTenant,
  criarUnidade,
  atualizarUnitBasica,
};
