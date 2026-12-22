// Smoke L07.1 · A base gerada bate com o gabarito do gerador (07/12/2026).
//
// Rode depois de `node backend/scripts/gerarAnoFicticio.js` na mesma base. So
// le o SQLite e o gabarito; nao sobe a API e nao grava nada.
//
// Uso:
//   node tests/scripts/smoke-l071-gabarito.js --db=backend/academia.sqlite --gabarito=backend/academia.sqlite.gabarito.json
//
// Confere, para cada unidade e mes do periodo:
// - a conferencia por meio gravada no fechamento = dinheiro esperado do gabarito
//   (base do seed + operacoes geradas), entrada e saida de cada meio;
// - as divergencias acusadas no fechamento = falhas plantadas (caixa com
//   diferenca sem conferencia e caixa esquecido aberto), nem mais nem menos;
// - mes com divergencia fechado com ressalva; sem divergencia, fechado normal.
// E, no ano: caixas com diferenca conferida tem explicacao; caixas esquecidos
// foram encerrados por outra pessoa com motivo; estornos de pagamento tem
// devolucao e reavaliaram o acesso; estornos de venda repuseram o estoque;
// estorno de baixa com mes aberto voltou a conta a pendente e com mes fechado
// virou ajuste; alunos que sairam estao inativos; inadimplentes tem a ultima
// entrada negada.

const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const DB_PATH = path.resolve(args.db || 'backend/academia.sqlite');
const GABARITO = path.resolve(args.gabarito || 'backend/academia.sqlite.gabarito.json');
const NOME = 'smoke-l071-gabarito';

const sqlite3 = require(require.resolve('sqlite3', { paths: [process.cwd(), path.join(__dirname, '..', '..')] }));
const db = new sqlite3.Database(DB_PATH, sqlite3.OPEN_READONLY);
const q1 = (sql, p = []) => new Promise((ok, ko) => db.get(sql, p, (e, r) => (e ? ko(e) : ok(r))));
const qa = (sql, p = []) => new Promise((ok, ko) => db.all(sql, p, (e, r) => (e ? ko(e) : ok(r))));

const resultados = {};
let atual = 'setup';
function grupo(nome) { atual = nome; resultados[nome] = resultados[nome] || { ok: 0, falhas: 0 }; console.log(`\n== ${nome}`); }
function check(label, cond, extra = '') {
  resultados[atual] = resultados[atual] || { ok: 0, falhas: 0 };
  if (cond) resultados[atual].ok += 1; else resultados[atual].falhas += 1;
  if (!cond || process.env.SMOKE_VERBOSO) {
    console.log(`${cond ? '[OK]     ' : '[FALHOU] '}${label}${extra !== '' ? ` - ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`);
  }
}
const cent = (v) => Math.round(Number(v || 0) * 100);

(async () => {
  grupo('setup');
  check('gabarito existe', fs.existsSync(GABARITO), GABARITO);
  const g = JSON.parse(fs.readFileSync(GABARITO, 'utf8'));
  const unidades = Object.entries(g.unidades);
  const meses = [];
  for (let d = new Date(`${g.periodo.inicio.slice(0, 7)}-01T12:00:00Z`); d.toISOString().slice(0, 7) <= g.periodo.fim.slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) {
    meses.push(d.toISOString().slice(0, 7));
  }
  check(`periodo de ${meses.length} meses e ${unidades.length} unidades`, meses.length >= 1 && unidades.length === 2, { meses: meses.length });

  // ===================================================================
  grupo('Fechamentos: conferencia por meio = gabarito');
  let mesesConferidos = 0;
  for (const [u, { id }] of unidades) {
    for (const mes of meses) {
      const [a, m] = mes.split('-').map(Number);
      const f = await q1('SELECT status, conferencia_json, inconsistencias_json, ressalva_json FROM fechamento_mensal WHERE unit_id = ? AND ano = ? AND mes = ?', [id, a, m]);
      check(`${u} ${mes} fechado`, ['fechado', 'fechado_com_inconsistencias'].includes(f?.status), f?.status);
      if (!f?.conferencia_json) continue;
      const conf = JSON.parse(f.conferencia_json);
      const esperado = g.esperado.conferencia[`${u}|${mes}`] || {};
      const base = g.base.conferencia[`${u}|${mes}`] || {};
      const dif = [];
      for (const x of conf.meios) {
        for (const tipo of ['entrada', 'saida']) {
          const quer = esperado[x.meio] ? cent(esperado[x.meio][tipo]) : (base[x.meio]?.[tipo] || 0);
          if (cent(x[tipo]) !== quer) dif.push({ meio: x.meio, tipo, sistema: x[tipo], gabarito: quer / 100 });
        }
      }
      check(`${u} ${mes}: conferencia por meio bate com o gabarito`, dif.length === 0, dif);
      if (!dif.length) mesesConferidos += 1;
    }
  }
  check('todos os meses de todas as unidades conferidos', mesesConferidos === meses.length * unidades.length, { mesesConferidos });

  // ===================================================================
  grupo('Fechamentos: divergencias acusadas = falhas plantadas');
  for (const [u, { id }] of unidades) {
    for (const mes of meses) {
      const [a, m] = mes.split('-').map(Number);
      const f = await q1('SELECT status, inconsistencias_json, ressalva_json FROM fechamento_mensal WHERE unit_id = ? AND ano = ? AND mes = ?', [id, a, m]);
      const registro = g.fechamentos.find((x) => x.unidade === u && x.mes === mes);
      const plantadas = [
        ...g.falhas.caixa_diferenca.filter((x) => x.unidade === u && x.mes === mes && !x.conferido_em).map((x) => `caixa_diferenca_nao_conferida:${x.caixa_id}`),
        ...g.falhas.caixa_esquecido.filter((x) => x.unidade === u && x.mes === mes).map((x) => `caixa_aberto:${x.caixa_id}`),
        ...((g.base.divergencias || {})[`${u}|${mes}`] || []),
      ].sort();
      check(`${u} ${mes}: o fechamento acusou exatamente as falhas plantadas`, JSON.stringify([...(registro?.divergencias_detectadas || [])].sort()) === JSON.stringify(plantadas),
        { acusadas: registro?.divergencias_detectadas, plantadas });
      const restantes = plantadas.filter((x) => !x.startsWith('caixa_aberto:'));
      check(`${u} ${mes}: ${restantes.length ? 'fechado com ressalva' : 'fechado sem ressalva'}`,
        restantes.length ? f?.status === 'fechado_com_inconsistencias' && Boolean(f.ressalva_json) : f?.status === 'fechado', f?.status);
      // O que o proprio sistema gravou no fechamento (o caixa esquecido ja foi
      // encerrado antes de fechar, entao nao fica gravado).
      const gravadas = JSON.parse(f?.inconsistencias_json || '[]').map((i) => i.chave || `${i.tipo}:${i.registro_id}`).sort();
      check(`${u} ${mes}: divergencias gravadas no fechamento = falhas plantadas sem conferencia`, JSON.stringify(gravadas) === JSON.stringify(restantes.sort()),
        { gravadas, plantadas: restantes });
    }
  }

  // ===================================================================
  grupo('Caixa: diferencas e esquecidos');
  const diferencas = g.falhas.caixa_diferenca;
  check('houve caixas com dinheiro faltando nas duas unidades', unidades.every(([u]) => diferencas.some((x) => x.unidade === u)), diferencas.length);
  for (const f of diferencas) {
    const c = await q1('SELECT tem_diferenca, diferenca_total_centavos, conferido_em, conferencia_explicacao FROM caixa_sessao WHERE id = ?', [f.caixa_id]);
    check(`caixa ${f.caixa_id} (${f.unidade} ${f.data}) com diferenca de -${f.valor_faltante_cent / 100}`,
      c && Number(c.tem_diferenca) === 1 && Number(c.diferenca_total_centavos) === -f.valor_faltante_cent, c);
    check(`caixa ${f.caixa_id}: ${f.conferido_em ? 'conferido com explicacao' : 'sem conferencia'}`,
      f.conferido_em ? Boolean(c?.conferido_em && c?.conferencia_explicacao) : !c?.conferido_em, c);
  }
  for (const f of g.falhas.caixa_esquecido) {
    const c = await q1('SELECT status, operador_id, encerrado_por, encerramento_motivo FROM caixa_sessao WHERE id = ?', [f.caixa_id]);
    check(`caixa esquecido ${f.caixa_id} (${f.unidade} ${f.data_abertura}) encerrado por outra pessoa, com motivo`,
      c?.status === 'encerrado' && String(c.encerrado_por) !== String(c.operador_id) && Boolean(c.encerramento_motivo), c);
  }
  // Conjuntos completos, nos dois sentidos: nenhum caixa com diferenca ou
  // encerrado por outra pessoa fora do gabarito, e nenhum do gabarito faltando.
  const ids = (lista) => lista.map((x) => Number(x.caixa_id)).sort((a, b) => a - b);
  const comDiferenca = (await qa('SELECT id FROM caixa_sessao WHERE tem_diferenca = 1 AND data_operacao BETWEEN ? AND ? ORDER BY id', [g.periodo.inicio, g.periodo.fim])).map((r) => r.id);
  check('caixas com diferenca no banco = caixas com dinheiro faltando no gabarito', JSON.stringify(comDiferenca) === JSON.stringify(ids(diferencas)),
    { banco: comDiferenca.length, gabarito: diferencas.length, so_no_banco: comDiferenca.filter((x) => !ids(diferencas).includes(x)), so_no_gabarito: ids(diferencas).filter((x) => !comDiferenca.includes(x)) });
  const porOutro = (await qa('SELECT id FROM caixa_sessao WHERE encerrado_por IS NOT NULL AND encerrado_por <> operador_id AND data_operacao BETWEEN ? AND ? ORDER BY id', [g.periodo.inicio, g.periodo.fim])).map((r) => r.id);
  check('caixas encerrados por outra pessoa no banco = caixas esquecidos no gabarito', JSON.stringify(porOutro) === JSON.stringify(ids(g.falhas.caixa_esquecido)),
    { banco: porOutro, gabarito: ids(g.falhas.caixa_esquecido) });
  const conferidos = (await qa('SELECT id FROM caixa_sessao WHERE conferido_em IS NOT NULL AND data_operacao BETWEEN ? AND ? ORDER BY id', [g.periodo.inicio, g.periodo.fim])).map((r) => r.id);
  check('caixas conferidos no banco = diferencas conferidas no gabarito', JSON.stringify(conferidos) === JSON.stringify(ids(diferencas.filter((x) => x.conferido_em))),
    { banco: conferidos.length, gabarito: diferencas.filter((x) => x.conferido_em).length });
  const abertos = await q1("SELECT COUNT(*) AS n FROM caixa_sessao WHERE status = 'aberto' AND data_operacao BETWEEN ? AND ?", [g.periodo.inicio, g.periodo.fim]);
  check('nenhum caixa do periodo ficou aberto', abertos.n === 0, abertos);

  // ===================================================================
  // Gabarito v2: tolerancia de atraso da unidade (politica alterada no ano).
  const tolerancia = (u, data) => (g.operacoes?.politicas || [])
    .filter((x) => x.unidade === u && x.chave === 'acesso.tolerancia_dias' && x.data <= data)
    .reduce((t, x) => Number(x.valor), 0);
  const somar = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

  grupo('Estornos');
  check('estornos de pagamento e de venda nas duas unidades', unidades.every(([u]) => g.falhas.estornos_pagamento.some((x) => x.unidade === u) && g.falhas.estornos_venda.some((x) => x.unidade === u)));
  for (const e of g.falhas.estornos_pagamento) {
    const p = await q1('SELECT estornado_em FROM pagamento WHERE id = ?', [e.pagamento_id]);
    const dev = await q1(`SELECT SUM(d.valor_centavos) AS total, GROUP_CONCAT(d.meio) AS meios FROM pagamento_devolucao d
      JOIN pagamento_estorno pe ON pe.id = d.pagamento_estorno_id WHERE pe.pagamento_id = ?`, [e.pagamento_id]);
    check(`pagamento ${e.pagamento_id} estornado com devolucao de ${e.valor_cent / 100} em ${e.meio_devolucao}`,
      Boolean(p?.estornado_em) && Number(dev?.total) === e.valor_cent && dev?.meios === e.meio_devolucao, { p, dev });
    const tol = tolerancia(e.unidade, e.data);
    check(`pagamento ${e.pagamento_id}: acesso reavaliado e ${tol ? 'bloqueado ou liberado com restricao (tolerancia de ' + tol + ' dias)' : 'bloqueado'}`,
      String(e.acesso_depois || '').startsWith('bloqueado') || (tol > 0 && e.acesso_depois === 'liberado_com_restricao'), e.acesso_depois);
  }
  for (const e of g.falhas.estornos_venda) {
    const v = await q1("SELECT reversao_controlada_id FROM venda_produto WHERE id = ?", [e.venda_id]);
    const dev = await q1("SELECT SUM(valor_centavos) AS total FROM venda_pagamento WHERE venda_id = ? AND tipo = 'devolucao'", [e.venda_id]);
    check(`venda ${e.venda_id} estornada com devolucao integral`, Boolean(v?.reversao_controlada_id) && Number(dev?.total) === e.valor_cent, { v, dev });
  }
  const estornadosBanco = (await qa("SELECT id FROM pagamento WHERE estornado_em IS NOT NULL AND DATE(data_pagamento) BETWEEN ? AND ? ORDER BY id", [g.periodo.inicio, g.periodo.fim])).map((r) => r.id);
  const estornadosGab = g.falhas.estornos_pagamento.map((x) => Number(x.pagamento_id)).sort((a, b) => a - b);
  check('pagamentos estornados no banco = gabarito', JSON.stringify(estornadosBanco) === JSON.stringify(estornadosGab), { banco: estornadosBanco.length, gabarito: estornadosGab.length });
  const vendasBanco = (await qa("SELECT id FROM venda_produto WHERE reversao_controlada_id IS NOT NULL AND DATE(data_venda) BETWEEN ? AND ? ORDER BY id", [g.periodo.inicio, g.periodo.fim])).map((r) => r.id);
  const vendasGab = g.falhas.estornos_venda.map((x) => Number(x.venda_id)).sort((a, b) => a - b);
  check('vendas estornadas no banco = gabarito', JSON.stringify(vendasBanco) === JSON.stringify(vendasGab), { banco: vendasBanco.length, gabarito: vendasGab.length });
  const baixas = g.falhas.estornos_baixa;
  if (baixas.length) {
    for (const e of baixas) {
      const c = await q1('SELECT status, baixa_estorno_id FROM conta_financeira WHERE id = ?', [e.conta_id]);
      if (e.modo === 'ajuste') {
        const aj = await q1("SELECT COUNT(*) AS n FROM conta_financeira WHERE origem = 'ajuste_estorno_baixa' AND origem_id = (SELECT id FROM conta_baixa_estorno WHERE conta_id = ? AND status = 'executada')", [e.conta_id]);
        check(`conta ${e.conta_id} (mes ${e.mes_da_conta} fechado): baixa preservada, marcada e ajuste no mes atual`, c?.status === 'pago' && Boolean(c.baixa_estorno_id) && aj.n === 1, { c, aj });
      } else {
        check(`conta ${e.conta_id} (mes aberto): voltou a pendente e foi paga de novo`, c?.status === 'pago' && !c.baixa_estorno_id, c);
      }
    }
  }

  // ===================================================================
  grupo('Alunos: evasao, retorno e inadimplencia');
  for (const e of g.falhas.evasao) {
    const voltou = g.falhas.retorno.some((r) => r.aluno_id === e.aluno_id && r.data > e.data);
    const a = await q1('SELECT status FROM aluno WHERE id = ?', [e.aluno_id]);
    check(`aluno ${e.aluno_id} saiu em ${e.data}${voltou ? ' e voltou' : ''}`, a?.status === (voltou ? 'ativo' : 'inativo'), a);
  }
  for (const e of g.falhas.inadimplentes) {
    const ultima = await q1('SELECT resultado, data_hora FROM acesso WHERE aluno_id = ? ORDER BY data_hora DESC, id DESC LIMIT 1', [e.aluno_id]);
    const saiu = g.falhas.evasao.some((x) => x.aluno_id === e.aluno_id);
    if (!ultima || saiu || ultima.data_hora.slice(0, 10) < e.desde) continue;
    // Ainda dentro do ultimo ciclo pago (parou de pagar, mas o ciclo cobre): entra.
    const coberto = await q1("SELECT MAX(data_fim) AS fim FROM mensalidade WHERE aluno_id = ? AND status = 'pago'", [e.aluno_id]);
    if (coberto?.fim && ultima.data_hora.slice(0, 10) <= coberto.fim) continue;
    // Com tolerancia, o aluno ainda entra alguns dias depois do vencimento.
    const tol = tolerancia(e.unidade, ultima.data_hora.slice(0, 10));
    if (tol > 0 && ultima.resultado === 'permitido' && ultima.data_hora.slice(0, 10) <= somar(e.desde, 31 + tol)) continue;
    check(`aluno ${e.aluno_id} inadimplente desde ${e.desde}: ultima entrada negada`, ultima.resultado === 'negado', ultima);
  }

  // ===================================================================
  grupo('Volume');
  const total = async (sql) => (await q1(sql, [g.periodo.inicio, g.periodo.fim])).n;
  const vol = {
    alunos: (await q1("SELECT COUNT(*) AS n FROM aluno WHERE email LIKE '%@ficticio.l071'")).n,
    pagamentos: await total('SELECT COUNT(*) AS n FROM pagamento WHERE DATE(data_pagamento) BETWEEN ? AND ?'),
    vendas: await total('SELECT COUNT(*) AS n FROM venda_produto WHERE DATE(data_venda) BETWEEN ? AND ?'),
    acessos: await total('SELECT COUNT(*) AS n FROM acesso WHERE DATE(data_hora) BETWEEN ? AND ?'),
  };
  check('alunos gerados = gabarito', vol.alunos === g.totais.alunos, vol);
  check('pagamentos do periodo >= gerados', vol.pagamentos >= g.totais.pagamentos, vol);
  check('vendas do periodo >= geradas', vol.vendas >= g.totais.vendas, vol);
  check('entradas do periodo >= geradas', vol.acessos >= g.totais.acessos, vol);
  console.log(`  volume: ${JSON.stringify(vol)}`);

  let ok = 0; let falhas = 0;
  console.log('\nResumo por grupo:');
  for (const [nome, x] of Object.entries(resultados)) {
    ok += x.ok; falhas += x.falhas;
    console.log(`  ${nome}: ${x.ok}/${x.ok + x.falhas}`);
  }
  db.close();
  console.log(`[${NOME}] ${ok}/${ok + falhas} verificacoes OK`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error(`[${NOME}] erro`, e);
  process.exit(1);
});
