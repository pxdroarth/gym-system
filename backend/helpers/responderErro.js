// Resposta de erro das rotas antigas, que nao usam next(erro). Erro do servidor
// vai para o tratador comum: o texto do banco nunca chega a quem pediu.
const errorHandler = require('../middlewares/errorHandler');

function responderErro(res, erro) {
  if (erro?.statusCode && erro.statusCode < 500) return res.status(erro.statusCode).json({ error: erro.message, code: erro.code });
  return errorHandler(erro, res.req, res);
}

module.exports = { responderErro };
