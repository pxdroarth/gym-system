// Gym System no computador da recepcao (ADR-005, 23/12/2026).
//
// A janela mostra o mesmo sistema da web, direto do endereco publicado: tela nova
// chega sem reinstalar nada. O que mora aqui e o que a web nao consegue fazer: o
// programa local (entrada sem internet e equipamentos), a bandeja, abrir junto
// com o Windows e a atualizacao do proprio aplicativo.
const fs = require('fs');
const path = require('path');
const { app, BaseWindow, WebContentsView, Menu, Tray, Notification, ipcMain, nativeImage, net, powerMonitor, protocol, session, shell, utilityProcess } = require('electron');
const config = require('./config');
const { descobrir, perguntar } = require('./endereco');

const TESTE = !app.isPackaged && Boolean(process.env.GYM_PASTA);
const ALTURA_FAIXA = 52;
const VERSAO = app.getVersion();
// As telas do aplicativo tem endereco proprio, com lista fechada de arquivos. O
// file:// fica desligado no pacote.
const LOCAL = 'gym-local://app';
const ARQUIVOS_LOCAIS = {
  '/local.html': ['paginas/local.html', 'text/html'], '/local.css': ['paginas/local.css', 'text/css'],
  '/local.js': ['paginas/local.js', 'text/javascript'], '/icone.png': ['../icone/icone.png', 'image/png'],
};
protocol.registerSchemesAsPrivileged([{ scheme: 'gym-local', privileges: { standard: true, secure: true } }]);

if (TESTE) app.setPath('userData', process.env.GYM_PASTA);
app.setAppUserModelId('br.com.gymsystem.recepcao');
// No teste automatico em Linux, rodando como root, o Chromium nao aceita isolar os
// processos. Fora dele (e sempre no aplicativo instalado), tudo isolado.
if (!(TESTE && process.argv.includes('--no-sandbox'))) app.enableSandbox();

let janela = null;
let sistema = null;
let local = null;
let bandeja = null;
let saindo = false;
let modo = null; // quem ocupa a janela: configurar | sistema | faixa | entrada
let entradaPedida = false;
let carregado = false;
let semInternetDesde = null;
let falhas = 0;
let voltou = null;
let operador = null;
let atualizacao = null;

const icone = (nome) => nativeImage.createFromPath(path.join(__dirname, '..', 'icone', nome));
const origemDe = (url) => { try { return new URL(url).origin; } catch (_) { return null; } };
const doSistema = (url) => Boolean(config.ler().endereco) && origemDe(url) === config.ler().endereco;

// ---------- Programa local (processo separado) ----------

const programa = {
  processo: null, situacao: null, erro: null, espera: new Map(), n: 0, tentativas: 0,
  pedir(acao, dados) {
    if (!this.processo) return Promise.reject(new Error('Este computador ainda não está conectado à unidade'));
    this.n += 1;
    const id = this.n;
    return new Promise((ok, falha) => { this.espera.set(id, { ok, falha }); this.processo.postMessage({ id, acao, dados }); });
  },
  async ligar() {
    const c = config.ler();
    const segredos = config.lerSegredos();
    if (!c.computador || this.processo) return;
    if (!segredos?.chave) { this.erro = 'A chave deste computador não abre mais. Conecte de novo em Integrações.'; mudou(); return; }
    const processo = utilityProcess.fork(path.join(__dirname, '..', 'local', 'processo.js'), [], { serviceName: 'Gym System - programa local' });
    this.processo = processo;
    processo.on('message', (m) => {
      if (m.evento === 'situacao') { this.situacao = { ...this.situacao, ...m.situacao }; mudou(); return; }
      const e = this.espera.get(m.id);
      this.espera.delete(m.id);
      if (m.ok) e?.ok(m.resultado); else e?.falha(Object.assign(new Error(m.erro), { code: m.code }));
    });
    processo.once('exit', () => {
      for (const e of this.espera.values()) e.falha(new Error('O programa local reiniciou. Tente de novo.'));
      this.espera.clear();
      if (this.processo !== processo) return;
      this.processo = null;
      if (saindo) return;
      // Caiu sozinho: volta em segundos, e mais devagar se insistir em cair.
      this.tentativas += 1;
      setTimeout(() => this.ligar(), Math.min(60000, 1000 * 2 ** this.tentativas));
    });
    try {
      this.situacao = await this.pedir('ligar', {
        pasta: path.join(app.getPath('userData'), 'local'), chaveBanco: segredos.chaveBanco, chave: segredos.chave, api: c.api, unidadeId: c.computador.unidade_id,
        versao: VERSAO, sistema: `${process.platform === 'win32' ? 'Windows' : process.platform} ${process.getSystemVersion()}`, porta: c.porta, rede: c.rede,
      });
      this.erro = this.situacao.erro_porta;
      setTimeout(() => { this.tentativas = 0; }, 60000).unref?.();
    } catch (erro) { this.erro = erro.message; }
    mudou();
  },
  async desligar() {
    const p = this.processo;
    if (!p) return;
    await Promise.race([this.pedir('desligar').catch(() => {}), new Promise((r) => { setTimeout(r, 5000); })]);
    this.processo = null; this.situacao = null;
    p.kill();
  },
};

// ---------- Janela ----------

function estado() {
  const c = config.ler();
  return {
    modo, versao: VERSAO, endereco: c.endereco, carregado, sem_internet_desde: semInternetDesde, voltou,
    computador: c.computador, operador, erro: programa.erro, programa: programa.situacao, atualizacao,
  };
}

function mudou() {
  if (saindo) return;
  if (local && !local.webContents.isDestroyed()) local.webContents.send('local:estado', estado());
  montarBandeja();
}

function arrumar() {
  if (!janela) return;
  const { width, height } = janela.getContentBounds();
  const alturas = { configurar: height, entrada: height, faixa: ALTURA_FAIXA, sistema: 0 };
  const h = alturas[modo] ?? height;
  local.setVisible(h > 0);
  local.setBounds({ x: 0, y: 0, width, height: Math.max(h, 1) });
  sistema.setVisible(h < height);
  sistema.setBounds({ x: 0, y: h, width, height: Math.max(height - h, 1) });
}

function escolherModo() {
  const c = config.ler();
  const antes = modo;
  if (!c.endereco) modo = 'configurar';
  else if (entradaPedida || (semInternetDesde && !carregado)) modo = 'entrada';
  else if (semInternetDesde || voltou) modo = 'faixa';
  else modo = 'sistema';
  arrumar();
  if (modo !== antes) (modo === 'sistema' || modo === 'faixa' ? sistema : local).webContents.focus();
  mudou();
}

function abrirSistema() {
  carregado = false;
  sistema.webContents.loadURL(`${config.ler().endereco}/`).catch(() => {});
}

function mostrar() {
  if (!janela) return criarJanela();
  if (janela.isMinimized()) janela.restore();
  janela.show(); janela.focus();
  return undefined;
}

function abrirFora(url) {
  // So paginas da web e e-mail, no navegador da pessoa.
  if (/^(https:|mailto:)/i.test(url)) shell.openExternal(url).catch(() => {});
}

function criarJanela(escondida = false) {
  const c = config.ler();
  janela = new BaseWindow({
    width: 1366, height: 820, ...(c.janela || {}), minWidth: 420, minHeight: 560, show: false, title: 'Gym System', backgroundColor: '#f6f7fa', icon: icone('icone.png'), autoHideMenuBar: true,
  });
  const seguranca = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: false, spellcheck: false, devTools: !app.isPackaged };
  sistema = new WebContentsView({ webPreferences: { ...seguranca, partition: 'persist:sistema', preload: path.join(__dirname, 'ponte-sistema.js') } });
  local = new WebContentsView({ webPreferences: { ...seguranca, partition: 'local', preload: path.join(__dirname, 'ponte-local.js') } });
  sistema.setBackgroundColor('#f6f7fa');
  janela.contentView.addChildView(sistema);
  janela.contentView.addChildView(local);

  const w = sistema.webContents;
  w.on('did-finish-load', () => { if (doSistema(w.getURL())) { carregado = !semInternetDesde; escolherModo(); } });
  w.on('did-fail-load', (_e, codigo, _d, _url, principal) => { if (principal && codigo !== -3) { carregado = false; conferirInternet(); } });
  w.on('render-process-gone', () => { carregado = false; setTimeout(abrirSistema, 1000); });
  local.webContents.loadURL(`${LOCAL}/local.html`);

  janela.on('resize', arrumar);
  janela.on('close', (e) => {
    if (!janela.isMinimized() && !janela.isMaximized()) config.mudar({ janela: janela.getBounds() });
    if (saindo || !config.ler().computador) { if (!saindo) app.quit(); return; }
    // Com o programa local ligado, fechar a janela so esconde: a catraca depende dele.
    e.preventDefault();
    janela.hide();
    if (!config.ler().avisou_bandeja && Notification.isSupported()) {
      new Notification({ title: 'O Gym System continua ligado', body: 'A entrada depende dele. Para abrir de novo, clique no ícone perto do relógio.' }).show();
      config.mudar({ avisou_bandeja: true });
    }
  });
  janela.on('closed', () => { janela = null; });
  escolherModo();
  // Confere a internet antes: sem ela, as telas guardadas pelo navegador abririam
  // uma casca que nao faz login. Quem abre o sistema e conferirInternet.
  w.loadURL('about:blank');
  conferirInternet();
  if (!escondida) janela.show();
}

// ---------- Internet ----------

let conferindo = null;
function conferirInternet() {
  const { api } = config.ler();
  if (!api) return Promise.resolve();
  conferindo ||= (async () => {
    const ok = Boolean(await perguntar((u, o) => net.fetch(u, o), api));
    conferindo = null;
    if (ok) {
      falhas = 0;
      if (semInternetDesde) {
        semInternetDesde = null;
        voltou = Date.now();
        setTimeout(() => { voltou = null; escolherModo(); }, 8000);
        programa.pedir('sincronizar').then((s) => { programa.situacao = { ...programa.situacao, ...s }; mudou(); }).catch(() => {});
      }
      if (!carregado && !sistema?.webContents.isLoading()) abrirSistema();
    } else {
      falhas += 1;
      // Duas falhas seguidas, para uma oscilacao nao assustar ninguem.
      if (!semInternetDesde && (falhas >= 2 || !carregado)) semInternetDesde = Date.now();
    }
    if (janela) escolherModo();
  })();
  return conferindo;
}

// ---------- Bandeja ----------

const hora = (iso) => (iso ? new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—');
function montarBandeja() {
  if (!bandeja) return;
  const c = config.ler();
  const s = programa.situacao;
  const linha = !c.computador ? 'Entrada sem internet: não conectada' : programa.erro || { online: `Pronto para queda · copiado às ${hora(s?.sincronizada_em)}`, offline: 'Sem internet · decidindo por aqui', conectando: 'Conectando…', cancelado: 'Este computador foi desconectado', recusado: 'A central recusou este computador' }[s?.ligacao] || 'Iniciando…';
  const marcar = (campo, depois) => (item) => { config.mudar({ [campo]: item.checked }); depois?.(); };
  bandeja.setToolTip(`Gym System\n${linha}`.slice(0, 127));
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir o Gym System', click: mostrar },
    { label: 'Entrada sem internet', enabled: Boolean(c.computador), click: () => { entradaPedida = true; mostrar(); escolherModo(); } },
    { type: 'separator' },
    { label: linha.slice(0, 80), enabled: false },
    ...(s?.pendentes ? [{ label: `${s.pendentes} ${s.pendentes === 1 ? 'entrada' : 'entradas'} para enviar`, enabled: false }] : []),
    { type: 'separator' },
    { label: 'Abrir junto com o Windows', type: 'checkbox', checked: c.abrir_com_windows, click: marcar('abrir_com_windows', inicioComWindows) },
    { label: `Receber equipamentos da rede (porta ${c.porta})`, type: 'checkbox', checked: c.rede, enabled: Boolean(c.computador), click: marcar('rede', async () => { await programa.desligar(); programa.ligar(); }) },
    { label: atualizacao === 'pronta' ? 'Reiniciar para atualizar' : 'Procurar atualização', enabled: app.isPackaged, click: () => (atualizacao === 'pronta' ? instalarAtualizacao() : procurarAtualizacao()) },
    { label: 'Trocar o endereço do sistema', enabled: !c.computador, click: () => { config.mudar({ endereco: null, api: null }); mostrar(); escolherModo(); } },
    { type: 'separator' },
    { label: `Versão ${VERSAO}`, enabled: false },
    { label: 'Sair', click: () => app.quit() },
  ]));
}

function inicioComWindows() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  app.setLoginItemSettings({ openAtLogin: config.ler().abrir_com_windows && Boolean(config.ler().computador), args: ['--escondido'] });
}

// ---------- Atualizacao do aplicativo ----------

let atualizador = null;
function procurarAtualizacao() {
  if (!app.isPackaged) return;
  if (!atualizador) {
    atualizador = require('electron-updater').autoUpdater;
    atualizador.autoDownload = true;
    // Nunca reinicia sozinho com a academia aberta: instala ao sair, ou quando
    // alguem clica em "Reiniciar para atualizar".
    atualizador.autoInstallOnAppQuit = true;
    atualizador.on('update-downloaded', () => { atualizacao = 'pronta'; mudou(); });
    atualizador.on('error', () => {});
  }
  atualizador.checkForUpdates().catch(() => {});
}
async function instalarAtualizacao() { saindo = true; await programa.desligar(); atualizador.quitAndInstall(true, true); }

// ---------- Pedidos das telas ----------

function atender(canal, permitido, fn) {
  ipcMain.handle(canal, async (evento, dados) => {
    if (!permitido(evento)) return { ok: false, erro: 'Pedido nao autorizado' };
    try { return { ok: true, resultado: await fn(dados) }; } catch (erro) { return { ok: false, erro: erro.message, code: erro.code || null }; }
  });
}
const daTelaDoSistema = (e) => e.sender === sistema?.webContents && e.senderFrame === sistema.webContents.mainFrame && doSistema(e.senderFrame.url);
const daTelaLocal = (e) => e.sender === local?.webContents && e.senderFrame === local.webContents.mainFrame && e.senderFrame.url.startsWith(`${LOCAL}/`);

const resumo = () => {
  const c = config.ler().computador;
  return { versao: VERSAO, computador: c ? { id: c.id, nome: c.nome, unidade_id: c.unidade_id } : null, erro: programa.erro, programa: programa.situacao, porta: config.ler().porta, rede: config.ler().rede };
};

atender('sistema:situacao', daTelaDoSistema, resumo);
atender('sistema:conectar', daTelaDoSistema, async ({ id, nome, chave, unidade_id: unidadeId } = {}) => {
  if (!/^gp_[0-9a-f]{40,128}$/.test(chave || '') || !Number.isInteger(id) || !Number.isInteger(unidadeId)) throw new Error('Dados de conexão inválidos');
  await programa.desligar();
  config.guardarSegredos({ chave });
  config.mudar({ computador: { id, nome: String(nome).slice(0, 60), unidade_id: unidadeId } });
  inicioComWindows();
  await programa.ligar();
  if (programa.erro && !programa.situacao) throw new Error(programa.erro);
  return resumo();
});
atender('sistema:desconectar', daTelaDoSistema, async () => {
  await programa.desligar();
  programa.erro = null;
  config.mudar({ computador: null });
  inicioComWindows();
  mudou();
  return resumo();
});
atender('sistema:sessao', daTelaDoSistema, (nome) => { if (typeof nome === 'string' && nome.trim()) operador = nome.trim().slice(0, 80); return true; });

atender('local:estado', daTelaLocal, estado);
atender('local:configurar', daTelaLocal, async (texto) => {
  const achado = await descobrir(texto, (u, o) => net.fetch(u, o));
  config.mudar({ endereco: achado.endereco, api: achado.api });
  semInternetDesde = null; falhas = 0;
  abrirSistema(); escolherModo();
  return achado;
});
atender('local:mostrar', daTelaLocal, (qual) => { entradaPedida = qual === 'entrada'; escolherModo(); return true; });
atender('local:tentar', daTelaLocal, async () => { falhas = 1; await conferirInternet(); return !semInternetDesde; });
atender('local:buscar', daTelaLocal, (termo) => programa.pedir('buscar', termo));
atender('local:registrar', daTelaLocal, (dados) => programa.pedir('registrar', dados));
atender('local:liberar', daTelaLocal, (dados) => programa.pedir('liberar', dados));
atender('local:ultimas', daTelaLocal, () => programa.pedir('ultimas'));

// ---------- Regras para qualquer pagina ----------

app.on('web-contents-created', (_e, w) => {
  w.setWindowOpenHandler(({ url }) => { abrirFora(url); return { action: 'deny' }; });
  const travar = (e, url) => {
    if (w === sistema?.webContents && doSistema(url)) return;
    e.preventDefault();
    if (w === sistema?.webContents) abrirFora(url);
  };
  w.on('will-navigate', (e) => travar(e, e.url));
  w.on('will-redirect', (e) => { if (e.isMainFrame) travar(e, e.url); });
  w.on('will-attach-webview', (e) => e.preventDefault());
});

function permissoes(s, liberadas = []) {
  const pode = (w, permissao) => liberadas.includes(permissao) && w === sistema?.webContents;
  s.setPermissionRequestHandler((w, permissao, responder) => responder(pode(w, permissao)));
  s.setPermissionCheckHandler((w, permissao) => pode(w, permissao));
}

function servirTelasLocais() {
  session.fromPartition('local').protocol.handle('gym-local', ({ url }) => {
    const { host, pathname } = new URL(url);
    const arquivo = host === 'app' && Object.hasOwn(ARQUIVOS_LOCAIS, pathname) ? ARQUIVOS_LOCAIS[pathname] : null;
    if (!arquivo) return new Response(null, { status: 404 });
    return new Response(fs.readFileSync(path.join(__dirname, arquivo[0])), { headers: { 'Content-Type': `${arquivo[1]}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff' } });
  });
}

// ---------- Partida ----------

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', mostrar);
  app.on('window-all-closed', () => {});
  app.on('before-quit', (e) => {
    if (saindo) return;
    e.preventDefault();
    saindo = true;
    programa.desligar().finally(() => app.quit());
  });
  app.whenReady().then(() => {
    permissoes(session.defaultSession);
    permissoes(session.fromPartition('local'));
    permissoes(session.fromPartition('persist:sistema'), ['clipboard-sanitized-write', 'fullscreen']);
    servirTelasLocais();
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'Exibir', submenu: [
        { label: 'Recarregar', accelerator: 'F5', click: () => { if (config.ler().endereco) abrirSistema(); } },
        { label: 'Aumentar', accelerator: 'CommandOrControl+=', click: () => { const w = sistema.webContents; w.setZoomLevel(Math.min(3, w.getZoomLevel() + 0.5)); } },
        { label: 'Diminuir', accelerator: 'CommandOrControl+-', click: () => { const w = sistema.webContents; w.setZoomLevel(Math.max(-3, w.getZoomLevel() - 0.5)); } },
        { label: 'Tamanho normal', accelerator: 'CommandOrControl+0', click: () => sistema.webContents.setZoomLevel(0) },
        { label: 'Tela cheia', accelerator: 'F11', click: () => janela.setFullScreen(!janela.isFullScreen()) },
        ...(app.isPackaged ? [] : [{ label: 'Ferramentas', accelerator: 'F12', click: () => sistema.webContents.openDevTools({ mode: 'detach' }) }]),
      ] },
      { label: 'Editar', submenu: [{ label: 'Recortar', role: 'cut' }, { label: 'Copiar', role: 'copy' }, { label: 'Colar', role: 'paste' }, { label: 'Selecionar tudo', role: 'selectAll' }] },
    ]));
    bandeja = new Tray(icone(process.platform === 'win32' ? 'icone.ico' : 'bandeja.png'));
    bandeja.on('click', mostrar);
    criarJanela(process.argv.includes('--escondido'));
    programa.ligar();
    inicioComWindows();
    const passo = TESTE ? 1500 : 15000;
    setInterval(conferirInternet, passo);
    powerMonitor.on('resume', () => { conferirInternet(); programa.pedir('sincronizar').catch(() => {}); });
    procurarAtualizacao();
    setInterval(procurarAtualizacao, 6 * 60 * 60 * 1000);
  });
}
