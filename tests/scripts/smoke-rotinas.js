// Smoke das rotinas e do backup (bloco de 22/12/2026): retencao, copia que
// restaura, permissao, uma execucao agendada por dia, repeticao apos falha.
// Base DESCARTAVEL e API no ar com ROTINAS_DESATIVADAS=true e BACKUP_DIR numa
// pasta temporaria (a mesma deste processo).
//   node tests/scripts/smoke-rotinas.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
const fs = require('fs');
const os = require('os');
const path = require('path');

if (!process.env.BACKUP_DIR) process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-rotinas-'));
const { grupo, check, req, login, loginMaster, unidade, abrirBanco, hoje, somarDias, rodar } = require('./lib/smoke');
const BackupService = require('../../backend/services/BackupService');
const RotinaService = require('../../backend/services/RotinaService');
const { dialeto } = require('../../backend/dbHelper');

const PG = dialeto === 'postgres';

rodar('smoke-rotinas', async () => {
  const db = abrirBanco();
  grupo('Retencao 7/4/12');
  const nome = (dia, hora = '060000') => `gym-system-${dia}-${hora}.sqlite.gz`;
  const dias = Array.from({ length: 500 }, (_, i) => somarDias('2026-12-22', -i));
  const ficam = [...BackupService.escolherRetencao([...dias.map((d) => nome(d)), nome('2026-12-22', '120000'), 'outro-arquivo.sqlite'])].sort().reverse();
  check('fica a mais nova do dia, nao as duas', ficam[0] === nome('2026-12-22', '120000') && !ficam.includes(nome('2026-12-22')), ficam.slice(0, 2));
  check('ultimos 7 dias', Array.from({ length: 6 }, (_, i) => nome(somarDias('2026-12-22', -i - 1))).every((n) => ficam.includes(n)));
  check('a ultima copia de cada uma das 4 semanas (domingo)', ['2026-12-20', '2026-12-13', '2026-12-06'].every((d) => ficam.includes(nome(d))), ficam);
  check('a ultima copia de cada um dos 12 meses', ['2026-11-30', '2026-10-31', '2026-02-28', '2026-01-31'].every((d) => ficam.includes(nome(d))) && !ficam.some((n) => n.includes('2025-')), ficam);
  check('no total, 20 arquivos de 501', ficam.length === 20, ficam.length);
  check('nome no fuso da academia: a copia da noite vem depois da da manha', BackupService.nomeNovo(new Date('2026-12-23T01:30:05Z')).startsWith('gym-system-2026-12-22-223005.'));
  check('arquivo de outro nome nunca entra na conta', !ficam.includes('outro-arquivo.sqlite'));

  grupo('Permissao');
  const master = await loginMaster();
  const owner = await login('owner');
  const matriz = unidade(owner, 'matriz');
  check('dono da rede -> 403', (await req('GET', '/rotinas', { s: owner, unit: matriz })).s === 403);
  check('dono nao dispara copia -> 403', (await req('POST', '/rotinas/backup/executar', { s: owner, unit: matriz })).s === 403);
  check('sem sessao -> 401', (await req('GET', '/rotinas')).s === 401);
  let r = await req('GET', '/rotinas', { s: master });
  check('conta master ve as cinco rotinas', r.s === 200 && r.j.rotinas.map((x) => x.chave).join() === 'contas_recorrentes,backup,consistencia,conferencia_caixa,verificacao_logs', r.t);
  check('agendamento desligado no teste', r.j.agendamento_ligado === false);
  check('rotina inexistente -> 404', (await req('POST', '/rotinas/constructor/executar', { s: master })).s === 404);

  grupo('Copia do banco');
  r = await req('POST', '/rotinas/backup/executar', { s: master });
  check('copia criada e restauracao conferida', r.s === 201 && r.j.status === 'ok' && r.j.detalhe.verificacao === 'restauracao' && r.j.origem === 'manual', r.t);
  const versao = 'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout"\nCommand was: SET transaction_timeout = 0;';
  check('restauracao: aceita so a recusa do ajuste de versao', BackupService.soRecusouTransactionTimeout(versao)
    && !BackupService.soRecusouTransactionTimeout(`${versao}\npg_restore: error: COPY failed for table "aluno"`) && !BackupService.soRecusouTransactionTimeout(''));
  const arquivo = path.join(process.env.BACKUP_DIR, r.j.detalhe.nome);
  if (PG && fs.existsSync(arquivo)) {
    // RESTORE_TEST_DATABASE_URL: o pg_restore acabou de recriar o banco de teste.
    const pg = require('pg');
    const { configuracao } = require('../../backend/database/postgres/conexao');
    const copia = new pg.Client(configuracao(process.env.RESTORE_TEST_DATABASE_URL));
    await copia.connect();
    for (const t of ['aluno', 'mensalidade', 'pagamento', 'conta_financeira', 'acesso']) {
      const na = Number((await copia.query(`SELECT COUNT(*) AS n FROM ${t}`)).rows[0].n);
      const n = Number((await db.get(`SELECT COUNT(*) AS n FROM ${t}`)).n);
      check(`${t}: o banco restaurado tem as mesmas linhas`, na === n, [na, n]);
    }
    await copia.end();
    check('aparece na lista de copias', (await req('GET', '/rotinas', { s: master })).j.copias.some((c) => c.nome === r.j.detalhe.nome));
  } else if (fs.existsSync(arquivo)) {
    const linhas = await BackupService.comPastaTemporaria(async (tmp) => {
      const alvo = path.join(tmp, 'x.sqlite');
      await BackupService.descompactar(arquivo, alvo);
      return BackupService.conferirSqlite(alvo);
    });
    for (const t of ['aluno', 'mensalidade', 'pagamento', 'conta_financeira', 'acesso', 'audit_log']) {
      const n = Number((await db.get(`SELECT COUNT(*) AS n FROM ${t}`)).n);
      check(`${t}: a copia tem as ${t === 'audit_log' ? 'linhas de antes do registro da rotina' : 'mesmas linhas'}`, t === 'audit_log' ? n - linhas[t] === 1 : linhas[t] === n, [linhas[t], n]);
    }
    const ruim = path.join(process.env.BACKUP_DIR, 'ruim.sqlite');
    fs.writeFileSync(ruim, Buffer.alloc(4096, 7));
    let recusou = false;
    try { await BackupService.conferirSqlite(ruim); } catch { recusou = true; }
    fs.rmSync(ruim);
    check('arquivo corrompido e recusado', recusou);
    check('aparece na lista de copias', (await req('GET', '/rotinas', { s: master })).j.copias.some((c) => c.nome === r.j.detalhe.nome));
  } else {
    check('smoke e API usam a mesma BACKUP_DIR', false, 'defina BACKUP_DIR antes de subir a API');
  }

  grupo('Segunda copia cifrada');
  const fora = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-fora-'));
  const { cifrarArquivo, decifrarArquivo } = require('../../backend/utils/cifra');
  const falha1 = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
  process.env.BACKUP_COPIA_DIR = fora;
  delete process.env.BACKUP_SENHA;
  check('sem senha, a segunda copia nao sai', /BACKUP_SENHA/.test(await falha1(() => BackupService.gerar())) && fs.readdirSync(fora).length === 0);
  process.env.BACKUP_SENHA = 'senha-de-teste-123';
  await new Promise((ok) => { setTimeout(ok, 1100); });
  const dupla = await BackupService.gerar();
  const cifrado = path.join(fora, `${dupla.nome}.enc`);
  const bytes = fs.readFileSync(cifrado);
  check('segunda copia existe e nao e legivel', dupla.segunda_copia && bytes.subarray(0, 6).toString() === 'GYMBK1' && !bytes.includes('SQLite format') && !fs.existsSync(path.join(fora, dupla.nome)));
  const aberto = path.join(fora, 'aberto');
  await decifrarArquivo(cifrado, aberto, 'senha-de-teste-123');
  check('abre com a senha e e identica a primeira', fs.readFileSync(aberto).equals(fs.readFileSync(path.join(process.env.BACKUP_DIR, dupla.nome))));
  check('senha errada nao abre', /senha errada/.test(await falha1(() => decifrarArquivo(cifrado, aberto, 'senha-de-teste-124'))));
  bytes[bytes.length - 40] ^= 1;
  fs.writeFileSync(path.join(fora, 'alterado'), bytes);
  check('arquivo alterado nao abre', /senha errada ou arquivo alterado/.test(await falha1(() => decifrarArquivo(path.join(fora, 'alterado'), aberto, 'senha-de-teste-123'))));
  fs.writeFileSync(path.join(fora, 'vazio'), '');
  await cifrarArquivo(path.join(fora, 'vazio'), path.join(fora, 'vazio.enc'), 'x');
  await decifrarArquivo(path.join(fora, 'vazio.enc'), path.join(fora, 'vazio2'), 'x');
  check('arquivo vazio vai e volta', fs.statSync(path.join(fora, 'vazio2')).size === 0);
  const soArquivos = fs.existsSync(path.join(fora, 'arquivos')) ? fs.readdirSync(path.join(fora, 'arquivos'), { recursive: true, withFileTypes: true }).filter((x) => x.isFile()) : [];
  check('fotos e comprovantes tambem saem cifrados', soArquivos.every((x) => x.name.endsWith('.enc')), soArquivos.length);
  fs.rmSync(fora, { recursive: true, force: true });
  delete process.env.BACKUP_COPIA_DIR;

  grupo('Conferencia dos dados');
  r = await req('POST', '/rotinas/consistencia/executar', { s: master });
  check('roda e resume', r.s === 201 && ['ok', 'achados'].includes(r.j.status) && /conferências/.test(r.j.resumo), r.t);
  check('nenhuma conferencia quebrou', r.j.detalhe.achados.every((a) => a.status !== 'erro'), r.j.detalhe.achados.filter((a) => a.status === 'erro'));
  check('detalhe nao leva exemplos com dados de aluno', !JSON.stringify(r.j.detalhe).includes('exemplos'));

  const sobrepostas = async () => (await req('POST', '/rotinas/consistencia/executar', { s: master })).j.detalhe.achados.filter((x) => /sobreposta/i.test(x.titulo)).reduce((n, x) => n + x.total, 0);
  const base = await db.get("SELECT * FROM mensalidade WHERE status = 'pago' AND deleted_at IS NULL ORDER BY id LIMIT 1");
  const antes = await sobrepostas();
  const repetir = (politica) => db.run(`INSERT INTO mensalidade (aluno_id, plano_id, vencimento, valor_cobrado, desconto_aplicado, status, data_inicio, data_fim, tenant_id, unit_id, politica_emissao)
    VALUES (?, ?, ?, 10, 0, 'pago', ?, ?, ?, ?, ?)`, [base.aluno_id, base.plano_id, base.data_fim, base.data_fim, base.data_fim, base.tenant_id, base.unit_id, politica]);
  await repetir('multa_cancelamento');
  check('multa de cancelamento nao conta como mensalidade sobreposta', await sobrepostas() === antes);
  await repetir('ciclo_integral');
  check('mensalidade paga em cima de outra continua acusada', await sobrepostas() > antes);
  await db.run('DELETE FROM mensalidade WHERE aluno_id = ? AND valor_cobrado = 10 AND data_inicio = data_fim', [base.aluno_id]);

  grupo('Agendamento');
  const as = (dia, hora) => new Date(`${dia}T${hora}:00-03:00`);
  const D = somarDias(hoje(), 400);
  await db.run('DELETE FROM rotina_execucao WHERE dia >= ?', [D]);
  check('antes das 3h nao roda', (await RotinaService.verificar(as(D, '02:59'))).length === 0);
  const [a, b] = await Promise.all([RotinaService.verificar(as(D, '03:00')), RotinaService.verificar(as(D, '03:00'))]);
  const doDia = async (dia) => db.all("SELECT rotina, status, tentativas FROM rotina_execucao WHERE dia = ? AND origem = 'agendada' ORDER BY id", [dia]);
  check('duas APIs ao mesmo tempo: cada rotina roda uma vez', a.length + b.length === 5 && (await doDia(D)).length === 5, [a.length, b.length]);
  check('mais tarde no mesmo dia nao repete', (await RotinaService.verificar(as(D, '18:00'))).length === 0);
  const D2 = somarDias(D, 1);
  const original = RotinaService.ROTINAS.contas_recorrentes.executar;
  RotinaService.ROTINAS.contas_recorrentes.executar = async () => { throw new Error('falha de proposito'); };
  const erro = console.error; console.error = () => {};
  for (let i = 0; i < 5; i += 1) await RotinaService.verificar(as(D2, `0${3 + i}:10`));
  console.error = erro;
  RotinaService.ROTINAS.contas_recorrentes.executar = original;
  const falha = (await doDia(D2)).find((x) => x.rotina === 'contas_recorrentes');
  check('falha tenta de novo ate 3 vezes e para', falha.status === 'falhou' && Number(falha.tentativas) === 3, falha);
  const avisos = await RotinaService.alertas();
  check('a falha vira aviso para a conta master', avisos.some((x) => x.rotina === 'contas_recorrentes' && x.tipo === 'falhou'), avisos);
  check('dono da rede nao recebe o aviso', (await req('GET', '/rotinas/alertas', { s: owner, unit: matriz })).s === 403);
  check('a falha de uma nao impede as outras', (await doDia(D2)).filter((x) => x.status !== 'falhou').length === 4);
  r = await req('GET', '/rotinas/historico?pagina=1&limite=5', { s: master });
  check('historico paginado', r.s === 200 && r.j.data.length === 5 && r.j.total >= 8, r.t);
  await db.run('DELETE FROM rotina_execucao WHERE dia >= ?', [D]);
});
