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
const { servirUploads, PASTA_UPLOADS } = require('./helpers/uploadImagem');
const { requirePermission } = require('./middlewares/requirePermission');
const { PERMISSIONS } = require('./constants/userRoles');
const SuporteService = require('./services/SuporteService');
const AppErrorTrocarSenha = () => new AppError('Troque a senha temporaria para continuar', 403, 'TROCAR_SENHA');
const telas = require('./helpers/telas');

const app = express();
app.disable('x-powered-by');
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

  // Telas e API no mesmo endereco: o navegador nao precisa de CORS.
  if (telas.ligadas()) return [];

  if (isProduction) {
    throw new Error('CORS_ORIGINS ou FRONTEND_URL e obrigatorio em production.');
  }

  return [
    'http://localhost:3000',
    'http://localhost:5173',
  ];
}

const allowedOrigins = getAllowedOrigins();

// Quantos proxies de confianca existem na frente. Decide de quem e o endereco nos
// limites de login e na auditoria: errado para menos, todos parecem um so.
const proxies = Number(process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY || (isProduction ? 1 : 0)) || 0;
if (proxies > 0) app.set('trust proxy', proxies);

app.use(correlationId);
app.use(securityHeaders);
// Com telas e API juntas, o proprio site vale como origem.
const mesmoSite = (req, origin) => telas.ligadas() && origin === `${req.protocol}://${req.host}`;

app.use(cors((req, pronto) => pronto(null, {
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin) || mesmoSite(req, origin)) {
      callback(null, true);
      return;
    }

    callback(new AppError('Origem CORS nao autorizada', 403, 'CORS_ORIGIN_NOT_ALLOWED'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Unit-Id', 'X-Correlation-Id', 'Idempotency-Key'],
  exposedHeaders: ['X-Correlation-Id', 'Idempotent-Replayed'],
})));

const { runGet, dialeto, encerrar } = require('./dbHelper');

async function start() {
  if (dialeto === 'postgres') {
    const faltam = await require('./database/postgres/migrar').pendentes();
    if (faltam.length) throw new Error(`Banco desatualizado (${faltam.join(', ')}). Rode: npm run db:pg:migrar`);
  }
  await ensureSchema();

  app.use(express.json({ limit: '200kb' }));
  // S1-P0 (FV-05): /uploads so publica imagem permitida (extensao e conteudo);
  // html, svg, scripts e qualquer outro arquivo na pasta respondem 404.
  app.use('/uploads', servirUploads(PASTA_UPLOADS));
  app.use(operatorContext);
  app.use(scopeContext);
  // Com senha temporaria, so a troca de senha e a propria sessao funcionam.
  app.use((req, _res, next) => next(req.operator?.trocar_senha && !req.path.startsWith('/auth/') ? AppErrorTrocarSenha() : undefined));

  const seedPlanoContas = require('./seeds/seedPlanoContas');
  await seedPlanoContas();
  const accessDeviceRoutes = require('./routes/accessDevices');
  // Modulo Financeiro: sessao ativa (401) e papel com financeiro:acessar (403)
  // antes de qualquer rota do modulo, inclusive os aliases. Acoes sensiveis
  // (estorno, fechar, reabrir, sincronizar) exigem tambem a permissao propria.
  const acessoFinanceiro = requirePermission(PERMISSIONS.FINANCEIRO_ACESSAR);

  // Dinheiro da academia: a conta master informa o motivo antes (22/12/2026).
  const comMotivo = SuporteService.exigirMotivo;
  app.use('/suporte', require('./routes/suporte'));
  app.use('/integracoes', require('./routes/integracoes'));

  app.use('/alunos/:alunoId/access-credentials', accessDeviceRoutes.alunoCredentialsRouter);
  app.use('/alunos', require('./routes/alunos'));
  app.use('/planos', require('./routes/planos'));
  app.use('/planoAssociado', require('./routes/planoAssociado'));
  app.use('/plano-associado', require('./routes/planoAssociado'));
  app.use('/mensalidades', comMotivo, require('./routes/mensalidades'));
  app.use('/pagamentos', comMotivo, require('./routes/pagamentos'));
  app.use('/pendencias', comMotivo, require('./routes/pendencias'));
  app.use('/caixa', comMotivo, require('./routes/caixa'));
  app.use('/correcoes-meio', comMotivo, require('./routes/correcoesMeio'));
  app.use('/acessos', require('./routes/acessos'));
  app.use('/painel', require('./routes/painel'));
  app.use('/access-devices', accessDeviceRoutes.devicesRouter);
  app.use('/access-credentials', accessDeviceRoutes.credentialsRouter);

  app.use('/produtos', require('./routes/produtos'));
  app.use('/vendasProdutos', comMotivo, require('./routes/vendasProdutos'));
  app.use('/vendas-produtos', comMotivo, require('./routes/vendasProdutos'));

  app.use('/dashboard/financeiro', acessoFinanceiro, comMotivo, require('./routes/dashboardFinanceiro'));
  app.use('/tenant-dashboard', comMotivo, require('./routes/tenantDashboard'));
  app.use('/financeiro/ativos', acessoFinanceiro, comMotivo, require('./routes/ativos'));
  app.use('/financeiro/orcamento', acessoFinanceiro, comMotivo, require('./routes/orcamento'));
  app.use('/auth', require('./routes/auth'));
  app.use('/onboarding', require('./routes/onboarding'));
  app.use('/tenants', require('./routes/tenants'));
  app.use('/units', require('./routes/units'));
  app.use('/politicas', require('./routes/politicas'));
  app.use('/solicitacoes-aluno', require('./routes/solicitacoesAluno'));
  app.use('/planoContas', acessoFinanceiro, require('./routes/planoContas'));
  app.use('/plano-contas', acessoFinanceiro, require('./routes/planoContas'));
  app.use('/contasFinanceiras', acessoFinanceiro, comMotivo, require('./routes/contasFinanceiras'));
  app.use('/contas-financeiras', acessoFinanceiro, comMotivo, require('./routes/contasFinanceiras'));
  app.use('/fechamento-mensal', acessoFinanceiro, comMotivo, require('./routes/fechamentoMensal'));
  app.use('/reversoes', comMotivo, require('./routes/reversoes'));
  app.use('/audit-logs', require('./routes/auditLogs'));
  app.use('/usuarios-internos', require('./routes/usuariosInternos'));
  app.use('/relatorios', (req, res, next) => (req.path === '/' ? next() : comMotivo(req, res, next)), require('./routes/relatorios'));
  app.use('/rotinas', require('./routes/rotinas'));

  // No ar: responde sem tocar no banco. /health/completo tambem confere o banco,
  // para o monitor externo.
  const estado = () => ({
    status: 'ok',
    service: packageJson.name,
    versao: packageJson.version,
    demonstracao: process.env.DEMONSTRACAO === 'true',
    timestamp: new Date().toISOString(),
    uptime_seconds: Number(process.uptime().toFixed(3)),
  });
  app.get('/health', (_req, res) => res.json(estado()));
  app.get('/health/completo', async (_req, res) => {
    const inicio = Date.now();
    try {
      await runGet('SELECT 1 AS um');
      res.json({ ...estado(), banco: 'ok', banco_ms: Date.now() - inicio });
    } catch (erro) {
      console.error('[HEALTH]', erro.message);
      res.status(503).json({ ...estado(), status: 'falha', banco: 'falha' });
    }
  });

  if (!isProduction) {
    app.get('/test-db', (_req, res, next) => {
      runGet("SELECT datetime('now') AS agora").then((row) => res.json({ db_time: row.agora, banco: dialeto })).catch(next);
    });
  }

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: 'not_found',
      message: 'Rota não encontrada.',
      correlation_id: req.correlationId || req.correlation_id || null,
    });
  });

  app.use(errorHandler);

  // SERVIR_TELAS=true: um endereco so, com as telas na raiz e a API em /api.
  const servidor = (telas.ligadas() ? telas.montar(app) : app).listen(port, () => {
    console.log(`Gym System ${packageJson.version} em http://localhost:${port}${telas.ligadas() ? ' (telas e API em /api)' : ''}`);
    require('./services/RotinaService').agendar();
  });

  // Publicacao nova ou reinicio: termina os pedidos em andamento antes de sair.
  const desligar = (sinal) => {
    console.log(`[${sinal}] encerrando...`);
    setTimeout(() => process.exit(1), 10000).unref();
    servidor.close(async () => { await encerrar?.().catch(() => {}); process.exit(0); });
    servidor.closeIdleConnections?.();
  };
  process.on('SIGTERM', () => desligar('SIGTERM'));
  process.on('SIGINT', () => desligar('SIGINT'));
}

start().catch((error) => {
  console.error('[ERRO AO INICIAR API]', error);
  process.exit(1);
});
