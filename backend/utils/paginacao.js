// Paginacao das filas e listas (16/12/2026): com `pagina` na consulta, a rota
// devolve { data, total, pagina, limite } (padrao 20, maximo 100). Sem
// `pagina`, a lista simples de antes, usada por outras telas e pelos smokes.
function lerPaginacao(filtros = {}) {
  if (filtros.pagina === undefined || filtros.pagina === null || filtros.pagina === '') return null;
  const pagina = Math.max(1, Number.parseInt(filtros.pagina, 10) || 1);
  const limite = Math.min(100, Math.max(1, Number.parseInt(filtros.limite, 10) || 20));
  return { pagina, limite, offset: (pagina - 1) * limite };
}

const clausulaLimite = (pag) => (pag ? 'LIMIT ? OFFSET ?' : 'LIMIT 200');
const paramsLimite = (params, pag) => (pag ? [...params, pag.limite, pag.offset] : params);

async function paginado(runQuery, pag, sqlContagem, params, itens) {
  if (!pag) return itens;
  const [linha] = await runQuery(sqlContagem, params);
  return { data: itens, total: Number(linha?.total || 0), pagina: pag.pagina, limite: pag.limite };
}

// Listas sem `pagina` param em 200 itens; o cabecalho avisa que ha mais.
function enviarLista(res, itens) {
  if (Array.isArray(itens) && itens.length >= 200) res.set('X-Lista-Limitada', '200');
  res.json(itens);
}

module.exports = { enviarLista, lerPaginacao, clausulaLimite, paramsLimite, paginado };
