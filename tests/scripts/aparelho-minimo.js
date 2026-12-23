// Aparelho minimo (ADR-008): tela de 360 px, processador 4 vezes mais lento e
// internet 4G lenta (1,6 Mb/s, 150 ms). Meta: tela principal em ate 3 s. Mede o
// sistema publicado (npm run build:frontend e npm run start:publicado).
//   node tests/scripts/aparelho-minimo.js --url=http://localhost:8080 [--login=recepcao] [--senha=dev12345]
const { chromium } = require('@playwright/test');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const URL_BASE = args.url || 'http://localhost:8080';
const META = 3000;

(async () => {
  const navegador = await chromium.launch(args.canal ? { channel: args.canal } : {});
  const contexto = await navegador.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await contexto.newPage();
  const cdp = await contexto.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const medidas = [];
  const medir = async (nome, abrir, pronto, meta) => {
    const inicio = Date.now();
    await abrir();
    await pronto();
    medidas.push({ tela: nome, 'tempo (s)': ((Date.now() - inicio) / 1000).toFixed(1), 'meta (s)': meta ? (meta / 1000).toFixed(1) : '-', dentro: !meta || Date.now() - inicio <= meta });
  };
  await medir('Login, primeira visita (baixa tudo)', () => page.goto(`${URL_BASE}/login`), () => page.getByRole('button', { name: 'Entrar' }).waitFor());
  await page.getByLabel('Login ou email').fill(args.login || 'recepcao');
  await page.getByLabel('Senha').fill(args.senha || 'dev12345');
  await medir('Entrar e ver o Dashboard', () => page.getByRole('button', { name: 'Entrar' }).click(), () => page.getByText('Total de alunos').waitFor(), META);
  await medir('Abrir de novo, ja logado', () => page.reload(), () => page.getByText('Total de alunos').waitFor(), META);
  for (const [nome, rota, texto] of [['Alunos', '/alunos', 'aluno(s)'], ['Vendas', '/vendas-produtos', null], ['Acessos', '/acessos', 'Acessos encontrados'], ['Integrações', '/integracoes?aba=alunos', 'alunos ativos com cadastro']]) {
    await medir(nome, () => page.goto(URL_BASE + rota), () => (texto ? page.getByText(texto).first() : page.getByRole('main').getByRole('heading').first()).waitFor(), META);
  }
  console.table(medidas);
  await navegador.close();
  const fora = medidas.filter((m) => !m.dentro);
  console.log(fora.length ? `FORA DA META: ${fora.map((m) => m.tela).join(', ')}` : 'DENTRO DA META');
  process.exit(fora.length ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
