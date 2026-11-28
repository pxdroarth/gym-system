// L04 · Correção do meio registrado (sublote F, decisões de 28/11/2026).
// Roda sobre o SQLite descartável do runner (smoke-sqlite.ps1 -Playwright).
const { test, expect } = require('@playwright/test');
const { loginByUi } = require('../fixtures/auth');

const api = process.env.PLAYWRIGHT_API_URL;
const password = process.env.SEED_DEV_PASSWORD;
const run = Date.now().toString(36);
const zero = { dinheiro: 0, pix: 0, cartao_credito: 0, cartao_debito: 0, transferencia: 0 };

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
const corpo = async (r) => { const b = await r.json(); return b.data || b; };

test.describe('Correção do meio registrado', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');

  let owner; let financeiro; let recepcao;
  test.beforeAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    owner = await apiLogin(request, 'owner');
    financeiro = await apiLogin(request, 'financeiro');
    recepcao = await apiLogin(request, 'recepcao');
    await request.dispose();
  });

  test('admin corrige pelo perfil o Pix que foi dinheiro e o caixa encerrado fica sem diferença', async ({ page, request }) => {
    const planos = await corpo(await request.get(`${api}/planos`, { headers: owner.headers() }));
    const plano = planos.find((p) => Number(p.duracao_em_dias) === 30 && !Number(p.compartilhado));
    const aluno = await corpo(await request.post(`${api}/alunos`, { headers: owner.headers(), data: { nome: `E2E F Aluno ${run}`, data_nascimento: '1990-01-01', plano_id: plano.id, dia_vencimento: 10, status: 'ativo' } }));
    const mens = await corpo(await request.post(`${api}/mensalidades`, { headers: owner.headers(), data: { aluno_id: aluno.id, plano_id: plano.id, vencimento: hoje(), valor_cobrado: 100 } }));
    expect((await request.patch(`${api}/caixa/politica`, { headers: owner.headers(), data: { caixa_obrigatorio: true } })).status()).toBe(200);
    try {
      const caixa = await (await request.post(`${api}/caixa/abrir`, { headers: recepcao.headers(), data: { troco_inicial: 0 } })).json();
      const pag = await request.post(`${api}/pagamentos`, { headers: recepcao.headers(), data: { mensalidade_id: mens.id, valor_pago: 40, forma_pagamento: 'pix' } });
      expect(pag.status()).toBe(201);
      const enc = await (await request.post(`${api}/caixa/${caixa.id}/encerrar`, { headers: recepcao.headers(), data: { contagem: { ...zero, dinheiro: 40 } } })).json();
      expect(enc.tem_diferenca).toBe(true);

      await signIn(page, 'admin.academia');
      await page.goto(`/alunos/${aluno.id}`);
      await page.getByRole('tab', { name: 'Mensalidades' }).or(page.getByRole('button', { name: 'Mensalidades', exact: true })).first().click();
      await page.getByTestId(`pagamentos-mensalidade-${mens.id}`).click();
      const tabela = page.getByRole('table', { name: 'Pagamentos da mensalidade' });
      await expect(tabela).toContainText('Pix');
      await tabela.getByRole('button', { name: 'Corrigir meio' }).click();
      const dialog = page.getByRole('dialog', { name: /Corrigir meio do pagamento/ });
      await dialog.getByLabel('Meio correto').selectOption('dinheiro');
      await dialog.getByRole('button', { name: 'Corrigir meio' }).click();
      await expect(dialog.getByRole('alert')).toContainText('Informe o motivo');
      await dialog.getByLabel('Motivo da correção').fill('Aluno pagou em dinheiro');
      const corrigir = watchResponse(page, 'POST', '/correcoes-meio');
      await dialog.getByRole('button', { name: 'Corrigir meio' }).click();
      const resposta = await corrigir;
      expect(resposta.status()).toBe(201);
      expect(resposta.request().postDataJSON()).toMatchObject({ tipo: 'pagamento', meio: 'dinheiro', motivo: 'Aluno pagou em dinheiro' });
      await expect(page.getByText('O caixa foi recalculado e ficou sem diferença')).toBeVisible();
      await expect(tabela).toContainText('Dinheiro');
      const depois = await (await request.get(`${api}/caixa/${caixa.id}`, { headers: owner.headers() })).json();
      expect(depois.tem_diferenca).toBe(false);
      expect(depois.recalculos).toHaveLength(1);
    } finally {
      await request.patch(`${api}/caixa/politica`, { headers: owner.headers(), data: { caixa_obrigatorio: false } });
    }
  });

  test('admin redistribui os meios de uma venda no mesmo total', async ({ page, request }) => {
    const r = await request.post(`${api}/produtos`, { headers: owner.headers(), multipart: { nome: `E2E F Produto ${run}`, preco: '7.5', estoque: '10' } });
    const produto = await r.json();
    const venda = await (await request.post(`${api}/vendas-produtos`, { headers: recepcao.headers(), data: { produto_id: produto.id, quantidade: 2, pagamentos: [{ meio: 'pix', valor: 15 }] } })).json();
    await signIn(page, 'admin.academia');
    await page.getByRole('link', { name: 'Vendas', exact: true }).click();
    const linha = page.locator(`tr[data-venda-id="${venda.id}"]`);
    await linha.getByRole('button', { name: 'Corrigir meio' }).click();
    const dialog = page.getByRole('dialog', { name: `Corrigir meio da venda #${venda.id}` });
    await expect(dialog.getByLabel('Meio 1')).toHaveValue('pix');
    await expect(dialog.getByLabel('Valor 1 (R$)')).toHaveValue('15,00');
    await dialog.getByLabel('Meio 1').selectOption('dinheiro');
    await dialog.getByLabel('Valor 1 (R$)').fill('5');
    await dialog.getByRole('button', { name: 'Adicionar meio' }).click();
    await dialog.getByLabel('Meio 2').selectOption('pix');
    await dialog.getByLabel('Valor 2 (R$)').fill('10');
    await dialog.getByLabel('Motivo da correção').fill('Cliente pagou parte em dinheiro');
    const corrigir = watchResponse(page, 'POST', '/correcoes-meio');
    await dialog.getByRole('button', { name: 'Corrigir meio' }).click();
    expect((await corrigir).status()).toBe(201);
    await expect(linha.getByTestId('venda-meios')).toContainText('Dinheiro R$ 5,00 · Pix R$ 10,00');
  });

  test('financeiro corrige o meio de uma baixa de conta', async ({ page, request }) => {
    const descricao = `E2E F conta ${run}`;
    const r = await request.post(`${api}/contas-financeiras`, { headers: financeiro.headers(), data: { descricao, tipo: 'despesa', valor: 80, data_lancamento: hoje(), status: 'pago', meio_baixa: 'pix' } });
    const { id } = await r.json();
    await signIn(page, 'financeiro');
    await page.goto('/financeiro/contas-financeiras');
    await page.getByLabel('Descrição').fill(descricao);
    const linha = page.locator('tr', { hasText: descricao });
    await expect(linha.getByTestId(`baixa-${id}`)).toContainText('Pix');
    await linha.getByRole('button', { name: 'Corrigir meio' }).click();
    const dialog = page.getByRole('dialog', { name: `Corrigir meio da baixa: ${descricao}` });
    await dialog.getByLabel('Meio correto').selectOption('boleto');
    await dialog.getByLabel('Motivo da correção').fill('Conta paga por boleto');
    await dialog.getByRole('button', { name: 'Corrigir meio' }).click();
    await expect(linha.getByTestId(`baixa-${id}`)).toContainText('Boleto');
  });

  test('recepção não vê a correção e o modal cabe no celular', async ({ page, request }) => {
    const descricao = `E2E F conta celular ${run}`;
    await request.post(`${api}/contas-financeiras`, { headers: financeiro.headers(), data: { descricao, tipo: 'despesa', valor: 30, data_lancamento: hoje(), status: 'pago' } });
    const r = await request.post(`${api}/correcoes-meio`, { headers: recepcao.headers(), data: { tipo: 'pagamento', registro_id: 1, meio: 'pix', motivo: 'tentativa' } });
    expect(r.status()).toBe(403);
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, 'financeiro');
    await page.goto('/financeiro/contas-financeiras');
    await page.getByLabel('Descrição').fill(descricao);
    const linha = page.locator('tr', { hasText: descricao });
    await linha.getByRole('button', { name: 'Corrigir meio' }).click();
    const dialog = page.getByRole('dialog', { name: /Corrigir meio da baixa/ });
    await expect(dialog.getByLabel('Evidência do meio')).toBeVisible();
    const larguras = await dialog.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(larguras.scroll).toBeLessThanOrEqual(larguras.client + 1);
    await page.screenshot({ path: 'tests/e2e/results/l04f-corrigir-meio-celular.png' });
  });
});
