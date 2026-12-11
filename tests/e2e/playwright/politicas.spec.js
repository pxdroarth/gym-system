// Politicas da unidade (09/12/2026): o dono altera na tela de Configuracoes;
// o admin ve em modo leitura. Roda sobre o SQLite descartavel do runner.
const { test, expect } = require('@playwright/test');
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

test.describe('Políticas da unidade', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');

  test.afterAll(async ({ playwright }) => {
    const request = await playwright.request.newContext();
    const headers = await apiLogin(request, 'owner');
    await request.patch(`${api}/politicas/acesso.tolerancia_dias`, { headers, data: { valor: 0 } });
    await request.patch(`${api}/politicas/acesso.inadimplente_modo`, { headers, data: { valor: 'bloquear' } });
    await request.dispose();
  });

  test('dono altera tolerância e modo do inadimplente; admin vê em modo leitura', async ({ page, request, browser, baseURL }) => {
    await signIn(page, 'owner');
    await page.goto('/configuracoes');
    await page.getByRole('tab', { name: 'Acesso' }).click();
    const tolerancia = page.getByTestId('politica-acesso-tolerancia_dias');
    await expect(tolerancia).toContainText('Tolerância de atraso');
    await tolerancia.getByLabel('Tolerância de atraso').fill('2');
    const salvar = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/politicas/acesso.tolerancia_dias'));
    await tolerancia.getByRole('button', { name: 'Salvar' }).click();
    expect((await salvar).status()).toBe(200);
    await expect(tolerancia).toContainText('Alterada em');

    const modo = page.getByTestId('politica-acesso-inadimplente_modo');
    const salvarModo = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/politicas/acesso.inadimplente_modo'));
    await modo.locator('select').selectOption('avisar');
    expect((await salvarModo).status()).toBe(200);

    const headers = await apiLogin(request, 'owner');
    const lista = await (await request.get(`${api}/politicas`, { headers })).json();
    expect(lista.find((p) => p.chave === 'acesso.tolerancia_dias').valor).toBe(2);
    expect(lista.find((p) => p.chave === 'acesso.inadimplente_modo').valor).toBe('avisar');

    for (const aba of ['Caixa', 'Descontos e estornos', 'Cadastro']) {
      await page.getByRole('tab', { name: aba }).click();
      await expect(page.getByText('Políticas da unidade')).toBeVisible();
    }

    const contexto = await browser.newContext({ baseURL });
    const admin = await contexto.newPage();
    await signIn(admin, 'admin.academia');
    await admin.goto('/configuracoes');
    await admin.getByRole('tab', { name: 'Acesso' }).click();
    await expect(admin.getByTestId('politica-acesso-tolerancia_dias').getByLabel('Tolerância de atraso')).toHaveValue('2');
    await expect(admin.getByTestId('politica-acesso-tolerancia_dias').getByLabel('Tolerância de atraso')).toBeDisabled();
    await expect(admin.getByTestId('politica-acesso-tolerancia_dias').getByRole('button', { name: 'Salvar' })).toHaveCount(0);
    await contexto.close();
  });
});
