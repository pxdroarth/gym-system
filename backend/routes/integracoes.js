// Central de integracoes. `/equipamento/*` e a porta dos aparelhos, que entram
// com a propria chave (X-Equipamento-Chave); `/programa/*`, a do computador da
// recepcao (X-Programa-Chave); o resto e da tela, com sessao.
const express = require('express');
const AuditService = require('../services/AuditService');
const IntegracaoService = require('../services/IntegracaoService');
const ProgramaLocalService = require('../services/ProgramaLocalService');
const { CONECTORES } = require('../integracoes/conectores');
const { PERMISSIONS } = require('../constants/userRoles');
const { requirePermission } = require('../middlewares/requirePermission');
const { actorWithScope, requireScope } = require('../helpers/scope');

const router = express.Router();
const { INTEGRACOES_MONITORAR: MONITORAR, INTEGRACOES_GERENCIAR: GERENCIAR, ACESSO_CREDENCIAIS_GERENCIAR: CREDENCIAIS } = PERMISSIONS;

const equipamento = (fn) => async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await fn(await IntegracaoService.porChave(req.get('x-equipamento-chave')), req));
  } catch (erro) { next(erro); }
};
router.post('/equipamento/sinal', equipamento((d) => IntegracaoService.darSinal(d)));
router.post('/equipamento/passagens', equipamento(async (d, req) => {
  const { id, decisao, motivo, mensagem, repetida } = await IntegracaoService.receberPassagem(d, CONECTORES[d.provider].ler(req.body || {}));
  return { id, decisao, motivo, mensagem, repetida };
}));

// Porta do programa que roda no computador da recepcao (pasta desktop).
const programa = (fn) => async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await fn(await ProgramaLocalService.porChave(req.get('x-programa-chave')), req));
  } catch (erro) { next(erro); }
};
router.post('/programa/sincronizar', programa((p, req) => ProgramaLocalService.sincronizar(p, req.body || {})));
router.post('/programa/entradas', programa((p, req) => ProgramaLocalService.receberEntradas(p, req.body || {}, req)));
router.get('/programa/alunos/:id', programa((p, req) => ProgramaLocalService.consultarAluno(p, req.params.id)));

const tela = (fn, status = 200) => async (req, res, next) => {
  try {
    const scope = requireScope(req);
    res.status(status).json(await fn(req, scope, actorWithScope(AuditService.getActorFromRequest(req), scope)));
  } catch (erro) { next(erro); }
};

router.get('/catalogo', requirePermission(MONITORAR), tela(async () => IntegracaoService.catalogo()));
router.get('/monitor', requirePermission(MONITORAR), tela((_req, scope) => IntegracaoService.monitor(scope)));
router.get('/passagens', requirePermission(MONITORAR), tela((req, scope) => IntegracaoService.listarPassagens(scope, req.query)));

router.get('/equipamentos', requirePermission(MONITORAR), tela((_req, scope) => IntegracaoService.listarEquipamentos(scope)));
router.post('/equipamentos', requirePermission(GERENCIAR), tela((req, scope, ator) => IntegracaoService.criarEquipamento(req.body || {}, ator, scope), 201));
router.patch('/equipamentos/:id', requirePermission(GERENCIAR), tela((req, scope, ator) => IntegracaoService.atualizarEquipamento(req.params.id, req.body || {}, ator, scope)));
router.delete('/equipamentos/:id', requirePermission(GERENCIAR), tela((req, scope, ator) => IntegracaoService.removerEquipamento(req.params.id, ator, scope)));
router.post('/equipamentos/:id/chave', requirePermission(GERENCIAR), tela((req, scope, ator) => IntegracaoService.trocarChave(req.params.id, ator, scope)));
router.post('/equipamentos/:id/testar', requirePermission(MONITORAR), tela((req, scope) => IntegracaoService.testarEquipamento(req.params.id, scope)));
router.post('/equipamentos/:id/passagem-simulada', requirePermission(CREDENCIAIS), tela((req, scope) => IntegracaoService.passarPelaTela(req.params.id, req.body || {}, scope, { teste: false }), 201));
router.post('/equipamentos/:id/teste-de-leitura', requirePermission(CREDENCIAIS), tela((req, scope) => IntegracaoService.passarPelaTela(req.params.id, req.body || {}, scope, { teste: true })));

router.get('/computadores', requirePermission(MONITORAR), tela((_req, scope) => ProgramaLocalService.listar(scope)));
router.post('/computadores', requirePermission(GERENCIAR), tela((req, scope, ator) => ProgramaLocalService.criar(req.body || {}, ator, scope), 201));
router.delete('/computadores/:id', requirePermission(GERENCIAR), tela((req, scope, ator) => ProgramaLocalService.cancelar(req.params.id, ator, scope)));

router.get('/alunos', requirePermission(CREDENCIAIS), tela((req, scope) => IntegracaoService.listarAlunos(scope, req.query)));
router.get('/alunos/:alunoId/credenciais', requirePermission(CREDENCIAIS), tela((req, scope) => IntegracaoService.credenciaisDoAluno(req.params.alunoId, scope)));
router.post('/alunos/:alunoId/credenciais', requirePermission(CREDENCIAIS), tela((req, scope, ator) => IntegracaoService.cadastrarCredencial(req.params.alunoId, req.body || {}, ator, scope), 201));
router.delete('/credenciais/:id', requirePermission(CREDENCIAIS), tela((req, scope, ator) => IntegracaoService.revogarCredencial(req.params.id, ator, scope)));

module.exports = router;
