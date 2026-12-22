// Rotinas e copias do banco: so a conta master (admin da plataforma). A copia
// tem os dados de todas as Redes, por isso o dono de uma Rede nao ve esta tela.
const express = require('express');
const RotinaService = require('../services/RotinaService');
const AuditService = require('../services/AuditService');
const { PERMISSIONS } = require('../constants/userRoles');
const { requirePermission } = require('../middlewares/requirePermission');

const router = express.Router();
router.use(requirePermission(PERMISSIONS.PLATFORM_ROTINAS));

router.get('/', async (_req, res, next) => {
  try { res.json(await RotinaService.situacao()); } catch (error) { next(error); }
});

router.get('/alertas', async (_req, res, next) => {
  try { res.json(await RotinaService.alertas()); } catch (error) { next(error); }
});

router.get('/historico', async (req, res, next) => {
  try { res.json(await RotinaService.historico(req.query)); } catch (error) { next(error); }
});

router.post('/:chave/executar', async (req, res, next) => {
  try {
    const actor = AuditService.getActorFromRequest(req);
    const execucao = await RotinaService.executarAgora(req.params.chave, actor);
    await AuditService.logAction({ actor, action: 'executar_rotina', module: 'rotinas', recordType: 'rotina_execucao', recordId: execucao.id, after: { rotina: execucao.rotina, status: execucao.status, resumo: execucao.resumo } });
    res.status(201).json(execucao);
  } catch (error) { next(error); }
});

module.exports = router;
