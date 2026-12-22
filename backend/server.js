require('./config/env');
const express = require('express');
const cors = require('cors');
const path = require('path');
const packageJson = require('../package.json');
const AppError = require('./errors/AppError');
const errorHandler = require('./middlewares/errorHandler');
const ensureSchema = require('./database/ensureSchema');
const correlationId = require('./middlewares/correlationId');
const operatorContext = require('./middlewares/operatorContext');
const scopeContext = require('./middlewares/scopeContext');
const securityHeaders = require('./middlewares/securityHeaders');
const { servirUploads } = require('./helpers/uploadImagem');
const { requirePermission } = require('./middlewares/requirePermission');
const { PERMISSIONS } = require('./constants/userRoles');

const app = express();
const port = process.env.PORT || 3001;
const isProduction = process.env.NODE_ENV === 'production';

function splitOrigins(value) {
  return String(value || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function getAllowedOrigins() {
  const configuredOrigins = [
    ...splitOrigins(process.env.CORS_ORIGINS),
    ...splitOrigins(process.env.FRONTEND_URL),
  ];

  if (configuredOrigins.includes('*')) {
    throw new Error('CORS_ORIGINS nao deve usar "*" com credenciais.');
  }

  if (configuredOrigins.length) {
    return [...new Set(configuredOrigins)];
  }

  if (isProduction) {
    throw new Error('CORS_ORIGINS ou FRONTEND_URL e obrigatorio em production.');
  }

  return [
    'http://localhost:3000',
    'http://localhost:5173',
  ];
}

const allowedOrigins = getAllowedOrigins();

if (isProduction || process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

app.use(correlationId);
app.use(securityHeaders);
app.use(cors({
  origin(origin, callback) {
    if (!origin) {
      callback(null, true);
      return;
    }

    if (allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(new AppError('Origem CORS nao autorizada', 403, 'CORS_ORIGIN_NOT_ALLOWED'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Unit-Id', 'X-Correlation-Id', 'Idempotency-Key'],
  exposedHeaders: ['X-Correlation-Id', 'Idempotent-Replayed'],
}));

const { runGet, dialeto } = require('./dbHelper');

async function start() {
  if (dialeto === 'postgres') {
    const faltam = await require('./database/postgres/migrar').pendentes();
    if (faltam.length) throw new Error(`Banco desatualizado (${faltam.join(', ')}). Rode: npm run db:pg:migrar`);
  }
  await ensureSchema();

  app.use(express.json());
  // S1-P0 (FV-05): /uploads so publica imagem permitida (extensao e conteudo);
  // html, svg, scripts e qualquer outro arquivo na pasta respondem 404.
  app.use('/uploads', servirUploads(path.join(__dirname, 'uploads')));
  app.use(operatorContext);
  app.use(scopeContext);

  const seedPlanoContas = require('./seeds/seedPlanoContas');
  await seedPlanoContas();
  const accessDeviceRoutes = require('./routes/accessDevices');
  // Modulo Financeiro: sessao ativa (401) e papel com financeiro:acessar (403)
  // antes de qualquer rota do modulo, inclusive os aliases. Acoes sensiveis
  // (estorno, fechar, reabrir, sincronizar) exigem tambem a permissao propria.
  const acessoFinanceiro = requirePermission(PERMISSIONS.FINANCEIRO_ACESSAR);

  app.use('/alunos/:alunoId/access-credentials', accessDeviceRoutes.alunoCredentialsRouter);
  app.use('/alunos', require('./routes/alunos'));
  app.use('/planos', require('./routes/planos'));
  app.use('/planoAssociado', require('./routes/planoAssociado'));
  app.use('/plano-associado', require('./routes/planoAssociado'));
  app.use('/mensalidades', require('./routes/mensalidades'));
  app.use('/pagamentos', require('./routes/pagamentos'));
  app.use('/pendencias', require('./routes/pendencias'));
  app.use('/caixa', require('./routes/caixa'));
  app.use('/correcoes-meio', require('./routes/correcoesMeio'));
  app.use('/acessos', require('./routes/acessos'));
  app.use('/painel', require('./routes/painel'));
  app.use('/access-devices', accessDeviceRoutes.devicesRouter);
  app.use('/access-credentials', accessDeviceRoutes.credentialsRouter);

  app.use('/produtos', require('./routes/produtos'));
  app.use('/vendasProdutos', require('./routes/vendasProdutos'));
  app.use('/vendas-produtos', require('./routes/vendasProdutos'));

  app.use('/dashboard/financeiro', acessoFinanceiro, require('./routes/dashboardFinanceiro'));
  app.use('/tenant-dashboard', require('./routes/tenantDashboard'));
  app.use('/financeiro/ativos', acessoFinanceiro, require('./routes/ativos'));
  app.use('/financeiro/orcamento', acessoFinanceiro, require('./routes/orcamento'));
  app.use('/auth', require('./routes/auth'));
  app.use('/onboarding', require('./routes/onboarding'));
  app.use('/tenants', require('./routes/tenants'));
  app.use('/units', require('./routes/units'));
  app.use('/politicas', require('./routes/politicas'));
  app.use('/solicitacoes-aluno', require('./routes/solicitacoesAluno'));
  app.use('/planoContas', acessoFinanceiro, require('./routes/planoContas'));
  app.use('/plano-contas', acessoFinanceiro, require('./routes/planoContas'));
  app.use('/contasFinanceiras', acessoFinanceiro, require('./routes/contasFinanceiras'));
  app.use('/contas-financeiras', acessoFinanceiro, require('./routes/contasFinanceiras'));
  app.use('/fechamento-mensal', acessoFinanceiro, require('./routes/fechamentoMensal'));
  app.use('/reversoes', require('./routes/reversoes'));
  app.use('/audit-logs', require('./routes/auditLogs'));
  app.use('/usuarios-internos', require('./routes/usuariosInternos'));
  app.use('/relatorios', require('./routes/relatorios'));
  app.use('/rotinas', require('./routes/rotinas'));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: packageJson.name,
      timestamp: new Date().toISOString(),
      uptime_seconds: Number(process.uptime().toFixed(3)),
      environment: process.env.NODE_ENV || 'development',
    });
  });

  app.get('/test-db', (_req, res, next) => {
    runGet("SELECT datetime('now') AS agora")
      .then((row) => res.json({ db_time: row.agora, banco: dialeto }))
      .catch(next);
  });

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: 'not_found',
      message: 'Rota não encontrada.',
      correlation_id: req.correlationId || req.correlation_id || null,
    });
  });

  app.use(errorHandler);

  app.listen(port, () => {
    console.log(`API rodando em http://localhost:${port}`);
    console.log(`Dashboard: http://localhost:${port}/dashboard/financeiro/kpis`);
    console.log(`Sync:      http://localhost:${port}/dashboard/financeiro/sincronizar`);
    require('./services/RotinaService').agendar();
  });
}

start().catch((error) => {
  console.error('[ERRO AO INICIAR API]', error);
  process.exit(1);
});
