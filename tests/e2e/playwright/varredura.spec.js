// L05 · Varredura de telas por perfil.
// Cada perfil da operação abre todas as rotas do menu. O teste falha com erro
// de JavaScript na página ou resposta 5xx da API, e registra em
// tests/e2e/results/varredura.json os erros de console e as recusas (403)
// que a tela disparou, para revisão.
// Roda sobre o SQLite descartável do runner (smoke-sqlite.ps1 -Playwright).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { loginByUi } = require('../fixtures/auth');

const api = process.env.PLAYWRIGHT_API_URL;
const password = process.env.SEED_DEV_PASSWORD;

const ROTAS = [
  '/dashboard', '/acessos', '/relatorios', '/alunos', '/alunos/novo', '/alunos/:id', '/alunos/editar/:id',
  '/planos', '/planos/associacoes', '/produtos', '/vendas-produtos', '/caixa', '/usuarios-internos',
  '/historico-atividades', '/tenant/overview', '/financeiro', '/financeiro/contas-financeiras',
  '/financeiro/plano-contas', '/financeiro/estornos-venda', '/financeiro/estornos-pagamento',
  '/financeiro/estornos-baixa', '/financeiro/caixas', '/financeiro/fechamento', '/configuracoes', '/solicitacoes-aluno',
  '/financeiro/contas-financeiras?ver=recorrentes', '/financeiro/contas-financeiras?ver=fornecedores',
  '/relatorios/inadimplencia', '/relatorios/ausentes', '/relatorios/frequencia', '/relatorios/vendas',
  '/relatorios/receita-por-plano', '/relatorios/despesas-por-categoria', '/relatorios/contas-a-pagar',
  '/relatorios/caixa', '/rotinas',
];
const PERFIS = ['owner', 'admin.academia', 'gestor', 'financeiro', 'recepcao', 'operador'];
const relatorio = {};

test.describe('Varredura de telas por perfil', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');

  let alunoId;
  test.beforeAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    const r = await request.post(`${api}/auth/login`, { data: { login: 'owner', senha: password } });
    const { data } = await r.json();
    const matriz = data.usuario.allowedUnits.find((u) => u.codigo === 'matriz');
    const alunos = await (await request.get(`${api}/alunos?perPage=1`, { headers: { Authorization: `Bearer ${data.token}`, 'X-Unit-Id': String(matriz.id) } })).json();
    alunoId = (alunos.data || alunos)[0].id;
    await request.dispose();
  });

  test.afterAll(() => {
    const destino = path.join('tests', 'e2e', 'results', 'varredura.json');
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, JSON.stringify(relatorio, null, 2));
  });

  for (const perfil of PERFIS) {
    test(`perfil ${perfil} abre todas as telas sem erro`, async ({ page }) => {
      test.setTimeout(180000);
      const achados = { erros_js: [], respostas_5xx: [], recusas_403: [], console: [], redirecionadas: [], vazias: [] };
      let rotaAtual = '';
      page.on('pageerror', (e) => achados.erros_js.push({ rota: rotaAtual, erro: e.message.slice(0, 300) }));
      page.on('console', (m) => {
        if (m.type() === 'error') achados.console.push({ rota: rotaAtual, msg: m.text().slice(0, 200) });
      });
      page.on('response', (r) => {
        if (!r.url().startsWith(api)) return;
        const rota = `${r.request().method()} ${new URL(r.url()).pathname}`;
        if (r.status() >= 500) achados.respostas_5xx.push({ rota: rotaAtual, api: rota, status: r.status() });
        if (r.status() === 403) achados.recusas_403.push({ rota: rotaAtual, api: rota });
      });

      await page.goto('/login');
      await loginByUi(page, { login: perfil, password });
      await expect(page).toHaveURL(/\/dashboard$/);

      for (const modelo of ROTAS) {
        rotaAtual = modelo.replace(':id', String(alunoId));
        await page.goto(rotaAtual);
        await page.waitForLoadState('networkidle').catch(() => {});
        const { pathname, search } = new URL(page.url());
        const url = pathname + search;
        if (url !== rotaAtual) achados.redirecionadas.push({ rota: rotaAtual, para: url });
        const texto = (await page.locator('main').first().innerText().catch(() => '')).trim();
        if (texto.length < 20) achados.vazias.push({ rota: rotaAtual, texto: texto.slice(0, 80) });
      }
      // Recusas repetidas na mesma rota contam uma vez.
      achados.recusas_403 = [...new Map(achados.recusas_403.map((x) => [`${x.rota}|${x.api}`, x])).values()];
      achados.console = [...new Map(achados.console.map((x) => [`${x.rota}|${x.msg}`, x])).values()];
      relatorio[perfil] = achados;

      expect.soft(achados.erros_js, 'erros de JavaScript').toEqual([]);
      expect.soft(achados.respostas_5xx, 'respostas 5xx da API').toEqual([]);
      // A tela recusa antes de chamar a API. A exceção são os relatórios abertos
      // direto pela URL: quem decide é o servidor.
      expect.soft(achados.recusas_403.filter((x) => !x.rota.startsWith('/relatorios/')), 'recusas 403').toEqual([]);
    });
  }
});
