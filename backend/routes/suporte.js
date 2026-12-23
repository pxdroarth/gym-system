// Motivo da conta master para ver o dinheiro de uma academia (SuporteService).
const express = require('express');
const SuporteService = require('../services/SuporteService');
const { assertActiveOperator } = require('../middlewares/requirePermission');

const router = express.Router();

router.post('/acesso', async (req, res, next) => {
  try {
    assertActiveOperator(req);
    res.status(201).json(await SuporteService.registrar(req));
  } catch (erro) { next(erro); }
});

module.exports = router;
