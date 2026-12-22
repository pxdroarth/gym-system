// Bloco de 22/12/2026 · listas rápidas, contas a pagar, relatórios, rotinas e
// bloqueio do operador de acesso, pela tela.
// Roda sobre o SQLite descartável do runner (smoke-sqlite.ps1 -Playwright).
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { loginByUi } = require('../fixtures/auth');

const api = process.env.PLAYWRIGHT_API_URL;
const password = process.env.SEED_DEV_PASSWORD;
const run = Date.now().toString(36);

async function signIn(page, login, senha = password) {
  await page.goto('/login');
  await loginByUi(page, { login, password: senha });
  await expect(page).toHaveURL(/\/dashboard$/);
}
async function apiLogin(request, login) {
  const { data } = await (await request.post(`${api}/auth/login`, { data: { login, senha: password } })).json();
  const matriz = data.usuario.allowedUnits.find((u) => u.codigo === 'matriz');
  return { Authorization: `Bearer ${data.token}`, 'X-Unit-Id': String(matriz.id) };
}
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

test.describe('Operação completa', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');

  test('recepção registra a entrada pela busca e o histórico mostra quem registrou', async ({ page }) => {
    await signIn(page, 'recepcao');
    await page.goto('/acessos');
    await page.getByRole('button', { name: 'Registrar acesso' }).click();
    const dialog = page.getByRole('dialog', { name: 'Registrar acesso' });
    const enviar = dialog.getByRole('button', { name: 'Registrar acesso' });
    await expect(enviar).toBeDisabled();
    const campo = dialog.getByRole('combobox', { name: 'Aluno' });
    await campo.fill('ana em');
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await campo.press('Enter');
    await expect(campo).toHaveValue(/Ana Em Dia/);
    await enviar.click();
    const linha = page.locator('tbody tr', { hasText: 'Ana Em Dia' }).first();
    await expect(linha).toContainText('Permitido');
    await expect(linha).toContainText('Recepcao Matriz');
  });

  test('alunos: busca, filtro e página vêm do servidor', async ({ page }) => {
    await signIn(page, 'recepcao');
    const chamadas = [];
    page.on('request', (r) => { if (r.url().startsWith(`${api}/alunos`)) chamadas.push(new URL(r.url()).search); });
    await page.goto('/alunos?cobertura=sem');
    const tabela = page.getByRole('table', { name: 'Lista de alunos' });
    await expect(tabela).toContainText('Bruno Inadimplente');
    await expect(tabela).not.toContainText('Ana Em Dia');
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await page.getByLabel('Buscar aluno').fill('ANA EM');
    await expect(tabela.locator('tbody tr')).toHaveCount(1);
    await expect(tabela).toContainText('Ana Em Dia');
    expect(chamadas.length).toBeGreaterThan(0);
    expect(chamadas.every((c) => c.includes('pagina='))).toBe(true);
  });

  test('financeiro: conta mensal com fornecedor novo, reajuste, encerramento e comprovante', async ({ page }) => {
    await signIn(page, 'financeiro');
    await page.goto('/financeiro/contas-financeiras');
    await page.getByRole('button', { name: '+ Nova Conta Financeira' }).click();
    const nova = page.getByRole('dialog', { name: 'Nova Conta Financeira' });
    await nova.getByRole('button', { name: 'Todo mês' }).click();
    await nova.getByLabel('Descrição').fill(`Aluguel ${run}`);
    await nova.getByLabel('Valor').fill('2.500,00');
    await nova.getByLabel('Primeiro vencimento').fill(hoje());
    await nova.getByLabel('Plano de Contas').selectOption({ label: 'Aluguel' });
    await expect(nova.getByTestId('resumo-serie')).toContainText('2.500,00 por mês');
    await nova.getByRole('button', { name: 'Novo', exact: true }).click();
    const forn = page.getByRole('dialog', { name: 'Novo fornecedor' });
    await forn.getByLabel('Nome do fornecedor').fill(`Imobiliária ${run}`);
    await forn.getByRole('button', { name: 'Salvar fornecedor' }).click();
    await expect(forn).toBeHidden();
    await nova.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(nova).toBeHidden();

    await page.getByLabel('Descrição').fill(`Aluguel ${run}`);
    const linha = page.locator('tr', { hasText: `Aluguel ${run}` }).first();
    await expect(linha).toContainText(`Imobiliária ${run}`);
    // A pendente mais antiga vem primeiro, para nao pagar o mes errado.
    await expect(linha).toContainText(hoje().split('-').reverse().join('/'));
    await linha.getByRole('button', { name: 'Comprovantes' }).click();
    const anexos = page.getByRole('dialog', { name: /Comprovantes/ });
    await anexos.getByLabel(/Anexar comprovante/).setInputFiles({ name: 'boleto março.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 e2e') });
    await expect(anexos.getByRole('list', { name: 'Comprovantes' })).toContainText('boleto março.pdf');
    await anexos.getByRole('button', { name: 'Fechar modal' }).click();
    await expect(linha.getByRole('button', { name: 'Comprovantes (1)' })).toBeVisible();

    await page.getByRole('button', { name: 'Recorrências' }).click();
    const serie = page.locator('tr', { hasText: `Aluguel ${run}` });
    await serie.getByRole('button', { name: 'Reajustar' }).click();
    const reajuste = page.getByRole('dialog', { name: /Reajustar/ });
    await reajuste.getByLabel('Novo valor (R$)').fill('2.650,50');
    await reajuste.getByRole('button', { name: 'Reajustar' }).click();
    await expect(serie).toContainText('2.650,50');
    await serie.getByRole('button', { name: 'Encerrar' }).click();
    await page.getByRole('dialog', { name: 'Encerrar recorrência' }).getByRole('button', { name: 'Encerrar' }).click();
    await expect(serie).toContainText('Encerrada');
  });

  test('conta vencida aparece no cartão e na faixa certa', async ({ page, request }) => {
    const headers = await apiLogin(request, 'financeiro');
    const passado = new Date(Date.parse(`${hoje()}T00:00:00Z`) - 40 * 86400000).toISOString().slice(0, 10);
    const r = await request.post(`${api}/contas-financeiras`, { headers, data: { descricao: `Vencida ${run}`, tipo: 'despesa', valor: 77, data_lancamento: hoje(), data_vencimento: passado, status: 'pendente' } });
    expect(r.status()).toBe(201);
    await signIn(page, 'financeiro');
    await page.goto('/financeiro/contas-financeiras');
    await page.getByRole('button', { name: /31 a 60 dias/ }).click();
    const linha = page.locator('tr', { hasText: `Vencida ${run}` });
    await expect(linha).toContainText('40 dias de atraso');
  });

  test('relatórios: gestor vê os de operação, muda o período e baixa o CSV', async ({ page }) => {
    await signIn(page, 'gestor');
    await page.goto('/relatorios');
    await expect(page.getByRole('link', { name: /Inadimplência/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Receita por plano/ })).toHaveCount(0);
    await page.getByRole('link', { name: /Inadimplência/ }).click();
    await expect(page.getByRole('table', { name: 'Inadimplência' })).toContainText('Bruno Inadimplente');
    const baixar = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Baixar CSV' }).click();
    const csv = fs.readFileSync(await (await baixar).path(), 'utf8');
    expect(csv.startsWith('\uFEFFAluno;Matrícula;')).toBe(true);
    expect(csv).toMatch(/Bruno Inadimplente;.*;\d+,\d{2}/);
    await page.goto('/relatorios/vendas');
    await page.getByRole('button', { name: 'Últimos 3 meses' }).click();
    await expect(page).toHaveURL(/data_inicial=/);
    await expect(page.getByRole('table', { name: 'Vendas por produto' })).toContainText('Agua Mineral');
    await page.goto('/relatorios/receita-por-plano');
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Permissao negada para este relatorio');
  });

  test('conta master roda o backup e vê a cópia; dono da rede não entra', async ({ page }) => {
    test.skip(!process.env.BOOTSTRAP_ADMIN_PASSWORD, 'Precisa da senha da conta master.');
    await signIn(page, 'owner');
    await page.goto('/rotinas');
    await expect(page.getByText('Área restrita')).toBeVisible();
    await page.context().clearCookies();
    await signIn(page, 'admin', process.env.BOOTSTRAP_ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Configurações e administração' }).click();
    await page.getByRole('menuitem', { name: 'Rotinas e backup' }).click();
    const cartao = page.locator('[data-rotina="backup"]');
    await cartao.getByRole('button', { name: 'Rodar agora' }).click();
    await expect(cartao).toContainText(/restauração conferida|arquivo conferido/, { timeout: 30000 });
    await expect(page.getByRole('table', { name: 'Histórico de execuções' })).toContainText('Concluída');
  });

  test('operador de acesso não vê vendas, produtos nem planos, na tela e na API', async ({ page, request }) => {
    const headers = await apiLogin(request, 'operador');
    for (const rota of ['/vendas-produtos', '/vendasProdutos', '/produtos', '/planos', '/plano-associado']) {
      expect((await request.get(`${api}${rota}`, { headers })).status(), rota).toBe(403);
    }
    await signIn(page, 'operador');
    for (const rota of ['/vendas-produtos', '/produtos', '/planos']) {
      await page.goto(rota);
      await expect(page.getByText('Área restrita')).toBeVisible();
    }
  });
});

test.describe('Operação completa no celular', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');

  test('contas, relatório e acessos cabem na largura', async ({ page }) => {
    await signIn(page, 'owner');
    for (const rota of ['/acessos', '/alunos', '/financeiro/contas-financeiras', '/financeiro/contas-financeiras?ver=fornecedores', '/relatorios', '/relatorios/inadimplencia', '/relatorios/vendas']) {
      await page.goto(rota);
      await page.waitForLoadState('networkidle').catch(() => {});
      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sobra, rota).toBeLessThanOrEqual(1);
    }
  });
});
