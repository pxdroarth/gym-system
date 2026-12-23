// Telas do proprio aplicativo. Todo texto entra por textContent: nada que venha da
// central ou do teclado vira HTML.
const $ = (id) => document.getElementById(id);
const criar = (tag, texto, classe) => { const e = document.createElement(tag); if (texto) e.textContent = texto; if (classe) e.className = classe; return e; };
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const hora = (v) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(v));
const diaHora = (v) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(v));

const MOTIVO = {
  mensalidade_vencida: 'Mensalidade vencida', responsavel_inadimplente: 'Mensalidade do titular vencida', sem_cobertura_paga_vigente: 'Mensalidade em aberto',
  sem_mensalidade_vigente: 'Sem mensalidade para hoje', sem_mensalidade_registrada: 'Sem mensalidade', cobertura_proporcional_encerrada: 'Período pago terminou',
  vinculo_irregular: 'Vínculo com o titular irregular', aluno_inativo: 'Aluno inativo', aluno_bloqueado: 'Aluno bloqueado', aluno_trancado: 'Matrícula trancada',
  contrato_cancelado: 'Matrícula cancelada', fora_do_horario_plano: 'Fora do horário do plano', copia_vencida: 'Sem dados há mais de 24 horas',
  relogio_errado: 'Relógio do computador errado', credencial_desconhecida: 'Não reconhecido', metodo_desligado: 'Forma de entrada desligada',
  tolerancia_atraso: 'Entra, mas está com atraso', inadimplente_com_aviso: 'Entra, mas está com atraso', cobertura_proporcional: 'Entra pelo período pago', saida: 'Saída',
};
const motivo = (m) => MOTIVO[m] || (m ? String(m).replaceAll('_', ' ') : '');

let atual = null;
let achados = { alunos: [] };
let digitouOperador = false;
let busca = 0;
let limparResultado = null;

// ---------- Primeira abertura ----------

$('form-endereco').addEventListener('submit', async (e) => {
  e.preventDefault();
  const botao = e.target.querySelector('button');
  botao.disabled = true; botao.textContent = 'Procurando…'; $('erro-endereco').textContent = '';
  try { await gymLocal.configurar($('endereco').value); } catch (erro) { $('erro-endereco').textContent = erro.message; }
  botao.disabled = false; botao.textContent = 'Continuar';
});

// ---------- Estado ----------

function avisoDaEntrada(s) {
  const p = s.programa;
  if (!s.computador) return ['Este computador ainda não foi conectado à unidade. Quando a internet voltar, entre no sistema e abra Integrações, aba Computador da recepção.', 'grave'];
  if (p?.ligacao === 'cancelado') return ['Este computador foi desconectado pela academia. Conecte de novo em Integrações, aba Computador da recepção.', 'grave'];
  if (!p) return [s.erro || 'Abrindo o programa local…', s.erro ? 'grave' : ''];
  if (p.validade === 'relogio_errado') return ['O relógio deste computador voltou no tempo. Acerte a data e a hora do Windows. Até lá, só dá para liberar com motivo.', 'grave'];
  if (p.validade === 'sem_copia') return ['Ainda não há lista de alunos neste computador. Ela chega assim que a internet voltar.', 'grave'];
  if (p.validade === 'copia_vencida') return ['Faz mais de 24 horas que este computador não fala com o sistema. Só dá para liberar com motivo.', 'grave'];
  if (!s.sem_internet_desde && p.ligacao === 'online') return [`Há internet. Dados atualizados às ${hora(p.sincronizada_em)}.`, 'bom'];
  return [`Sem internet. Dados de ${diaHora(p.sincronizada_em)}, valem até ${diaHora(p.valida_ate)}. As entradas sobem sozinhas quando a internet voltar.`, ''];
}

function desenhar(s) {
  const antes = atual;
  atual = s;
  for (const id of ['configurar', 'faixa', 'entrada']) $(id).hidden = s.modo !== id;
  const pendentes = s.programa?.pendentes || 0;

  $('faixa').classList.toggle('voltou', Boolean(s.voltou));
  $('faixa-texto').textContent = s.voltou ? 'A internet voltou.'
    : s.sem_internet_desde ? `Sem internet desde ${hora(s.sem_internet_desde)}.${s.computador ? ' A entrada continua funcionando.' : ''}` : '';
  $('abrir-entrada').hidden = Boolean(s.voltou) || !s.computador;

  const [texto, tom] = avisoDaEntrada(s);
  $('aviso').textContent = texto; $('aviso').className = `aviso ${tom}`;
  $('unidade').textContent = s.programa?.unidade ? `${s.programa.unidade.nome} · ${s.programa.unidade.rede}` : '';
  $('voltar').hidden = !s.carregado;
  $('tentar').hidden = !s.sem_internet_desde;
  $('operar').hidden = !s.programa?.alunos;
  if (s.operador && !digitouOperador) $('operador').value = s.operador;
  $('fila').textContent = pendentes ? `${plural(pendentes, 'entrada', 'entradas')} para enviar quando a internet voltar.` : 'Tudo enviado ao sistema.';
  if (s.modo === 'entrada') {
    if (antes?.modo !== 'entrada') $('busca').focus();
    listarUltimas();
  }
  if (s.modo === 'configurar' && antes?.modo !== 'configurar') $('endereco').focus();
}

async function listarUltimas() {
  if (!atual?.programa?.alunos) return;
  const itens = await gymLocal.ultimas().catch(() => []);
  $('ultimas').replaceChildren(...(itens.length ? itens.map((e) => {
    const li = criar('li');
    const quem = criar('div');
    quem.append(criar('strong', e.nome), criar('small', `${hora(e.em)} · ${e.equipamento || 'Recepção'}${e.situacao === 'pendente' ? ' · a enviar' : ''}${e.situacao === 'recusada' ? ' · recusada pelo sistema' : ''}`));
    li.append(quem, criar('span', e.manual ? 'Liberado com motivo' : e.decisao === 'liberado' ? 'Entrou' : motivo(e.motivo) || 'Negado', e.decisao === 'liberado' ? 'pode' : 'barrado'));
    return li;
  }) : [criar('li', 'Nenhuma entrada ainda.')]));
}

// ---------- Busca e entrada ----------

function mostrarResultado(texto, ok) {
  clearTimeout(limparResultado);
  $('resultado').textContent = texto; $('resultado').className = `resultado ${ok ? 'ok' : 'nao'}`;
  limparResultado = setTimeout(() => { $('resultado').textContent = ''; }, 12000);
}

function desenharLista(termo) {
  const itens = achados.alunos.map((a) => {
    const li = criar('li');
    const quem = criar('div');
    quem.append(criar('strong', a.nome), criar('small', a.matricula ? `Matrícula ${a.matricula}` : ''), criar('div', a.entra ? motivo(a.motivo) || 'Pode entrar' : motivo(a.motivo) || 'Barrado', a.entra ? 'pode' : 'barrado'));
    const botao = criar('button', a.entra ? 'Registrar entrada' : 'Liberar com motivo', a.entra ? 'principal' : '');
    botao.disabled = !a.entra && !atual.programa.manual;
    botao.addEventListener('click', () => (a.entra ? registrar(a, botao) : abrirLiberar(a)));
    li.append(quem, botao);
    return li;
  });
  $('lista').replaceChildren(...(itens.length || termo.trim().length < 2 ? itens : [criar('li', 'Nenhum aluno ativo com esse nome, matrícula ou cartão.')]));
}

async function procurar() {
  busca += 1;
  const minha = busca;
  const termo = $('busca').value;
  const r = await gymLocal.buscar(termo).catch((erro) => { mostrarResultado(erro.message, false); return { alunos: [] }; });
  if (minha !== busca) return null;
  achados = r;
  desenharLista(termo);
  return r;
}

async function registrar(aluno, botao) {
  if (botao) botao.disabled = true;
  try {
    const r = await gymLocal.registrar({ aluno_id: aluno.id, operador: $('operador').value, tipo: achados.tipo });
    mostrarResultado(r.repetida ? `${r.nome}: a entrada já estava registrada` : `${r.nome}: pode entrar`, true);
    limparBusca();
  } catch (erro) { mostrarResultado(erro.message, false); if (botao) botao.disabled = false; }
  listarUltimas();
}

function limparBusca() { $('busca').value = ''; achados = { alunos: [] }; desenharLista(''); $('busca').focus(); }

$('busca').addEventListener('input', () => { $('resultado').textContent = ''; procurar(); });
// Enter registra direto so quando veio de cartao: por nome, a pessoa escolhe na lista.
$('busca').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const r = await procurar();
  if (!r?.por_cartao) return;
  const [a] = r.alunos;
  if (a.entra) registrar(a); else { mostrarResultado(`${a.nome}: ${motivo(a.motivo).toLowerCase()}`, false); $('busca').select(); }
});
$('operador').addEventListener('input', () => { digitouOperador = true; });

let paraLiberar = null;
function abrirLiberar(aluno) {
  paraLiberar = aluno;
  $('liberar-aluno').textContent = `${aluno.nome} entra só desta vez. O motivo e o nome de quem atendeu ficam no histórico.`;
  $('motivo').value = ''; $('erro-liberar').textContent = '';
  $('liberar').showModal();
  $('motivo').focus();
}
$('form-liberar').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const r = await gymLocal.liberar({ aluno_id: paraLiberar.id, motivo: $('motivo').value, operador: $('operador').value });
    $('liberar').close();
    mostrarResultado(`${r.nome}: entrada liberada`, true);
    limparBusca(); listarUltimas();
  } catch (erro) { $('erro-liberar').textContent = erro.code === 'OPERADOR_OBRIGATORIO' ? 'Preencha antes "Quem está atendendo".' : erro.message; }
});
$('cancelar').addEventListener('click', () => $('liberar').close());

$('abrir-entrada').addEventListener('click', () => gymLocal.mostrar('entrada'));
$('voltar').addEventListener('click', () => gymLocal.mostrar('sistema'));
$('tentar').addEventListener('click', async (e) => {
  e.target.disabled = true; e.target.textContent = 'Tentando…';
  await gymLocal.tentar().catch(() => {});
  e.target.disabled = false; e.target.textContent = 'Tentar conectar';
});

gymLocal.aoMudar(desenhar);
gymLocal.estado().then(desenhar);
