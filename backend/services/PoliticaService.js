// Politicas da unidade (decisao do dono de 09/12/2026): regras de negocio que
// o dono altera nas Configuracoes, sem mudar codigo.
//
// Cada politica tem chave, grupo, tipo, valor padrao, limites e descricao no
// CATALOGO abaixo. O valor padrao reproduz a regra que o sistema ja aplicava,
// entao ligar o catalogo nao muda nada ate o dono alterar. So o dono altera;
// cada alteracao vai para a auditoria com o valor anterior e o novo, e vale a
// partir do momento em que e salva.
//
// Para criar uma politica: uma entrada no CATALOGO e a leitura com
// `PoliticaService.obter(scope, chave, client)` no ponto em que a regra e
// aplicada. A tela de Configuracoes le o catalogo e monta o campo sozinha.
const AppError = require('../errors/AppError');
const AuditService = require('./AuditService');
const { runGet, runQuery, runTransaction } = require('../dbHelper');
const { paraCentavos, deCentavos } = require('../utils/dinheiro');

const PERFIS_DESCONTO = Object.freeze(['recepcao', 'financeiro', 'gestor', 'admin']);

const CATALOGO = Object.freeze({
  'cobranca.prorata_primeira_matricula': {
    grupo: 'cobranca', tipo: 'booleano', padrao: true,
    rotulo: 'Proporcional na primeira matrícula',
    descricao: 'Ligado: a primeira cobrança vai da matrícula até o dia de vencimento escolhido, pelo proporcional. Desligado: cobra o mês cheio e o dia de vencimento do aluno passa a ser o dia da matrícula.',
  },
  'contrato.aviso_previo_dias': {
    grupo: 'contrato', tipo: 'inteiro', padrao: 0, min: 0, max: 90, unidade: 'dias',
    rotulo: 'Aviso prévio de cancelamento',
    descricao: 'Cancelamento pedido com menos dias que isso para o próximo vencimento ainda cobra o próximo ciclo, que passa a ser o último. Zero: sem aviso prévio.',
  },
  'trancamento.min_dias': {
    grupo: 'contrato', tipo: 'inteiro', padrao: 7, min: 1, max: 90, unidade: 'dias',
    rotulo: 'Trancamento mínimo',
    descricao: 'Menor período de um pedido de trancamento.',
  },
  'trancamento.max_dias_ano': {
    grupo: 'contrato', tipo: 'inteiro', padrao: 60, min: 0, max: 365, unidade: 'dias por ano',
    rotulo: 'Trancamento máximo por ano',
    descricao: 'Soma dos dias trancados por aluno no ano (janeiro a dezembro). Zero: a unidade não aceita trancamento.',
  },
  'acesso.tolerancia_dias': {
    grupo: 'acesso', tipo: 'inteiro', padrao: 0, min: 0, max: 30, unidade: 'dias',
    rotulo: 'Tolerância de atraso',
    descricao: 'Dias depois do vencimento em que o aluno com a mensalidade em aberto ainda entra, com aviso na recepção. Zero: a entrada é barrada a partir do vencimento sem pagamento.',
  },
  'acesso.inadimplente_modo': {
    grupo: 'acesso', tipo: 'opcao', padrao: 'bloquear',
    opcoes: [
      { valor: 'bloquear', rotulo: 'Barrar a entrada' },
      { valor: 'avisar', rotulo: 'Deixar entrar e avisar a recepção' },
    ],
    rotulo: 'Aluno inadimplente',
    descricao: 'O que acontece com quem está com a mensalidade vencida depois da tolerância. Aluno inativo, sem matrícula ou com vínculo irregular continua barrado.',
  },
  // Central de integracoes (22/12/2026): o que a academia tem e aceita na entrada.
  'acesso.metodos': {
    grupo: 'acesso', tipo: 'lista', padrao: ['facial', 'digital', 'cartao', 'qrcode', 'manual'],
    opcoes: [
      { valor: 'facial', rotulo: 'Facial' }, { valor: 'digital', rotulo: 'Digital' }, { valor: 'cartao', rotulo: 'Cartão' },
      { valor: 'qrcode', rotulo: 'QR Code' }, { valor: 'manual', rotulo: 'Liberação manual' },
    ],
    rotulo: 'Formas de entrada aceitas',
    descricao: 'O que estiver desmarcado não libera a entrada nem aceita cadastro novo. Biometria é dado sensível: deixe também cartão ou QR Code para quem não quiser usar.',
  },
  'descontos.maximo_por_perfil': {
    grupo: 'financeiro', tipo: 'percentuais_por_perfil', padrao: { recepcao: null, financeiro: null, gestor: null, admin: null },
    perfis: PERFIS_DESCONTO, min: 0, max: 100,
    rotulo: 'Desconto manual máximo por perfil',
    descricao: 'Percentual máximo do desconto manual sobre o valor do plano, na contratação e na renovação. Em branco: sem limite. O dono não tem limite. Hoje só admin e dono dão desconto manual; os outros limites valem se o perfil ganhar essa permissão.',
  },
  'caixa.diferenca_tolerada': {
    grupo: 'caixa', tipo: 'dinheiro', padrao: 0, min: 0, max: 50,
    rotulo: 'Diferença de caixa tolerada',
    descricao: 'Diferença por meio, para mais ou para menos, que não marca o caixa com diferença. O valor contado continua registrado. Acima dela, o caixa precisa de conferência e entra nas divergências do fechamento.',
  },
  'caixa.troco_inicial_padrao': {
    grupo: 'caixa', tipo: 'dinheiro', padrao: 0, min: 0, max: 1000,
    rotulo: 'Troco inicial sugerido',
    descricao: 'Valor que já vem preenchido ao abrir o caixa. Quem abre pode mudar.',
  },
  'estornos.prazo_dias': {
    grupo: 'financeiro', tipo: 'inteiro', padrao: 0, min: 0, max: 365, unidade: 'dias',
    rotulo: 'Prazo para pedir estorno',
    descricao: 'Dias depois da venda, do pagamento ou da baixa da conta em que o estorno ainda pode ser pedido. Zero: sem prazo.',
  },
  'cadastro.telefone_obrigatorio': {
    grupo: 'cadastro', tipo: 'booleano', padrao: false,
    rotulo: 'Telefone obrigatório',
    descricao: 'Exigir telefone no cadastro e na edição do aluno.',
  },
  'cadastro.email_obrigatorio': {
    grupo: 'cadastro', tipo: 'booleano', padrao: false,
    rotulo: 'E-mail obrigatório',
    descricao: 'Exigir e-mail no cadastro e na edição do aluno.',
  },
  'comunicacao.aviso_vencimento_dias': {
    grupo: 'cadastro', tipo: 'inteiro', padrao: 3, min: 0, max: 30, unidade: 'dias',
    rotulo: 'Aviso de vencimento',
    descricao: 'Quantos dias antes do vencimento avisar o aluno. Fica guardado para o envio automático de mensagens, que chega com o plugin de Mensagens.',
  },
});

function exigirEscopo(scope) {
  if (!scope?.tenant_id || !scope?.unit_id) {
    throw new AppError('Escopo de rede/unidade obrigatorio', 500, 'ESCOPO_OBRIGATORIO');
  }
  return scope;
}

function definicao(chave) {
  const item = CATALOGO[chave];
  if (!item) throw new AppError('Politica desconhecida', 404, 'POLITICA_DESCONHECIDA', { chave });
  return item;
}

// Valor ja validado no formato do catalogo. Dinheiro fica em reais com duas casas.
function validar(chave, valor) {
  const item = definicao(chave);
  const erro = (mensagem) => new AppError(`${item.rotulo}: ${mensagem}`, 400, 'POLITICA_VALOR_INVALIDO', { chave });
  switch (item.tipo) {
    case 'inteiro': {
      const n = Number(valor);
      if (!Number.isInteger(n) || n < item.min || n > item.max) throw erro(`use um número inteiro de ${item.min} a ${item.max}`);
      return n;
    }
    case 'dinheiro': {
      const c = paraCentavos(valor);
      if (c === null || c < item.min * 100 || c > item.max * 100) throw erro(`use um valor de R$ ${item.min} a R$ ${item.max}`);
      return deCentavos(c);
    }
    case 'booleano':
      if (typeof valor !== 'boolean') throw erro('use ligado ou desligado');
      return valor;
    case 'opcao':
      if (!item.opcoes.some((o) => o.valor === valor)) throw erro('opção inválida');
      return valor;
    case 'lista': {
      if (!Array.isArray(valor) || valor.some((v) => !item.opcoes.some((o) => o.valor === v))) throw erro('opção inválida');
      return item.opcoes.map((o) => o.valor).filter((v) => valor.includes(v));
    }
    case 'percentuais_por_perfil': {
      if (!valor || typeof valor !== 'object' || Array.isArray(valor)) throw erro('informe um percentual por perfil');
      const saida = {};
      for (const perfil of item.perfis) {
        const v = valor[perfil];
        if (v === null || v === undefined || v === '') { saida[perfil] = null; continue; }
        const n = Number(v);
        if (!Number.isFinite(n) || n < item.min || n > item.max || Math.round(n * 100) !== n * 100) {
          throw erro(`percentual de ${perfil} deve ficar entre ${item.min} e ${item.max}`);
        }
        saida[perfil] = n;
      }
      return saida;
    }
    default:
      throw erro('tipo sem validação');
  }
}

function lerArmazenado(chave, texto) {
  try {
    return validar(chave, JSON.parse(texto));
  } catch (_) {
    return CATALOGO[chave].padrao; // valor corrompido ou de catalogo antigo: vale o padrao
  }
}

async function obter(scope, chave, client = null) {
  exigirEscopo(scope);
  const item = definicao(chave);
  const db = client || { get: runGet };
  const linha = await db.get(
    'SELECT valor_json FROM politica_unidade WHERE tenant_id = ? AND unit_id = ? AND chave = ?',
    [scope.tenant_id, scope.unit_id, chave]
  );
  return linha ? lerArmazenado(chave, linha.valor_json) : item.padrao;
}

async function listar(scope) {
  exigirEscopo(scope);
  const linhas = await runQuery(
    'SELECT chave, valor_json, updated_at, updated_by_nome FROM politica_unidade WHERE tenant_id = ? AND unit_id = ?',
    [scope.tenant_id, scope.unit_id]
  );
  const salvas = new Map(linhas.map((l) => [l.chave, l]));
  return Object.entries(CATALOGO).map(([chave, item]) => {
    const salva = salvas.get(chave);
    return {
      chave,
      ...item,
      valor: salva ? lerArmazenado(chave, salva.valor_json) : item.padrao,
      personalizada: Boolean(salva),
      alterada_em: salva?.updated_at || null,
      alterada_por: salva?.updated_by_nome || null,
    };
  });
}

async function salvar(chave, valor, actor, scope) {
  exigirEscopo(scope);
  const novo = validar(chave, valor);
  return runTransaction(async (tx) => {
    const anterior = await obter(scope, chave, tx);
    await tx.run(
      `INSERT INTO politica_unidade (tenant_id, unit_id, chave, valor_json, updated_at, updated_by, updated_by_nome)
       VALUES (?, ?, ?, ?, datetime('now'), ?, ?)
       ON CONFLICT (tenant_id, unit_id, chave) DO UPDATE SET
         valor_json = excluded.valor_json, updated_at = excluded.updated_at,
         updated_by = excluded.updated_by, updated_by_nome = excluded.updated_by_nome`,
      [scope.tenant_id, scope.unit_id, chave, JSON.stringify(novo), actor?.id != null ? String(actor.id) : null, actor?.name || null]
    );
    await AuditService.logAction({
      actor, action: 'alterar_politica_unidade', module: 'unidades', recordType: 'politica_unidade',
      recordId: scope.unit_id, before: { chave, valor: anterior }, after: { chave, valor: novo }, ...scope,
    }, tx);
    const salva = await tx.get(
      'SELECT updated_at, updated_by_nome FROM politica_unidade WHERE tenant_id = ? AND unit_id = ? AND chave = ?',
      [scope.tenant_id, scope.unit_id, chave]
    );
    return { chave, valor: novo, anterior, alterada_em: salva?.updated_at || null, alterada_por: salva?.updated_by_nome || null };
  });
}

// ---------- Aplicacao das politicas que dependem de calculo ----------

function diasEntre(inicio, fim) {
  const ms = Date.parse(`${String(fim).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(inicio).slice(0, 10)}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

// Desconto manual acima do limite do perfil: 403. Dono sem limite.
async function exigirDescontoPermitido({ papel, descontoManual, valorBase, scope, client = null }) {
  const desconto = Number(descontoManual || 0);
  if (!desconto || papel === 'owner' || papel === 'platform_admin') return;
  const limites = await obter(scope, 'descontos.maximo_por_perfil', client);
  const limite = limites[papel];
  if (limite === null || limite === undefined) return;
  const base = Number(valorBase || 0);
  const percentual = base > 0 ? Math.round((desconto / base) * 10000) / 100 : 100;
  if (percentual > limite) {
    throw new AppError(
      `Desconto de ${String(percentual).replace('.', ',')}% acima do limite do seu perfil (${String(limite).replace('.', ',')}%). Peça a quem tem limite maior.`,
      403,
      'DESCONTO_ACIMA_DO_LIMITE',
      { percentual, limite, papel }
    );
  }
}

// Pedido de estorno depois do prazo da unidade: 422.
async function exigirDentroDoPrazoDeEstorno({ dataOriginal, hoje, operacao, scope, client = null }) {
  const prazo = await obter(scope, 'estornos.prazo_dias', client);
  if (!prazo || !dataOriginal) return;
  const dias = diasEntre(dataOriginal, hoje);
  if (dias > prazo) {
    throw new AppError(
      `O prazo para pedir estorno de ${operacao} é de ${prazo} ${prazo === 1 ? 'dia' : 'dias'}; este é de ${String(dataOriginal).slice(0, 10)} (${dias} dias).`,
      422,
      'ESTORNO_FORA_DO_PRAZO',
      { prazo_dias: prazo, dias, data_original: String(dataOriginal).slice(0, 10) }
    );
  }
}

module.exports = {
  CATALOGO,
  PERFIS_DESCONTO,
  obter,
  listar,
  salvar,
  validar,
  diasEntre,
  exigirDescontoPermitido,
  exigirDentroDoPrazoDeEstorno,
};
