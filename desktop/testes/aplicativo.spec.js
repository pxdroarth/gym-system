// O aplicativo de verdade contra o sistema publicado de verdade: primeira
// abertura, conectar, internet que cai e volta, e o que a tela da internet nao
// pode fazer. Base DESCARTAVEL.
const { test, expect, _electron } = require('@playwright/test');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RAIZ = path.join(__dirname, '../..');
const PORTA = Number(process.env.GYM_TESTE_PORTA || 3719);
const FOTOS = process.env.GYM_FOTOS || null;
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-app-'));
const ambiente = {
  ...process.env, NODE_ENV: 'development', SQLITE_PATH: path.join(pasta, 'central.sqlite'), PORT: String(PORTA), ROTINAS_DESATIVADAS: 'true', SEED_DEV_PASSWORD: 'dev12345',
  BACKUP_DIR: path.join(pasta, 'copias'), CREDENCIAL_CHAVE: 'chave-descartavel-so-para-este-teste-0001', PROGRAMA_LOCAL_INTERVALO_S: '5', TRUST_PROXY: '0',
};
let central = null;
let app = null;

async function subirCentral() {
  central = spawn(process.execPath, [path.join(RAIZ, 'backend/scripts/iniciarPublicado.js')], { env: ambiente, stdio: 'ignore' });
  await expect.poll(() => fetch(`http://localhost:${PORTA}/api/health`).then((r) => r.ok, () => false), { timeout: 30000 }).toBe(true);
}
async function derrubarCentral() { const c = central; central = null; await new Promise((ok) => { c.once('exit', ok); c.kill('SIGKILL'); }); }
async function abrirApp(args = []) {
  const { NODE_OPTIONS: _semUso, ...env } = process.env;
  app = await _electron.launch({ executablePath: require('../node_modules/electron'), args: [path.join(RAIZ, 'desktop'), '--no-sandbox', ...args], env: { ...env, GYM_PASTA: path.join(pasta, 'app') } });
  return app;
}
async function tela(trecho) {
  await expect.poll(() => app.windows().some((w) => w.url().includes(trecho)), { timeout: 20000 }).toBe(true);
  return app.windows().find((w) => w.url().includes(trecho));
}
const local = () => tela('local.html');
const sistema = () => tela(`localhost:${PORTA}`);
const modo = async () => (await local()).evaluate(() => window.gymLocal.estado().then((e) => e.modo));
const foto = async (nome) => {
  if (!FOTOS) return;
  const imagens = await app.evaluate(async ({ BaseWindow }) => Promise.all(BaseWindow.getAllWindows()[0].contentView.children.filter((v) => v.getVisible()).map(async (v) => ({ b: v.getBounds(), png: (await v.webContents.capturePage()).toPNG().toString('base64') }))));
  imagens.forEach((i, n) => fs.writeFileSync(path.join(FOTOS, `${nome}-${n}.png`), Buffer.from(i.png, 'base64')));
};

test.beforeAll(async () => {
  const semente = spawnSync(process.execPath, [path.join(RAIZ, 'backend/scripts/seedDev.js')], { env: ambiente, encoding: 'utf8' });
  if (semente.status !== 0) throw new Error(semente.stderr || semente.stdout);
  await subirCentral();
});
test.afterAll(async () => { await app?.close().catch(() => {}); central?.kill('SIGKILL'); fs.rmSync(pasta, { recursive: true, force: true }); });

test.describe.configure({ mode: 'serial' });

test('primeira abertura pede o endereco e recusa o que nao e o Gym System', async () => {
  await abrirApp();
  const l = await local();
  await expect(l.getByLabel('Endereço do sistema')).toBeVisible();
  await foto('1-endereco');
  for (const [texto, erro] of [['http://exemplo.com.br', /https/], ['ftp://x', /inválido/], ['localhost:9', /Não achei/]]) {
    await l.getByLabel('Endereço do sistema').fill(texto);
    await l.getByRole('button', { name: 'Continuar' }).click();
    await expect(l.getByRole('alert').first()).toHaveText(erro, { timeout: 20000 });
  }
  await l.getByLabel('Endereço do sistema').fill(`localhost:${PORTA}/qualquer`);
  await l.getByRole('button', { name: 'Continuar' }).click();
  const s = await sistema();
  await expect(s.getByRole('button', { name: /entrar/i }).first()).toBeVisible({ timeout: 20000 });
  await expect.poll(modo).toBe('sistema');
});

test('a tela da internet nao alcanca o computador', async () => {
  const s = await sistema();
  expect(await s.evaluate(() => [typeof window.require, typeof window.process, typeof window.gymLocal, Object.keys(window.gymDesktop).sort().join()])).toEqual(['undefined', 'undefined', 'undefined', 'conectar,desconectar,sessao,situacao']);
  // Outro site: a janela fica onde esta e o link abre no navegador da pessoa.
  await app.evaluate(({ shell }) => { global.abertos = []; shell.openExternal = async (u) => { global.abertos.push(u); }; });
  await s.evaluate(() => { window.location.href = 'https://exemplo.com/roubo'; });
  await s.evaluate(() => { window.open('https://wa.me/5585999990000'); window.open('file:///C:/Windows/system32/calc.exe'); window.open('javascript:alert(1)'); });
  await s.waitForTimeout(800);
  expect(s.url()).toContain(`localhost:${PORTA}`);
  expect(app.windows()).toHaveLength(2);
  expect(await app.evaluate(() => global.abertos)).toEqual(['https://exemplo.com/roubo', 'https://wa.me/5585999990000']);
  expect(await s.evaluate(() => Notification.requestPermission())).toBe('denied');
  await expect(s.evaluate(() => window.gymDesktop.conectar({ id: 1, nome: 'x', chave: 'qualquer', unidade_id: 1 }))).rejects.toThrow(/inválidos/);
  await s.reload(); // o Playwright fica esperando a navegacao que o aplicativo barrou
});

test('dono conecta o computador da recepcao', async () => {
  const s = await sistema();
  await s.getByLabel(/usuário|login/i).first().fill('owner');
  await s.getByLabel(/senha/i).first().fill('dev12345');
  await s.getByRole('button', { name: /entrar/i }).first().click();
  await s.waitForURL((u) => !u.pathname.includes('login'), { timeout: 20000 });
  await s.getByRole('button', { name: 'Configurações e administração' }).click();
  await s.getByRole('link', { name: 'Integrações' }).or(s.getByRole('menuitem', { name: 'Integrações' })).first().click();
  await s.getByRole('tab', { name: 'Computador da recepção' }).click();
  await s.getByRole('button', { name: 'Conectar este computador' }).click();
  await s.getByRole('button', { name: 'Conectar', exact: true }).click();
  await expect(s.getByText('Este computador está conectado')).toBeVisible({ timeout: 20000 });
  await expect(s.locator('[data-computador="Recepção"]')).toContainText('No ar', { timeout: 20000 });
  await s.waitForTimeout(500);
  await foto('2-conectado');
  const guardado = fs.readdirSync(path.join(pasta, 'app')).filter((f) => /config|segredos/.test(f)).map((f) => fs.readFileSync(path.join(pasta, 'app', f), 'latin1')).join('');
  expect(guardado).not.toMatch(/gp_[0-9a-f]{20}/);
});

test('sem internet: avisa, registra a entrada e libera com motivo', async () => {
  await derrubarCentral();
  const l = await local();
  await expect.poll(modo, { timeout: 20000 }).toBe('faixa');
  await expect(l.locator('#faixa-texto')).toContainText('A entrada continua funcionando');
  await foto('3-faixa');
  await l.getByRole('button', { name: 'Registrar entrada' }).first().click();
  await expect(l.getByRole('heading', { name: 'Entrada sem internet' })).toBeVisible();
  await expect(l.getByLabel('Quem está atendendo')).not.toHaveValue('');
  // Digita como a recepcao digita e pega um aluno que entra e um barrado.
  const achar = async (rotulo) => {
    for (const letra of ['an', 'ar', 'ma', 'jo', 'al', 'en', 'da', 'in', 'or', 'ia', 'to', 'er', 'le']) {
      await l.getByLabel('Aluno').fill(letra);
      await l.waitForTimeout(120);
      if (await l.locator('#lista').getByRole('button', { name: rotulo }).count()) return l.locator('#lista li').filter({ has: l.getByRole('button', { name: rotulo }) }).first();
    }
    throw new Error(`nenhum aluno com "${rotulo}"`);
  };
  await (await achar('Registrar entrada')).getByRole('button').click();
  await expect(l.locator('#resultado')).toContainText('pode entrar');
  const barrado = await achar('Liberar com motivo');
  await foto('4-entrada');
  await barrado.getByRole('button').click();
  await l.getByLabel('Motivo').fill('pagou no balcão');
  if (FOTOS) await l.waitForTimeout(400);
  await foto('5-liberar');
  await l.getByRole('button', { name: 'Liberar entrada' }).click();
  await expect(l.locator('#resultado')).toContainText('entrada liberada');
  await expect(l.locator('#fila')).toContainText('2 entradas para enviar');
});

test('fechar e abrir sem internet mantem a copia e a fila', async () => {
  await app.close();
  await abrirApp();
  await expect.poll(modo, { timeout: 20000 }).toBe('entrada');
  const l = await local();
  await expect(l.locator('#fila')).toContainText('2 entradas para enviar', { timeout: 20000 });
  await expect(l.locator('#ultimas li')).toHaveCount(2);
});

test('a internet volta: o sistema reabre e as entradas sobem uma vez', async () => {
  await subirCentral();
  const l = await local();
  await expect.poll(async () => l.evaluate(() => window.gymLocal.estado().then((e) => e.programa.pendentes)), { timeout: 40000 }).toBe(0);
  await expect.poll(modo, { timeout: 30000 }).toBe('sistema');
  const s = await sistema();
  await expect(s.locator('body')).toContainText(/Sair|Painel|Dashboard|Início/i, { timeout: 20000 });
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(ambiente.SQLITE_PATH, { readOnly: true });
  const entradas = db.prepare("SELECT resultado, operador_nome FROM acesso WHERE operador_nome LIKE '%(sem internet)'").all();
  db.close();
  expect(entradas).toHaveLength(2);
  expect(entradas.every((e) => e.resultado === 'permitido')).toBe(true);
});

test('fechar a janela nao desliga o programa local; Sair desliga', async () => {
  const visivel = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]?.isVisible());
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].close());
  await expect.poll(visivel).toBe(false);
  const l = await local();
  expect(await l.evaluate(() => window.gymLocal.estado().then((e) => e.programa.ligacao))).toBe('online');
  const processo = app.process();
  await app.evaluate(({ app: a }) => { setImmediate(() => a.quit()); });
  await expect.poll(() => processo.exitCode ?? processo.signalCode, { timeout: 15000 }).not.toBeNull();
});
