// Politicas da unidade (09/12/2026). Qualquer operador ativo da unidade le
// (a tela de Configuracoes mostra em modo leitura e outras telas usam os
// valores, como o troco sugerido); so o dono altera.
const express = require('express');
const router = express.Router();
const PoliticaService = require('../services/PoliticaService');
const AuditService = require('../services/AuditService');
const AppError = require('../errors/AppError');
const { actorWithScope, requireScope } = require('../helpers/scope');
const { podeConfigurarUnidade } = require('../constants/userRoles');
const { assertActiveOperator } = require('../middlewares/requirePermission');

router.get('/', async (req, res, next) => {
  try {
    assertActiveOperator(req);
    res.json(await PoliticaService.listar(requireScope(req)));
  } catch (error) {
    next(error);
  }
});

router.patch('/:chave', async (req, res, next) => {
  try {
    assertActiveOperator(req);
    const scope = requireScope(req);
    if (!podeConfigurarUnidade(req.operator.papel)) {
      throw new AppError('Somente o dono ou o admin da plataforma altera as politicas da unidade', 403, 'PERMISSAO_NEGADA');
    }
    if (!Object.prototype.hasOwnProperty.call(req.body || {}, 'valor')) {
      throw new AppError('Informe o valor da politica', 400, 'POLITICA_VALOR_INVALIDO');
    }
    const actor = actorWithScope(AuditService.getActorFromRequest(req), scope);
    res.json(await PoliticaService.salvar(String(req.params.chave), req.body.valor, actor, scope));
  } catch (error) {
    next(error);
  }
});

module.exports = router;
