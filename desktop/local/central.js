// Conversa com a central (API hospedada). Sempre com prazo: a recepcao nao pode
// ficar presa esperando a internet.
class ErroCentral extends Error {
  constructor(mensagem, { status = 0, code = 'SEM_CONEXAO' } = {}) { super(mensagem); this.status = status; this.code = code; }
}

function criarCentral({ api, chave, buscar = fetch }) {
  return async function pedir(metodo, caminho, corpo, prazo = 15000) {
    let r;
    let j = null;
    try {
      r = await buscar(`${api}/integracoes/programa${caminho}`, {
        method: metodo, redirect: 'error', signal: AbortSignal.timeout(prazo),
        headers: { 'X-Programa-Chave': chave, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
      j = await r.json();
    } catch (erro) {
      throw new ErroCentral(r ? 'A resposta nao veio do sistema' : `Sem conexao: ${erro.cause?.code || erro.message}`, { status: r?.status });
    }
    if (!r.ok) throw new ErroCentral(j?.message || j?.error || `HTTP ${r.status}`, { status: r.status, code: j?.code || j?.error_code || `HTTP_${r.status}` });
    return j;
  };
}

module.exports = { criarCentral, ErroCentral };
