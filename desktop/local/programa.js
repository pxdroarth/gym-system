// Programa local da academia (ADR-001 e ADR-003). Decide a entrada pela copia que
// a central mandou, com ou sem internet, por ate 24 horas; guarda cada entrada no
// disco e envia em lote. Nao conhece mensalidade nem valor: a central ja manda a
// decisao pronta de cada aluno para hoje e amanha.
const crypto = require('crypto');
const { abrirBanco, SEIS_HORAS } = require('./banco');
const { criarCentral } = require('./central');
const { respondeNaRede } = require('./equipamentos');

const MINUTO = 60 * 1000;
const DIA = 24 * 60 * MINUTO;
const LOTE = 200;
const NOMES_POR = 7 * DIA; // depois de vencida, os nomes ficam so para a liberacao manual
const PRAZO_CONFERENCIA = 1500;
const METODOS = ['facial', 'digital', 'cartao', 'qrcode'];
const CANCELADO = 'PROGRAMA_CANCELADO';

const normalizar = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const iguais = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

class Recusa extends Error {
  constructor(mensagem, status, code) { super(mensagem); this.status = status; this.code = code; }
}

function criarPrograma({ pasta, chaveBanco, api, chave, unidadeId, buscar, versao = null, sistema = null, relogio = Date.now, aviso = () => {}, aoMudar = () => {}, conferirRede = respondeNaRede }) {
  const banco = abrirBanco(pasta, chaveBanco, aviso);
  const central = criarCentral({ api, chave, buscar });
  let copia = banco.ler('copia'); // { dados, versao, sincronizada_em, valida_ate, desvio, reduzida }
  if (copia && copia.dados.unidade.id !== unidadeId) { banco.apagar('copia'); copia = null; }
  let visto = banco.ler('visto') || 0;
  let indice;
  let ligacao = { estado: 'conectando', desde: relogio(), erro: null }; // conectando | online | offline | cancelado | recusado
  let intervalo = 120000;
  let emCurso = null;
  let proxima = null;
  let ultimaConferenciaGeral = 0;
  let ultimoEnvio = 0;
  const relogios = [];
  let fechado = false;
  const sinais = new Map();
  const passando = new Map();

  function indexar() {
    const alunos = new Map((copia?.dados.alunos || []).map((a) => [a.i, a]));
    indice = {
      alunos, busca: [...alunos.values()].map((a) => [a, semAcento(`${a.n} ${a.m || ''}`)]),
      credenciais: new Map((copia?.dados.credenciais || []).map(([t, h, a]) => [`${t}|${h}`, a])),
      equipamentos: copia?.dados.equipamentos || [],
    };
  }
  indexar();

  // Hora da central: a do computador corrigida pela diferenca vista na ultima
  // sincronizacao. Se o relogio voltar no tempo, a copia deixa de valer.
  const agora = () => relogio() + (copia?.desvio || 0);
  const relogioVoltou = () => agora() < visto - 2 * MINUTO;
  function anotarHora() { const t = agora(); if (t > visto) { visto = t; banco.gravar('visto', visto); } }

  function validade() {
    if (!copia) return 'sem_copia';
    if (relogioVoltou()) return 'relogio_errado';
    if (copia.reduzida || agora() >= Date.parse(copia.valida_ate)) return 'copia_vencida';
    return 'valida';
  }

  function decidir(aluno) {
    const v = validade();
    if (v !== 'valida') return { ok: false, motivo: v };
    if (!aluno) return { ok: false, motivo: 'aluno_desconhecido' };
    const trecho = aluno.j?.find(([ate]) => ate * 1000 > agora());
    return trecho ? { ok: trecho[1] === 1, motivo: trecho[2] } : { ok: false, motivo: 'copia_vencida' };
  }

  const mudou = () => aoMudar(situacao());
  function ligar(estado, erro = null) {
    if (ligacao.estado !== estado) { ligacao = { estado, desde: relogio(), erro }; aviso(`central: ${estado}${erro ? ` (${erro})` : ''}`); mudou(); } else ligacao.erro = erro;
  }

  // Vencida: saem as decisoes e as credenciais. Sete dias depois, tudo.
  function expurgar() {
    if (!copia || relogioVoltou()) return;
    const vencida = agora() - Date.parse(copia.valida_ate);
    if (vencida > NOMES_POR) { banco.apagar('copia'); copia = null; } else if (vencida >= 0 && !copia.reduzida) {
      copia = { ...copia, reduzida: true, versao: null, dados: { ...copia.dados, chave_credencial: null, credenciais: [], alunos: copia.dados.alunos.map(({ i, n, m }) => ({ i, n, m })) } };
      banco.gravar('copia', copia);
    } else return;
    indexar(); mudou();
  }

  // ---------- Sincronizacao ----------

  async function enviarFila() {
    for (;;) {
      const lote = banco.pendentes(unidadeId, LOTE);
      if (!lote.length) break;
      const { resultados } = await central('POST', '/entradas', { entradas: lote });
      const de = new Map((Array.isArray(resultados) ? resultados : []).map((r) => [r.id, r]));
      let andou = 0;
      for (const e of lote) {
        const r = de.get(e.id);
        if (!['registrada', 'repetida', 'recusada'].includes(r?.situacao)) continue;
        banco.marcar(e.id, r.situacao, r.motivo, relogio());
        if (r.situacao === 'recusada') aviso(`entrada ${e.id} recusada pela central: ${r.motivo}`);
        andou += 1;
      }
      if (!andou) break;
    }
    ultimoEnvio = relogio();
  }

  function falhou(erro) {
    if (erro.code === CANCELADO) {
      // Computador desconectado pela academia: a copia sai na hora.
      banco.apagar('copia'); copia = null; indexar(); ligar('cancelado');
    } else if (erro.status >= 400 && erro.status < 500 && erro.status !== 429) ligar('recusado', erro.message);
    else ligar('offline', erro.message);
  }

  async function buscarCopia() {
    const antes = relogio();
    const r = await central('POST', '/sincronizar', {
      versao, sistema, pendentes: banco.contar(unidadeId).pendente || 0, versao_copia: copia?.versao || null,
      equipamentos: [...sinais].map(([id, sinal_em]) => ({ id, sinal_em })),
    });
    const depois = relogio();
    const dados = r.mudou ? r.copia : copia?.dados;
    if (!dados || !Number.isFinite(Date.parse(r.valida_ate))) throw new Error('Copia invalida');
    copia = { dados, versao: r.versao_copia, sincronizada_em: r.servidor_agora, valida_ate: r.valida_ate, desvio: Date.parse(r.servidor_agora) - Math.round((antes + depois) / 2) };
    visto = agora();
    banco.gravar('copia', copia); banco.gravar('visto', visto);
    intervalo = Math.min(10 * MINUTO, Math.max(5000, Number(r.intervalo_s) * 1000 || 120000));
    if (r.mudou) indexar();
  }

  function sincronizar() {
    emCurso ||= (async () => {
      try { await enviarFila(); await buscarCopia(); ligar('online'); mudou(); return true; } catch (erro) { falhou(erro); return false; } finally { emCurso = null; reagendar(); }
    })();
    return emCurso;
  }

  function reagendar(em = ligacao.estado === 'offline' ? 15000 : intervalo) {
    clearTimeout(proxima);
    if (!relogios.length || ligacao.estado === 'cancelado') return;
    proxima = setTimeout(sincronizar, em);
    proxima.unref?.();
  }

  // Entre duas copias, a fila sobe a cada minuto, ou antes se juntar muita coisa.
  async function envioLeve() {
    if (ligacao.estado !== 'online' || emCurso) return;
    const n = banco.contar(unidadeId).pendente || 0;
    if (!n || (n < 50 && relogio() - ultimoEnvio < MINUTO)) return;
    try { await enviarFila(); mudou(); } catch (erro) { falhou(erro); reagendar(); }
  }

  const comPrazo = (promessa, ms) => Promise.race([promessa, new Promise((r) => { setTimeout(r, ms, false).unref?.(); })]);

  // A catraca ia negar e ha internet: confere na hora com a central. Quem acabou
  // de pagar na recepcao nao espera a proxima copia.
  async function conferirAluno(alunoId) {
    if (ligacao.estado !== 'online' || validade() !== 'valida') return;
    try {
      const { aluno } = await central('GET', `/alunos/${alunoId}`, null, PRAZO_CONFERENCIA);
      if (!copia) return;
      const i = copia.dados.alunos.findIndex((a) => a.i === aluno.i);
      if (i >= 0) copia.dados.alunos[i] = aluno; else copia.dados.alunos.push(aluno);
      copia.versao = null; // a proxima sincronizacao traz a copia inteira
      banco.gravar('copia', copia); indexar();
    } catch (erro) { if (!erro.status || erro.status >= 500 || erro.code === CANCELADO) falhou(erro); }
  }
  async function conferirCadastroNovo() {
    if (ligacao.estado !== 'online' || relogio() - ultimaConferenciaGeral < 10000) return;
    ultimaConferenciaGeral = relogio();
    await comPrazo(sincronizar(), PRAZO_CONFERENCIA);
  }

  // ---------- Entradas ----------

  const donoDe = (tipo, valor) => {
    const segredo = copia?.dados.chave_credencial;
    if (!segredo) return null;
    const hash = `u1:${crypto.createHmac('sha256', segredo).update(`${tipo}|${normalizar(valor)}`).digest('hex')}`;
    return indice.alunos.get(indice.credenciais.get(`${tipo}|${hash}`)) || null;
  };

  function guardar(dados, correlacao) {
    const entrada = { id: crypto.randomUUID(), em: new Date(relogioVoltou() ? visto : agora()).toISOString(), copia_de: copia?.sincronizada_em || null, ...dados };
    banco.guardar(entrada, unidadeId, correlacao);
    anotarHora();
    setImmediate(() => { if (fechado) return; mudou(); if ((banco.contar(unidadeId).pendente || 0) >= 50) envioLeve(); });
    return entrada;
  }

  function mensagem(e) {
    if (e.decisao === 'liberado') return e.sentido === 'saida' ? 'Até logo' : `Bem-vindo${e.primeiro_nome ? `, ${e.primeiro_nome}` : ''}`;
    return { metodo_desligado: 'Forma de entrada desligada pela academia', credencial_desconhecida: 'Identificação não encontrada', fora_do_horario_plano: 'Fora do horário do plano' }[e.motivo] || 'Procure a recepção';
  }
  const responder = (e, repetida) => ({ id: e.id, decisao: e.decisao, motivo: e.motivo || null, mensagem: mensagem(e), repetida });

  function equipamentoDaChave(valor) {
    const hash = sha256(valor);
    const d = String(valor || '').startsWith('gs_') ? indice.equipamentos.find((e) => e.chave_hash && iguais(e.chave_hash, hash)) : null;
    if (!d) throw new Recusa('Chave de equipamento invalida', 401, 'CHAVE_INVALIDA');
    sinais.set(d.id, new Date(agora()).toISOString());
    return d;
  }

  // Mesmo contrato de POST /integracoes/equipamento/passagens da central: para o
  // equipamento, so o endereco muda.
  async function receberPassagem(chaveEquipamento, corpo = {}) {
    const d = equipamentoDaChave(chaveEquipamento);
    const tipo = texto(corpo.tipo, 20);
    const valor = normalizar(texto(corpo.identificador, 120));
    const sentido = d.sentido === 'ambos' ? texto(corpo.sentido, 10) : d.sentido;
    if (!METODOS.includes(tipo)) throw new Recusa(`Tipo invalido. Use: ${METODOS.join(', ')}`, 400, 'METODO_INVALIDO');
    if (!valor) throw new Recusa('Informe o identificador', 400, 'IDENTIFICADOR_OBRIGATORIO');
    if (!['entrada', 'saida'].includes(sentido)) throw new Recusa('Informe o sentido: entrada ou saida', 400, 'SENTIDO_OBRIGATORIO');
    const passagem = texto(corpo.id_passagem, 80) || null;
    const correlacao = passagem ? `${d.id}:${passagem}` : null;
    if (!correlacao) return responder(await decidirPassagem(d, { tipo, valor, sentido, passagem }, null), false);
    const jaFoi = banco.porCorrelacao(correlacao);
    if (jaFoi) return responder(jaFoi, true);
    if (passando.has(correlacao)) return responder(await passando.get(correlacao), true);
    const decisao = decidirPassagem(d, { tipo, valor, sentido, passagem }, correlacao).finally(() => passando.delete(correlacao));
    passando.set(correlacao, decisao);
    return responder(await decisao, false);
  }

  async function decidirPassagem(d, { tipo, valor, sentido, passagem }, correlacao) {
    let aluno = null;
    let r;
    if (!copia.dados.metodos.includes(tipo)) r = { ok: false, motivo: 'metodo_desligado' };
    else if (validade() !== 'valida') r = { ok: false, motivo: validade() };
    else {
      aluno = donoDe(tipo, valor);
      if (!aluno) { await conferirCadastroNovo(); aluno = donoDe(tipo, valor); }
      if (!aluno) r = { ok: false, motivo: 'credencial_desconhecida' };
      else if (sentido === 'saida') r = { ok: true, motivo: 'saida' };
      else {
        r = decidir(aluno);
        if (!r.ok) { await conferirAluno(aluno.i); aluno = indice.alunos.get(aluno.i) || aluno; r = decidir(aluno); }
      }
    }
    return guardar({
      origem: 'equipamento', equipamento_id: d.id, id_passagem: passagem, tipo, sentido, decisao: r.ok ? 'liberado' : 'negado', motivo: r.motivo || null,
      aluno_id: aluno?.i || null, primeiro_nome: aluno ? String(aluno.n).split(' ')[0] : null, final: tipo === 'cartao' ? valor.slice(-4) : null,
    }, correlacao);
  }

  function darSinal(chaveEquipamento) {
    const d = equipamentoDaChave(chaveEquipamento);
    return { ok: true, equipamento: d.nome, metodos: copia.dados.metodos.filter((m) => m !== 'manual') };
  }

  // ---------- Tela da recepcao sem internet ----------

  const paraTela = (a) => { const r = decidir(a); return { id: a.i, nome: a.n, matricula: a.m, entra: r.ok, motivo: r.motivo }; };

  // Nome, matricula ou numero do cartao. Leitor USB que "digita" o numero e
  // aperta Enter funciona aqui sem integracao nenhuma.
  function buscarAlunos(termo) {
    const t = semAcento(texto(termo, 80));
    if (t.length < 2 && !/^\d$/.test(t)) return { alunos: [], por_cartao: false };
    const doCartao = ['cartao', 'qrcode'].filter((m) => copia?.dados.metodos.includes(m)).map((m) => [m, donoDe(m, termo)]).find(([, a]) => a);
    if (doCartao) return { alunos: [paraTela(doCartao[1])], por_cartao: true, tipo: doCartao[0] };
    const partes = t.split(/\s+/);
    return { alunos: indice.busca.filter(([, b]) => partes.every((p) => b.includes(p))).slice(0, 20).map(([a]) => paraTela(a)), por_cartao: false };
  }

  function daRecepcao(alunoId) {
    const a = indice.alunos.get(Number(alunoId));
    if (!a) throw new Recusa('Aluno não encontrado', 404, 'ALUNO_NAO_ENCONTRADO');
    const recente = banco.ultimas(unidadeId, 30).find((e) => e.origem === 'recepcao' && e.aluno_id === a.i && e.decisao === 'liberado' && agora() - Date.parse(e.em) < 30000 && agora() >= Date.parse(e.em));
    return { a, recente };
  }

  function registrarEntrada({ aluno_id: alunoId, operador, tipo } = {}) {
    const { a, recente } = daRecepcao(alunoId);
    if (recente) return { ...responder(recente, true), nome: a.n };
    const r = decidir(a);
    if (!r.ok) throw new Recusa('A entrada deste aluno não está liberada', 409, 'ENTRADA_BLOQUEADA');
    return { ...responder(guardar({ origem: 'recepcao', tipo: ['cartao', 'qrcode'].includes(tipo) ? tipo : 'recepcao', sentido: 'entrada', decisao: 'liberado', motivo: r.motivo || null, aluno_id: a.i, primeiro_nome: a.n.split(' ')[0], operador: texto(operador, 80) || null }), false), nome: a.n };
  }

  function liberar({ aluno_id: alunoId, motivo, operador } = {}) {
    const { a, recente } = daRecepcao(alunoId);
    if (recente) return { ...responder(recente, true), nome: a.n };
    if (!copia.dados.metodos.includes('manual')) throw new Recusa('A liberação manual está desligada nas regras da unidade', 403, 'LIBERACAO_MANUAL_DESLIGADA');
    const porque = texto(motivo, 500);
    const quem = texto(operador, 80);
    if (porque.length < 5) throw new Recusa('Escreva o motivo da liberação (5 letras ou mais)', 400, 'MOTIVO_OBRIGATORIO');
    if (quem.length < 2) throw new Recusa('Informe quem está atendendo', 400, 'OPERADOR_OBRIGATORIO');
    const r = decidir(a);
    if (r.ok) throw new Recusa('A entrada deste aluno já está liberada', 409, 'SEM_BLOQUEIO');
    return { ...responder(guardar({ origem: 'recepcao', tipo: 'manual', sentido: 'entrada', decisao: 'liberado', motivo: r.motivo, manual: { motivo: porque }, aluno_id: a.i, primeiro_nome: a.n.split(' ')[0], operador: quem }), false), nome: a.n };
  }

  function ultimasEntradas(n = 15) {
    return banco.ultimas(unidadeId, n).map((e) => ({
      id: e.id, em: e.em, nome: indice.alunos.get(e.aluno_id)?.n || 'Não identificado', decisao: e.decisao, motivo: e.motivo, manual: Boolean(e.manual),
      equipamento: e.origem === 'equipamento' ? indice.equipamentos.find((d) => d.id === e.equipamento_id)?.nome || 'Equipamento' : null,
      situacao: e.situacao, recusa: e.recusa,
    }));
  }

  function situacao() {
    const fila = banco.contar(unidadeId);
    return {
      ligacao: ligacao.estado, desde: new Date(ligacao.desde).toISOString(), erro: ligacao.erro, validade: validade(),
      unidade: copia?.dados.unidade || null, sincronizada_em: copia?.sincronizada_em || null, valida_ate: copia?.valida_ate || null,
      alunos: indice.alunos.size, manual: copia?.dados.metodos.includes('manual') ?? false,
      pendentes: fila.pendente || 0, recusadas: fila.recusada || 0,
      equipamentos: indice.equipamentos.map((e) => ({ id: e.id, nome: e.nome, conector: e.conector, sinal_em: sinais.get(e.id) || null })),
    };
  }

  async function conferirEquipamentos() {
    await Promise.all(indice.equipamentos.filter((e) => e.conector === 'tcp' && e.ip && e.porta).map(async (e) => {
      if (await conferirRede(e.ip, e.porta)) sinais.set(e.id, new Date(agora()).toISOString());
    }));
  }

  function copiarBanco() { try { banco.copiar(relogio()); } catch (erro) { aviso(`copia do banco local falhou: ${erro.message}`); } }

  async function iniciar() {
    const repetir = (fn, ms) => { const t = setInterval(() => Promise.resolve().then(fn).catch((e) => aviso(e.message)), ms); t.unref?.(); relogios.push(t); };
    repetir(envioLeve, 5000);
    repetir(() => { expurgar(); anotarHora(); }, MINUTO);
    repetir(conferirEquipamentos, MINUTO);
    repetir(() => { banco.limpar(relogio() - 30 * DIA); copiarBanco(); }, SEIS_HORAS);
    expurgar(); copiarBanco();
    await sincronizar();
    conferirEquipamentos().catch(() => {});
  }

  async function parar() {
    relogios.splice(0).forEach(clearInterval);
    clearTimeout(proxima);
    await emCurso;
    fechado = true;
    banco.fechar();
  }

  return { iniciar, parar, sincronizar, situacao, buscarAlunos, registrarEntrada, liberar, ultimasEntradas, receberPassagem, darSinal, expurgar, conferirEquipamentos };
}

module.exports = { criarPrograma, Recusa };
