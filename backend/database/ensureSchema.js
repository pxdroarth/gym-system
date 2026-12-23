const { runQuery, runGet, runExecute } = require('../dbHelper');
const { tableExists, columnExists, addColumnIfMissing, ehPostgres } = require('./schemaUtil');
const ensureConsultas = require('./ensureConsultas');
const ensureContasPagar = require('./ensureContasPagar');
const ensureRotinas = require('./ensureRotinas');
const ensureBloco2 = require('./ensureBloco2');
const ensureProgramaLocal = require('./ensureProgramaLocal');
const { dataLocalDeTimestampUtc } = require('../utils/dataLocal');
const { USER_ROLES, USER_STATUS } = require('../constants/userRoles');
const { hashPassword } = require('../utils/passwordHash');
const { DEFAULT_TENANT, DEFAULT_UNIT, TENANT_STATUS, UNIT_STATUS, USER_SCOPE_STATUS } = require('../constants/scope');

async function addColumnIfTableExists(tableName, columnDefinition) {
  if (!(await tableExists(tableName))) return;
  await addColumnIfMissing(tableName, columnDefinition);
}

async function ensureTenantUnitBase() {
  if (!(await tableExists('tenant'))) {
    await runExecute(`
      CREATE TABLE tenant (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        documento TEXT,
        status TEXT NOT NULL DEFAULT 'ativo',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )
    `);
  }

  await addColumnIfMissing('tenant', 'plano_comercial TEXT');
  await addColumnIfMissing('tenant', "onboarding_status TEXT DEFAULT 'operacional'");

  if (!(await tableExists('unit'))) {
    await runExecute(`
      CREATE TABLE unit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        nome TEXT NOT NULL,
        codigo TEXT,
        status TEXT NOT NULL DEFAULT 'ativa',
        is_matriz INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (tenant_id) REFERENCES tenant(id)
      )
    `);
  }

  await addColumnIfMissing('unit', 'politica_retorno_mensal TEXT');

  if (!(await tableExists('usuario_tenant'))) {
    await runExecute(`
      CREATE TABLE usuario_tenant (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_id INTEGER NOT NULL,
        tenant_id INTEGER NOT NULL,
        papel_no_tenant TEXT,
        status TEXT NOT NULL DEFAULT 'ativo',
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (usuario_id) REFERENCES usuario_interno(id),
        FOREIGN KEY (tenant_id) REFERENCES tenant(id),
        UNIQUE(usuario_id, tenant_id)
      )
    `);
  }

  const scopeLinksTableCreated = !(await tableExists('usuario_unit'));
  if (scopeLinksTableCreated) {
    await runExecute(`
      CREATE TABLE usuario_unit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_id INTEGER NOT NULL,
        unit_id INTEGER NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ativo',
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (usuario_id) REFERENCES usuario_interno(id),
        FOREIGN KEY (unit_id) REFERENCES unit(id),
        UNIQUE(usuario_id, unit_id)
      )
    `);
  }

  // Origem do vinculo (GS-03): bootstrap, migracao_legado, onboarding,
  // usuarios_internos, seed_dev. NULL = vinculo antigo de origem nao confirmada.
  await addColumnIfMissing('usuario_unit', 'origem TEXT');
  await addColumnIfMissing('usuario_unit', 'created_by TEXT');
  await addColumnIfMissing('usuario_unit', 'updated_at TEXT');
  await addColumnIfMissing('usuario_unit', 'updated_by TEXT');
  await addColumnIfMissing('usuario_tenant', 'origem TEXT');
  await addColumnIfMissing('usuario_tenant', 'updated_at TEXT');

  const tenant = await runGet('SELECT * FROM tenant WHERE documento = ? LIMIT 1', [DEFAULT_TENANT.documento]);
  let tenantId = tenant?.id;
  if (!tenantId) {
    const result = await runExecute(
      `INSERT INTO tenant (nome, documento, status, created_at, updated_at)
       VALUES (?, ?, ?, datetime('now'), datetime('now'))`,
      [DEFAULT_TENANT.nome, DEFAULT_TENANT.documento, TENANT_STATUS.ATIVO]
    );
    tenantId = result.lastID;
  }

  const unit = await runGet(
    'SELECT * FROM unit WHERE tenant_id = ? AND codigo = ? LIMIT 1',
    [tenantId, DEFAULT_UNIT.codigo]
  );
  let unitId = unit?.id;
  if (!unitId) {
    const result = await runExecute(
      `INSERT INTO unit (tenant_id, nome, codigo, status, is_matriz, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, datetime('now'), datetime('now'))`,
      [tenantId, DEFAULT_UNIT.nome, DEFAULT_UNIT.codigo, UNIT_STATUS.ATIVA]
    );
    unitId = result.lastID;
  }

  return { tenantId, unitId, scopeLinksTableCreated };
}

async function ensureScopeColumns() {
  await addColumnIfMissing('audit_log', 'tenant_id INTEGER');
  await addColumnIfMissing('audit_log', 'unit_id INTEGER');

  await addColumnIfTableExists('plano_associado', 'tenant_id INTEGER');
  await addColumnIfTableExists('plano_associado', 'unit_id INTEGER');

  await addColumnIfTableExists('aluno', 'tenant_id INTEGER');
  await addColumnIfTableExists('aluno', 'unit_id INTEGER');

  await addColumnIfTableExists('mensalidade', 'tenant_id INTEGER');
  await addColumnIfTableExists('mensalidade', 'unit_id INTEGER');

  await addColumnIfTableExists('pagamento', 'tenant_id INTEGER');
  await addColumnIfTableExists('pagamento', 'unit_id INTEGER');

  await addColumnIfTableExists('acesso', 'tenant_id INTEGER');
  await addColumnIfTableExists('acesso', 'unit_id INTEGER');

  await addColumnIfTableExists('produto', 'tenant_id INTEGER');
  await addColumnIfTableExists('produto', 'unit_id INTEGER');

  await addColumnIfTableExists('venda_produto', 'tenant_id INTEGER');
  await addColumnIfTableExists('venda_produto', 'unit_id INTEGER');

  await addColumnIfTableExists('conta_financeira', 'tenant_id INTEGER');
  await addColumnIfTableExists('conta_financeira', 'unit_id INTEGER');

  await addColumnIfTableExists('fechamento_mensal', 'tenant_id INTEGER');
  await addColumnIfTableExists('fechamento_mensal', 'unit_id INTEGER');

  await addColumnIfTableExists('reversao_controlada', 'tenant_id INTEGER');
  await addColumnIfTableExists('reversao_controlada', 'unit_id INTEGER');

  await addColumnIfTableExists('plano', 'tenant_id INTEGER');
  await addColumnIfTableExists('plano_contas', 'tenant_id INTEGER');

  await addColumnIfTableExists('ativo', 'tenant_id INTEGER');
  await addColumnIfTableExists('ativo', 'unit_id INTEGER');

  await addColumnIfTableExists('orcamento', 'tenant_id INTEGER');
  await addColumnIfTableExists('orcamento', 'unit_id INTEGER');
}

async function ensureLegacyAdministrativeTables() {
  if (!(await tableExists('ativo'))) {
    await runExecute(`
      CREATE TABLE ativo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT,
        tipo TEXT,
        valor_aquisicao REAL,
        data_aquisicao TEXT,
        status TEXT,
        observacao TEXT,
        tenant_id INTEGER,
        unit_id INTEGER,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT
      )
    `);
  }

  if (!(await tableExists('orcamento'))) {
    await runExecute(`
      CREATE TABLE orcamento (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ano INTEGER,
        mes INTEGER,
        tipo TEXT,
        valor_previsto REAL,
        descricao TEXT,
        tenant_id INTEGER,
        unit_id INTEGER,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT
      )
    `);
  }
}

async function backfillDefaultScope(tenantId, unitId) {
  const unitTables = [
    'aluno',
    'plano_associado',
    'mensalidade',
    'pagamento',
    'acesso',
    'produto',
    'venda_produto',
    'conta_financeira',
    'fechamento_mensal',
    'reversao_controlada',
  ];

  for (const tableName of unitTables) {
    if (!(await tableExists(tableName))) continue;
    if (await columnExists(tableName, 'tenant_id')) {
      await runExecute(`UPDATE ${tableName} SET tenant_id = ? WHERE tenant_id IS NULL`, [tenantId]);
    }
    if (await columnExists(tableName, 'unit_id')) {
      await runExecute(`UPDATE ${tableName} SET unit_id = ? WHERE unit_id IS NULL`, [unitId]);
    }
  }

  if ((await tableExists('plano')) && (await columnExists('plano', 'tenant_id'))) {
    await runExecute('UPDATE plano SET tenant_id = ? WHERE tenant_id IS NULL', [tenantId]);
  }

  if ((await tableExists('plano_contas')) && (await columnExists('plano_contas', 'tenant_id'))) {
    await runExecute('UPDATE plano_contas SET tenant_id = ? WHERE tenant_id IS NULL', [tenantId]);
  }

  for (const tableName of ['ativo', 'orcamento']) {
    if (!(await tableExists(tableName))) continue;
    if (await columnExists(tableName, 'tenant_id')) {
      await runExecute(`UPDATE ${tableName} SET tenant_id = ? WHERE tenant_id IS NULL`, [tenantId]);
    }
    if (await columnExists(tableName, 'unit_id')) {
      await runExecute(`UPDATE ${tableName} SET unit_id = ? WHERE unit_id IS NULL`, [unitId]);
    }
  }

  if (await tableExists('audit_log')) {
    await runExecute('UPDATE audit_log SET tenant_id = ? WHERE tenant_id IS NULL', [tenantId]);
    await runExecute('UPDATE audit_log SET unit_id = ? WHERE unit_id IS NULL', [unitId]);
  }
}

// Vincula usuarios a um escopo padrao. Antes da GS-03 isso rodava a cada boot
// para todos os usuarios e criava acesso indevido a Matriz. Agora so roda na
// migracao de uma base pre-multiunidade (tabela usuario_unit criada neste boot)
// e so para usuarios sem nenhum vinculo. Vinculos existentes nunca sao tocados.
async function linkUserToScope(usuarioId, papel, tenantId, unitId, origem) {
  const tenantLink = await runGet(
    'SELECT id FROM usuario_tenant WHERE usuario_id = ? AND tenant_id = ? LIMIT 1',
    [usuarioId, tenantId]
  );
  if (!tenantLink) {
    await runExecute(
      `INSERT INTO usuario_tenant (usuario_id, tenant_id, papel_no_tenant, status, origem, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))`,
      [usuarioId, tenantId, papel, USER_SCOPE_STATUS.ATIVO, origem]
    );
  }

  const unitLink = await runGet(
    'SELECT id FROM usuario_unit WHERE usuario_id = ? AND unit_id = ? LIMIT 1',
    [usuarioId, unitId]
  );
  if (!unitLink) {
    await runExecute(
      `INSERT INTO usuario_unit (usuario_id, unit_id, is_default, status, origem, created_by, created_at)
       VALUES (?, ?, 1, ?, ?, 'bootstrap', datetime('now'))`,
      [usuarioId, unitId, USER_SCOPE_STATUS.ATIVO, origem]
    );
  }
}

async function ensureLegacyUserScopes(defaultScope) {
  if (!defaultScope.scopeLinksTableCreated) return;

  const users = await runQuery(`
    SELECT u.id, u.papel
    FROM usuario_interno u
    WHERE NOT EXISTS (SELECT 1 FROM usuario_unit uu WHERE uu.usuario_id = u.id)
  `);
  for (const user of users) {
    await linkUserToScope(user.id, user.papel, defaultScope.tenantId, defaultScope.unitId, 'migracao_legado');
  }
}

async function ensureAuditLog() {
  if (await tableExists('audit_log')) return;

  await runExecute(`
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id TEXT,
      actor_name TEXT,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      record_type TEXT NOT NULL,
      record_id TEXT,
      before_json TEXT,
      after_json TEXT,
      metadata_json TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);
}

async function ensureFechamentoMensal() {
  if (!(await tableExists('fechamento_mensal'))) {
    await runExecute(`
      CREATE TABLE fechamento_mensal (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ano INTEGER NOT NULL,
        mes INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'aberto',
        inconsistencias_json TEXT,
        fechado_em TEXT,
        reaberto_em TEXT,
        tenant_id INTEGER,
        unit_id INTEGER,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        UNIQUE(tenant_id, unit_id, ano, mes)
      )
    `);
  }
}

// L04 sublote E (decisoes de 27/11/2026): caixa do turno por operador, com
// sangria e reforco, vinculo dos recebimentos e devolucoes ao caixa e a
// exigencia por unidade (padrao: exige caixa aberto para receber).
async function ensureCaixaTurno() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS caixa_sessao (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      operador_id TEXT NOT NULL,
      operador_nome TEXT,
      operador_papel TEXT,
      status TEXT NOT NULL CHECK (status IN ('aberto', 'encerrado')),
      troco_inicial_centavos INTEGER NOT NULL DEFAULT 0 CHECK (troco_inicial_centavos >= 0),
      data_operacao TEXT NOT NULL,
      aberto_em TEXT NOT NULL,
      encerrado_em TEXT,
      encerrado_por TEXT,
      encerrado_por_nome TEXT,
      encerramento_motivo TEXT,
      observacao TEXT,
      resultado_json TEXT,
      tem_diferenca INTEGER,
      diferenca_total_centavos INTEGER,
      conferido_em TEXT,
      conferido_por TEXT,
      conferido_por_nome TEXT,
      conferencia_explicacao TEXT
    )
  `);
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_caixa_sessao_aberto
    ON caixa_sessao (tenant_id, unit_id, operador_id) WHERE status = 'aberto'
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_caixa_sessao_periodo ON caixa_sessao (tenant_id, unit_id, data_operacao)');
  await runExecute(`
    CREATE TABLE IF NOT EXISTS caixa_movimento (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      caixa_id INTEGER NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('sangria', 'reforco')),
      valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
      motivo TEXT NOT NULL,
      registrado_por TEXT NOT NULL,
      registrado_por_nome TEXT,
      registrado_em TEXT NOT NULL,
      FOREIGN KEY (caixa_id) REFERENCES caixa_sessao(id)
    )
  `);
  await addColumnIfMissing('pagamento', 'caixa_id INTEGER');
  await addColumnIfMissing('venda_pagamento', 'caixa_id INTEGER');
  await addColumnIfMissing('pagamento_devolucao', 'caixa_id INTEGER');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_pagamento_caixa ON pagamento (caixa_id)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_venda_pagamento_caixa ON venda_pagamento (caixa_id)');
  await addColumnIfMissing('unit', 'caixa_obrigatorio INTEGER NOT NULL DEFAULT 1');
}

// L04 sublote F (decisoes de 28/11/2026): correcao do meio registrado, com o
// antes e o depois, motivo, evidencia e os caixas recalculados.
async function ensureCorrecaoMeio() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS correcao_meio (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('pagamento', 'venda', 'baixa_conta', 'devolucao_pagamento', 'devolucao_venda')),
      registro_id INTEGER NOT NULL,
      antes_json TEXT,
      depois_json TEXT,
      motivo TEXT NOT NULL,
      evidencia TEXT,
      caixas_recalculados_json TEXT,
      registrado_por TEXT NOT NULL,
      registrado_por_nome TEXT,
      registrado_por_papel TEXT,
      registrado_em TEXT NOT NULL
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_correcao_meio_registro ON correcao_meio (tenant_id, unit_id, tipo, registro_id)');
  await addColumnIfMissing('caixa_sessao', 'recalculos_json TEXT');
}

// L04 sublote G (decisao 5 de 16/11 e decisoes de 28/11/2026): estorno de
// baixa com mes fechado vira ajuste no mes atual. A baixa original fica
// intacta (so ganha a marca de estornada); o ajuste e um lancamento
// 'ajuste_estorno_baixa' pago hoje, com o tipo invertido; se o valor continua
// devido, nasce uma conta pendente no mes atual.
async function ensureEstornoBaixaAjuste() {
  await addColumnIfMissing('conta_baixa_estorno', 'modo TEXT');
  await addColumnIfMissing('conta_baixa_estorno', 'ajuste_conta_id INTEGER');
  await addColumnIfMissing('conta_baixa_estorno', 'nova_conta_id INTEGER');
  await addColumnIfMissing('conta_baixa_estorno', 'ajuste_meio TEXT');
  await addColumnIfMissing('conta_baixa_estorno', 'ajuste_meio_motivo TEXT');
  await addColumnIfMissing('conta_baixa_estorno', 'valor_continua_devido INTEGER');
  await addColumnIfMissing('conta_financeira', 'baixa_estorno_id INTEGER');
  await addColumnIfMissing('conta_financeira', 'baixa_estornada_em TEXT');
}

// FIN-11 (07/12/2026): data_venda guarda o instante da venda em UTC (como o
// antigo DEFAULT CURRENT_TIMESTAMP). data_operacao guarda o dia da venda no fuso
// da academia, e e por ela que conferencia, fechamento e relatorios filtram.
// Vendas antigas recebem o dia calculado do proprio data_venda. Idempotente.
async function ensureVendaDataOperacao() {
  if (!(await tableExists('venda_produto'))) return;
  await addColumnIfMissing('venda_produto', 'data_operacao TEXT');
  const pendentes = await runQuery(
    'SELECT id, data_venda FROM venda_produto WHERE data_operacao IS NULL AND data_venda IS NOT NULL'
  );
  for (const venda of pendentes) {
    const dia = dataLocalDeTimestampUtc(venda.data_venda);
    if (dia) await runExecute('UPDATE venda_produto SET data_operacao = ? WHERE id = ? AND data_operacao IS NULL', [dia, venda.id]);
  }
  await runExecute('CREATE INDEX IF NOT EXISTS idx_venda_produto_data_operacao ON venda_produto (tenant_id, unit_id, data_operacao)');
}

// FIN-10 (08/12/2026): encargos por atraso configuraveis por unidade (multa e
// juros ligam separadamente; desligados por padrao) e, em cada pagamento, a
// multa, os juros e a dispensa registrados a parte do valor da mensalidade.
async function ensureEncargosAtraso() {
  await addColumnIfMissing('unit', 'encargo_multa_ativa INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing('unit', 'encargo_multa_percentual REAL NOT NULL DEFAULT 2');
  await addColumnIfMissing('unit', 'encargo_juros_ativo INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing('unit', 'encargo_juros_mensal_percentual REAL NOT NULL DEFAULT 1');
  await addColumnIfMissing('pagamento', 'multa_centavos INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing('pagamento', 'juros_centavos INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing('pagamento', 'dias_atraso INTEGER');
  await addColumnIfMissing('pagamento', 'encargo_calculado_centavos INTEGER');
  await addColumnIfMissing('pagamento', 'encargo_dispensado INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing('pagamento', 'encargo_dispensa_motivo TEXT');
  await addColumnIfMissing('pagamento', 'encargo_lancamento_id INTEGER');
}

// Cancelamento e trancamento (10/12/2026): pedido da recepcao, decisao do
// gestor; no aluno, a data em que o cancelamento vale e o trancamento vigente.
async function ensureSolicitacaoAluno() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS aluno_solicitacao (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      aluno_id INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      status TEXT NOT NULL,
      motivo TEXT NOT NULL,
      dados_json TEXT,
      resultado_json TEXT,
      solicitado_por TEXT, solicitado_por_nome TEXT, solicitado_por_papel TEXT, solicitado_em TEXT,
      decidido_por TEXT, decidido_por_nome TEXT, decidido_por_papel TEXT, decidido_em TEXT,
      decisao_motivo TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_aluno_solicitacao_status ON aluno_solicitacao (tenant_id, unit_id, status)');
  await addColumnIfMissing('aluno', 'cancelamento_efetivo_em TEXT');
  await addColumnIfMissing('aluno', 'trancado_inicio TEXT');
  await addColumnIfMissing('aluno', 'trancado_fim TEXT');
}

// Politicas do 2o lote (10/12/2026), no plano: horario de acesso por dia da
// semana, meses de fidelidade e percentual da multa de cancelamento antecipado.
async function ensurePlanoRegrasContrato() {
  await addColumnIfMissing('plano', 'horario_acesso_json TEXT');
  await addColumnIfMissing('plano', 'fidelidade_meses INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing('plano', 'multa_fidelidade_percentual REAL NOT NULL DEFAULT 0');
}

// Politicas da unidade (09/12/2026): valor por chave do catalogo em
// services/PoliticaService.js. Sem linha, vale o padrao do catalogo.
async function ensurePoliticaUnidade() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS politica_unidade (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      chave TEXT NOT NULL,
      valor_json TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now')),
      updated_by TEXT,
      updated_by_nome TEXT,
      UNIQUE (tenant_id, unit_id, chave)
    )
  `);
}

// FIN-03 (03/12/2026): lancamentos automaticos de mensalidade e de venda
// gravados com categoria de outra Rede, de despesa ou sem categoria passam para
// a categoria de receita da propria Rede ("Mensalidades" ou "Vendas de
// produtos", criada se faltar). Muda so a categoria; valor, data e status ficam.
// Idempotente: depois da primeira execucao nao encontra mais nada a corrigir.
async function corrigirCategoriaReceitasAutomaticas() {
  if (!(await tableExists('plano_contas')) || !(await tableExists('conta_financeira'))) return;
  if (!(await columnExists('plano_contas', 'tenant_id'))) return;
  const grupos = [
    ['Mensalidades', ['mensalidade', 'pagamento_mensalidade']],
    ['Vendas de produtos', ['venda_produto']],
  ];
  for (const [nome, origens] of grupos) {
    const marcas = origens.map(() => '?').join(', ');
    const redes = await runQuery(
      `SELECT DISTINCT cf.tenant_id
       FROM conta_financeira cf
       WHERE cf.tenant_id IS NOT NULL AND cf.tipo = 'receita' AND cf.origem IN (${marcas})
         AND NOT EXISTS (
           SELECT 1 FROM plano_contas pc
           WHERE pc.id = cf.plano_contas_id AND pc.tenant_id = cf.tenant_id AND pc.tipo = 'receita'
         )`,
      origens
    );
    for (const { tenant_id: tenantId } of redes) {
      let categoria = await runGet(
        "SELECT id FROM plano_contas WHERE tenant_id = ? AND tipo = 'receita' AND nome = ? ORDER BY id LIMIT 1",
        [tenantId, nome]
      );
      if (!categoria) {
        const r = await runExecute(
          "INSERT INTO plano_contas (nome, tipo, descricao, tenant_id) VALUES (?, 'receita', ?, ?)",
          [nome, `Categoria criada pelo sistema para as receitas de ${nome.toLowerCase()}`, tenantId]
        );
        categoria = { id: r.lastID };
      }
      await runExecute(
        `UPDATE conta_financeira
         SET plano_contas_id = ?
         WHERE tenant_id = ? AND tipo = 'receita' AND origem IN (${marcas})
           AND NOT EXISTS (
             SELECT 1 FROM plano_contas pc
             WHERE pc.id = conta_financeira.plano_contas_id AND pc.tenant_id = conta_financeira.tenant_id AND pc.tipo = 'receita'
           )`,
        [categoria.id, tenantId, ...origens]
      );
    }
  }
}

// L04 sublote D: ressalva, conferencia por meio e autor do fechamento.
async function ensureFechamentoRessalva() {
  await addColumnIfMissing('fechamento_mensal', 'ressalva_json TEXT');
  await addColumnIfMissing('fechamento_mensal', 'conferencia_json TEXT');
  await addColumnIfMissing('fechamento_mensal', 'fechado_por TEXT');
  await addColumnIfMissing('fechamento_mensal', 'fechado_por_nome TEXT');
}

async function ensureFechamentoMensalUnitUnique(defaultScope = {}) {
  // Correcao de bases SQLite antigas; o PostgreSQL ja nasce com a chave certa.
  if (ehPostgres()) return;
  if (!(await tableExists('fechamento_mensal'))) return;

  const row = await runGet(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'fechamento_mensal'"
  );
  const sql = String(row?.sql || '').replace(/\s+/g, ' ').toLowerCase();
  const alreadyScopedUnique = sql.includes('unique(tenant_id, unit_id, ano, mes)')
    || sql.includes('unique (tenant_id, unit_id, ano, mes)');
  const hasLegacyUnique = sql.includes('unique(ano, mes)') || sql.includes('unique (ano, mes)');

  if (alreadyScopedUnique || !hasLegacyUnique) return;

  await runExecute('ALTER TABLE fechamento_mensal RENAME TO fechamento_mensal_legacy_unique');
  await runExecute(`
    CREATE TABLE fechamento_mensal (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ano INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'aberto',
      inconsistencias_json TEXT,
      fechado_em TEXT,
      reaberto_em TEXT,
      tenant_id INTEGER,
      unit_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(tenant_id, unit_id, ano, mes)
    )
  `);
  await runExecute(`
    INSERT INTO fechamento_mensal
      (id, ano, mes, status, inconsistencias_json, fechado_em, reaberto_em, tenant_id, unit_id, created_at, updated_at)
    SELECT
      id,
      ano,
      mes,
      status,
      inconsistencias_json,
      fechado_em,
      reaberto_em,
      COALESCE(tenant_id, ?),
      COALESCE(unit_id, ?),
      created_at,
      updated_at
    FROM fechamento_mensal_legacy_unique
  `, [defaultScope.tenantId || null, defaultScope.unitId || null]);
  await runExecute('DROP TABLE fechamento_mensal_legacy_unique');
}

async function ensureReversaoControlada() {
  if (!(await tableExists('reversao_controlada'))) {
    await runExecute(`
      CREATE TABLE reversao_controlada (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        modulo TEXT NOT NULL,
        registro_origem_id TEXT NOT NULL,
        lancamento_inverso_id TEXT,
        motivo TEXT NOT NULL,
        actor_id TEXT,
        actor_name TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      )
    `);
  }

  await addColumnIfMissing('reversao_controlada', 'tipo TEXT');
  await addColumnIfMissing('reversao_controlada', 'metadata_json TEXT');
}

async function ensurePlanoAssociadoColumns() {
  await addColumnIfMissing('plano_associado', "status TEXT NOT NULL DEFAULT 'ativo'");
  await addColumnIfMissing('plano_associado', 'created_at TEXT');
  await addColumnIfMissing('plano_associado', 'updated_at TEXT');
  await addColumnIfMissing('plano_associado', 'encerrado_em TEXT');
}

async function ensurePlanoAssociadoTable() {
  if (await tableExists('plano_associado')) return;

  await runExecute(`
    CREATE TABLE plano_associado (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aluno_id INTEGER NOT NULL,
      responsavel_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'ativo',
      tenant_id INTEGER,
      unit_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      encerrado_em TEXT
    )
  `);
}

async function ensurePlanoContasTable() {
  if (await tableExists('plano_contas')) return;

  await runExecute(`
    CREATE TABLE plano_contas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      tipo TEXT NOT NULL,
      descricao TEXT,
      quantidade_sugerida INTEGER,
      dia_sugerido INTEGER,
      tenant_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);
}

async function ensureAccessDeviceTables() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS access_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      nome TEXT NOT NULL,
      provider TEXT NOT NULL,
      tipo TEXT NOT NULL,
      external_device_id TEXT,
      serial TEXT,
      status TEXT NOT NULL DEFAULT 'ativo',
      last_seen_at TEXT,
      metadata_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenant(id),
      FOREIGN KEY (unit_id) REFERENCES unit(id)
    )
  `);

  await addColumnIfTableExists('access_devices', 'tenant_id INTEGER');
  await addColumnIfTableExists('access_devices', 'unit_id INTEGER');
  await addColumnIfTableExists('access_devices', 'nome TEXT');
  await addColumnIfTableExists('access_devices', 'provider TEXT');
  await addColumnIfTableExists('access_devices', 'tipo TEXT');
  await addColumnIfTableExists('access_devices', 'external_device_id TEXT');
  await addColumnIfTableExists('access_devices', 'serial TEXT');
  await addColumnIfTableExists('access_devices', "status TEXT NOT NULL DEFAULT 'ativo'");
  await addColumnIfTableExists('access_devices', 'last_seen_at TEXT');
  await addColumnIfTableExists('access_devices', 'metadata_json TEXT');
  await addColumnIfTableExists('access_devices', "created_at TEXT DEFAULT (datetime('now'))");
  await addColumnIfTableExists('access_devices', "updated_at TEXT DEFAULT (datetime('now'))");
  await addColumnIfTableExists('access_devices', 'deleted_at TEXT');

  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_devices_scope_status ON access_devices (tenant_id, unit_id, status)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_devices_scope_provider ON access_devices (tenant_id, unit_id, provider)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_devices_scope_external_device ON access_devices (tenant_id, unit_id, provider, external_device_id)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_devices_scope_serial ON access_devices (tenant_id, unit_id, serial)');
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_access_devices_scope_provider_external_active
    ON access_devices (tenant_id, unit_id, provider, external_device_id)
    WHERE external_device_id IS NOT NULL AND deleted_at IS NULL
  `);
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_access_devices_scope_serial_active
    ON access_devices (tenant_id, unit_id, serial)
    WHERE serial IS NOT NULL AND deleted_at IS NULL
  `);

  await runExecute(`
    CREATE TABLE IF NOT EXISTS access_credentials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      aluno_id INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      identificador_hash TEXT NOT NULL,
      provider TEXT NOT NULL,
      external_credential_id TEXT,
      status TEXT NOT NULL DEFAULT 'ativo',
      enrolled_at TEXT DEFAULT (datetime('now')),
      revoked_at TEXT,
      metadata_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenant(id),
      FOREIGN KEY (unit_id) REFERENCES unit(id),
      FOREIGN KEY (aluno_id) REFERENCES aluno(id)
    )
  `);

  await addColumnIfTableExists('access_credentials', 'tenant_id INTEGER');
  await addColumnIfTableExists('access_credentials', 'unit_id INTEGER');
  await addColumnIfTableExists('access_credentials', 'aluno_id INTEGER');
  await addColumnIfTableExists('access_credentials', 'tipo TEXT');
  await addColumnIfTableExists('access_credentials', 'identificador_hash TEXT');
  await addColumnIfTableExists('access_credentials', 'provider TEXT');
  await addColumnIfTableExists('access_credentials', 'external_credential_id TEXT');
  await addColumnIfTableExists('access_credentials', "status TEXT NOT NULL DEFAULT 'ativo'");
  await addColumnIfTableExists('access_credentials', "enrolled_at TEXT DEFAULT (datetime('now'))");
  await addColumnIfTableExists('access_credentials', 'revoked_at TEXT');
  await addColumnIfTableExists('access_credentials', 'metadata_json TEXT');
  await addColumnIfTableExists('access_credentials', "created_at TEXT DEFAULT (datetime('now'))");
  await addColumnIfTableExists('access_credentials', "updated_at TEXT DEFAULT (datetime('now'))");
  await addColumnIfTableExists('access_credentials', 'deleted_at TEXT');

  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_credentials_scope_aluno_status ON access_credentials (tenant_id, unit_id, aluno_id, status)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_credentials_scope_tipo_hash_status ON access_credentials (tenant_id, unit_id, tipo, identificador_hash, status)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_credentials_scope_provider_external ON access_credentials (tenant_id, unit_id, provider, external_credential_id)');
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_access_credentials_scope_tipo_hash_active
    ON access_credentials (tenant_id, unit_id, tipo, identificador_hash)
    WHERE deleted_at IS NULL AND revoked_at IS NULL
  `);

  await runExecute(`
    CREATE TABLE IF NOT EXISTS access_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      device_id INTEGER,
      credential_id INTEGER,
      provider TEXT NOT NULL,
      credential_type TEXT NOT NULL,
      external_identifier_masked TEXT,
      correlation_id TEXT NOT NULL,
      raw_payload_ref TEXT,
      received_at TEXT DEFAULT (datetime('now')),
      decision_status TEXT NOT NULL DEFAULT 'recebido',
      decision_reason TEXT,
      acesso_id INTEGER,
      metadata_json TEXT,
      FOREIGN KEY (tenant_id) REFERENCES tenant(id),
      FOREIGN KEY (unit_id) REFERENCES unit(id),
      FOREIGN KEY (device_id) REFERENCES access_devices(id),
      FOREIGN KEY (credential_id) REFERENCES access_credentials(id),
      FOREIGN KEY (acesso_id) REFERENCES acesso(id)
    )
  `);

  await addColumnIfTableExists('access_events', 'tenant_id INTEGER');
  await addColumnIfTableExists('access_events', 'unit_id INTEGER');
  await addColumnIfTableExists('access_events', 'device_id INTEGER');
  await addColumnIfTableExists('access_events', 'credential_id INTEGER');
  await addColumnIfTableExists('access_events', 'provider TEXT');
  await addColumnIfTableExists('access_events', 'credential_type TEXT');
  await addColumnIfTableExists('access_events', 'external_identifier_masked TEXT');
  await addColumnIfTableExists('access_events', 'correlation_id TEXT');
  await addColumnIfTableExists('access_events', 'raw_payload_ref TEXT');
  await addColumnIfTableExists('access_events', "received_at TEXT DEFAULT (datetime('now'))");
  await addColumnIfTableExists('access_events', "decision_status TEXT NOT NULL DEFAULT 'recebido'");
  await addColumnIfTableExists('access_events', 'decision_reason TEXT');
  await addColumnIfTableExists('access_events', 'acesso_id INTEGER');
  await addColumnIfTableExists('access_events', 'metadata_json TEXT');

  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_events_scope_received ON access_events (tenant_id, unit_id, received_at)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_events_device ON access_events (device_id)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_events_credential ON access_events (credential_id)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_events_acesso ON access_events (acesso_id)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_access_events_scope_provider_correlation ON access_events (tenant_id, unit_id, provider, correlation_id)');
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_access_events_scope_provider_correlation
    ON access_events (tenant_id, unit_id, provider, correlation_id)
  `);
}

async function ensurePlanoPolicyColumns() {
  await addColumnIfTableExists('plano', "tipo_cobranca TEXT DEFAULT 'AVULSO_MENSAL'");
  await addColumnIfTableExists('plano', 'exige_pagamento_ato INTEGER DEFAULT 1');
  await addColumnIfTableExists('plano', 'gera_divida_automatica INTEGER DEFAULT 0');
  await addColumnIfTableExists('plano', 'gera_cobertura_apos_pagamento INTEGER DEFAULT 1');
  await addColumnIfTableExists('plano', 'permite_renovacao_avulsa INTEGER DEFAULT 1');
  await addColumnIfTableExists('plano', 'desconto_percentual REAL DEFAULT 0');
}

async function ensureReversaoSoftDeleteColumns() {
  await addColumnIfMissing('mensalidade', 'deleted_at TEXT');
  await addColumnIfMissing('mensalidade', 'reversao_controlada_id INTEGER');

  await addColumnIfMissing('venda_produto', 'deleted_at TEXT');
  await addColumnIfMissing('venda_produto', 'reversao_controlada_id INTEGER');

  await addColumnIfMissing('conta_financeira', 'deleted_at TEXT');
  await addColumnIfMissing('conta_financeira', 'reversao_controlada_id INTEGER');
}

async function ensureUsuarioInterno(defaultScope) {
  if (!(await tableExists('usuario_interno'))) {
    await runExecute(`
      CREATE TABLE usuario_interno (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        email TEXT UNIQUE,
        login TEXT UNIQUE,
        papel TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ativo',
        senha_hash TEXT,
        ultimo_acesso_em TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        created_by TEXT,
        updated_by TEXT
      )
    `);
  }

  const count = await runGet('SELECT COUNT(*) AS total FROM usuario_interno');
  const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD || 'admin123';
  if (Number(count?.total || 0) === 0 && process.env.NODE_ENV === 'production' && !process.env.BOOTSTRAP_ADMIN_PASSWORD) {
    throw new Error('Defina BOOTSTRAP_ADMIN_PASSWORD antes de criar a conta master em producao.');
  }
  // A conta master nasce exposta na internet: a senha segue a regra de todo mundo.
  if (Number(count?.total || 0) === 0 && process.env.NODE_ENV === 'production') {
    if (/^troque/i.test(bootstrapPassword)) throw new Error('Troque o BOOTSTRAP_ADMIN_PASSWORD de exemplo por uma senha sua.');
    require('../utils/senha').validarSenhaNova(bootstrapPassword, { login: 'admin' });
  }
  const bootstrapPasswordHash = await hashPassword(bootstrapPassword);

  if (Number(count?.total || 0) === 0) {
    const created = await runExecute(
      `INSERT INTO usuario_interno
        (nome, email, login, papel, status, senha_hash, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
      [
        'Administrador Bootstrap',
        'admin.local@sistema',
        'admin',
        USER_ROLES.PLATFORM_ADMIN,
        USER_STATUS.ATIVO,
        bootstrapPasswordHash,
        'bootstrap',
        'bootstrap',
      ]
    );
    await linkUserToScope(created.lastID, USER_ROLES.PLATFORM_ADMIN, defaultScope.tenantId, defaultScope.unitId, 'bootstrap');

    if (!process.env.BOOTSTRAP_ADMIN_PASSWORD) {
      console.warn('[BOOTSTRAP] Platform admin inicial criado com senha local explicita: admin123. Defina BOOTSTRAP_ADMIN_PASSWORD para controlar isso.');
    }
    return;
  }

  const bootstrapAdmin = await runGet(
    `SELECT id FROM usuario_interno
     WHERE login = 'admin'
       AND papel IN (?, ?)
       AND created_by = 'bootstrap'
       AND senha_hash IS NULL
      LIMIT 1`,
    [USER_ROLES.ADMIN, USER_ROLES.PLATFORM_ADMIN]
  );

  if (bootstrapAdmin) {
    await runExecute(
      `UPDATE usuario_interno
       SET senha_hash = ?, updated_by = 'bootstrap_auth_setup', updated_at = datetime('now')
       WHERE id = ?`,
      [bootstrapPasswordHash, bootstrapAdmin.id]
    );

    if (!process.env.BOOTSTRAP_ADMIN_PASSWORD) {
      console.warn('[BOOTSTRAP] Senha local explicita aplicada apenas ao bootstrap existente: admin123. Defina BOOTSTRAP_ADMIN_PASSWORD para controlar isso.');
    }
  }

  const existingPlatformAdmin = await runGet(
    'SELECT id FROM usuario_interno WHERE papel = ? LIMIT 1',
    [USER_ROLES.PLATFORM_ADMIN]
  );
  const legacyBootstrapAdmin = await runGet(
    `SELECT id FROM usuario_interno
     WHERE login = 'admin'
       AND papel = ?
       AND created_by = 'bootstrap'
     LIMIT 1`,
    [USER_ROLES.ADMIN]
  );

  if (!existingPlatformAdmin && legacyBootstrapAdmin) {
    await runExecute(
      `UPDATE usuario_interno
       SET papel = ?, updated_by = 'bootstrap_platform_upgrade', updated_at = datetime('now')
       WHERE id = ?`,
      [USER_ROLES.PLATFORM_ADMIN, legacyBootstrapAdmin.id]
    );
    console.warn('[BOOTSTRAP] Admin bootstrap legado promovido para platform_admin para separar plataforma e academia.');
  }
}

async function ensureAuthSession() {
  if (await tableExists('auth_session')) {
    await addColumnIfMissing('auth_session', 'expires_at TEXT');
    await addColumnIfMissing('auth_session', 'revoked_at TEXT');
    await addColumnIfMissing('auth_session', 'last_used_at TEXT');
    await addColumnIfMissing('auth_session', 'ip TEXT');
    await addColumnIfMissing('auth_session', 'user_agent TEXT');
    return;
  }

  await runExecute(`
    CREATE TABLE auth_session (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ativo',
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT,
      revoked_at TEXT,
      last_used_at TEXT,
      ip TEXT,
      user_agent TEXT,
      FOREIGN KEY (usuario_id) REFERENCES usuario_interno(id)
    )
  `);
}

async function ensureAuthRefreshToken() {
  if (await tableExists('auth_refresh_token')) {
    await addColumnIfMissing('auth_refresh_token', 'session_id INTEGER');
    await addColumnIfMissing('auth_refresh_token', 'usuario_id INTEGER');
    await addColumnIfMissing('auth_refresh_token', 'family_id TEXT');
    await addColumnIfMissing('auth_refresh_token', 'token_hash TEXT');
    await addColumnIfMissing('auth_refresh_token', "status TEXT NOT NULL DEFAULT 'ativo'");
    await addColumnIfMissing('auth_refresh_token', "created_at TEXT DEFAULT (datetime('now'))");
    await addColumnIfMissing('auth_refresh_token', 'expires_at TEXT');
    await addColumnIfMissing('auth_refresh_token', 'used_at TEXT');
    await addColumnIfMissing('auth_refresh_token', 'rotated_at TEXT');
    await addColumnIfMissing('auth_refresh_token', 'revoked_at TEXT');
    await addColumnIfMissing('auth_refresh_token', 'replaced_by_id INTEGER');
    await addColumnIfMissing('auth_refresh_token', 'ip TEXT');
    await addColumnIfMissing('auth_refresh_token', 'user_agent TEXT');
    return;
  }

  await runExecute(`
    CREATE TABLE auth_refresh_token (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      usuario_id INTEGER NOT NULL,
      family_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ativo',
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT,
      used_at TEXT,
      rotated_at TEXT,
      revoked_at TEXT,
      replaced_by_id INTEGER,
      ip TEXT,
      user_agent TEXT,
      FOREIGN KEY (session_id) REFERENCES auth_session(id),
      FOREIGN KEY (usuario_id) REFERENCES usuario_interno(id),
      FOREIGN KEY (replaced_by_id) REFERENCES auth_refresh_token(id)
    )
  `);
}

// Tabelas de negocio que bases antigas ja possuem, mas que o bootstrap nunca
// criava. Sem elas, uma base SQLite nova sobe sem alunos, planos, mensalidades,
// pagamentos, acessos, produtos, vendas e contas financeiras.
// DDL derivado do backup historico + escopo tenant/unit. CREATE TABLE IF NOT
// EXISTS nao altera bases existentes; colunas de politica, soft delete e escopo
// continuam sendo garantidas pelos ensure* abaixo.
async function ensureCoreBusinessTables() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS plano (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      valor_base REAL NOT NULL,
      descricao TEXT,
      compartilhado INTEGER DEFAULT 0,
      valor REAL,
      duracao_em_dias INTEGER,
      quantidade_max_pessoas INTEGER,
      tenant_id INTEGER,
      FOREIGN KEY (tenant_id) REFERENCES tenant(id)
    )
  `);
  await addColumnIfTableExists('plano', 'quantidade_max_pessoas INTEGER');

  // Matricula unica por unidade: compatibilidade com routes/alunos.js, que
  // calcula MAX(matricula) por tenant/unit. Cadastro unico por Rede e GS-02.
  await runExecute(`
    CREATE TABLE IF NOT EXISTS aluno (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      matricula INTEGER NOT NULL,
      nome TEXT NOT NULL,
      status TEXT DEFAULT 'ativo',
      dia_vencimento INTEGER,
      plano_id INTEGER,
      telefone TEXT,
      data_nascimento DATE NOT NULL,
      tenant_id INTEGER,
      unit_id INTEGER,
      FOREIGN KEY (plano_id) REFERENCES plano(id),
      FOREIGN KEY (tenant_id) REFERENCES tenant(id),
      FOREIGN KEY (unit_id) REFERENCES unit(id),
      UNIQUE(tenant_id, unit_id, matricula)
    )
  `);

  await runExecute(`
    CREATE TABLE IF NOT EXISTS mensalidade (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aluno_id INTEGER,
      plano_id INTEGER,
      vencimento DATE,
      valor_cobrado REAL,
      desconto_aplicado REAL DEFAULT 0,
      status TEXT,
      data_inicio DATE,
      data_fim DATE,
      observacoes TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      tenant_id INTEGER,
      unit_id INTEGER,
      FOREIGN KEY (aluno_id) REFERENCES aluno(id),
      FOREIGN KEY (plano_id) REFERENCES plano(id)
    )
  `);

  await runExecute(`
    CREATE TABLE IF NOT EXISTS pagamento (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mensalidade_id INTEGER,
      data_pagamento DATE,
      valor_pago REAL,
      valor_previsto REAL DEFAULT 0,
      tenant_id INTEGER,
      unit_id INTEGER,
      FOREIGN KEY (mensalidade_id) REFERENCES mensalidade(id)
    )
  `);

  await runExecute(`
    CREATE TABLE IF NOT EXISTS acesso (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aluno_id INTEGER,
      data_hora DATETIME,
      resultado TEXT CHECK(resultado IN ('permitido', 'negado')),
      motivo_bloqueio TEXT,
      tenant_id INTEGER,
      unit_id INTEGER,
      FOREIGN KEY (aluno_id) REFERENCES aluno(id)
    )
  `);

  await runExecute(`
    CREATE TABLE IF NOT EXISTS produto (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      descricao TEXT,
      preco REAL NOT NULL,
      estoque INTEGER NOT NULL,
      imagem TEXT,
      criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      tenant_id INTEGER,
      unit_id INTEGER
    )
  `);

  await runExecute(`
    CREATE TABLE IF NOT EXISTS venda_produto (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      produto_id INTEGER,
      produto_nome TEXT,
      quantidade INTEGER,
      preco_unitario REAL,
      valor_total REAL DEFAULT 0,
      data_venda TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      tenant_id INTEGER,
      unit_id INTEGER,
      FOREIGN KEY (produto_id) REFERENCES produto(id)
    )
  `);

  await runExecute(`
    CREATE TABLE IF NOT EXISTS conta_financeira (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      descricao TEXT NOT NULL,
      tipo TEXT CHECK(tipo IN ('receita', 'despesa')) NOT NULL,
      valor REAL NOT NULL,
      data_lancamento TEXT NOT NULL,
      status TEXT CHECK(status IN ('pendente', 'pago')) NOT NULL DEFAULT 'pendente',
      plano_contas_id INTEGER,
      observacao TEXT,
      pago INTEGER DEFAULT 0,
      data_vencimento TEXT,
      origem TEXT,
      origem_id INTEGER,
      tenant_id INTEGER,
      unit_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (plano_contas_id) REFERENCES plano_contas(id)
    )
  `);
}

// GS-07 P1: pagamentos multiplos por mensalidade, idempotencia e estorno por
// pagamento. Somente colunas e indices aditivos; nenhum dado existente muda.
async function ensurePagamentoParcialColumns() {
  await addColumnIfTableExists('pagamento', 'chave_idempotencia TEXT');
  await addColumnIfTableExists('pagamento', 'idempotencia_hash TEXT');
  await addColumnIfTableExists('pagamento', 'resposta_json TEXT');
  await addColumnIfTableExists('pagamento', 'lancamento_id INTEGER');
  await addColumnIfTableExists('pagamento', 'estornado_em TEXT');
  await addColumnIfTableExists('pagamento', 'estornado_por INTEGER');
  await addColumnIfTableExists('pagamento', 'reversao_controlada_id INTEGER');
  await addColumnIfTableExists('pagamento', 'created_at TEXT');
  await addColumnIfTableExists('pagamento', 'created_by INTEGER');
  if (await tableExists('pagamento')) {
    await runExecute(`
      CREATE UNIQUE INDEX IF NOT EXISTS uidx_pagamento_scope_idempotencia
      ON pagamento (tenant_id, unit_id, chave_idempotencia)
      WHERE chave_idempotencia IS NOT NULL
    `);
    await runExecute('CREATE INDEX IF NOT EXISTS idx_pagamento_mensalidade ON pagamento (mensalidade_id)');
  }
}

// L04: estorno de venda (DN-3): solicitacao, autorizacao e execucao. Cada linha guarda a venda
// original, o estado, os autores e os horarios de solicitacao, aprovacao e
// execucao. A aprovacao e consumida uma vez (status aprovada -> executada) e o
// indice unico impede duas execucoes para a mesma venda.
// L04 (16/11/2026): valores por meio de cada venda. 'recebimento' na venda
// quitada e 'devolucao' no estorno executado. A receita continua sendo um
// unico lancamento por venda; esta tabela detalha o meio movimentado para a
// conferencia. Vendas anteriores ficam sem linhas (meio nao registrado).
// L04 sublote A (20/11/2026): meio do pagamento da mensalidade e estorno de
// pagamento com solicitacao, autorizacao e execucao, como o estorno de venda.
// Pagamentos anteriores ficam com forma_pagamento nulo (meio nao registrado).
// L04 sublote C (decisoes de 20/11 e 26/11/2026): data, responsavel e meio da
// baixa de conta e o fluxo de estorno de baixa. Contas manuais ja pagas recebem
// a data da conta como data da baixa, marcada como estimada (idempotente).
async function ensureEstornoBaixaConta() {
  await addColumnIfMissing('conta_financeira', 'data_baixa TEXT');
  await addColumnIfMissing('conta_financeira', 'data_baixa_estimada INTEGER');
  await addColumnIfMissing('conta_financeira', 'baixa_meio TEXT');
  await addColumnIfMissing('conta_financeira', 'baixa_por TEXT');
  await addColumnIfMissing('conta_financeira', 'baixa_por_nome TEXT');
  await addColumnIfMissing('conta_financeira', 'baixa_em TEXT');
  await runExecute(`
    UPDATE conta_financeira
    SET data_baixa = substr(data_lancamento, 1, 10), data_baixa_estimada = 1
    WHERE status = 'pago' AND data_baixa IS NULL AND origem = 'conta_financeira' AND data_lancamento IS NOT NULL
  `);
  await runExecute(`
    CREATE TABLE IF NOT EXISTS conta_baixa_estorno (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      conta_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('solicitada', 'aprovada', 'executada', 'encerrada')),
      motivo TEXT NOT NULL,
      valor REAL NOT NULL,
      tipo_conta TEXT,
      data_baixa TEXT,
      data_baixa_estimada INTEGER,
      baixa_meio TEXT,
      solicitado_por TEXT NOT NULL,
      solicitado_por_nome TEXT,
      solicitado_por_papel TEXT,
      solicitado_em TEXT NOT NULL,
      aprovado_por TEXT,
      aprovado_por_nome TEXT,
      aprovado_por_papel TEXT,
      aprovado_em TEXT,
      autorizacao_canal TEXT,
      autorizacao_referencia TEXT,
      autorizacao_registrada_por TEXT,
      autorizacao_registrada_por_nome TEXT,
      autorizacao_registrada_por_papel TEXT,
      autorizacao_registrada_em TEXT,
      executado_por TEXT,
      executado_por_nome TEXT,
      executado_por_papel TEXT,
      executado_em TEXT,
      data_operacao TEXT,
      contas_distintas_exigidas INTEGER,
      encerrado_em TEXT,
      encerrado_motivo TEXT,
      FOREIGN KEY (conta_id) REFERENCES conta_financeira(id)
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_conta_baixa_estorno_scope_status ON conta_baixa_estorno (tenant_id, unit_id, status)');
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_conta_baixa_estorno_ativo
    ON conta_baixa_estorno (conta_id) WHERE status IN ('solicitada', 'aprovada')
  `);
  await addColumnIfMissing('unit', 'estorno_baixa_contas_distintas INTEGER NOT NULL DEFAULT 0');
}

// L04 sublote B (decisoes de 20/11 e 26/11/2026): e-mail opcional do aluno e
// registro das tentativas de contato sobre pendencias.
async function ensureAlunoContato() {
  await addColumnIfMissing('aluno', 'email TEXT');
  await runExecute(`
    CREATE TABLE IF NOT EXISTS aluno_contato (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      aluno_id INTEGER NOT NULL,
      mensalidade_id INTEGER,
      canal TEXT NOT NULL CHECK (canal IN ('whatsapp', 'email', 'telefone', 'presencial')),
      observacao TEXT,
      registrado_por TEXT NOT NULL,
      registrado_por_nome TEXT,
      registrado_por_papel TEXT,
      registrado_em TEXT NOT NULL,
      FOREIGN KEY (aluno_id) REFERENCES aluno(id)
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_aluno_contato_aluno ON aluno_contato (tenant_id, unit_id, aluno_id, id)');
}

async function ensurePagamentoEstorno() {
  await addColumnIfMissing('pagamento', 'forma_pagamento TEXT');
  await runExecute(`
    CREATE TABLE IF NOT EXISTS pagamento_estorno (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      pagamento_id INTEGER NOT NULL,
      mensalidade_id INTEGER NOT NULL,
      aluno_id INTEGER,
      status TEXT NOT NULL CHECK (status IN ('solicitada', 'aprovada', 'executada', 'encerrada')),
      motivo TEXT NOT NULL,
      valor_estornado REAL NOT NULL,
      meio_original TEXT,
      solicitado_por TEXT NOT NULL,
      solicitado_por_nome TEXT,
      solicitado_por_papel TEXT,
      solicitado_em TEXT NOT NULL,
      aprovado_por TEXT,
      aprovado_por_nome TEXT,
      aprovado_por_papel TEXT,
      aprovado_em TEXT,
      autorizacao_canal TEXT,
      autorizacao_referencia TEXT,
      autorizacao_registrada_por TEXT,
      autorizacao_registrada_por_nome TEXT,
      autorizacao_registrada_por_papel TEXT,
      autorizacao_registrada_em TEXT,
      executado_por TEXT,
      executado_por_nome TEXT,
      executado_por_papel TEXT,
      executado_em TEXT,
      data_operacao TEXT,
      contas_distintas_exigidas INTEGER,
      status_mensalidade_depois TEXT,
      reversao_controlada_id INTEGER,
      lancamento_inverso_id INTEGER,
      devolucao_meio_alternativo INTEGER,
      devolucao_motivo TEXT,
      devolucao_comprovante TEXT,
      devolucao_confirmada_em TEXT,
      encerrado_em TEXT,
      encerrado_motivo TEXT,
      FOREIGN KEY (pagamento_id) REFERENCES pagamento(id)
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_pagamento_estorno_scope_status ON pagamento_estorno (tenant_id, unit_id, status)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_pagamento_estorno_aluno ON pagamento_estorno (aluno_id)');
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_pagamento_estorno_ativo
    ON pagamento_estorno (pagamento_id) WHERE status IN ('solicitada', 'aprovada')
  `);
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_pagamento_estorno_executado
    ON pagamento_estorno (pagamento_id) WHERE status = 'executada'
  `);
  await runExecute(`
    CREATE TABLE IF NOT EXISTS pagamento_devolucao (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      pagamento_id INTEGER NOT NULL,
      pagamento_estorno_id INTEGER NOT NULL,
      meio TEXT NOT NULL CHECK (meio IN ('dinheiro', 'pix', 'cartao_credito', 'cartao_debito', 'transferencia')),
      valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
      comprovante_referencia TEXT,
      registrado_por TEXT,
      registrado_por_nome TEXT,
      registrado_em TEXT NOT NULL,
      FOREIGN KEY (pagamento_id) REFERENCES pagamento(id),
      FOREIGN KEY (pagamento_estorno_id) REFERENCES pagamento_estorno(id)
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_pagamento_devolucao_scope ON pagamento_devolucao (tenant_id, unit_id, meio)');
  // Opcao da unidade: tres contas distintas tambem no estorno de pagamento.
  await addColumnIfMissing('unit', 'estorno_pagamento_contas_distintas INTEGER NOT NULL DEFAULT 0');
}

async function ensureVendaPagamento() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS venda_pagamento (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      venda_id INTEGER NOT NULL,
      venda_estorno_id INTEGER,
      tipo TEXT NOT NULL CHECK (tipo IN ('recebimento', 'devolucao')),
      meio TEXT NOT NULL CHECK (meio IN ('dinheiro', 'pix', 'cartao_credito', 'cartao_debito')),
      valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
      comprovante_referencia TEXT,
      registrado_por TEXT,
      registrado_por_nome TEXT,
      registrado_em TEXT NOT NULL,
      FOREIGN KEY (venda_id) REFERENCES venda_produto(id),
      FOREIGN KEY (venda_estorno_id) REFERENCES venda_estorno(id)
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_venda_pagamento_venda ON venda_pagamento (venda_id, tipo)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_venda_pagamento_scope ON venda_pagamento (tenant_id, unit_id, tipo, meio)');
  // Devolucao registrada na execucao do estorno.
  await addColumnIfMissing('venda_estorno', 'devolucao_meio_alternativo INTEGER');
  await addColumnIfMissing('venda_estorno', 'devolucao_motivo TEXT');
  await addColumnIfMissing('venda_estorno', 'devolucao_comprovante TEXT');
  await addColumnIfMissing('venda_estorno', 'devolucao_confirmada_em TEXT');
}

async function ensureVendaEstorno() {
  await runExecute(`
    CREATE TABLE IF NOT EXISTS venda_estorno (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL,
      unit_id INTEGER NOT NULL,
      venda_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('solicitada', 'aprovada', 'executada', 'encerrada')),
      motivo TEXT NOT NULL,
      valor_estornado REAL NOT NULL,
      quantidade_vendida INTEGER NOT NULL,
      solicitado_por TEXT NOT NULL,
      solicitado_por_nome TEXT,
      solicitado_por_papel TEXT,
      solicitado_em TEXT NOT NULL,
      aprovado_por TEXT,
      aprovado_por_nome TEXT,
      aprovado_por_papel TEXT,
      aprovado_em TEXT,
      executado_por TEXT,
      executado_por_nome TEXT,
      executado_por_papel TEXT,
      executado_em TEXT,
      data_operacao TEXT,
      quantidade_reposta INTEGER,
      reversao_controlada_id INTEGER,
      lancamento_inverso_id INTEGER,
      encerrado_em TEXT,
      encerrado_motivo TEXT,
      FOREIGN KEY (venda_id) REFERENCES venda_produto(id)
    )
  `);
  await runExecute('CREATE INDEX IF NOT EXISTS idx_venda_estorno_scope_status ON venda_estorno (tenant_id, unit_id, status)');
  await runExecute('CREATE INDEX IF NOT EXISTS idx_venda_estorno_venda ON venda_estorno (venda_id)');
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_venda_estorno_executado
    ON venda_estorno (venda_id) WHERE status = 'executada'
  `);

  // Origem da autorizacao: 'sistema' (aprovacao direta) ou autorizacao externa
  // ('whatsapp' / 'email') declarada por um operador, que fica registrado a parte.
  await addColumnIfMissing('venda_estorno', 'autorizacao_canal TEXT');
  await addColumnIfMissing('venda_estorno', 'autorizacao_referencia TEXT');
  await addColumnIfMissing('venda_estorno', 'autorizacao_registrada_por TEXT');
  await addColumnIfMissing('venda_estorno', 'autorizacao_registrada_por_nome TEXT');
  await addColumnIfMissing('venda_estorno', 'autorizacao_registrada_por_papel TEXT');
  await addColumnIfMissing('venda_estorno', 'autorizacao_registrada_em TEXT');
  await addColumnIfMissing('venda_estorno', 'contas_distintas_exigidas INTEGER');

  // Um unico pedido ativo por venda. Bases com pedidos abertos repetidos
  // mantem o mais antigo e encerram os demais antes de criar o indice.
  await runExecute(`
    UPDATE venda_estorno
    SET status = 'encerrada', encerrado_em = CURRENT_TIMESTAMP,
        encerrado_motivo = 'Pedido duplicado encerrado na migracao (um pedido ativo por venda)'
    WHERE status IN ('solicitada', 'aprovada')
      AND EXISTS (
        SELECT 1 FROM venda_estorno outro
        WHERE outro.venda_id = venda_estorno.venda_id
          AND outro.status IN ('solicitada', 'aprovada')
          AND outro.id < venda_estorno.id
      )
  `);
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_venda_estorno_ativo
    ON venda_estorno (venda_id) WHERE status IN ('solicitada', 'aprovada')
  `);

  // Opcao da unidade: exigir tres contas distintas (solicitante, autorizador e
  // executor). Padrao 0: o fluxo padrao da DN-3.
  await addColumnIfMissing('unit', 'estorno_venda_contas_distintas INTEGER NOT NULL DEFAULT 0');
}

async function ensureSchema() {
  await ensureAuditLog();
  const defaultScope = await ensureTenantUnitBase();
  await ensureCoreBusinessTables();
  await addColumnIfMissing('mensalidade', 'politica_emissao TEXT');
  await ensureFechamentoMensal();
  await ensureFechamentoMensalUnitUnique(defaultScope);
  await ensureReversaoControlada();
  await ensureLegacyAdministrativeTables();
  await ensurePlanoAssociadoTable();
  await ensurePlanoContasTable();
  await ensureAccessDeviceTables();
  await ensurePlanoPolicyColumns();
  await ensurePlanoAssociadoColumns();
  await ensureReversaoSoftDeleteColumns();
  await ensureScopeColumns();
  await ensurePagamentoParcialColumns();
  await addColumnIfMissing('venda_produto', 'chave_idempotencia TEXT');
  await addColumnIfMissing('venda_produto', 'idempotencia_payload TEXT');
  await runExecute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uidx_venda_scope_idempotencia
    ON venda_produto (tenant_id, unit_id, chave_idempotencia)
    WHERE chave_idempotencia IS NOT NULL
  `);
  await ensureVendaEstorno();
  await ensureVendaPagamento();
  await ensurePagamentoEstorno();
  await ensureAlunoContato();
  await ensureEstornoBaixaConta();
  await ensureFechamentoRessalva();
  await ensureCaixaTurno();
  await ensureCorrecaoMeio();
  await ensureEstornoBaixaAjuste();
  await corrigirCategoriaReceitasAutomaticas();
  await ensureVendaDataOperacao();
  await ensureEncargosAtraso();
  await ensurePoliticaUnidade();
  await ensurePlanoRegrasContrato();
  await ensureSolicitacaoAluno();
  await ensureUsuarioInterno(defaultScope);
  await ensureLegacyUserScopes(defaultScope);
  await backfillDefaultScope(defaultScope.tenantId, defaultScope.unitId);
  await ensureAuthSession();
  await ensureAuthRefreshToken();
  await ensureContasPagar();
  await ensureRotinas();
  await ensureBloco2();
  await ensureProgramaLocal();
  await ensureConsultas();
}

module.exports = ensureSchema;
