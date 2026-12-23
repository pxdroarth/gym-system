const express = require('express');
const router = express.Router();
const path = require('path');
const { runQuery, runGet, runExecute } = require('../dbHelper');
const { requireScope } = require('../helpers/scope');
const { responderErro } = require('../helpers/responderErro');
const { recortar } = require('../utils/paginacao');
const { requirePermission } = require('../middlewares/requirePermission');
const { PERMISSIONS } = require('../constants/userRoles');
const { receberImagem, validarImagem, gravarImagem, removerArquivo, PASTA_UPLOADS } = require('../helpers/uploadImagem');

const uploadDir = path.join(PASTA_UPLOADS, 'produtos');

const gerenciarProdutos = requirePermission(PERMISSIONS.PRODUTOS_GERENCIAR);

// Valida o escopo antes de ler o multipart.
function exigirEscopo(req, _res, next) {
  try {
    requireScope(req);
    next();
  } catch (error) {
    next(error);
  }
}

function parseProdutoPayload(body = {}) {
  return {
    nome: String(body.nome || '').trim(),
    descricao: body.descricao ? String(body.descricao).trim() : null,
    preco: Number(body.preco),
    estoque: Number(body.estoque),
  };
}

function validarProduto(payload) {
  if (!payload.nome) return 'nome é obrigatório';
  if (!Number.isFinite(payload.preco) || payload.preco <= 0) return 'preco inválido';
  if (!Number.isInteger(payload.estoque) || payload.estoque < 0) return 'estoque inválido';
  return null;
}

// Leitura vedada ao operador de acesso (22/12/2026).
router.use(requirePermission(PERMISSIONS.PRODUTOS_VISUALIZAR));

router.get('/', async (req, res) => {
  try {
    const scope = requireScope(req);
    const { estoque_baixo, sem_estoque, nivel } = req.query;
    const rows = await runQuery(`
      SELECT *,
             CASE
               WHEN estoque = 0 THEN 'sem_estoque'
               WHEN estoque <= 5 THEN 'estoque_baixo'
               ELSE 'ok'
             END AS status_estoque
      FROM produto
      WHERE tenant_id = ? AND unit_id = ?
      ORDER BY nome ASC, id
    `, [scope.tenant_id, scope.unit_id]);
    const estoque = (p) => Number(p.estoque || 0);
    // `nivel` e o filtro da tela (baixo = ate 10); os outros dois sao os de antes.
    const filtro = sem_estoque === '1' || nivel === 'zerado' ? (p) => estoque(p) === 0
      : nivel === 'baixo' ? (p) => estoque(p) > 0 && estoque(p) <= 10
        : estoque_baixo === '1' ? (p) => estoque(p) > 0 && estoque(p) <= 5 : () => true;
    const lista = recortar(rows.filter(filtro), req.query, ['nome', 'descricao']);
    if (Array.isArray(lista)) return res.json(lista);
    // Os totais do topo da tela sao do catalogo inteiro, nao da pagina.
    return res.json({
      ...lista,
      resumo: {
        produtos: rows.length,
        estoque_total: rows.reduce((t, p) => t + estoque(p), 0),
        estoque_baixo: rows.filter((p) => estoque(p) <= 10).length,
        maior_estoque: Math.max(1, ...rows.map(estoque)),
        valor_catalogo: rows.reduce((t, p) => t + Math.round(Number(p.preco || 0) * 100) * estoque(p), 0) / 100,
      },
    });
  } catch (error) {
    responderErro(res, error);
  }
});

router.get('/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });

  try {
    const scope = requireScope(req);
    const row = await runGet('SELECT * FROM produto WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
    if (!row) return res.status(404).json({ error: 'Produto não encontrado' });
    res.json(row);
  } catch (error) {
    responderErro(res, error);
  }
});

router.post('/', gerenciarProdutos, exigirEscopo, receberImagem('imagem'), async (req, res, next) => {
  const payload = parseProdutoPayload(req.body);
  const erro = validarProduto(payload);
  if (erro) return res.status(400).json({ error: erro });

  let arquivo = null;
  try {
    const scope = requireScope(req);
    const tipoImagem = validarImagem(req.file);

    const existente = await runGet(
      'SELECT id FROM produto WHERE LOWER(nome) = LOWER(?) AND tenant_id = ? AND unit_id = ? LIMIT 1',
      [payload.nome, scope.tenant_id, scope.unit_id]
    );
    if (existente) return res.status(409).json({ error: 'Já existe um produto com esse nome' });

    // A imagem so e gravada depois de todas as validacoes.
    arquivo = tipoImagem ? await gravarImagem(req.file, tipoImagem, uploadDir, '/uploads/produtos') : null;

    const result = await runExecute(
      'INSERT INTO produto (nome, descricao, preco, estoque, imagem, tenant_id, unit_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [payload.nome, payload.descricao, payload.preco, payload.estoque, arquivo ? arquivo.url : null, scope.tenant_id, scope.unit_id]
    );

    const criado = await runGet('SELECT * FROM produto WHERE id = ? AND tenant_id = ? AND unit_id = ?', [result.lastID, scope.tenant_id, scope.unit_id]);
    return res.status(201).json(criado);
  } catch (error) {
    await removerArquivo(arquivo?.caminho);
    return next(error);
  }
});

router.put('/:id', gerenciarProdutos, exigirEscopo, receberImagem('imagem'), async (req, res, next) => {
  const id = parseInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });

  const payload = parseProdutoPayload(req.body);
  const erro = validarProduto(payload);
  if (erro) return res.status(400).json({ error: erro });

  let arquivo = null;
  try {
    const scope = requireScope(req);
    const tipoImagem = validarImagem(req.file);
    const atual = await runGet('SELECT * FROM produto WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
    if (!atual) return res.status(404).json({ error: 'Produto não encontrado' });

    arquivo = tipoImagem ? await gravarImagem(req.file, tipoImagem, uploadDir, '/uploads/produtos') : null;
    const imagem = arquivo ? arquivo.url : atual.imagem;

    await runExecute(
      'UPDATE produto SET nome = ?, descricao = ?, preco = ?, estoque = ?, imagem = ? WHERE id = ? AND tenant_id = ? AND unit_id = ?',
      [payload.nome, payload.descricao, payload.preco, payload.estoque, imagem, id, scope.tenant_id, scope.unit_id]
    );

    const atualizado = await runGet('SELECT * FROM produto WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
    return res.json(atualizado);
  } catch (error) {
    await removerArquivo(arquivo?.caminho);
    return next(error);
  }
});

router.patch('/:id/estoque', gerenciarProdutos, async (req, res) => {
  const id = parseInt(req.params.id);
  const estoque = Number(req.body?.estoque);

  if (!id) return res.status(400).json({ error: 'ID inválido' });
  if (!Number.isInteger(estoque) || estoque < 0) return res.status(400).json({ error: 'estoque inválido' });

  try {
    const scope = requireScope(req);
    const result = await runExecute(
      'UPDATE produto SET estoque = ? WHERE id = ? AND tenant_id = ? AND unit_id = ?',
      [estoque, id, scope.tenant_id, scope.unit_id]
    );
    if (result.changes === 0) return res.status(404).json({ error: 'Produto não encontrado' });

    const atualizado = await runGet('SELECT * FROM produto WHERE id = ? AND tenant_id = ? AND unit_id = ?', [id, scope.tenant_id, scope.unit_id]);
    res.json(atualizado);
  } catch (error) {
    responderErro(res, error);
  }
});

router.delete('/:id', gerenciarProdutos, async (req, res) => {
  const id = parseInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });

  try {
    const scope = requireScope(req);
    const venda = await runGet(
      'SELECT id FROM venda_produto WHERE produto_id = ? AND tenant_id = ? AND unit_id = ? LIMIT 1',
      [id, scope.tenant_id, scope.unit_id]
    );
    if (venda) {
      return res.status(400).json({ error: 'Não é possível excluir produto com vendas registradas' });
    }

    const result = await runExecute(
      'DELETE FROM produto WHERE id = ? AND tenant_id = ? AND unit_id = ?',
      [id, scope.tenant_id, scope.unit_id]
    );
    if (result.changes === 0) return res.status(404).json({ error: 'Produto não encontrado para deletar' });
    res.json({ message: 'Produto deletado com sucesso' });
  } catch (error) {
    responderErro(res, error);
  }
});

module.exports = router;
