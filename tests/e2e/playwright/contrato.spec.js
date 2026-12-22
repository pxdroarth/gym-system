// Cancelamento e trancamento (10/12/2026): a recepcao pede no perfil do aluno
// e o gestor aprova ou recusa na fila. Roda sobre o SQLite descartavel do runner.
const { test, expect } = require('@playwright/test');
const { randomUUID } = require('crypto');
const { loginByUi } = require('../fixtures/auth');

const api = process.env.PLAYWRIGHT_API_URL;
const password = process.env.SEED_DEV_PASSWORD;

async function signIn(page, login) {
  await page.goto('/login');
  await loginByUi(page, { login, password });
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function apiLogin(request, login) {
  const response = await request.post(`${api}/auth/login`, { data: { login, senha: password } });
  const { data } = await response.json();
  const matriz = data.usuario.allowedUnits.find((unit) => unit.codigo === 'matriz');
  return { Authorization: `Bearer ${data.token}`, 'X-Unit-Id': String(matriz.id) };
}

// Aluno do Plano Basico com o ciclo de hoje pago.
async function alunoEmDia(request, nome) {
  const owner = await apiLogin(request, 'owner');
  const politicaCaixa = await (await request.get(`${api}/caixa/politica`, { headers: owner })).json();
  await request.patch(`${api}/caixa/politica`, { headers: owner, data: { caixa_obrigatorio: false } });
  const planos = await (await request.get(`${api}/planos`, { headers: owner })).json();
  const basico = (planos.data || planos).find((p) => p.nome === 'Plano Basico');
  const dia = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()).slice(8, 10));
  const aluno = await (await request.post(`${api}/alunos`, { headers: owner, data: {
    nome: `${nome} ${randomUUID().slice(0, 6)}`, data_nascimento: '1992-02-02', plano_id: basico.id, dia_vencimento: Math.min(dia, 28), status: 'ativo',
  } })).json();
  const alunoId = (aluno.data || aluno).id;
  const previa = await (await request.post(`${api}/mensalidades/padrao/previa`, { headers: owner, data: { aluno_id: alunoId } })).json();
  const cobranca = await (await request.post(`${api}/mensalidades/padrao`, { headers: owner, data: { aluno_id: alunoId, previa } })).json();
  const m = cobranca.data || cobranca;
  const pago = await request.post(`${api}/pagamentos`, {
    headers: { ...owner, 'Idempotency-Key': randomUUID() }, data: { mensalidade_id: m.id, valor_pago: Number(m.valor_cobrado), forma_pagamento: 'pix' },
  });
  expect(pago.status()).toBe(201);
  await request.patch(`${api}/caixa/politica`, { headers: owner, data: { caixa_obrigatorio: Boolean((politicaCaixa.data || politicaCaixa).caixa_obrigatorio) } });
  return { id: alunoId, nome: (aluno.data || aluno).nome };
}

test.describe('Cancelamento e trancamento', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');

  test('recepção pede o cancelamento; gestor aprova na fila', async ({ page, browser, baseURL, request }) => {
    const aluno = await alunoEmDia(request, 'E2E Cancela');
    await signIn(page, 'recepcao');
    await page.goto(`/alunos/${aluno.id}`);
    await page.getByRole('button', { name: 'Cancelar matrícula' }).click();
    await expect(page.getByTestId('previa-cancelamento')).toContainText('Entra até');
    await page.getByLabel('Motivo do pedido').fill('Mudança de cidade');
    const pedido = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/solicitacoes-aluno'));
    await page.getByRole('button', { name: 'Pedir ao gestor' }).click();
    expect((await pedido).status()).toBe(201);

    const contexto = await browser.newContext({ baseURL });
    const gestor = await contexto.newPage();
    await signIn(gestor, 'gestor');
    await gestor.goto('/solicitacoes-aluno');
    const linha = gestor.getByTestId('fila-solicitacoes-aluno').locator('tr', { hasText: aluno.nome });
    await expect(linha).toContainText('Cancelamento');
    const aprovar = gestor.waitForResponse((r) => r.url().includes('/aprovar'));
    await linha.getByRole('button', { name: 'Aprovar' }).click();
    expect((await aprovar).status()).toBe(200);
    await gestor.goto(`/alunos/${aluno.id}`);
    await expect(gestor.getByTestId('aviso-contrato')).toContainText('Matrícula cancelada');
    await contexto.close();
  });

  test('recepção pede o trancamento; gestor recusa com motivo', async ({ page, browser, baseURL, request }) => {
    const aluno = await alunoEmDia(request, 'E2E Tranca');
    await signIn(page, 'recepcao');
    await page.goto(`/alunos/${aluno.id}`);
    await page.getByRole('button', { name: 'Trancar' }).click();
    await page.getByLabel('Dias de trancamento').fill('10');
    await expect(page.getByTestId('previa-trancamento')).toContainText('10 dias');
    await page.getByLabel('Motivo do pedido').fill('Viagem a trabalho');
    await page.getByRole('button', { name: 'Pedir ao gestor' }).click();
    await expect(page.getByText('Pedido enviado ao gestor')).toBeVisible();

    const contexto = await browser.newContext({ baseURL });
    const gestor = await contexto.newPage();
    await signIn(gestor, 'gestor');
    await gestor.goto('/solicitacoes-aluno');
    const linha = gestor.getByTestId('fila-solicitacoes-aluno').locator('tr', { hasText: aluno.nome });
    const recusar = gestor.waitForResponse((r) => r.url().includes('/recusar'));
    await linha.getByRole('button', { name: 'Recusar' }).click();
    const recusa = gestor.getByRole('dialog', { name: /Recusar pedido/ });
    await recusa.getByLabel('Motivo da recusa').fill('Fim do limite anual');
    await recusa.getByRole('button', { name: 'Recusar pedido' }).click();
    expect((await recusar).status()).toBe(200);
    await gestor.getByRole('button', { name: 'Recusados' }).click();
    await expect(gestor.getByTestId('fila-solicitacoes-aluno')).toContainText('Fim do limite anual');
    await contexto.close();
  });
});
