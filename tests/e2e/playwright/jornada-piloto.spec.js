// L05 · Jornada do piloto de uma unidade, do cadastro ao fechamento.
// Uma história contínua, feita pela tela com o perfil que faria cada passo:
//  1. Recepção abre o caixa, cadastra o aluno, contrata o plano em Pix e
//     registra a entrada (permitida).
//  2. Recepção vende um produto em dois meios; o estoque baixa.
//  3. Recepção encerra o caixa com a contagem certa (sem diferença).
//  4. Gestor pede o estorno do pagamento, admin aprova, financeiro executa;
//     o acesso é reavaliado e bloqueado.
//  5. Recepção tenta a entrada de novo (negada) e vê o aviso de pendência.
//  6. Financeiro confere o mês por meio; nada da jornada aparece como divergência.
// Roda sobre o SQLite descartável do runner (smoke-sqlite.ps1 -Playwright). A
// exigência de caixa é ligada no início e desligada ao final.
const { test, expect } = require('@playwright/test');
const { loginByUi } = require('../fixtures/auth');

const api = process.env.PLAYWRIGHT_API_URL;
const password = process.env.SEED_DEV_PASSWORD;
const run = Date.now().toString(36);
const ZERO = ['Cartão de crédito (total da maquininha)', 'Cartão de débito (total da maquininha)', 'Transferência (total do extrato)'];

function watchResponse(page, method, pattern) {
  return page.waitForResponse((response) => response.request().method() === method
    && (typeof pattern === 'string' ? new URL(response.url()).pathname === pattern : pattern.test(new URL(response.url()).pathname)));
}

async function signIn(page, login) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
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

const corpo = async (r) => { const b = await r.json(); return b.data || b; };
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const centavos = (v) => Math.round(Number(v || 0) * 100);

test.describe('Jornada do piloto de uma unidade', () => {
  test.skip(process.env.E2E_DISPOSABLE_SQLITE !== 'true', 'Use smoke-sqlite.ps1 -Playwright para criar a base descartável.');

  test('do cadastro ao fechamento, com os perfis da operação', async ({ page, request }) => {
    test.setTimeout(240000);
    const owner = await apiLogin(request, 'owner');
    const nome = `Aluno Jornada ${run}`;
    const planos = await corpo(await request.get(`${api}/planos`, { headers: owner.headers() }));
    const plano = planos.find((p) => Number(p.duracao_em_dias) === 30 && !Number(p.compartilhado));
    const produto = await (await request.post(`${api}/produtos`, { headers: owner.headers(), multipart: { nome: `Garrafa Jornada ${run}`, preco: '25', estoque: '10' } })).json();
    const confAntes = (await corpo(await request.get(`${api}/fechamento-mensal/${hoje().slice(0, 4)}/${Number(hoje().slice(5, 7))}`, { headers: owner.headers() }))).analise.conferencia;
    expect((await request.patch(`${api}/caixa/politica`, { headers: owner.headers(), data: { caixa_obrigatorio: true } })).status()).toBe(200);

    let alunoId; let mensalidadeId; let pagamentoId; let valorPlano;
    try {
      await test.step('recepção abre o caixa', async () => {
        await signIn(page, 'recepcao');
        await page.getByRole('link', { name: 'Caixa', exact: true }).click();
        const abrir = page.getByRole('form', { name: 'Abrir caixa' });
        await abrir.getByLabel('Troco inicial (R$)').fill('100');
        await abrir.getByRole('button', { name: 'Abrir caixa' }).click();
        await expect(page.getByTestId('caixa-aberto')).toContainText('R$ 100,00');
      });

      await test.step('recepção cadastra o aluno', async () => {
        await page.goto('/alunos/novo');
        await page.locator('input[name="nome"]').fill(nome);
        await page.locator('input[name="telefone"]').fill('(85) 99999-0000');
        await page.locator('input[name="data_nascimento"]').fill('1995-05-20');
        await page.locator('input[name="dia_vencimento"]').fill('10');
        await page.locator('select[name="plano_id"]').selectOption(String(plano.id));
        const criar = watchResponse(page, 'POST', '/alunos');
        await page.getByRole('button', { name: /Salvar|Cadastrar/ }).click();
        const r = await criar;
        expect(r.status()).toBe(201);
        alunoId = (await corpo(r)).id;
        await page.goto(`/alunos/${alunoId}`);
        await expect(page.getByRole('heading', { name: 'Perfil do Aluno' })).toBeVisible();
        await expect(page.getByText(nome).first()).toBeVisible();
      });

      await test.step('recepção emite a cobrança padrão e recebe em Pix', async () => {
        // DN-3: a recepção emite a cobrança padrão do plano e recebe; contratar e
        // renovar pelo modal é de admin e dono.
        await expect(page.getByRole('button', { name: 'Contratar/Renovar plano' })).toHaveCount(0);
        await page.getByRole('button', { name: 'Mensalidades', exact: true }).click();
        await page.getByRole('button', { name: 'Gerar Mensalidade' }).click();
        const previa = page.getByRole('dialog', { name: 'Prévia da mensalidade' });
        await expect(previa).toContainText('R$');
        const emitir = watchResponse(page, 'POST', /mensalidade/);
        await previa.getByRole('button', { name: /Confirmar emissão|Usar cobrança existente/ }).click();
        expect((await emitir).ok()).toBe(true);
        await expect(page.getByText('Cobrança padrão disponível.')).toBeVisible();
        const mens = await corpo(await request.get(`${api}/mensalidades/aluno/${alunoId}`, { headers: owner.headers() }));
        const aberta = (Array.isArray(mens) ? mens : mens.mensalidades || mens.data || []).find((m) => m.status === 'em_aberto');
        expect(aberta, 'cobrança em aberto').toBeTruthy();
        mensalidadeId = aberta.id;
        valorPlano = Number(aberta.valor_cobrado);
        const linha = page.locator('tr', { has: page.getByTestId(`pagar-mensalidade-${mensalidadeId}`) });
        await linha.getByLabel('Meio do recebimento').selectOption('pix');
        const pagar = watchResponse(page, 'POST', '/pagamentos');
        await page.getByTestId(`pagar-mensalidade-${mensalidadeId}`).click();
        const r = await pagar;
        expect(r.status()).toBe(201);
        const pag = await corpo(r);
        pagamentoId = pag.id || pag.pagamento?.id;
      });

      await test.step('recepção registra a entrada: permitida', async () => {
        await page.goto('/acessos');
        await page.getByRole('button', { name: 'Registrar acesso' }).click();
        const dialog = page.getByRole('dialog', { name: 'Registrar acesso' });
        await dialog.getByRole('combobox', { name: 'Aluno' }).fill(nome);
        await dialog.getByRole('option', { name: new RegExp(nome) }).click();
        const registrar = watchResponse(page, 'POST', '/acessos');
        await dialog.getByRole('button', { name: 'Registrar acesso' }).click();
        expect((await registrar).status()).toBe(201);
        const linha = page.locator('tr', { hasText: nome }).first();
        await expect(linha).toContainText('Permitido');
      });

      await test.step('recepção vende em dois meios e o estoque baixa', async () => {
        await page.getByRole('link', { name: 'Vendas', exact: true }).click();
        await page.getByRole('button', { name: 'Nova venda', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Registrar Venda' });
        await dialog.getByLabel('Produto').selectOption(String(produto.id));
        await dialog.getByLabel('Quantidade').fill('2');
        await dialog.getByLabel('Meio 1').selectOption('dinheiro');
        await dialog.getByLabel('Valor 1 (R$)').fill('20');
        await dialog.getByRole('button', { name: 'Adicionar meio' }).click();
        await dialog.getByLabel('Meio 2').selectOption('pix');
        await dialog.getByLabel('Valor 2 (R$)').fill('30');
        await expect(dialog.getByTestId('venda-saldo')).toHaveText('Quitado');
        const venda = watchResponse(page, 'POST', '/vendas-produtos');
        await dialog.getByRole('button', { name: 'Registrar Venda', exact: true }).click();
        expect((await venda).status()).toBe(201);
        const p = await corpo(await request.get(`${api}/produtos/${produto.id}`, { headers: owner.headers() }));
        expect(Number(p.estoque)).toBe(8);
      });

      await test.step('recepção encerra o caixa sem diferença', async () => {
        await page.goto('/caixa');
        const enc = page.getByRole('form', { name: 'Encerrar caixa' });
        await enc.getByLabel('Dinheiro (contado na gaveta)').fill('120');
        await enc.getByLabel('Pix (total do extrato)').fill(String(valorPlano + 30).replace('.', ','));
        for (const rotulo of ZERO) await enc.getByLabel(rotulo).fill('0');
        const encerrar = watchResponse(page, 'POST', /\/caixa\/\d+\/encerrar$/);
        await enc.getByRole('button', { name: 'Encerrar caixa' }).click();
        const r = await encerrar;
        expect(r.status()).toBe(200);
        expect((await r.json()).tem_diferenca).toBe(false);
        await expect(page.getByTestId('caixa-encerrado')).toContainText('Sem diferença');
      });

      await test.step('gestor pede o estorno do pagamento', async () => {
        await signIn(page, 'gestor');
        await page.goto(`/alunos/${alunoId}`);
        await page.getByRole('tab', { name: 'Mensalidades' }).or(page.getByRole('button', { name: 'Mensalidades', exact: true })).first().click();
        await page.getByTestId(`pagamentos-mensalidade-${mensalidadeId}`).click();
        const dialog = page.getByRole('dialog', { name: /Pagamentos da mensalidade|Estorno do pagamento/ });
        await dialog.getByRole('table', { name: 'Pagamentos da mensalidade' }).getByRole('button', { name: 'Estorno', exact: true }).click();
        await dialog.getByLabel('Motivo do estorno').fill('Aluno desistiu no mesmo dia');
        const pedir = watchResponse(page, 'POST', /\/estornos$/);
        await dialog.getByRole('button', { name: 'Solicitar estorno' }).click();
        expect((await pedir).status()).toBe(201);
      });

      await test.step('admin aprova o estorno', async () => {
        await signIn(page, 'admin.academia');
        await page.goto('/financeiro/estornos-pagamento');
        const row = page.locator('tr', { hasText: nome }).first();
        await row.getByRole('button', { name: 'Abrir' }).click();
        const dialog = page.getByRole('dialog', { name: `Estorno do pagamento #${pagamentoId}` });
        const aprovar = watchResponse(page, 'POST', /\/aprovar$/);
        await dialog.getByRole('button', { name: 'Aprovar estorno' }).click();
        expect((await aprovar).status()).toBe(200);
      });

      await test.step('financeiro executa a devolução em Pix e o acesso é bloqueado', async () => {
        await signIn(page, 'financeiro');
        await page.goto('/financeiro/estornos-pagamento');
        await page.getByRole('button', { name: 'Aguardando execução', exact: true }).click();
        const row = page.locator('tr', { hasText: nome }).first();
        await row.getByRole('button', { name: 'Abrir' }).click();
        const dialog = page.getByRole('dialog', { name: `Estorno do pagamento #${pagamentoId}` });
        const form = dialog.getByRole('form', { name: 'Executar estorno' });
        await expect(form.getByLabel('Meio 1')).toHaveValue('pix');
        await form.getByLabel('Confirmo que a devolução ao aluno foi feita nesses valores').check();
        const executar = watchResponse(page, 'POST', /\/executar$/);
        await form.getByRole('button', { name: 'Executar estorno' }).click();
        expect((await executar).status()).toBe(200);
        await expect(dialog.getByTestId('acesso-reavaliado')).toContainText('entrada bloqueada');
      });

      await test.step('recepção vê o aviso e a nova entrada é negada', async () => {
        await signIn(page, 'recepcao');
        await expect(page.getByTestId('aviso-pendencias')).toBeVisible();
        await expect(page.getByRole('table', { name: 'Pendências para contatar' })).toContainText(nome);
        await page.goto('/acessos');
        await page.getByRole('button', { name: 'Registrar acesso' }).click();
        const dialog = page.getByRole('dialog', { name: 'Registrar acesso' });
        await dialog.getByRole('combobox', { name: 'Aluno' }).fill(nome);
        await dialog.getByRole('option', { name: new RegExp(nome) }).click();
        const registrar = watchResponse(page, 'POST', '/acessos');
        await dialog.getByRole('button', { name: 'Registrar acesso' }).click();
        expect((await registrar).status()).toBe(201);
        await expect(page.locator('tr', { hasText: nome }).first()).toContainText('Negado');
        const acessos = await corpo(await request.get(`${api}/acessos`, { headers: owner.headers() }));
        const lista = (Array.isArray(acessos) ? acessos : acessos.acessos || acessos.data || []).filter((a) => Number(a.aluno_id) === alunoId);
        expect(lista.map((a) => a.resultado).sort()).toEqual(['negado', 'permitido']);
      });

      await test.step('financeiro confere o mês por meio', async () => {
        await signIn(page, 'financeiro');
        await page.goto('/financeiro/fechamento');
        const tabela = page.getByRole('table', { name: 'Conferência por meio do mês' });
        await expect(tabela).toBeVisible();
        const conf = (await corpo(await request.get(`${api}/fechamento-mensal/${hoje().slice(0, 4)}/${Number(hoje().slice(5, 7))}`, { headers: owner.headers() }))).analise;
        const pixAntes = confAntes.meios.find((m) => m.meio === 'pix');
        const pix = conf.conferencia.meios.find((m) => m.meio === 'pix');
        const din = conf.conferencia.meios.find((m) => m.meio === 'dinheiro');
        const dinAntes = confAntes.meios.find((m) => m.meio === 'dinheiro');
        expect(centavos(pix.vendas_entrada) - centavos(pixAntes.vendas_entrada), 'venda em Pix').toBe(3000);
        // FIN-01: o pagamento estornado continua na entrada; a devolução é a saída.
        expect(centavos(pix.mensalidades_entrada) - centavos(pixAntes.mensalidades_entrada), 'pagamento em Pix, mesmo estornado').toBe(centavos(valorPlano));
        expect(centavos(pix.mensalidades_saida) - centavos(pixAntes.mensalidades_saida), 'devolução em Pix').toBe(centavos(valorPlano));
        expect(centavos(din.vendas_entrada) - centavos(dinAntes.vendas_entrada), 'venda em dinheiro').toBe(2000);
        const daJornada = conf.inconsistencias.filter((i) => JSON.stringify(i).includes(String(alunoId)) || JSON.stringify(i).includes(nome));
        expect(daJornada, 'nenhuma divergência da jornada').toEqual([]);
        await page.screenshot({ path: 'tests/e2e/results/l05-jornada-conferencia.png', fullPage: true });
      });
    } finally {
      await request.patch(`${api}/caixa/politica`, { headers: owner.headers(), data: { caixa_obrigatorio: false } });
    }
  });
});
