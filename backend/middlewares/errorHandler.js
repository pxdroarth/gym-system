const AppError = require('../errors/AppError');
const ErroService = require('../services/ErroService');

function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      ok: false,
      code: err.code,
      details: err.details,
    });
  }

  // PostgreSQL recusa texto onde a coluna e numero (ex.: /alunos/abc). No
  // SQLite a busca so nao encontra; aqui vira erro de pedido, nao do servidor.
  if (err?.code === '22P02' || err?.code === '22003') {
    console.warn(`[PARAMETRO] ${err.message}`);
    return res.status(400).json({ error: 'Parametro invalido', ok: false, code: 'PARAMETRO_INVALIDO' });
  }

  // Corpo que nao e JSON ou grande demais: erro de quem pediu.
  // Endereco malformado (/alunos/%) tambem chega aqui com status 400.
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large' || (err?.status >= 400 && err.status < 500)) {
    return res.status(err.status || 400).json({ error: 'Pedido invalido', ok: false, code: 'PEDIDO_INVALIDO' });
  }

  ErroService.registrar(err, req);
  console.error(JSON.stringify({
    timestamp: new Date().toISOString(),
    correlation_id: req?.correlationId || req?.correlation_id || null,
    error_name: err?.name || 'Error',
    error_message: err?.message || 'Erro interno do servidor',
    status_code: 500,
  }));
  return res.status(500).json({
    success: false,
    error: 'internal_server_error',
    message: 'Erro interno do servidor.',
    correlation_id: req?.correlationId || req?.correlation_id || null,
  });
}

module.exports = errorHandler;
