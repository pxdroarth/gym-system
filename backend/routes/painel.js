// Painel inicial da unidade (22/12/2026): indicadores calculados no banco.
const express = require('express');
const router = express.Router();
const AcessoConsultaService = require('../services/AcessoConsultaService');
const { requireScope } = require('../helpers/scope');

router.get('/', async (req, res, next) => {
  try {
    res.json(await AcessoConsultaService.painel(requireScope(req)));
  } catch (error) {
    next(error);
  }
});

module.exports = router;
