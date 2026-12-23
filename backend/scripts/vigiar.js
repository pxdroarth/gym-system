// Vigia de "no ar": abre as telas e a saude da API com o banco. Sai com erro se
// algo nao responder em 10 s, para o agendador (ou voce) saber.
//   npm run vigiar -- https://endereco-do-sistema
// Para aviso automatico, aponte um monitor externo para <endereco>/api/health/completo.
const base = String(process.argv[2] || process.env.VIGIAR_URL || 'http://localhost:3001').replace(/\/$/, '');

async function abrir(caminho) {
  const inicio = Date.now();
  const r = await fetch(base + caminho, { signal: AbortSignal.timeout(10000), redirect: 'error' });
  return { r, corpo: await r.text(), ms: Date.now() - inicio };
}

(async () => {
  let saude = await abrir('/api/health/completo');
  // Desenvolvimento: a API responde sem o /api.
  if (!saude.r.headers.get('content-type')?.includes('json') || saude.r.status === 404) saude = await abrir('/health/completo');
  const s = JSON.parse(saude.corpo);
  if (!saude.r.ok || s.banco !== 'ok') throw new Error(`API com problema: HTTP ${saude.r.status}, banco ${s.banco || 'sem resposta'}`);
  console.log(`API no ar em ${saude.ms} ms (banco ${s.banco_ms} ms), versao ${s.versao}${s.demonstracao ? ', demonstracao' : ''}, ligada ha ${Math.round(s.uptime_seconds / 60)} min.`);
  const tela = await abrir('/');
  if (tela.r.ok && tela.corpo.includes('id="root"')) console.log(`Telas no ar em ${tela.ms} ms.`);
  else if (process.argv[2]) throw new Error(`As telas responderam HTTP ${tela.r.status}`);
})().catch((erro) => { console.error(`FORA DO AR: ${base} · ${erro.cause?.code || erro.message}`); process.exit(1); });
