// FIN-10 · Multa e juros por atraso e tela de Configurações (08/12/2026).
// Roda sobre o SQLite descartavel do runner (smoke-sqlite.ps1 -Playwright).
const { test, expect } = require('@playwright/test');
const { loginByUi } = require('../fixtures/auth');

const api = process.env.PLAYWRIGHT_API_URL;
const password = process.env.SEED_DEV_PASSWORD;
const run = Date.now().toString(36);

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

// Dia no fuso da academia (o mesmo da API), e nao no fuso da maquina que roda
// o teste: no CI (UTC), depois das 21h de Brasilia ja seria o dia seguinte e o
// atraso daria 9 dias em vez de 10.
function diaLocal(deslocamento = 0) {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.APP_TIMEZONE || 'America/Sao_Paulo' }).format(new Date());
  const d = new Date(`${hoje}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deslocamento);
  return d.toISOString().slice(0, 10);
}

// Aluno com uma mensalidade de R$ 100 vencida ha 10 dias.
async function alunoEmAtraso(request, owner, nome) {
  const planos = await (await request.get(`${api}/planos`, { headers: owner.headers() })).json();
  const plano = (planos.data || planos).find((p) => p.ativo !== 0) || (planos.data || planos)[0];
  let response = await request.post(`${api}/alunos`, {
    headers: owner.headers(),
    data: { nome: `E2E ${nome} ${run}`, data_nascimento: '1990-01-01', plano_id: plano.id, dia_vencimento: 10, status: 'ativo' },
  });
  expect(response.status()).toBeLessThan(300);
  const alunoBody = await response.json();
  const aluno = alunoBody.data || alunoBody;
  response = await request.post(`${api}/mensalidades`, {
    headers: owner.headers(),
    data: { aluno_id: aluno.id, plano_id: plano.id, vencimento: diaLocal(-10), valor_cobrado: 100 },
  });
  expect(response.status()).toBeLessThan(300);
  const body = await response.json();
  return { aluno, mensalidade: body.data || body };
}

test.describe('Multa e juros por atraso', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');

  let owner;

  test.beforeAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    owner = await apiLogin(request, 'owner');
    await request.patch(`${api}/caixa/politica`, { headers: owner.headers(), data: { caixa_obrigatorio: false } });
    await request.dispose();
  });

  test.afterAll(async ({ playwright }) => {
    // Os outros specs pagam mensalidades sem encargo.
    const request = await playwright.request.newContext();
    await request.patch(`${api}/units/encargos`, { headers: owner.headers(), data: { multa_ativa: false, juros_ativo: false } });
    await request.dispose();
  });

  test('dono liga multa e juros na tela de Configurações; admin vê em modo leitura', async ({ page, request, browser, baseURL }) => {
    await signIn(page, 'owner');
    await page.goto('/configuracoes');
    await expect(page.getByRole('heading', { name: 'Configurações' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Cobrança' })).toHaveAttribute('aria-selected', 'true');
    const form = page.getByTestId('config-encargos');
    await form.getByLabel('Cobrar multa').check();
    await form.getByLabel('Cobrar juros').check();
    await form.getByLabel('Percentual da multa').fill('2');
    await form.getByLabel('Percentual dos juros ao mês').fill('1');
    const salvar = watchResponse(page, 'PATCH', '/units/encargos');
    await form.getByRole('button', { name: 'Salvar multa e juros' }).click();
    expect((await salvar).status()).toBe(200);
    const config = await (await request.get(`${api}/units/encargos`, { headers: owner.headers() })).json();
    expect(config).toMatchObject({ multa_ativa: true, multa_percentual: 2, juros_ativo: true, juros_mensal_percentual: 1 });

    await page.getByRole('tab', { name: 'Estornos e aprovações' }).click();
    await expect(page.getByText('Estorno de pagamento de mensalidade')).toBeVisible();

    const contexto = await browser.newContext({ baseURL });
    const admin = await contexto.newPage();
    await signIn(admin, 'admin.academia');
    await admin.goto('/configuracoes');
    await expect(admin.getByTestId('config-encargos').getByLabel('Cobrar multa')).toBeChecked();
    await expect(admin.getByTestId('config-encargos').getByLabel('Cobrar multa')).toBeDisabled();
    await expect(admin.getByRole('button', { name: 'Salvar multa e juros' })).toHaveCount(0);
    await contexto.close();
  });

  test('recepção confere multa e juros antes de receber e pode dispensar com motivo', async ({ page, request }) => {
    await request.patch(`${api}/units/encargos`, {
      headers: owner.headers(), data: { multa_ativa: true, multa_percentual: 2, juros_ativo: true, juros_mensal_percentual: 1 },
    });
    const { aluno, mensalidade } = await alunoEmAtraso(request, owner, 'Encargos');
    await signIn(page, 'recepcao');
    await page.goto(`/alunos/${aluno.id}`);
    await page.getByRole('tab', { name: 'Mensalidades' }).or(page.getByRole('button', { name: 'Mensalidades', exact: true })).first().click();

    // Primeiro pagamento: R$ 50 com 10 dias de atraso = multa R$ 1,00 e juros R$ 0,17.
    const linha = page.locator('tr', { has: page.getByTestId(`pagar-mensalidade-${mensalidade.id}`) });
    await linha.getByLabel('Valor do recebimento').fill('50');
    await page.getByTestId(`pagar-mensalidade-${mensalidade.id}`).click();
    const modal = page.getByRole('dialog', { name: 'Pagamento em atraso' });
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId('total-com-encargos')).toHaveText(/51,17/);
    const pagar = watchResponse(page, 'POST', '/pagamentos');
    await modal.getByTestId('confirmar-encargos').click();
    const resposta = await pagar;
    expect(resposta.status()).toBe(201);
    expect(resposta.request().postDataJSON()).toMatchObject({ valor_pago: 50, encargos_previstos: 1.17 });
    expect(await resposta.json()).toMatchObject({ multa: 1, juros: 0.17, total_recebido: 51.17 });

    // Segundo pagamento: dispensa exige motivo.
    await page.getByTestId(`pagar-mensalidade-${mensalidade.id}`).click();
    await expect(modal).toBeVisible();
    await modal.getByTestId('dispensar-encargos').check();
    await expect(modal.getByTestId('confirmar-encargos')).toBeDisabled();
    await modal.getByTestId('motivo-dispensa').fill('Atraso combinado com o gestor');
    await expect(modal.getByTestId('total-com-encargos')).toHaveText(/50,00/);
    const pagar2 = watchResponse(page, 'POST', '/pagamentos');
    await modal.getByTestId('confirmar-encargos').click();
    const resposta2 = await pagar2;
    expect(resposta2.status()).toBe(201);
    expect(await resposta2.json()).toMatchObject({ encargos: 0, encargo_dispensado: true, status_mensalidade: 'pago' });
  });
});
