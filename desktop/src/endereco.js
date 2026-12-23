// Descobre se um endereco e mesmo o Gym System e onde fica a API dele.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;
// Rede interna sem HTTPS: so para testar o sistema num servidor da propria rede.
const REDE_INTERNA = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$/;

function normalizar(texto) {
  let t = String(texto || '').trim();
  if (!t) throw new Error('Informe o endereço do sistema');
  if (!/^[a-z]+:\/\//i.test(t)) t = `${/^(localhost|127\.|10\.|192\.168\.)/.test(t) ? 'http' : 'https'}://${t}`;
  let url;
  try { url = new URL(t); } catch (_) { throw new Error('Endereço inválido. Exemplo: academia.fly.dev'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Endereço inválido. Exemplo: academia.fly.dev');
  if (url.protocol === 'http:' && !LOCAL.test(url.hostname) && !REDE_INTERNA.test(url.hostname)) throw new Error('Use o endereço com https:// (o acesso sem ele não é protegido)');
  return url.origin;
}

async function perguntar(buscar, base) {
  try {
    const r = await buscar(`${base}/health`, { signal: AbortSignal.timeout(6000), redirect: 'error', credentials: 'omit' });
    const j = r.ok ? await r.json() : null;
    return j?.service === 'gym-system' ? j : null;
  } catch (_) { return null; }
}

async function descobrir(texto, buscar) {
  const endereco = normalizar(texto);
  const candidatos = [`${endereco}/api`];
  // Modo de desenvolvimento: telas no Vite (5173) e API na 3001.
  if (LOCAL.test(new URL(endereco).hostname)) candidatos.push('http://localhost:3001');
  for (const api of candidatos) {
    const saude = await perguntar(buscar, api);
    if (saude) return { endereco, api, versao: saude.versao, demonstracao: saude.demonstracao };
  }
  throw new Error('Não achei o Gym System nesse endereço. Confira se está certo e se há internet.');
}

module.exports = { normalizar, descobrir, perguntar };
