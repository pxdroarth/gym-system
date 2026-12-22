const express = require('express');
const HorarioPlanoService = require('../services/HorarioPlanoService');
const router = express.Router();
const { runQuery, runGet, runExecute, runTransaction } = require('../dbHelper');
const AppError = require('../errors/AppError');
const AuditService = require('../services/AuditService');
const { actorWithScope, requireScope } = require('../helpers/scope');
const { assertPermission, requirePermission } = require('../middlewares/requirePermission');
const { PERMISSIONS } = require('../constants/userRoles');
const { VINCULO_STATUS } = require('../constants/domainStates');
const {
  calcularPreviewContratacaoRenovacao,
  buscarCoberturaPagaSobreposta,
} = require('../services/CoberturaService');
const MensalidadeService = require('../services/MensalidadeService');
const {
  TIPO_COBRANCA,
  isPlanoAvulso,
  POLICY_FIELDS,
  normalizarPoliticaPlano,
  validarPoliticaPlanoInput,
} = require('../services/PlanoPolicyService');

const TIPOS_CONTRATACAO_RENOVACAO_SUPORTADOS = Object.freeze([
  TIPO_COBRANCA.AVULSO_MENSAL,
  TIPO_COBRANCA.PACOTE_PRE_PAGO,
]);

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

function toDbFlag(value) {
  return value ? 1 : 0;
}

function buildPolicyInput(body = {}, current = {}) {
  const policyInput = { ...current };
  for (const field of POLICY_FIELDS) {
    if (hasOwn(body, field)) {
      policyInput[field] = body[field];
    }
  }
  return policyInput;
}

function normalizePlanoPayload(body = {}, current = {}) {
  const dados = { ...current, ...body };
  const nome = String(dados.nome || '').trim();
  const valor_base = Number(dados.valor_base);
  const descricao = dados.descricao ? String(dados.descricao).trim() : null;
  const duracao_em_dias = Number(dados.duracao_em_dias || 30);
  const compartilhado = Number(dados.compartilhado ? 1 : 0);
  const quantidade_max_pessoas = Number(dados.quantidade_max_pessoas || 1);
  const policyInput = buildPolicyInput(body, current);
  const policy = normalizarPoliticaPlano(policyInput);

  return {
    nome,
    valor_base,
    descricao,
    duracao_em_dias,
    compartilhado,
    quantidade_max_pessoas,
    tipo_cobranca: policy.tipo_cobranca,
    exige_pagamento_ato: toDbFlag(policy.exige_pagamento_ato),
    gera_divida_automatica: toDbFlag(policy.gera_divida_automatica),
    gera_cobertura_apos_pagamento: toDbFlag(policy.gera_cobertura_apos_pagamento),
    permite_renovacao_avulsa: toDbFlag(policy.permite_renovacao_avulsa),
    desconto_percentual: policy.desconto_percentual,
    // 2o lote de politicas (10/12/2026): horario por dia da semana e fidelidade.
    horario_acesso_json: Object.prototype.hasOwnProperty.call(body, 'horario_acesso')
      ? HorarioPlanoService.normalizar(body.horario_acesso)
      : (current.horario_acesso_json ?? null),
    fidelidade_meses: Number(dados.fidelidade_meses || 0),
    multa_fidelidade_percentual: Number(dados.multa_fidelidade_percentual || 0),
    _policyInput: policyInput,
  };
}

function validarPlano(payload) {
  if (!payload.nome) return 'nome é obrigatório';
  if (!Number.isFinite(payload.valor_base) || payload.valor_base <= 0) return 'valor_base inválido';
  if (!Number.isInteger(payload.duracao_em_dias) || payload.duracao_em_dias <= 0) return 'duracao_em_dias inválida';
  if (!Number.isInteger(payload.quantidade_max_pessoas) || payload.quantidade_max_pessoas <= 0) return 'quantidade_max_pessoas inválida';
  if (payload.quantidade_max_pessoas > 1 && payload.compartilhado !== 1) return 'Planos com mais de 1 pessoa devem ser compartilhados';
  if (payload.quantidade_max_pessoas === 1 && payload.compartilhado !== 0) return 'Plano individual deve ter compartilhado = 0';
  if (!Number.isInteger(payload.fidelidade_meses) || payload.fidelidade_meses < 0 || payload.fidelidade_meses > 60) return 'fidelidade_meses deve ser um inteiro de 0 a 60';
  if (!Number.isFinite(payload.multa_fidelidade_percentual) || payload.multa_fidelidade_percentual < 0 || payload.multa_fidelidade_percentual > 100) return 'multa_fidelidade_percentual deve ficar entre 0 e 100';
  if (payload.fidelidade_meses === 0 && payload.multa_fidelidade_percentual > 0) return 'Plano sem fidelidade não tem multa de cancelamento';
  const erroPolitica = validarPoliticaPlanoInput(payload._policyInput);
  if (erroPolitica) return erroPolitica;
  return null;
}

function isISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function toCents(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.round(number * 100);
}

function buildObservacoesContratacao(body = {}) {
  const partes = ['contratacao/renovacao assistida'];
  if (body.observacao) partes.push(String(body.observacao).trim());
  if (body.forma_pagamento) partes.push(`forma_pagamento: ${String(body.forma_pagamento).trim()}`);
  return partes.filter(Boolean).join(' | ');
}


// Politica da unidade (09/12/2026): desconto manual maximo por perfil, em
// percentual do valor do plano (antes do proporcional). Dono sem limite.
async function exigirLimiteDesconto(req, scope, aluno, plano, client = null) {
  const descontoManual = Number(req.body?.desconto_manual || 0);
  if (!descontoManual) return;
  const { valor_base: valorBase } = calcularPreviewContratacaoRenovacao({
    aluno, plano, valor_manual: req.body?.valor_manual, desconto_manual: 0,
  });
  await require('../services/PoliticaService').exigirDescontoPermitido({
    papel: req.operator?.papel, descontoManual, valorBase, scope, client,
  });
}

// Leitura vedada ao operador de acesso (22/12/2026).
router.use(requirePermission(PERMISSIONS.PLANOS_VISUALIZAR));

router.post('/preview-cobertura',
  requirePermission(PERMISSIONS.PLANOS_CONTRATAR_RENOVAR),
  requirePermission(PERMISSIONS.PAGAMENTOS_REGISTRAR),
  async (req, res, next) => {
  try {
    const scope = requireScope(req);
    const alunoId = Number(req.body?.aluno_id);
    const planoId = Number(req.body?.plano_id);

    if (!alunoId) {
      throw new AppError('aluno_id e obrigatorio', 400, 'COBERTURA_PREVIEW_ALUNO_ID_OBRIGATORIO');
    }

    if (!planoId) {
      throw new AppError('plano_id e obrigatorio', 400, 'COBERTURA_PREVIEW_PLANO_ID_OBRIGATORIO');
    }

    const aluno = await runGet(
      'SELECT * FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?',
      [alunoId, scope.tenant_id, scope.unit_id]
    );
    if (!aluno) {
      throw new AppError('Aluno nao encontrado no escopo atual', 404, 'ALUNO_NAO_ENCONTRADO_NO_ESCOPO');
    }

    const plano = await runGet(
      'SELECT * FROM plano WHERE id = ? AND tenant_id = ?',
      [planoId, scope.tenant_id]
    );
    if (!plano) {
      throw new AppError('Plano nao encontrado no escopo atual', 404, 'PLANO_NAO_ENCONTRADO_NO_ESCOPO');
    }

    await exigirLimiteDesconto(req, scope, aluno, plano);

    if (isPlanoAvulso(plano)) {
      if (Number(aluno.plano_id) !== planoId) {
        throw new AppError('Use o plano atual do aluno', 409, 'COBERTURA_CONTRATACAO_TROCA_PLANO_NAO_SUPORTADA');
      }
      const { preview } = await runTransaction((tx) => MensalidadeService.prepararMensalidadePadrao(alunoId, scope, tx, {
        renovar: true, descontoManual: req.body?.desconto_manual,
      }));
      return res.json(preview);
    }

    const preview = calcularPreviewContratacaoRenovacao({
      aluno,
      plano,
      data_inicio: req.body?.data_inicio,
      data_referencia: req.body?.data_referencia,
      valor_manual: req.body?.valor_manual,
      desconto_manual: req.body?.desconto_manual,
    });

    res.json(preview);
  } catch (error) {
    next(error);
  }
});

router.post(
  '/contratar-renovar',
  requirePermission(PERMISSIONS.PLANOS_CONTRATAR_RENOVAR),
  requirePermission(PERMISSIONS.PAGAMENTOS_REGISTRAR),
  async (req, res, next) => {
  try {
    const scope = requireScope(req);
    const alunoId = Number(req.body?.aluno_id);
    const planoId = Number(req.body?.plano_id);
    const dataInicio = req.body?.data_inicio;
    const valorPago = Number(req.body?.valor_pago);

    if (!alunoId) {
      throw new AppError('aluno_id e obrigatorio', 400, 'COBERTURA_CONTRATACAO_ALUNO_ID_OBRIGATORIO');
    }

    if (!planoId) {
      throw new AppError('plano_id e obrigatorio', 400, 'COBERTURA_CONTRATACAO_PLANO_ID_OBRIGATORIO');
    }

    if (!isISODate(dataInicio)) {
      throw new AppError('data_inicio deve estar no formato YYYY-MM-DD', 400, 'COBERTURA_CONTRATACAO_DATA_INICIO_INVALIDA');
    }

    if (!Number.isFinite(valorPago) || valorPago <= 0) {
      throw new AppError('valor_pago deve ser um numero positivo', 400, 'COBERTURA_CONTRATACAO_VALOR_PAGO_INVALIDO');
    }

    const actor = actorWithScope(AuditService.getActorFromRequest(req), scope);

    const resultado = await runTransaction(async (tx) => {
      const aluno = await tx.get(
        'SELECT * FROM aluno WHERE id = ? AND tenant_id = ? AND unit_id = ?',
        [alunoId, scope.tenant_id, scope.unit_id]
      );
      if (!aluno) {
        throw new AppError('Aluno nao encontrado no escopo atual', 404, 'ALUNO_NAO_ENCONTRADO_NO_ESCOPO');
      }

      if (!aluno.plano_id) {
        throw new AppError(
          'Aluno sem plano cadastral nao pode contratar/renovar por este fluxo.',
          409,
          'COBERTURA_CONTRATACAO_ALUNO_SEM_PLANO'
        );
      }

      if (Number(aluno.plano_id) !== planoId) {
        throw new AppError(
          'Troca de plano nao e suportada neste fluxo. Atualize o cadastro do aluno em fluxo proprio.',
          409,
          'COBERTURA_CONTRATACAO_TROCA_PLANO_NAO_SUPORTADA'
        );
      }

      const plano = await tx.get(
        'SELECT * FROM plano WHERE id = ? AND tenant_id = ?',
        [planoId, scope.tenant_id]
      );
      if (!plano) {
        throw new AppError('Plano nao encontrado no escopo atual', 404, 'PLANO_NAO_ENCONTRADO_NO_ESCOPO');
      }

      await exigirLimiteDesconto(req, scope, aluno, plano, tx);

      const proposta = isPlanoAvulso(plano)
        ? await MensalidadeService.prepararMensalidadePadrao(alunoId, scope, tx, {
          renovar: true, descontoManual: req.body?.desconto_manual,
        }) : null;
      const preview = proposta?.preview || calcularPreviewContratacaoRenovacao({
        aluno,
        plano,
        data_inicio: dataInicio,
        valor_manual: req.body?.valor_manual,
        desconto_manual: req.body?.desconto_manual,
      });

      if (!TIPOS_CONTRATACAO_RENOVACAO_SUPORTADOS.includes(preview.tipo_cobranca)) {
        throw new AppError(
          'Tipo de cobranca ainda nao suportado para contratacao/renovacao transacional.',
          400,
          'COBERTURA_CONTRATACAO_TIPO_NAO_SUPORTADO',
          { tipo_cobranca: preview.tipo_cobranca }
        );
      }

      const descontoExcepcional = proposta
        ? !proposta.existente && preview.desconto_manual > 0
        : preview.desconto_manual > 0 || preview.valor_base < Number(plano.valor_base);
      const motivoDesconto = descontoExcepcional
        ? MensalidadeService.motivoDesconto(req.body?.motivo_desconto)
        : null;

      const coberturaSobreposta = await buscarCoberturaPagaSobreposta({
        aluno_id: aluno.id,
        scope,
        data_inicio: dataInicio,
        data_fim: proposta && dataInicio !== preview.data_inicio ? dataInicio : preview.data_fim,
      }, tx);
      if (coberturaSobreposta) {
        throw new AppError(
          'Aluno ja possui cobertura paga vigente ou futura no periodo informado.',
          409,
          'COBERTURA_SOBREPOSTA',
          {
            mensalidade_id: coberturaSobreposta.id,
            data_inicio: coberturaSobreposta.data_inicio || coberturaSobreposta.vencimento || null,
            data_fim: coberturaSobreposta.data_fim || coberturaSobreposta.vencimento || null,
          }
        );
      }

      if (proposta && dataInicio !== preview.data_inicio) {
        throw new AppError('Confirme o inicio calculado para o ciclo elegivel', 409, 'CICLO_MENSAL_INVALIDO');
      }
      MensalidadeService.conferirPrevia(preview, req.body?.previa);

      const valorPagoCents = toCents(valorPago);
      const valorCobradoCents = toCents(preview.saldo_em_aberto ?? preview.valor_cobrado);
      if (valorPagoCents === null || valorPagoCents !== valorCobradoCents) {
        throw new AppError(
          'valor_pago deve ser igual ao valor_cobrado do preview.',
          400,
          'COBERTURA_CONTRATACAO_PAGAMENTO_INTEGRAL_OBRIGATORIO',
          { valor_pago: valorPago, valor_cobrado: preview.valor_cobrado }
        );
      }

      if (motivoDesconto) assertPermission(req, PERMISSIONS.MENSALIDADES_DESCONTO);
      const mensalidade = proposta
        ? (await MensalidadeService.gravarMensalidadePadrao(proposta, actor, scope, tx)).mensalidade
        : await MensalidadeService.criarMensalidade({
        aluno_id: aluno.id,
        plano_id: plano.id,
        valor_cobrado: preview.valor_cobrado,
        valor_referencia_desconto: preview.valor_base,
        desconto_aplicado: preview.desconto_aplicado,
        data_inicio: preview.data_inicio,
        vencimento: preview.data_inicio,
        observacoes: buildObservacoesContratacao(req.body),
      }, scope, tx);

      if (motivoDesconto) {
        await AuditService.logAction({
          actor, action: 'conceder_desconto_excepcional', module: 'mensalidades', recordType: 'mensalidade',
          recordId: mensalidade.id, after: mensalidade, metadata: { motivo: motivoDesconto },
          tenant_id: scope.tenant_id, unit_id: scope.unit_id,
        }, tx);
      }

      const pagamento = await MensalidadeService.registrarPagamento({
        mensalidade_id: mensalidade.id,
        valor_pago: valorPago,
        forma_pagamento: req.body?.forma_pagamento,
      }, actor, scope, tx);

      const mensalidadeAtualizada = await tx.get(
        'SELECT * FROM mensalidade WHERE id = ? AND tenant_id = ? AND unit_id = ?',
        [mensalidade.id, scope.tenant_id, scope.unit_id]
      );

      return {
        preview,
        mensalidade: mensalidadeAtualizada,
        pagamento,
      };
    });

    res.status(201).json({
      ok: true,
      data: resultado,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/', async (req, res) => {
  try {
    const scope = requireScope(req);
    const { compartilhado, q } = req.query;
    const filtros = ['tenant_id = ?'];
    const params = [scope.tenant_id];

    if (compartilhado === '0' || compartilhado === '1') {
      filtros.push('compartilhado = ?');
      params.push(Number(compartilhado));
    }

    if (q) {
      filtros.push('LOWER(nome) LIKE ?');
      params.push(`%${String(q).trim().toLowerCase()}%`);
    }

    const where = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
    const rows = await runQuery(`
      SELECT *,
             CASE
               WHEN quantidade_max_pessoas > 1 THEN quantidade_max_pessoas - 1
               ELSE 0
             END AS max_vinculados
      FROM plano
      ${where}
      ORDER BY valor_base ASC, nome ASC
    `, params);
    res.json(rows);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

router.get('/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });

  try {
    const scope = requireScope(req);
    const row = await runGet(`
      SELECT *,
             CASE
               WHEN quantidade_max_pessoas > 1 THEN quantidade_max_pessoas - 1
               ELSE 0
             END AS max_vinculados
      FROM plano
      WHERE id = ? AND tenant_id = ?
    `, [id, scope.tenant_id]);

    if (!row) return res.status(404).json({ error: 'Plano não encontrado' });
    res.json(row);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

router.post('/', requirePermission(PERMISSIONS.PLANOS_GERENCIAR), async (req, res) => {
  const payload = normalizePlanoPayload(req.body);
  const erro = validarPlano(payload);
  if (erro) return res.status(400).json({ error: erro });

  try {
    const scope = requireScope(req);
    const existente = await runGet(
      'SELECT id FROM plano WHERE LOWER(nome) = LOWER(?) AND tenant_id = ? LIMIT 1',
      [payload.nome, scope.tenant_id]
    );
    if (existente) return res.status(409).json({ error: 'Já existe um plano com esse nome' });

    const result = await runExecute(
      `INSERT INTO plano (
        nome, valor_base, descricao, duracao_em_dias, compartilhado, quantidade_max_pessoas, tenant_id,
        tipo_cobranca, exige_pagamento_ato, gera_divida_automatica, gera_cobertura_apos_pagamento,
        permite_renovacao_avulsa, desconto_percentual, horario_acesso_json, fidelidade_meses, multa_fidelidade_percentual
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        payload.nome,
        payload.valor_base,
        payload.descricao,
        payload.duracao_em_dias,
        payload.compartilhado,
        payload.quantidade_max_pessoas,
        scope.tenant_id,
        payload.tipo_cobranca,
        payload.exige_pagamento_ato,
        payload.gera_divida_automatica,
        payload.gera_cobertura_apos_pagamento,
        payload.permite_renovacao_avulsa,
        payload.desconto_percentual,
        payload.horario_acesso_json,
        payload.fidelidade_meses,
        payload.multa_fidelidade_percentual,
      ]
    );

    const criado = await runGet('SELECT * FROM plano WHERE id = ? AND tenant_id = ?', [result.lastID, scope.tenant_id]);
    res.status(201).json(criado);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

router.put('/:id', requirePermission(PERMISSIONS.PLANOS_GERENCIAR), async (req, res) => {
  const id = parseInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });

  try {
    const scope = requireScope(req);
    const atualizado = await runTransaction(async (tx) => {
      const atual = await tx.get('SELECT * FROM plano WHERE id = ? AND tenant_id = ?', [id, scope.tenant_id]);
      if (!atual) throw new AppError('Plano não encontrado para atualizar', 404, 'PLANO_NAO_ENCONTRADO');

      const payload = normalizePlanoPayload(req.body, atual);
      const erro = validarPlano(payload);
      if (erro) throw new AppError(erro, 400, 'PLANO_INVALIDO');

      if (payload.quantidade_max_pessoas < Number(atual.quantidade_max_pessoas || 1)) {
        const grupoAcimaDoLimite = await tx.get(
          `SELECT titular.id
           FROM aluno AS titular
           JOIN plano_associado AS vinculo
             ON vinculo.responsavel_id = titular.id
             AND vinculo.tenant_id = titular.tenant_id
             AND vinculo.unit_id = titular.unit_id
           WHERE titular.plano_id = ? AND titular.tenant_id = ?
             AND COALESCE(vinculo.status, 'ativo') != ?
           GROUP BY titular.id
           HAVING 1 + COUNT(*) > ?
           LIMIT 1`,
          [id, scope.tenant_id, VINCULO_STATUS.ENCERRADO, payload.quantidade_max_pessoas]
        );
        if (grupoAcimaDoLimite) {
          throw new AppError('O novo limite não comporta um titular e seus dependentes vinculados', 400, 'LIMITE_VINCULOS');
        }
      }

      await tx.run(
        `UPDATE plano
         SET nome = ?, valor_base = ?, descricao = ?, duracao_em_dias = ?, compartilhado = ?, quantidade_max_pessoas = ?,
             tipo_cobranca = ?, exige_pagamento_ato = ?, gera_divida_automatica = ?,
             gera_cobertura_apos_pagamento = ?, permite_renovacao_avulsa = ?, desconto_percentual = ?,
             horario_acesso_json = ?, fidelidade_meses = ?, multa_fidelidade_percentual = ?
         WHERE id = ? AND tenant_id = ?`,
        [
          payload.nome,
          payload.valor_base,
          payload.descricao,
          payload.duracao_em_dias,
          payload.compartilhado,
          payload.quantidade_max_pessoas,
          payload.tipo_cobranca,
          payload.exige_pagamento_ato,
          payload.gera_divida_automatica,
          payload.gera_cobertura_apos_pagamento,
          payload.permite_renovacao_avulsa,
          payload.desconto_percentual,
          payload.horario_acesso_json,
          payload.fidelidade_meses,
          payload.multa_fidelidade_percentual,
          id,
          scope.tenant_id,
        ]
      );

      return tx.get('SELECT * FROM plano WHERE id = ? AND tenant_id = ?', [id, scope.tenant_id]);
    });
    res.json(atualizado);
  } catch (error) {
    res.status(error instanceof AppError ? error.statusCode : 500).json({ error: error.message });
  }
});

router.delete('/:id', requirePermission(PERMISSIONS.PLANOS_GERENCIAR), async (req, res) => {
  const id = parseInt(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido' });

  try {
    const scope = requireScope(req);
    const alunosAtivos = await runGet(
      'SELECT COUNT(*) AS total FROM aluno WHERE plano_id = ? AND tenant_id = ?',
      [id, scope.tenant_id]
    );
    if ((alunosAtivos?.total || 0) > 0) {
      return res.status(400).json({ error: 'Não é possível excluir um plano vinculado a alunos' });
    }

    const result = await runExecute('DELETE FROM plano WHERE id = ? AND tenant_id = ?', [id, scope.tenant_id]);
    if (result.changes === 0) return res.status(404).json({ error: 'Plano não encontrado para deletar' });
    res.json({ message: 'Plano deletado com sucesso' });
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.message, code: error.code });
  }
});

module.exports = router;
