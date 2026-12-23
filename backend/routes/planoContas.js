const express = require('express');
const router = express.Router();
const { runQuery, runExecute } = require('../dbHelper');
const { PERMISSIONS } = require('../constants/userRoles');
const { requirePermission } = require('../middlewares/requirePermission');
const gerenciarCategorias = requirePermission(PERMISSIONS.PLANO_CONTAS_GERENCIAR_REDE);
const { requireScope } = require('../helpers/scope');
const { responderErro } = require('../helpers/responderErro');
const { recortar } = require('../utils/paginacao');

router.get('/', async (req, res) => {
  try {
    const scope = requireScope(req);
    const rows = await runQuery(
      'SELECT * FROM plano_contas WHERE tenant_id = ? ORDER BY nome COLLATE NOCASE',
      [scope.tenant_id]
    );
    const lista = recortar(req.query.tipo ? rows.filter((c) => c.tipo === req.query.tipo) : rows, req.query, ['nome', 'descricao']);
    if (Array.isArray(lista)) return res.json(lista);
    const receitas = rows.filter((c) => c.tipo === 'receita').length;
    return res.json({ ...lista, resumo: { categorias: rows.length, receitas, despesas: rows.length - receitas } });
  } catch (err) {
    responderErro(res, err);
  }
});

router.post('/', gerenciarCategorias, async (req, res) => {
  const { nome, tipo, descricao, quantidade_sugerida, dia_sugerido } = req.body;
  if (!nome || !tipo) return res.status(400).json({ erro: 'Nome e tipo sao obrigatorios' });

  try {
    const scope = requireScope(req);
    const result = await runExecute(`
      INSERT INTO plano_contas (nome, tipo, descricao, quantidade_sugerida, dia_sugerido, tenant_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [
      nome,
      tipo,
      descricao || null,
      Number.isNaN(parseInt(quantidade_sugerida)) ? null : parseInt(quantidade_sugerida),
      Number.isNaN(parseInt(dia_sugerido)) ? null : parseInt(dia_sugerido),
      scope.tenant_id,
    ]);
    res.status(201).json({ id: result.id, nome });
  } catch (err) {
    responderErro(res, err);
  }
});

router.put('/:id', gerenciarCategorias, async (req, res) => {
  const id = parseInt(req.params.id);
  const { nome, tipo, descricao, quantidade_sugerida, dia_sugerido } = req.body;
  if (!nome || !tipo) return res.status(400).json({ erro: 'Nome e tipo sao obrigatorios' });

  try {
    const scope = requireScope(req);
    const result = await runExecute(`
      UPDATE plano_contas SET
        nome = ?, tipo = ?, descricao = ?, quantidade_sugerida = ?, dia_sugerido = ?
      WHERE id = ? AND tenant_id = ?
    `, [
      nome,
      tipo,
      descricao || null,
      quantidade_sugerida || null,
      dia_sugerido || null,
      id,
      scope.tenant_id,
    ]);
    if (result.changes === 0) {
      return res.status(404).json({ erro: 'Plano de conta nao encontrado' });
    }
    res.json({ message: 'Conta atualizada com sucesso' });
  } catch (err) {
    responderErro(res, err);
  }
});

router.delete('/:id', gerenciarCategorias, async (req, res) => {
  const { id } = req.params;
  try {
    const scope = requireScope(req);
    const result = await runExecute('DELETE FROM plano_contas WHERE id = ? AND tenant_id = ?', [id, scope.tenant_id]);
    if (result.changes === 0) {
      return res.status(404).json({ erro: 'Plano de conta nao encontrado para excluir' });
    }
    res.json({ mensagem: 'Conta removida com sucesso' });
  } catch (err) {
    responderErro(res, err);
  }
});

module.exports = router;
