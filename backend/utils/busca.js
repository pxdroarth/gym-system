// Texto de busca sem acento e em minusculas, gravado junto do cadastro para a
// pesquisa usar indice e funcionar igual no SQLite e no PostgreSQL.
function normalizarBusca(valor) {
  return String(valor ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Curingas do LIKE digitados pelo usuario valem como texto (ESCAPE '\').
const escaparLike = (valor) => String(valor).replace(/[\\%_]/g, (c) => `\\${c}`);
const contem = (valor) => `%${escaparLike(valor)}%`;

module.exports = { normalizarBusca, escaparLike, contem };
