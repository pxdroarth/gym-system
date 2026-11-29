// L04 · Estorno de baixa em mês fechado vira ajuste no mês atual
// (sublote G, decisão 5 de 16/11/2026 e decisões de 28/11/2026).
// Roda sobre o SQLite descartável do runner (smoke-sqlite.ps1 -Playwright).
// Usa contas de junho e julho de 2021 (meses sem movimento), fecha esses meses
// e os reabre ao final.
const { test, expect } = require('@playwright/test');
const { loginByUi } = require('../fixtures/auth');

const api = process.env.PLAYWRIGHT_API_URL;
const password = process.env.SEED_DEV_PASSWORD;
const run = Date.now().toString(36);
let seq = 0;

function watchResponse(page, method, pattern) {
  return page.waitForResponse((response) => response.request().method() === method
    && (typeof pattern === 'string' ? new URL(response.url()).pathname === pattern : pattern.test(new URL(response.url()).pathname)));
}

async function signIn(page, login) {
  await page.goto('/login');
  const response = watchResponse(page, 'POST', '/auth/login');
  await loginByUi(page, { login, password });
  expect((await response).ok()).toBe(true);
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function apiLogin(request, login) {
  const response = await request.post(`${api}/auth/login`, { data: { login, senha: password } });
  expect(response.ok()).toBe(true);
  const { data } = await response.json();
  const matriz = data.usuario.allowedUnits.find((unit) => unit.codigo === 'matriz');
  return { user: data.usuario, headers: () => ({ Authorization: `Bearer ${data.token}`, 'X-Unit-Id': String(matriz.id) }) };
}

const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dataBr = (iso) => iso.split('-').reverse().join('/');
const MESES = [[2021, 6], [2021, 7]];

test.describe('Estorno de baixa com mês fechado', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');
  test.describe.configure({ mode: 'serial' });

  let owner; let admin; let financeiro;
  const pedidos = {};

  test.beforeAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    owner = await apiLogin(request, 'owner');
    admin = await apiLogin(request, 'admin.academia');
    financeiro = await apiLogin(request, 'financeiro');
    async function pedido(chave, data, tipo, valor, meio) {
      seq += 1;
      const descricao = `E2E G conta ${seq} ${run}`;
      const c = await request.post(`${api}/contas-financeiras`, { headers: financeiro.headers(), data: { descricao, tipo, valor, data_lancamento: data, status: 'pago', meio_baixa: meio } });
      expect(c.status()).toBe(201);
      const id = (await c.json()).id;
      const s = await request.post(`${api}/contas-financeiras/${id}/estornos-baixa`, { headers: financeiro.headers(), data: { motivo: 'Baixa em duplicidade' } });
      const e = (await s.json()).id;
      expect((await request.post(`${api}/contas-financeiras/estornos-baixa/${e}/aprovar`, { headers: admin.headers() })).status()).toBe(200);
      pedidos[chave] = { id, descricao, pedido: e };
    }
    await pedido('despesa', '2021-06-10', 'despesa', 150, 'pix');
    await pedido('receita', '2021-06-20', 'receita', 80, 'boleto');
    await pedido('celular', '2021-07-05', 'despesa', 40, 'dinheiro');
    for (const [ano, mes] of MESES) {
      expect((await request.post(`${api}/fechamento-mensal/${ano}/${mes}/fechar`, { headers: owner.headers() })).status()).toBe(200);
    }
    await request.dispose();
  });

  test.afterAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    for (const [ano, mes] of MESES) {
      await request.post(`${api}/fechamento-mensal/${ano}/${mes}/reabrir`, { headers: owner.headers(), data: { motivo: 'E2E G: fim do teste' } });
    }
    await request.dispose();
  });

  async function abrirPedido(page, { descricao, pedido }) {
    await page.goto('/financeiro/estornos-baixa');
    await page.getByRole('button', { name: 'Aguardando execução', exact: true }).click();
    const row = page.locator(`tr[data-estorno-baixa-id="${pedido}"]`);
    await expect(row).toContainText(descricao);
    await row.getByRole('button', { name: 'Abrir' }).click();
    return page.getByRole('dialog', { name: `Estorno da baixa: ${descricao}` });
  }

  test('financeiro estorna despesa de mês fechado com ajuste e a baixa original fica riscada', async ({ page, request }) => {
    const p = pedidos.despesa;
    const kpiAntes = await (await request.get(`${api}/dashboard/financeiro/kpis?periodo=mensal`, { headers: owner.headers() })).json();
    await signIn(page, 'financeiro');
    const dialog = await abrirPedido(page, p);
    await expect(dialog.getByRole('list', { name: 'Pedidos de estorno de baixa' })).toContainText('Mês fechado (06/2021)');
    const form = dialog.getByRole('form', { name: 'Executar estorno da baixa' });
    await expect(form.getByTestId('aviso-ajuste')).toContainText('A baixa original fica preservada');
    await expect(form.getByLabel('Meio do ajuste')).toHaveValue('pix');
    await form.getByRole('button', { name: 'Executar estorno com ajuste' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Informe se o valor continua devido');
    await form.getByLabel('Não, só lançar o ajuste').check();
    await form.getByLabel('Confirmo o ajuste no mês atual, preservando a baixa do mês fechado').check();
    const executar = watchResponse(page, 'POST', `/contas-financeiras/estornos-baixa/${p.pedido}/executar`);
    await form.getByRole('button', { name: 'Executar estorno com ajuste' }).click();
    const resposta = await executar;
    expect(resposta.status()).toBe(200);
    expect(resposta.request().postDataJSON()).toEqual({ valor_continua_devido: false, meio_ajuste: 'pix' });
    await expect(page.getByText('Ajuste lançado no mês atual em Estornos e ajustes.')).toBeVisible();
    await expect(dialog.getByTestId(`ajuste-${p.pedido}`)).toContainText(`Ajuste em ${dataBr(hoje())} · Pix · valor não devido`);
    await expect(dialog.getByTestId('baixa-atual')).toContainText('estornada com ajuste no mês atual');
    await expect(dialog.getByRole('button', { name: 'Solicitar estorno da baixa' })).toHaveCount(0);
    await page.screenshot({ path: 'tests/e2e/results/l04g-estorno-com-ajuste.png' });
    await dialog.getByRole('button', { name: 'Fechar modal' }).click();

    await page.goto('/financeiro/contas-financeiras');
    await page.getByLabel('Descrição').fill(p.descricao);
    const linha = page.locator(`tr[data-conta-id="${p.id}"]`);
    await expect(linha.getByTestId(`baixa-estornada-${p.id}`)).toHaveText(`Baixa estornada · ajuste em ${dataBr(hoje())}`);
    await expect(linha).toContainText('Pago');
    await expect(linha.getByRole('button', { name: 'Corrigir meio' })).toHaveCount(0);
    await expect(page.locator('tr', { hasText: `Estorno da baixa: ${p.descricao}` })).toHaveCount(0);

    const kpiDepois = await (await request.get(`${api}/dashboard/financeiro/kpis?periodo=mensal`, { headers: owner.headers() })).json();
    expect(Math.round((kpiDepois.estornos_ajustes.entradas - kpiAntes.estornos_ajustes.entradas) * 100)).toBe(15000);
    expect(kpiDepois.receitas_avulsas).toBe(kpiAntes.receitas_avulsas);
    await page.goto('/financeiro');
    await expect(page.getByTestId('estornos-ajustes')).toBeVisible();
    await expect(page.getByTestId('estornos-ajustes')).not.toHaveText(/R\$\s?0,00$/);
  });

  test('admin estorna receita com valor devido em outro meio e nasce uma conta pendente', async ({ page }) => {
    const p = pedidos.receita;
    await signIn(page, 'admin.academia');
    const dialog = await abrirPedido(page, p);
    const form = dialog.getByRole('form', { name: 'Executar estorno da baixa' });
    await form.getByLabel('Sim, criar uma conta pendente no mês atual').check();
    await form.getByLabel('Meio do ajuste').selectOption('pix');
    await form.getByLabel('Confirmo o ajuste no mês atual, preservando a baixa do mês fechado').check();
    await form.getByRole('button', { name: 'Executar estorno com ajuste' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Informe o motivo de usar outro meio');
    await form.getByLabel('Motivo de usar outro meio').fill('Boleto devolvido ao cliente por Pix');
    const executar = watchResponse(page, 'POST', `/contas-financeiras/estornos-baixa/${p.pedido}/executar`);
    await form.getByRole('button', { name: 'Executar estorno com ajuste' }).click();
    const resposta = await executar;
    expect(resposta.status()).toBe(200);
    expect(resposta.request().postDataJSON()).toEqual({ valor_continua_devido: true, meio_ajuste: 'pix', motivo_meio: 'Boleto devolvido ao cliente por Pix' });
    const { nova_conta: nova } = await resposta.json();
    await expect(dialog.getByTestId(`ajuste-${p.pedido}`)).toContainText(`Pix (Boleto devolvido ao cliente por Pix) · nova conta pendente #${nova.id}`);
    await dialog.getByRole('button', { name: 'Fechar modal' }).click();

    await page.goto('/financeiro/contas-financeiras');
    await page.getByLabel('Descrição').fill(p.descricao);
    await expect(page.locator(`tr[data-conta-id="${p.id}"]`).getByTestId(`baixa-estornada-${p.id}`)).toBeVisible();
    const novaLinha = page.locator(`tr[data-conta-id="${nova.id}"]`);
    await expect(novaLinha).toContainText('Pendente');
    await expect(novaLinha.getByRole('button', { name: 'Confirmar' })).toBeVisible();

    await page.goto('/financeiro/fechamento');
    const tabela = page.getByRole('table', { name: 'Conferência por meio do mês' });
    await expect(tabela.getByRole('columnheader', { name: 'Estornos e ajustes' })).toBeVisible();
    await expect(tabela.locator('tr[data-meio="pix"]')).toContainText('saída R$');
  });

  test('no celular o formulário do ajuste cabe na tela', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, 'financeiro');
    const dialog = await abrirPedido(page, pedidos.celular);
    const form = dialog.getByRole('form', { name: 'Executar estorno da baixa' });
    await expect(form.getByText('O valor continua devido?')).toBeVisible();
    await form.getByLabel('Meio do ajuste').selectOption('pix');
    await expect(form.getByLabel('Motivo de usar outro meio')).toBeVisible();
    const larguras = await dialog.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(larguras.scroll).toBeLessThanOrEqual(larguras.client + 1);
    await page.screenshot({ path: 'tests/e2e/results/l04g-ajuste-celular.png' });
  });
});
