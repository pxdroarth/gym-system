// L04 · Caixa do turno por operador (sublote E, decisões de 27/11/2026).
// Roda sobre o SQLite descartável do runner (smoke-sqlite.ps1 -Playwright).
// Liga a exigência de caixa na Matriz no início e desliga no fim, deixando os
// caixas do teste encerrados e conferidos para não afetar os demais testes.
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

test.describe('Caixa do turno', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');
  test.describe.configure({ mode: 'serial' });

  let owner; let admin; let recepcao; let mensalidadeId;

  test.beforeAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    owner = await apiLogin(request, 'owner');
    admin = await apiLogin(request, 'admin.academia');
    recepcao = await apiLogin(request, 'recepcao');
    const r = await request.patch(`${api}/caixa/politica`, { headers: owner.headers(), data: { caixa_obrigatorio: true } });
    expect(r.status()).toBe(200);
    const planos = await (await request.get(`${api}/planos`, { headers: owner.headers() })).json();
    const plano = (planos.data || planos).find((p) => Number(p.duracao_em_dias) === 30 && !Number(p.compartilhado));
    const aluno = await (await request.post(`${api}/alunos`, { headers: owner.headers(), data: { nome: `E2E Caixa ${run}`, data_nascimento: '1990-01-01', plano_id: plano.id, dia_vencimento: 10, status: 'ativo' } })).json();
    const m = await (await request.post(`${api}/mensalidades`, { headers: owner.headers(), data: { aluno_id: (aluno.data || aluno).id, plano_id: plano.id, vencimento: hoje(), valor_cobrado: 200 } })).json();
    mensalidadeId = (m.data || m).id;
    await request.dispose();
  });

  test.afterAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    const conferente = await apiLogin(request, 'admin.academia');
    const dono = await apiLogin(request, 'owner');
    const caixas = await (await request.get(`${api}/caixa`, { headers: dono.headers() })).json();
    for (const c of caixas.filter((x) => x.status === 'aberto')) {
      await request.post(`${api}/caixa/${c.id}/encerrar`, { headers: dono.headers(), data: { contagem: zero, motivo: 'E2E: limpeza' } });
    }
    const depois = await (await request.get(`${api}/caixa`, { headers: dono.headers() })).json();
    for (const c of depois.filter((x) => x.tem_diferenca && !x.conferido_em)) {
      const quem = String(c.operador_id) === String(conferente.user.id) ? dono : conferente;
      await request.post(`${api}/caixa/${c.id}/conferir`, { headers: quem.headers(), data: { explicacao: 'E2E: limpeza' } });
    }
    await request.patch(`${api}/caixa/politica`, { headers: dono.headers(), data: { caixa_obrigatorio: false } });
    await request.dispose();
  });

  test('recepção abre o caixa, recebe, faz sangria e encerra contando com diferença', async ({ page, request }) => {
    const semCaixa = await request.post(`${api}/pagamentos`, { headers: recepcao.headers(), data: { mensalidade_id: mensalidadeId, valor_pago: 30, forma_pagamento: 'dinheiro' } });
    expect(semCaixa.status()).toBe(409);
    expect((await semCaixa.json()).code).toBe('CAIXA_FECHADO');

    await signIn(page, 'recepcao');
    await page.getByRole('link', { name: 'Caixa', exact: true }).click();
    await expect(page.getByTestId('caixa-fechado')).toContainText('abra o caixa');
    const abrir = page.getByRole('form', { name: 'Abrir caixa' });
    await abrir.getByLabel('Troco inicial (R$)').fill('50');
    const aberto = watchResponse(page, 'POST', '/caixa/abrir');
    await abrir.getByRole('button', { name: 'Abrir caixa' }).click();
    expect((await aberto).status()).toBe(201);
    await expect(page.getByTestId('caixa-aberto')).toContainText('R$ 50,00');

    const pag = await request.post(`${api}/pagamentos`, { headers: recepcao.headers(), data: { mensalidade_id: mensalidadeId, valor_pago: 30, forma_pagamento: 'dinheiro' } });
    expect(pag.status()).toBe(201);
    await page.reload();
    await expect(page.getByTestId('caixa-aberto')).toContainText('Dinheiro 1');
    await expect(page.getByTestId('caixa-aberto')).not.toContainText('Esperado');

    const mov = page.getByRole('form', { name: 'Sangria ou reforço' });
    await mov.getByLabel('Valor (R$)').fill('20');
    await mov.getByLabel('Motivo').fill('Depósito no cofre');
    await mov.getByRole('button', { name: 'Registrar' }).click();
    const movimentos = page.getByRole('list', { name: 'Movimentos do caixa' });
    await expect(movimentos).toContainText('Sangria');
    await expect(movimentos).toContainText('Depósito no cofre');
    await expect(movimentos).toContainText('R$ 20,00');

    const enc = page.getByRole('form', { name: 'Encerrar caixa' });
    await enc.getByRole('button', { name: 'Encerrar caixa' }).click();
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Informe o valor de Dinheiro');
    await enc.getByLabel('Dinheiro (contado na gaveta)').fill('55');
    for (const rotulo of ['Pix (total do extrato)', 'Cartão de crédito (total da maquininha)', 'Cartão de débito (total da maquininha)', 'Transferência (total do extrato)']) {
      await enc.getByLabel(rotulo).fill('0');
    }
    const encerrar = watchResponse(page, 'POST', /\/caixa\/\d+\/encerrar$/);
    await enc.getByRole('button', { name: 'Encerrar caixa' }).click();
    expect((await encerrar).status()).toBe(200);
    const resultado = page.getByTestId('caixa-encerrado');
    await expect(resultado).toContainText('Diferença de -R$ 5,00');
    // Esperado em dinheiro: 50 de troco + 30 recebidos - 20 de sangria = 60.
    await expect(resultado.locator('tr[data-meio="dinheiro"]')).toContainText('R$ 60,00');
    await expect(resultado.locator('tr[data-meio="dinheiro"]')).toContainText('R$ 55,00');
    await expect(page.getByTestId('caixa-fechado')).toBeVisible();
    await page.screenshot({ path: 'tests/e2e/results/l04e-caixa-encerrado.png' });
  });

  test('financeiro confere a diferença pela fila de caixas e o fechamento reflete', async ({ page, request }) => {
    const [ano, mes] = hoje().split('-').map(Number);
    let situacao = await (await request.get(`${api}/fechamento-mensal/${ano}/${mes}`, { headers: admin.headers() })).json();
    expect(situacao.analise.inconsistencias.some((i) => i.tipo === 'caixa_diferenca_nao_conferida')).toBe(true);

    await signIn(page, 'financeiro');
    await page.goto('/financeiro/caixas');
    const linha = page.getByRole('table', { name: 'Caixas da unidade' }).locator('tr', { hasText: 'Diferença a conferir' }).first();
    await expect(linha).toContainText('-R$ 5,00');
    await linha.getByRole('button', { name: 'Abrir' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('table', { name: 'Resultado do caixa por meio' })).toContainText('R$ 60,00');
    await dialog.getByLabel('Explicação da diferença').fill('Troco dado a mais; recepção orientada');
    const conferir = watchResponse(page, 'POST', /\/caixa\/\d+\/conferir$/);
    await dialog.getByRole('button', { name: 'Conferir diferença' }).click();
    expect((await conferir).status()).toBe(200);
    await expect(dialog.getByTestId('conferencia-registrada')).toContainText('Troco dado a mais');

    situacao = await (await request.get(`${api}/fechamento-mensal/${ano}/${mes}`, { headers: admin.headers() })).json();
    expect(situacao.analise.inconsistencias.some((i) => i.tipo === 'caixa_diferenca_nao_conferida')).toBe(false);
  });

  test('gestor encerra o caixa esquecido aberto pela recepção, com motivo', async ({ page, request }) => {
    const r = await request.post(`${api}/caixa/abrir`, { headers: recepcao.headers(), data: { troco_inicial: 10 } });
    expect(r.status()).toBe(201);
    const caixa = await r.json();
    await signIn(page, 'gestor');
    await page.goto('/caixa');
    const lista = page.getByRole('list', { name: 'Caixas abertos de outras pessoas' });
    await lista.locator(`li[data-caixa-id="${caixa.id}"]`).getByRole('button', { name: 'Ver e encerrar' }).click();
    const dialog = page.getByRole('dialog');
    const form = dialog.getByRole('form', { name: 'Encerrar caixa de outra pessoa' });
    await form.getByLabel('Dinheiro (contado na gaveta)').fill('10');
    for (const rotulo of ['Pix (total do extrato)', 'Cartão de crédito (total da maquininha)', 'Cartão de débito (total da maquininha)', 'Transferência (total do extrato)']) {
      await form.getByLabel(rotulo).fill('0');
    }
    await form.getByRole('button', { name: 'Encerrar caixa' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Informe o motivo');
    await form.getByLabel('Motivo').fill('Recepção saiu sem encerrar');
    const enc = watchResponse(page, 'POST', `/caixa/${caixa.id}/encerrar`);
    await form.getByRole('button', { name: 'Encerrar caixa' }).click();
    const resposta = await enc;
    expect(resposta.status()).toBe(200);
    expect((await resposta.json()).encerrado_por).toBe(String((await apiLogin(request, 'gestor')).user.id));
    await expect(dialog.getByText('Encerrado por outra pessoa: Recepção saiu sem encerrar')).toBeVisible();
  });

  test('no celular a tela do caixa cabe e o dono vê a opção de exigir caixa', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, 'owner');
    await page.goto('/caixa');
    await expect(page.getByRole('form', { name: 'Abrir caixa' })).toBeVisible();
    const largura = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(largura.scroll).toBeLessThanOrEqual(largura.client + 1);
    await page.screenshot({ path: 'tests/e2e/results/l04e-caixa-celular.png' });
    await page.goto('/financeiro/caixas');
    await expect(page.getByLabel('Exigir caixa aberto para receber')).toBeChecked();
  });
});
