const { runGet, runExecute, runQuery } = require('../dbHelper');
const AppError = require('../errors/AppError');
const {
  ACESSO_RESULTADO,
  ACESSO_RESULTADO_VALUES,
  ACESSO_STATUS,
  MENSALIDADE_STATUS,
  VINCULO_STATUS,
} = require('../constants/domainStates');
const { PERMISSIONS, roleHasPermission } = require('../constants/userRoles');
const AuditService = require('./AuditService');
const { dataLocalISO, diaHoraLocal } = require('../utils/dataLocal');

// Carregado sob demanda: PendenciaService depende de userRoles e AuditService.
const aplicarCoberturaProporcional = (...args) => require('./PendenciaService').aplicarCoberturaProporcional(...args);

// De onde a regra le os dados. O normal e o banco, a cada consulta. A copia do
// programa local (23/12/2026) avalia a unidade inteira: carrega tudo de uma vez
// e entrega aqui a mesma forma, para a regra continuar escrita uma vez so.
const FONTE_BANCO = {
  aluno: carregarAluno,
  vinculo: carregarVinculo,
  mensalidades: listarMensalidadesAcesso,
  cobertura: (mensalidades, hoje) => aplicarCoberturaProporcional(mensalidades, hoje),
  politica: (chave, scope) => require('./PoliticaService').obter(scope, chave),
  horarioDoPlano: async (planoId, scope) => (await runGet('SELECT horario_acesso_json FROM plano WHERE id = ? AND tenant_id = ?', [planoId, scope.tenant_id]))?.horario_acesso_json,
  // Contrato vencido: o aluno passa a inativo na primeira consulta.
  encerrarContrato: (aluno, scope) => runExecute("UPDATE aluno SET status = 'inativo' WHERE id = ? AND tenant_id = ? AND unit_id = ?", [aluno.id, scope.tenant_id, scope.unit_id]),
};

function resultadoBancoPorStatus(status) {
  return [
    ACESSO_STATUS.LIBERADO,
    ACESSO_STATUS.LIBERADO_COM_RESTRICAO,
    ACESSO_STATUS.LIBERADO_MANUAL,
  ].includes(status)
    ? ACESSO_RESULTADO.PERMITIDO
    : ACESSO_RESULTADO.NEGADO;
}

function normalizarDataHora(dataHora) {
  return dataHora ? new Date(dataHora).toISOString() : new Date().toISOString();
}

// P9: "hoje" e a data local da operacao (fuso da Rede), nao a data UTC.
function hojeISO(agora = new Date()) {
  return dataLocalISO(agora);
}

function estaVencida(vencimento, hoje = hojeISO()) {
  if (!vencimento || vencimento === '0000-00-00') return false;
  return String(vencimento).slice(0, 10) < hoje;
}

function dataISO(value) {
  if (!value || value === '0000-00-00') return null;
  return String(value).slice(0, 10);
}

async function carregarAluno(alunoId, scope = null) {
  if (scope?.tenant_id && scope?.unit_id) {
    return runGet('SELECT * FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?', [alunoId, scope.tenant_id, scope.unit_id]);
  }
  return runGet('SELECT * FROM aluno WHERE id = ?', [alunoId]);
}

async function carregarVinculo(alunoId, scope = null) {
  const scoped = scope?.tenant_id && scope?.unit_id
    ? 'AND tenant_id = ? AND unit_id = ?'
    : '';
  const params = scope?.tenant_id && scope?.unit_id
    ? [alunoId, VINCULO_STATUS.ENCERRADO, scope.tenant_id, scope.unit_id]
    : [alunoId, VINCULO_STATUS.ENCERRADO];
  return runGet(
    `SELECT responsavel_id, COALESCE(status, 'ativo') AS status
     FROM plano_associado
     WHERE aluno_id = ?
       AND COALESCE(status, 'ativo') != ?
       ${scoped}
     LIMIT 1`,
    params
  );
}

async function listarMensalidadesAcesso(alunoId, scope = null) {
  const scoped = scope?.tenant_id && scope?.unit_id
    ? 'AND tenant_id = ? AND unit_id = ?'
    : '';
  const params = [alunoId];
  if (scope?.tenant_id && scope?.unit_id) params.push(scope.tenant_id, scope.unit_id);
  return runQuery(
    `SELECT *
     FROM mensalidade
     WHERE aluno_id = ?
       ${scoped}
       AND deleted_at IS NULL
       AND COALESCE(politica_emissao, '') <> 'multa_cancelamento'
     ORDER BY
       DATE(COALESCE(vencimento, data_fim, data_inicio, '1900-01-01')) DESC,
       id DESC`,
    params
  );
}

// P2: quando a mensalidade tem periodo de cobertura, so ele decide se ela
// vale hoje. Antes, qualquer vencimento futuro tornava a mensalidade
// "vigente", e uma fatura futura em aberto escondia a cobertura paga atual.
// Registros legados sem datas de cobertura mantem a regra antiga.
function mensalidadeNoPeriodoAtual(mensalidade, hoje = hojeISO()) {
  const inicio = dataISO(mensalidade.data_inicio);
  const fim = dataISO(mensalidade.data_fim);
  const vencimento = dataISO(mensalidade.vencimento);

  if (inicio && fim) return inicio <= hoje && fim >= hoje;
  if (fim) return fim >= hoje;
  if (vencimento) return vencimento >= hoje;
  return false;
}

// Entre as mensalidades que cobrem hoje, a paga prevalece.
function escolherMensalidadeVigente(mensalidades, hoje) {
  const vigentes = mensalidades.filter((mensalidade) => mensalidadeNoPeriodoAtual(mensalidade, hoje));
  return vigentes.find((mensalidade) => mensalidade.status === MENSALIDADE_STATUS.PAGO) || vigentes[0] || null;
}

function motivoInadimplencia(vinculo) {
  return vinculo ? 'responsavel_inadimplente' : 'mensalidade_vencida';
}

function respostaBloqueada(status, motivo, aluno, responsavel_id = null) {
  return {
    ok: false,
    status,
    resultado: ACESSO_RESULTADO.NEGADO,
    motivo,
    aluno,
    responsavel_id,
  };
}

async function avaliarAcessoAlunoBase(alunoId, options = {}) {
  const id = Number(alunoId);
  if (!id) throw new AppError('aluno_id e obrigatorio', 400, 'ALUNO_ID_INVALIDO');
  // `options.agora` existe para testes; em operacao e o instante da requisicao.
  const hoje = hojeISO(options.agora || new Date());
  const fonte = options.fonte || FONTE_BANCO;

  const aluno = await fonte.aluno(id, options.scope);
  if (!aluno) {
    return respostaBloqueada(ACESSO_STATUS.BLOQUEADO_INATIVO, 'aluno_inativo', null);
  }

  const statusAluno = (aluno.status || '').toLowerCase();
  if (statusAluno !== 'ativo') {
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_INATIVO,
      statusAluno === 'bloqueado' ? 'aluno_bloqueado' : 'aluno_inativo',
      aluno
    );
  }

  const vinculo = await fonte.vinculo(id, options.scope);
  if (vinculo?.status === VINCULO_STATUS.PENDENTE_REGULARIZACAO) {
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_PENDENTE_REGULARIZACAO,
      'vinculo_irregular',
      aluno,
      vinculo.responsavel_id
    );
  }

  const idFinanceiro = vinculo ? vinculo.responsavel_id : id;
  const responsavel = vinculo ? await fonte.aluno(idFinanceiro, options.scope) : aluno;

  if (!responsavel) {
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_PENDENTE_REGULARIZACAO,
      'vinculo_irregular',
      aluno,
      vinculo.responsavel_id
    );
  }

  const statusResponsavel = (responsavel.status || '').toLowerCase();
  if (statusResponsavel !== 'ativo') {
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_INATIVO,
      vinculo ? 'vinculo_irregular' : (statusResponsavel === 'bloqueado' ? 'aluno_bloqueado' : 'aluno_inativo'),
      aluno,
      vinculo ? vinculo.responsavel_id : null
    );
  }

  // L04 sublote B: pacote com pagamento estornado vale como pago ate o fim da
  // cobertura proporcional ao que continua pago.
  const mensalidades = await fonte.cobertura(await fonte.mensalidades(idFinanceiro, options.scope), hoje);
  const responsavel_id = vinculo ? vinculo.responsavel_id : null;

  if (!mensalidades.length) {
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_INADIMPLENCIA,
      'sem_mensalidade_registrada',
      aluno,
      responsavel_id
    );
  }

  const mensalidadeVencida = mensalidades.find((mensalidade) => (
    mensalidade.status === MENSALIDADE_STATUS.VENCIDO
    || (
      [MENSALIDADE_STATUS.EM_ABERTO, MENSALIDADE_STATUS.PARCIAL].includes(mensalidade.status)
      && estaVencida(mensalidade.vencimento, hoje)
    )
  ));

  if (mensalidadeVencida) {
    if (mensalidadeVencida.cobertura_proporcional_encerrada) {
      return {
        ...respostaBloqueada(ACESSO_STATUS.BLOQUEADO_INADIMPLENCIA, 'cobertura_proporcional_encerrada', aluno, responsavel_id),
        pendencia: mensalidadeVencida.cobertura_proporcional_encerrada,
      };
    }
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_INADIMPLENCIA,
      motivoInadimplencia(vinculo),
      aluno,
      responsavel_id
    );
  }

  const mensalidadeVigente = escolherMensalidadeVigente(mensalidades, hoje);

  if (!mensalidadeVigente) {
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_INADIMPLENCIA,
      'sem_mensalidade_vigente',
      aluno,
      responsavel_id
    );
  }

  if (mensalidadeVigente.status === MENSALIDADE_STATUS.CANCELADO) {
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_INADIMPLENCIA,
      'sem_mensalidade_vigente',
      aluno,
      responsavel_id
    );
  }

  if (mensalidadeVigente.status === MENSALIDADE_STATUS.BLOQUEADA_POR_FECHAMENTO) {
    return respostaBloqueada(
      ACESSO_STATUS.BLOQUEADO_PENDENTE_REGULARIZACAO,
      'vinculo_irregular',
      aluno,
      responsavel_id
    );
  }

  if (mensalidadeVigente.status !== MENSALIDADE_STATUS.PAGO) {
    const encerrada = mensalidadeVigente.cobertura_proporcional_encerrada;
    return {
      ...respostaBloqueada(
        ACESSO_STATUS.BLOQUEADO_INADIMPLENCIA,
        encerrada ? 'cobertura_proporcional_encerrada' : 'sem_cobertura_paga_vigente',
        aluno,
        responsavel_id
      ),
      ...(encerrada ? { pendencia: encerrada } : {}),
    };
  }

  if (mensalidadeVigente.cobertura_proporcional) {
    return {
      ok: true,
      status: ACESSO_STATUS.LIBERADO_COM_RESTRICAO,
      resultado: ACESSO_RESULTADO.PERMITIDO,
      motivo: 'cobertura_proporcional',
      pendencia: mensalidadeVigente.cobertura_proporcional,
      aluno,
      responsavel_id,
    };
  }

  return {
    ok: true,
    status: ACESSO_STATUS.LIBERADO,
    resultado: ACESSO_RESULTADO.PERMITIDO,
    motivo: null,
    aluno,
    responsavel_id,
  };
}

// Politicas da unidade (09/12/2026) sobre o bloqueio por inadimplencia:
// tolerancia de atraso em dias e o modo "deixar entrar e avisar". Aluno
// inativo, sem matricula ou com vinculo irregular continua barrado.
const MOTIVOS_INADIMPLENCIA = new Set([
  'mensalidade_vencida', 'responsavel_inadimplente', 'sem_cobertura_paga_vigente',
  'cobertura_proporcional_encerrada', 'sem_mensalidade_vigente',
]);
const MOTIVOS_COM_TOLERANCIA = new Set(['mensalidade_vencida', 'responsavel_inadimplente', 'sem_cobertura_paga_vigente']);

async function vencimentoMaisAntigoEmAberto(alunoId, hoje, scope, fonte) {
  const emAberto = [MENSALIDADE_STATUS.EM_ABERTO, MENSALIDADE_STATUS.PARCIAL, MENSALIDADE_STATUS.VENCIDO];
  return (await fonte.mensalidades(alunoId, scope))
    .filter((m) => emAberto.includes(m.status)).map((m) => dataISO(m.vencimento)).filter((v) => v && v <= hoje).sort()[0] || null;
}

// Horario de acesso por plano (10/12/2026): fora das faixas do plano do
// aluno, a entrada liberada vira barrada; a recepcao pode liberar manualmente.
async function aplicarHorarioDoPlano(avaliacao, options = {}) {
  if (!avaliacao.ok || !avaliacao.aluno?.plano_id || !options.scope?.tenant_id) return avaliacao;
  const horario = await (options.fonte || FONTE_BANCO).horarioDoPlano(avaliacao.aluno.plano_id, options.scope);
  const fora = require('./HorarioPlanoService').foraDoHorario(horario, options.agora || new Date());
  if (!fora) return avaliacao;
  return {
    ...respostaBloqueada(ACESSO_STATUS.BLOQUEADO_HORARIO, 'fora_do_horario_plano', avaliacao.aluno, avaliacao.responsavel_id || null),
    pendencia: { ...fora, liberacao_original: avaliacao.motivo || null },
  };
}

// Cancelamento e trancamento (10/12/2026). Depois da data do cancelamento, o
// aluno passa a inativo na primeira consulta; durante o trancamento, barrado.
async function situacaoDoContrato(alunoId, options = {}) {
  const scope = options.scope;
  if (!scope?.tenant_id || !scope?.unit_id) return null;
  const fonte = options.fonte || FONTE_BANCO;
  const aluno = await fonte.aluno(Number(alunoId), scope);
  if (!aluno) return null;
  const hoje = hojeISO(options.agora || new Date());
  if (aluno.cancelamento_efetivo_em && aluno.cancelamento_efetivo_em < hoje) {
    if (aluno.status === 'ativo') await fonte.encerrarContrato(aluno, scope);
    return { ...respostaBloqueada(ACESSO_STATUS.BLOQUEADO_INATIVO, 'contrato_cancelado', { ...aluno, status: 'inativo' }), pendencia: { cancelado_em: aluno.cancelamento_efetivo_em } };
  }
  if (aluno.trancado_inicio && aluno.trancado_fim && aluno.trancado_inicio <= hoje && hoje <= aluno.trancado_fim) {
    return { ...respostaBloqueada(ACESSO_STATUS.BLOQUEADO_INATIVO, 'aluno_trancado', aluno), pendencia: { trancado_ate: aluno.trancado_fim } };
  }
  return null;
}

async function avaliarAcessoAluno(alunoId, options = {}) {
  return aplicarHorarioDoPlano(await avaliarDia(alunoId, options), options);
}

// Tudo o que depende so do dia (contrato, cobertura, atraso e politicas), sem o
// horario do plano.
async function avaliarDia(alunoId, options = {}) {
  return (await situacaoDoContrato(alunoId, options)) || avaliarAcessoAlunoComPoliticas(alunoId, options);
}

async function avaliarAcessoAlunoComPoliticas(alunoId, options = {}) {
  const base = await avaliarAcessoAlunoBase(alunoId, options);
  const scope = options.scope;
  if (base.ok || base.status !== ACESSO_STATUS.BLOQUEADO_INADIMPLENCIA || !MOTIVOS_INADIMPLENCIA.has(base.motivo)
    || !scope?.tenant_id || !scope?.unit_id) {
    return base;
  }
  const PoliticaService = require('./PoliticaService');
  const fonte = options.fonte || FONTE_BANCO;
  const hoje = hojeISO(options.agora || new Date());
  const liberado = (motivo, pendencia) => ({
    ...base, ok: true, status: ACESSO_STATUS.LIBERADO_COM_RESTRICAO, resultado: ACESSO_RESULTADO.PERMITIDO,
    motivo, motivo_original: base.motivo, pendencia: { ...(base.pendencia || {}), ...pendencia },
  });

  const tolerancia = await fonte.politica('acesso.tolerancia_dias', scope);
  if (tolerancia > 0 && MOTIVOS_COM_TOLERANCIA.has(base.motivo)) {
    const vencimento = await vencimentoMaisAntigoEmAberto(base.responsavel_id || Number(alunoId), hoje, scope, fonte);
    const atraso = vencimento ? PoliticaService.diasEntre(vencimento, hoje) : null;
    if (atraso !== null && atraso <= tolerancia) {
      return liberado('tolerancia_atraso', {
        vencimento, dias_atraso: atraso, tolerancia_dias: tolerancia,
        entra_ate: new Date(Date.parse(`${vencimento}T12:00:00Z`) + tolerancia * 86400000).toISOString().slice(0, 10),
      });
    }
  }
  if (await fonte.politica('acesso.inadimplente_modo', scope) === 'avisar') {
    return liberado('inadimplente_com_aviso', {});
  }
  return base;
}

async function registrarAcesso(payload = {}, scope = null, actor = null, db = { get: runGet, run: runExecute }) {
  const { aluno_id, data_hora, resultado, motivo_bloqueio } = payload;
  if (!aluno_id || !resultado) {
    throw new AppError('Campos obrigatorios: aluno_id e resultado', 400, 'ACESSO_PAYLOAD_INVALIDO');
  }

  const resultadoNormalizado = String(resultado).toLowerCase();
  if (!ACESSO_RESULTADO_VALUES.includes(resultadoNormalizado)) {
    throw new AppError(
      `Resultado invalido. Valores validos: ${ACESSO_RESULTADO_VALUES.join(', ')}`,
      400,
      'ACESSO_RESULTADO_INVALIDO'
    );
  }

  const comEscopo = scope?.tenant_id && scope?.unit_id;
  const aluno = await db.get(`SELECT id FROM aluno WHERE id = ?${comEscopo ? ' AND tenant_id = ? AND unit_id = ?' : ''}`,
    comEscopo ? [aluno_id, scope.tenant_id, scope.unit_id] : [aluno_id]);
  if (!aluno) {
    throw new AppError('Aluno nao encontrado na unidade atual', 404, 'ALUNO_NAO_ENCONTRADO_NO_ESCOPO');
  }

  const dataHoraParaInserir = normalizarDataHora(data_hora);
  // Dia e hora no fuso da academia e o operador que registrou (22/12/2026).
  // Entrada vinda de equipamento fica sem operador.
  const local = diaHoraLocal(dataHoraParaInserir);
  const operadorId = actor?.id !== undefined && actor?.id !== null ? String(actor.id) : null;
  const operadorNome = operadorId ? (actor?.name || actor?.login || null) : (payload.operador_nome || null);
  const result = await db.run(
    `INSERT INTO acesso (aluno_id, data_hora, resultado, motivo_bloqueio, tenant_id, unit_id, data_operacao, hora_operacao, operador_id, operador_nome)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [aluno_id, dataHoraParaInserir, resultadoNormalizado, motivo_bloqueio || null, scope?.tenant_id || null, scope?.unit_id || null,
      local?.dia || null, local?.hora ?? null, operadorId, operadorNome]
  );

  return {
    id: result.lastID,
    aluno_id,
    data_hora: dataHoraParaInserir,
    resultado: resultadoNormalizado,
    motivo_bloqueio: motivo_bloqueio || null,
    tenant_id: scope?.tenant_id || null,
    unit_id: scope?.unit_id || null,
    data_operacao: local?.dia || null,
    hora_operacao: local?.hora ?? null,
    operador_id: operadorId,
    operador_nome: operadorNome,
  };
}

/**
 * Registra a tentativa de acesso na mesma ordem usada pela decisao de dominio:
 * aluno e status operacional, vinculo/responsavel financeiro, mensalidade
 * vigente, bloqueios e, por fim, auditoria de excecoes manuais.
 */
async function registrarTentativaAcesso(alunoId, options = {}) {
  const avaliacao = await avaliarAcessoAluno(alunoId, { ...options, liberacaoManual: false });

  if (options.liberacaoManual) {
    if (!options.actor?.role || !roleHasPermission(options.actor.role, PERMISSIONS.ACESSO_LIBERACAO_MANUAL)) {
      throw new AppError('Permissao negada para liberacao manual de acesso', 403, 'PERMISSAO_NEGADA');
    }

    const motivoManual = String(options.motivo || '').trim();
    if (!motivoManual || !options.operador) {
      throw new AppError('Liberacao manual exige motivo e operador', 400, 'LIBERACAO_MANUAL_INVALIDA');
    }

    const { scope } = options;
    if (scope?.unit_id && !(await require('./PoliticaService').obter(scope, 'acesso.metodos')).includes('manual')) {
      throw new AppError('A liberacao manual esta desligada nas regras da unidade', 403, 'LIBERACAO_MANUAL_DESLIGADA');
    }

    if (avaliacao.ok) {
      throw new AppError('Liberacao manual so pode ser usada quando o acesso automatico estiver bloqueado', 400, 'LIBERACAO_MANUAL_SEM_BLOQUEIO');
    }

    const acessoManual = await registrarAcesso({
      aluno_id: alunoId,
      resultado: ACESSO_RESULTADO.PERMITIDO,
      motivo_bloqueio: avaliacao.motivo || null,
    }, options.scope, options.actor);

    const avaliacaoManual = {
      ok: true,
      status: ACESSO_STATUS.LIBERADO_MANUAL,
      resultado: ACESSO_RESULTADO.PERMITIDO,
      motivo: 'liberacao_manual',
      motivo_manual: motivoManual,
      motivo_bloqueio_original: avaliacao.motivo || null,
      operador: options.operador,
      responsavel_id: avaliacao.responsavel_id || null,
    };

    await AuditService.logAction({
      actor: options.actor,
      action: 'acesso_liberado_manual',
      module: 'acessos',
      recordType: 'acesso',
      recordId: acessoManual.id,
      before: {
        resultado_anterior: ACESSO_RESULTADO.NEGADO,
        avaliacao_original: avaliacao,
      },
      after: {
        acesso: acessoManual,
        avaliacao: avaliacaoManual,
      },
      metadata: {
        operador_id: options.actor?.id || null,
        operador_nome: options.actor?.name || options.operador || null,
        operador_login: options.actor?.login || null,
        aluno_id: Number(alunoId),
        motivo: motivoManual,
        resultado_anterior: 'bloqueado',
        motivo_bloqueio_original: avaliacao.motivo || null,
        unit_id: options.scope?.unit_id || null,
        tenant_id: options.scope?.tenant_id || null,
        timestamp: new Date().toISOString(),
      },
      tenant_id: options.scope?.tenant_id || null,
      unit_id: options.scope?.unit_id || null,
    });

    return {
      mensagem: 'Acesso permitido por liberacao manual auditada.',
      acesso: acessoManual,
      avaliacao: avaliacaoManual,
    };
  }

  const resultadoBanco = resultadoBancoPorStatus(avaliacao.status);
  const acesso = await registrarAcesso({
    aluno_id: alunoId,
    resultado: resultadoBanco,
    motivo_bloqueio: avaliacao.motivo || null,
  }, options.scope, options.actor);

  return {
    mensagem: `Acesso ${resultadoBanco} registrado com sucesso.`,
    acesso,
    avaliacao,
  };
}

module.exports = {
  FONTE_BANCO,
  avaliarAcessoAluno,
  avaliarDia,
  registrarAcesso,
  registrarTentativaAcesso,
  resultadoBancoPorStatus,
};
