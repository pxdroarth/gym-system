// Central de integracoes de acesso (22/12/2026): equipamentos, credenciais do
// aluno e passagens. O equipamento identifica, o AccessService decide e o
// resultado fica em access_events (tecnico) e em acesso (a entrada em si).
//
// LGPD: rosto e digital ficam no equipamento. Aqui so entra "tem ou nao tem", a
// data, quem registrou e o consentimento. Cartao e QR Code ficam em HMAC.
const crypto = require('crypto');
const { runQuery, runGet, runExecute, runTransaction } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const AccessService = require('./AccessService');
const AlunoConsultaService = require('./AlunoConsultaService');
const PoliticaService = require('./PoliticaService');
const { hashToken, generateToken } = require('../utils/passwordHash');
const { lerPaginacao } = require('../utils/paginacao');
const { dataLocalISO, instanteDeHorarioLocal } = require('../utils/dataLocal');
const { METODOS, TIPOS, SENTIDOS, BIOMETRIA, CONECTORES, publico } = require('../integracoes/conectores');

const ONLINE_MS = 2 * 60 * 1000;
const agora = () => new Date().toISOString();
const escopo = (s) => [s.tenant_id, s.unit_id];
const erro = (mensagem, status, code) => new AppError(mensagem, status, code);

// Sem a chave, um numero de cartao (curto) seria descoberto por tentativa.
function chaveDeCredencial() {
  const chave = process.env.CREDENCIAL_CHAVE;
  if (chave && chave.length >= 32) return chave;
  if (process.env.NODE_ENV === 'production') throw erro('Defina CREDENCIAL_CHAVE (32 letras ou mais) para usar cartoes e biometria', 503, 'CREDENCIAL_CHAVE_AUSENTE');
  return 'somente-para-desenvolvimento-local-gym-system';
}
const normalizar = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hmac = (chave, texto) => crypto.createHmac('sha256', chave).update(texto).digest('hex');
// Cada unidade tem a sua chave, derivada da geral: e a unica que o computador da
// recepcao recebe, e ela nao serve para nenhuma outra unidade.
const chaveDaUnidade = (scope) => hmac(chaveDeCredencial(), ['unidade', ...escopo(scope)].join('|'));
const digerir = (scope, tipo, valor) => `u1:${hmac(chaveDaUnidade(scope), `${tipo}|${normalizar(valor)}`)}`;
// Cadastros feitos ate 22/12/2026 usavam a chave geral. Continuam valendo e
// passam para a forma nova na primeira passagem.
const digerirAntigo = (scope, tipo, valor) => hmac(chaveDeCredencial(), [...escopo(scope), tipo, normalizar(valor)].join('|'));

// ---------- Equipamentos ----------

function publicarEquipamento(d) {
  const conector = CONECTORES[d.provider];
  let conexao = 'sem_sinal';
  if (d.status !== 'ativo') conexao = 'desativado';
  else if (!conector) conexao = 'sem_conector';
  else if (conector.simulado) conexao = Number(d.simulado_fora) === 1 ? 'fora_do_ar' : 'online';
  else if (conector.situacao === 'so_pelo_programa_local' && !Number(d.programas)) conexao = 'aguardando_programa_local';
  else if (d.last_seen_at) conexao = Date.now() - Date.parse(d.last_seen_at) < ONLINE_MS ? 'online' : 'fora_do_ar';
  return {
    id: d.id, nome: d.nome, conector: d.provider, conector_nome: conector?.nome || d.provider, simulado: Boolean(conector?.simulado),
    tipo: d.tipo, modelo: d.modelo || null, ip: d.ip || null, porta: d.porta || null, sentido: d.sentido || 'entrada',
    status: d.status, conexao, ultima_comunicacao: d.last_seen_at || null,
    chave_final: d.chave_final || null, criado_em: d.created_at,
  };
}

function validarEquipamento(p = {}, atual = null) {
  const nome = String(p.nome ?? atual?.nome ?? '').trim();
  const provider = atual?.provider || String(p.conector || '');
  const conector = Object.hasOwn(CONECTORES, provider) ? CONECTORES[provider] : null;
  const tipo = String(p.tipo ?? atual?.tipo ?? 'catraca');
  const sentido = String(p.sentido ?? atual?.sentido ?? 'entrada');
  const ip = conector?.usa_endereco ? String(p.ip ?? atual?.ip ?? '').trim() : '';
  const portaTexto = conector?.usa_endereco ? String(p.porta ?? atual?.porta ?? '').trim() : '';
  if (nome.length < 2 || nome.length > 60) throw erro('Informe o nome do equipamento (2 a 60 letras)', 400, 'EQUIPAMENTO_NOME_INVALIDO');
  if (!conector) throw erro('Escolha o tipo de conexao', 400, 'CONECTOR_INVALIDO');
  if (!Object.hasOwn(TIPOS, tipo)) throw erro('Tipo de equipamento invalido', 400, 'EQUIPAMENTO_TIPO_INVALIDO');
  if (!Object.hasOwn(SENTIDOS, sentido)) throw erro('Sentido invalido', 400, 'EQUIPAMENTO_SENTIDO_INVALIDO');
  if (ip && !/^[a-z0-9]([a-z0-9.-]{0,98}[a-z0-9])?$/i.test(ip)) throw erro('Endereco IP invalido', 400, 'EQUIPAMENTO_IP_INVALIDO');
  if (portaTexto && !(/^\d{1,5}$/.test(portaTexto) && Number(portaTexto) >= 1 && Number(portaTexto) <= 65535)) throw erro('Porta invalida (1 a 65535)', 400, 'EQUIPAMENTO_PORTA_INVALIDA');
  return { nome, provider, tipo, sentido, modelo: String(p.modelo ?? atual?.modelo ?? '').trim().slice(0, 80) || null, ip: ip || null, porta: portaTexto ? Number(portaTexto) : null };
}

const SELECT_EQUIPAMENTO = `SELECT access_devices.*, (SELECT COUNT(*) FROM programa_local p
  WHERE p.tenant_id = access_devices.tenant_id AND p.unit_id = access_devices.unit_id AND p.status = 'ativo') AS programas FROM access_devices`;

async function obterEquipamento(id, scope, db = { get: runGet }) {
  const d = await db.get(`${SELECT_EQUIPAMENTO} WHERE id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL`, [Number(id) || 0, ...escopo(scope)]);
  if (!d) throw erro('Equipamento nao encontrado', 404, 'EQUIPAMENTO_NAO_ENCONTRADO');
  return d;
}

const auditar = (tx, actor, scope, action, recordId, before, after) => AuditService.logAction({
  actor, action, module: 'integracoes', recordType: 'access_devices', recordId, before, after, ...scope,
}, tx);

function novaChave() {
  const chave = `gs_${generateToken()}`;
  return { chave, hash: hashToken(chave), final: chave.slice(-4) };
}

async function listarEquipamentos(scope) {
  return (await runQuery(`${SELECT_EQUIPAMENTO} WHERE tenant_id = ? AND unit_id = ? AND deleted_at IS NULL ORDER BY nome COLLATE NOCASE, id`, escopo(scope))).map(publicarEquipamento);
}

async function criarEquipamento(payload, actor, scope) {
  const d = validarEquipamento(payload);
  const chave = CONECTORES[d.provider].usa_chave ? novaChave() : null;
  return runTransaction(async (tx) => {
    const { lastID } = await tx.run(
      `INSERT INTO access_devices (tenant_id, unit_id, nome, provider, tipo, modelo, ip, porta, sentido, chave_hash, chave_final, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ativo', datetime('now'), datetime('now'))`,
      [...escopo(scope), d.nome, d.provider, d.tipo, d.modelo, d.ip, d.porta, d.sentido, chave?.hash || null, chave?.final || null]
    );
    const publicado = publicarEquipamento(await obterEquipamento(lastID, scope, tx));
    await auditar(tx, actor, scope, 'cadastrar_equipamento', lastID, null, publicado);
    // A chave aparece so nesta resposta; no banco fica o hash.
    return chave ? { ...publicado, chave: chave.chave } : publicado;
  });
}

async function atualizarEquipamento(id, payload = {}, actor, scope) {
  return runTransaction(async (tx) => {
    const atual = await obterEquipamento(id, scope, tx);
    const d = validarEquipamento(payload, atual);
    const status = payload.status === undefined ? atual.status : String(payload.status);
    if (!['ativo', 'inativo'].includes(status)) throw erro('Situacao invalida', 400, 'EQUIPAMENTO_STATUS_INVALIDO');
    const fora = payload.simulado_fora === undefined ? Number(atual.simulado_fora) : Number(Boolean(payload.simulado_fora) && CONECTORES[atual.provider]?.simulado);
    await tx.run(
      "UPDATE access_devices SET nome = ?, tipo = ?, modelo = ?, ip = ?, porta = ?, sentido = ?, status = ?, simulado_fora = ?, updated_at = datetime('now') WHERE id = ?",
      [d.nome, d.tipo, d.modelo, d.ip, d.porta, d.sentido, status, fora, atual.id]
    );
    const depois = publicarEquipamento(await obterEquipamento(atual.id, scope, tx));
    await auditar(tx, actor, scope, 'alterar_equipamento', atual.id, publicarEquipamento(atual), depois);
    return depois;
  });
}

async function trocarChave(id, actor, scope) {
  return runTransaction(async (tx) => {
    const atual = await obterEquipamento(id, scope, tx);
    if (!CONECTORES[atual.provider]?.usa_chave) throw erro('Este equipamento nao usa chave', 409, 'EQUIPAMENTO_SEM_CHAVE');
    const chave = novaChave();
    await tx.run("UPDATE access_devices SET chave_hash = ?, chave_final = ?, updated_at = datetime('now') WHERE id = ?", [chave.hash, chave.final, atual.id]);
    await auditar(tx, actor, scope, 'trocar_chave_equipamento', atual.id, { chave_final: atual.chave_final }, { chave_final: chave.final });
    return { id: atual.id, chave: chave.chave, chave_final: chave.final };
  });
}

async function removerEquipamento(id, actor, scope) {
  return runTransaction(async (tx) => {
    const atual = await obterEquipamento(id, scope, tx);
    await tx.run("UPDATE access_devices SET deleted_at = datetime('now'), status = 'inativo', chave_hash = NULL, updated_at = datetime('now') WHERE id = ?", [atual.id]);
    await auditar(tx, actor, scope, 'remover_equipamento', atual.id, publicarEquipamento(atual), null);
    return { ok: true };
  });
}

function exigirEmOperacao(d) {
  const { conexao } = publicarEquipamento(d);
  if (conexao === 'desativado') throw erro('Equipamento desativado', 409, 'EQUIPAMENTO_DESATIVADO');
  if (conexao === 'aguardando_programa_local') throw erro('Este equipamento precisa do programa do computador da recepção. Conecte um na aba Computador da recepção.', 409, 'EQUIPAMENTO_AGUARDANDO_PROGRAMA');
  if (CONECTORES[d.provider]?.simulado && conexao === 'fora_do_ar') throw erro('Equipamento fora do ar', 409, 'EQUIPAMENTO_FORA_DO_AR');
}

// Teste de comunicacao: o simulador responde na hora; o HTTP mostra o ultimo sinal.
async function testarEquipamento(id, scope) {
  const d = await obterEquipamento(id, scope);
  exigirEmOperacao(d);
  if (CONECTORES[d.provider].simulado) {
    await runExecute('UPDATE access_devices SET last_seen_at = ? WHERE id = ?', [agora(), d.id]);
    return { ok: true, mensagem: 'O equipamento simulado respondeu.' };
  }
  const { conexao, ultima_comunicacao: ultima } = publicarEquipamento(d);
  if (conexao === 'online') return { ok: true, mensagem: 'O equipamento deu sinal nos últimos 2 minutos.' };
  if (CONECTORES[d.provider].situacao === 'so_pelo_programa_local') return { ok: false, mensagem: ultima ? 'O computador da recepção não consegue mais falar com ele. Confira o cabo, o IP e a porta.' : 'O computador da recepção ainda não conseguiu falar com ele. Confira o IP e a porta; a conferência roda a cada minuto.' };
  return { ok: false, mensagem: ultima ? 'Sem sinal há mais de 2 minutos. Confira a rede e a chave.' : 'Ainda não recebemos nenhum sinal. Configure a chave no equipamento.' };
}

// ---------- Credenciais do aluno ----------

const publicarCredencial = (c) => ({
  id: c.id, tipo: c.tipo, tipo_nome: METODOS[c.tipo] || c.tipo, situacao: c.status, final: c.identificador_final || null,
  cadastrada_em: c.enrolled_at, consentimento_em: c.consentimento_em || null, registrado_por: c.registrado_por_nome || null, equipamento_id: c.device_id || null,
});

const metodosPermitidos = (scope, db = null) => PoliticaService.obter(scope, 'acesso.metodos', db);

async function obterAluno(id, scope, db = { get: runGet }) {
  const a = await db.get('SELECT id, nome, matricula, status FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [Number(id) || 0, ...escopo(scope)]);
  if (!a) throw erro('Aluno nao encontrado', 404, 'ALUNO_NAO_ENCONTRADO');
  return a;
}

async function credenciaisDoAluno(alunoId, scope) {
  await obterAluno(alunoId, scope);
  const linhas = await runQuery(
    'SELECT * FROM access_credentials WHERE aluno_id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL ORDER BY tipo, id', [Number(alunoId), ...escopo(scope)]
  );
  return { metodos: await metodosPermitidos(scope), credenciais: linhas.map(publicarCredencial) };
}

async function cadastrarCredencial(alunoId, payload = {}, actor, scope) {
  const tipo = String(payload.tipo || '');
  if (!Object.hasOwn(METODOS, tipo)) throw erro('Tipo de identificacao invalido', 400, 'METODO_INVALIDO');
  const biometria = BIOMETRIA.includes(tipo);
  if (biometria && payload.consentimento !== true) throw erro('Registre o consentimento do aluno antes de cadastrar a biometria', 400, 'CONSENTIMENTO_OBRIGATORIO');
  return runTransaction(async (tx) => {
    if (!(await metodosPermitidos(scope, tx)).includes(tipo)) throw erro(`${METODOS[tipo]} esta desligado nas regras da unidade`, 409, 'METODO_DESLIGADO');
    const aluno = await obterAluno(alunoId, scope, tx);
    if (String(aluno.status || '').toLowerCase() !== 'ativo') throw erro('Aluno inativo', 409, 'ALUNO_INATIVO');
    const existente = await tx.get('SELECT id FROM access_credentials WHERE aluno_id = ? AND tipo = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL', [aluno.id, tipo, ...escopo(scope)]);
    if (existente) throw erro(`O aluno ja tem ${METODOS[tipo]}. Remova a atual antes de cadastrar outra.`, 409, 'CREDENCIAL_JA_EXISTE');

    let equipamento = null;
    let valor;
    let codigo = null;
    let situacao = 'ativo';
    if (biometria) {
      // O equipamento guarda o rosto ou a digital com este codigo da pessoa.
      equipamento = await obterEquipamento(payload.equipamento_id, scope, tx);
      exigirEmOperacao(equipamento);
      valor = String(aluno.id);
      codigo = valor;
      if (!CONECTORES[equipamento.provider].simulado) situacao = 'pendente';
    } else if (tipo === 'cartao') {
      valor = normalizar(payload.identificador);
      if (valor.length < 4 || valor.length > 40) throw erro('Informe o numero do cartao (4 a 40 letras ou numeros)', 400, 'CARTAO_INVALIDO');
    } else {
      valor = `GS${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
      codigo = valor;
    }
    const hash = digerir(scope, tipo, valor);
    const dono = await tx.get(
      `SELECT a.nome FROM access_credentials c JOIN aluno a ON a.id = c.aluno_id
       WHERE c.tipo = ? AND c.identificador_hash IN (?, ?) AND c.tenant_id = ? AND c.unit_id = ? AND c.deleted_at IS NULL AND c.revoked_at IS NULL`, [tipo, hash, digerirAntigo(scope, tipo, valor), ...escopo(scope)]
    );
    if (dono) throw erro(`Este cartao ja esta com ${dono.nome}`, 409, 'CREDENCIAL_EM_USO');
    const { lastID } = await tx.run(
      `INSERT INTO access_credentials (tenant_id, unit_id, aluno_id, tipo, identificador_hash, identificador_final, provider, device_id, status, enrolled_at, consentimento_em, registrado_por_nome, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
      [...escopo(scope), aluno.id, tipo, hash, tipo === 'cartao' ? valor.slice(-4) : null, equipamento?.provider || 'sistema', equipamento?.id || null, situacao, agora(), biometria ? agora() : null, actor.name || null]
    );
    const publicada = publicarCredencial(await tx.get('SELECT * FROM access_credentials WHERE id = ?', [lastID]));
    await AuditService.logAction({ actor, action: 'cadastrar_credencial', module: 'integracoes', recordType: 'access_credentials', recordId: lastID, after: publicada, metadata: { aluno_id: aluno.id, consentimento: biometria ? true : null }, ...scope }, tx);
    return { ...publicada, codigo };
  });
}

async function revogarCredencial(id, actor, scope) {
  return runTransaction(async (tx) => {
    const c = await tx.get('SELECT * FROM access_credentials WHERE id = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL', [Number(id) || 0, ...escopo(scope)]);
    if (!c) throw erro('Credencial nao encontrada', 404, 'CREDENCIAL_NAO_ENCONTRADA');
    await tx.run("UPDATE access_credentials SET status = 'revogado', revoked_at = ?, updated_at = datetime('now') WHERE id = ?", [agora(), c.id]);
    await AuditService.logAction({ actor, action: 'remover_credencial', module: 'integracoes', recordType: 'access_credentials', recordId: c.id, before: publicarCredencial(c), metadata: { aluno_id: c.aluno_id }, ...scope }, tx);
    const apagarNoEquipamento = BIOMETRIA.includes(c.tipo) && !CONECTORES[c.provider]?.simulado;
    return { ok: true, apagar_no_equipamento: apagarNoEquipamento };
  });
}

// Alunos ativos com o que cada um ja tem. `falta` filtra quem nao tem o metodo.
async function listarAlunos(scope, filtros = {}) {
  const pag = lerPaginacao({ pagina: 1, ...filtros });
  const termo = AlunoConsultaService.filtroTermo(filtros.termo);
  const tem = 'EXISTS (SELECT 1 FROM access_credentials c WHERE c.aluno_id = a.id AND c.tenant_id = a.tenant_id AND c.unit_id = a.unit_id AND c.deleted_at IS NULL AND c.revoked_at IS NULL';
  const partes = ["a.tenant_id = ? AND a.unit_id = ? AND COALESCE(a.status, 'ativo') = 'ativo'"];
  const params = [...escopo(scope)];
  const falta = String(filtros.falta || '');
  if (Object.hasOwn(METODOS, falta)) { partes.push(`NOT ${tem} AND c.tipo = ?)`); params.push(falta); }
  if (falta === 'qualquer') partes.push(`NOT ${tem})`);
  const where = `WHERE ${partes.join(' AND ')}${termo.sql}`;
  const todos = [...params, ...termo.params];
  const { total } = await runGet(`SELECT COUNT(*) AS total FROM aluno a ${where}`, todos);
  const alunos = await runQuery(`SELECT a.id, a.nome, a.matricula FROM aluno a ${where} ORDER BY a.nome COLLATE NOCASE, a.id LIMIT ? OFFSET ?`, [...todos, pag.limite, pag.offset]);
  const credenciais = alunos.length ? await runQuery(
    `SELECT * FROM access_credentials WHERE tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL AND aluno_id IN (${alunos.map(() => '?').join(', ')})`,
    [...escopo(scope), ...alunos.map((a) => a.id)]
  ) : [];
  const contagem = await runQuery(
    `SELECT c.tipo, COUNT(DISTINCT c.aluno_id) AS n FROM access_credentials c JOIN aluno a ON a.id = c.aluno_id AND COALESCE(a.status, 'ativo') = 'ativo'
     WHERE c.tenant_id = ? AND c.unit_id = ? AND c.deleted_at IS NULL AND c.revoked_at IS NULL GROUP BY c.tipo`, escopo(scope)
  );
  const { ativos } = await runGet("SELECT COUNT(*) AS ativos FROM aluno a WHERE a.tenant_id = ? AND a.unit_id = ? AND COALESCE(a.status, 'ativo') = 'ativo'", escopo(scope));
  return {
    data: alunos.map((a) => ({ ...a, credenciais: credenciais.filter((c) => Number(c.aluno_id) === Number(a.id)).map(publicarCredencial) })),
    total: Number(total), pagina: pag.pagina, limite: pag.limite, metodos: await metodosPermitidos(scope),
    resumo: { alunos_ativos: Number(ativos), por_metodo: Object.fromEntries(contagem.map((c) => [c.tipo, Number(c.n)])) },
  };
}

// ---------- Passagens ----------

const MENSAGENS = {
  metodo_desligado: 'Forma de entrada desligada pela academia', credencial_desconhecida: 'Identificação não encontrada', saida: 'Até logo',
  mensalidade_vencida: 'Procure a recepção', aluno_inativo: 'Procure a recepção', fora_do_horario_plano: 'Fora do horário do plano',
};

const publicarPassagem = (e, extra = {}) => ({
  id: e.id, decisao: e.decision_status, motivo: e.decision_reason || null, tipo: e.credential_type, sentido: e.sentido || null,
  teste: Number(e.teste) === 1, recebida_em: e.received_at, acesso_id: e.acesso_id || null, ...extra,
});

// `dados`: { tipo, identificador, sentido, id_passagem }. A mesma id_passagem do
// mesmo equipamento devolve a primeira decisao, sem registrar outra entrada.
async function receberPassagem(d, dados = {}, { teste = false } = {}) {
  exigirEmOperacao(d);
  const scope = { tenant_id: Number(d.tenant_id), unit_id: Number(d.unit_id) };
  const tipo = String(dados.tipo || '');
  if (!Object.hasOwn(METODOS, tipo)) throw erro(`Tipo invalido. Use: ${Object.keys(METODOS).join(', ')}`, 400, 'METODO_INVALIDO');
  const valor = normalizar(dados.identificador);
  if (!valor) throw erro('Informe o identificador', 400, 'IDENTIFICADOR_OBRIGATORIO');
  if (d.sentido === 'ambos' && !['entrada', 'saida'].includes(dados.sentido)) throw erro('Informe o sentido: entrada ou saida', 400, 'SENTIDO_OBRIGATORIO');
  const sentido = d.sentido === 'ambos' ? dados.sentido : d.sentido;
  const correlacao = `${d.id}:${dados.id_passagem || crypto.randomUUID()}`;
  const quando = agora();
  await runExecute('UPDATE access_devices SET last_seen_at = ? WHERE id = ?', [quando, d.id]);
  const inserido = await runExecute(
    `INSERT INTO access_events (tenant_id, unit_id, device_id, provider, credential_type, external_identifier_masked, correlation_id, received_at, decision_status, sentido, teste)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'recebido', ?, ?) ON CONFLICT DO NOTHING`,
    [...escopo(scope), d.id, d.provider, tipo, tipo === 'cartao' ? `****${valor.slice(-4)}` : null, correlacao, quando, sentido, teste ? 1 : 0]
  );
  const evento = await runGet('SELECT * FROM access_events WHERE tenant_id = ? AND unit_id = ? AND provider = ? AND correlation_id = ?', [...escopo(scope), d.provider, correlacao]);
  if (inserido.changes !== 1) {
    if (evento.decision_status === 'recebido') throw erro('Esta passagem ainda esta sendo processada', 409, 'PASSAGEM_EM_PROCESSAMENTO');
    return publicarPassagem(evento, { repetida: true, mensagem: mensagemDa(evento) });
  }

  let aluno = null;
  let credencial = null;
  let resultado;
  try {
    if (!(await metodosPermitidos(scope)).includes(tipo)) resultado = { status: 'negado', motivo: 'metodo_desligado' };
    else {
      credencial = await runGet(
        'SELECT * FROM access_credentials WHERE tipo = ? AND identificador_hash IN (?, ?) AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL',
        [tipo, digerir(scope, tipo, valor), digerirAntigo(scope, tipo, valor), ...escopo(scope)]
      );
      if (!credencial) resultado = { status: 'negado', motivo: 'credencial_desconhecida' };
      else {
        aluno = await runGet('SELECT id, nome, matricula FROM aluno WHERE id = ?', [credencial.aluno_id]);
        // O equipamento reconheceu a pessoa: o cadastro que estava pendente existe.
        if (credencial.status === 'pendente' || !String(credencial.identificador_hash).startsWith('u1:')) {
          await runExecute("UPDATE access_credentials SET status = 'ativo', identificador_hash = ?, updated_at = datetime('now') WHERE id = ?", [digerir(scope, tipo, valor), credencial.id]);
        }
        if (sentido === 'saida') resultado = { status: 'liberado', motivo: 'saida' };
        else if (teste) {
          const a = await AccessService.avaliarAcessoAluno(aluno.id, { scope });
          resultado = { status: a.ok ? 'liberado' : 'negado', motivo: a.motivo || null };
        } else {
          const r = await AccessService.registrarTentativaAcesso(aluno.id, { scope });
          resultado = { status: r.avaliacao.ok ? 'liberado' : 'negado', motivo: r.avaliacao.motivo || null, acesso_id: r.acesso.id };
        }
      }
    }
  } catch (falha) {
    // Sem decisao, a porta fica fechada e o erro aparece no monitor.
    await runExecute("UPDATE access_events SET decision_status = 'negado', decision_reason = 'erro_ao_decidir' WHERE id = ?", [evento.id]);
    throw falha;
  }
  await runExecute('UPDATE access_events SET decision_status = ?, decision_reason = ?, credential_id = ?, aluno_id = ?, acesso_id = ? WHERE id = ?',
    [resultado.status, resultado.motivo, credencial?.id || null, aluno?.id || null, resultado.acesso_id || null, evento.id]);
  const final = { ...evento, decision_status: resultado.status, decision_reason: resultado.motivo, acesso_id: resultado.acesso_id };
  return publicarPassagem(final, { repetida: false, mensagem: mensagemDa(final, aluno), aluno: aluno ? { id: aluno.id, nome: aluno.nome, matricula: aluno.matricula } : null });
}

function mensagemDa(evento, aluno = null) {
  if (evento.decision_status === 'liberado') return evento.decision_reason === 'saida' ? MENSAGENS.saida : `Bem-vindo${aluno ? `, ${String(aluno.nome).split(' ')[0]}` : ''}`;
  return MENSAGENS[evento.decision_reason] || 'Procure a recepção';
}

async function porChave(chave) {
  const d = typeof chave === 'string' && chave.startsWith('gs_')
    ? await runGet('SELECT * FROM access_devices WHERE chave_hash = ? AND deleted_at IS NULL', [hashToken(chave)]) : null;
  if (!d) throw erro('Chave de equipamento invalida', 401, 'CHAVE_INVALIDA');
  const ativa = await runGet("SELECT u.id FROM unit u JOIN tenant t ON t.id = u.tenant_id WHERE u.id = ? AND u.status = 'ativa' AND t.status = 'ativo'", [d.unit_id]);
  if (!ativa) throw erro('Unidade inativa', 403, 'UNIDADE_INATIVA');
  return d;
}

async function darSinal(d) {
  exigirEmOperacao(d);
  await runExecute('UPDATE access_devices SET last_seen_at = ? WHERE id = ?', [agora(), d.id]);
  return { ok: true, equipamento: d.nome, metodos: await metodosPermitidos({ tenant_id: Number(d.tenant_id), unit_id: Number(d.unit_id) }) };
}

// Passagem ou teste a partir da tela: usa a credencial que o aluno ja tem. So o
// simulador aceita; equipamento de verdade se testa passando nele.
async function passarPelaTela(equipamentoId, payload = {}, scope, { teste }) {
  const d = await obterEquipamento(equipamentoId, scope);
  if (!CONECTORES[d.provider]?.simulado) throw erro('Neste equipamento, teste passando nele: o resultado aparece no monitor', 409, 'TESTE_SO_NO_EQUIPAMENTO');
  const dados = { tipo: String(payload.tipo || ''), identificador: payload.identificador, sentido: payload.sentido, id_passagem: null };
  if (payload.aluno_id) {
    const aluno = await obterAluno(payload.aluno_id, scope);
    const c = await runGet('SELECT * FROM access_credentials WHERE aluno_id = ? AND tipo = ? AND tenant_id = ? AND unit_id = ? AND deleted_at IS NULL AND revoked_at IS NULL', [aluno.id, dados.tipo, ...escopo(scope)]);
    if (!c) throw erro(`O aluno ainda nao tem ${METODOS[dados.tipo] || 'essa identificacao'}`, 409, 'CREDENCIAL_AUSENTE');
    if (!BIOMETRIA.includes(c.tipo)) throw erro('Digite o numero do cartao ou o codigo do QR', 400, 'IDENTIFICADOR_OBRIGATORIO');
    dados.identificador = String(aluno.id);
  }
  return receberPassagem(d, dados, { teste });
}

async function listarPassagens(scope, filtros = {}) {
  const pag = lerPaginacao({ pagina: 1, ...filtros });
  const partes = ['e.tenant_id = ?', 'e.unit_id = ?'];
  const params = [...escopo(scope)];
  if (['liberado', 'negado'].includes(filtros.decisao)) { partes.push('e.decision_status = ?'); params.push(filtros.decisao); }
  if (Number(filtros.equipamento_id)) { partes.push('e.device_id = ?'); params.push(Number(filtros.equipamento_id)); }
  const where = `WHERE ${partes.join(' AND ')}`;
  const { total } = await runGet(`SELECT COUNT(*) AS total FROM access_events e ${where}`, params);
  const linhas = await runQuery(
    `SELECT e.*, d.nome AS equipamento_nome, a.nome AS aluno_nome, a.matricula AS aluno_matricula
     FROM access_events e LEFT JOIN access_devices d ON d.id = e.device_id LEFT JOIN aluno a ON a.id = e.aluno_id
     ${where} ORDER BY e.id DESC LIMIT ? OFFSET ?`, [...params, pag.limite, pag.offset]
  );
  return {
    data: linhas.map((e) => publicarPassagem(e, { equipamento: e.equipamento_nome, sem_internet: e.provider === 'programa_local', aluno: e.aluno_id ? { id: e.aluno_id, nome: e.aluno_nome, matricula: e.aluno_matricula } : null })),
    total: Number(total), pagina: pag.pagina, limite: pag.limite,
  };
}

async function monitor(scope) {
  const equipamentos = await listarEquipamentos(scope);
  const inicio = instanteDeHorarioLocal(`${dataLocalISO()}T00:00`)?.toISOString() || `${dataLocalISO()}T03:00:00.000Z`;
  const linhas = await runQuery('SELECT decision_status AS s, COUNT(*) AS n FROM access_events WHERE tenant_id = ? AND unit_id = ? AND received_at >= ? AND teste = 0 GROUP BY decision_status', [...escopo(scope), inicio]);
  const n = (s) => Number(linhas.find((l) => l.s === s)?.n || 0);
  const ativos = equipamentos.filter((e) => e.status === 'ativo');
  return { equipamentos, online: ativos.filter((e) => e.conexao === 'online').length, ativos: ativos.length, hoje: { liberadas: n('liberado'), negadas: n('negado') } };
}

module.exports = {
  catalogo: publico, listarEquipamentos, criarEquipamento, atualizarEquipamento, trocarChave, removerEquipamento, testarEquipamento,
  credenciaisDoAluno, cadastrarCredencial, revogarCredencial, listarAlunos,
  chaveDaUnidade, digerir, receberPassagem, porChave, darSinal, passarPelaTela, listarPassagens, monitor,
};
