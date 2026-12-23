// Porta dos equipamentos na rede da academia. So existe quando o tecnico liga
// "Receber equipamentos da rede" no aplicativo; sem isso, so este computador.
const http = require('http');

const LIMITE = 10 * 1024;

function lerCorpo(req) {
  return new Promise((pronto, falha) => {
    let tamanho = 0;
    const partes = [];
    req.on('data', (b) => { tamanho += b.length; if (tamanho > LIMITE) { falha(Object.assign(new Error('Corpo grande demais'), { status: 413, code: 'CORPO_GRANDE' })); req.pause(); } else partes.push(b); });
    req.on('error', falha);
    req.on('end', () => { try { pronto(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')); } catch (_) { falha(Object.assign(new Error('JSON invalido'), { status: 400, code: 'JSON_INVALIDO' })); } });
  });
}

function criarServidor({ programa, porta, rede = false, versao, aviso = () => {} }) {
  const servidor = http.createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
    const responder = (status, corpo) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(status === 413 ? { Connection: 'close' } : {}) });
      res.end(JSON.stringify(corpo));
    };
    try {
      const caminho = req.url.split('?')[0].replace(/^\/api(?=\/)/, '');
      if (req.method === 'GET' && caminho === '/') return responder(200, { programa: 'gym-system-local', versao });
      if (req.method !== 'POST') return responder(404, { error: 'Rota nao encontrada', code: 'NAO_ENCONTRADA' });
      // Uma pagina aberta no navegador nao consegue mandar este cabecalho sem
      // autorizacao, que aqui nunca e dada.
      const chave = req.headers['x-equipamento-chave'];
      if (caminho === '/integracoes/equipamento/sinal') return responder(200, programa.darSinal(chave));
      if (caminho === '/integracoes/equipamento/passagens') return responder(200, await programa.receberPassagem(chave, await lerCorpo(req)));
      return responder(404, { error: 'Rota nao encontrada', code: 'NAO_ENCONTRADA' });
    } catch (erro) {
      if (!erro.status) aviso(`erro ao atender equipamento: ${erro.message}`);
      return responder(erro.status || 500, { error: erro.status ? erro.message : 'Erro no programa local', code: erro.code || 'ERRO' });
    }
  });
  return {
    abrir: () => new Promise((pronto, falha) => { servidor.once('error', falha); servidor.listen(porta, rede ? '0.0.0.0' : '127.0.0.1', () => { servidor.off('error', falha); servidor.on('error', (e) => aviso(e.message)); pronto(servidor.address().port); }); }),
    fechar: () => new Promise((pronto) => { servidor.close(pronto); servidor.closeAllConnections(); }),
  };
}

module.exports = { criarServidor };
