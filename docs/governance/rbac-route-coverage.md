# Cobertura Atual de Autorização por Rota

## Objetivo

Mapear como as rotas de negócio do backend estão protegidas hoje, sem alterar comportamento, para orientar uma padronização incremental futura.

## L02 · Cobertura da DN-3

| Rota ou fluxo | Guarda e escopo |
| --- | --- |
| `POST /alunos`, `PUT /alunos/:id` | `alunos:editar` na unidade. Edição compara status, vencimento e plano antes de gravar. A guarda de associações vale nos aliases já existentes. |
| `POST /mensalidades/padrao` | `mensalidades:emitir_padrao` e unidade do aluno. Cálculo e deduplicação na transação. O corpo indica o aluno. |
| `POST /mensalidades`, `PUT`, `PATCH /:id/status`, `DELETE` | `mensalidades:gerenciar`. Desconto excepcional em criação exige permissão e motivo. Edição comum não concede desconto. |
| `PATCH /mensalidades/:id/desconto` | `mensalidades:desconto`. Motivo, cobrança em aberto sem pagamento, período editável e auditoria. |
| `POST /pagamentos` | `pagamentos:registrar` inclui recepção e gestor. Mantém escopo, saldo, pagamento parcial e chave de idempotência. |
| Estorno e reversões de pagamentos, mensalidades, vendas e contas | Guardas anteriores continuam validando papel e escopo. A execução direta exige aprovação e está bloqueada com `409 REVERSAO_APROVACAO_NECESSARIA`. Abrange aliases e exclusão de conta paga. Edição comum de conta paga não pode neutralizar valor, tipo, data ou status. O estorno de venda, o de pagamento do aluno e o de baixa de conta passaram a ter fluxo próprio de solicitação, autorização (direta ou externa registrada) e execução (seções "L04 · Estorno de venda", "L04 · Estorno de pagamento do aluno" e "L04 · Estorno de baixa de conta"). A reversão de mensalidade inteira e o cancelamento de conta com lançamento inverso seguem bloqueados. |
| `/fechamento-mensal/:ano/:mes` | Conferência com Financeiro. Fechar exige admin ou dono na unidade. Reabrir exige dono, motivo e auditoria. Política master pendente. |
| `/tenant-dashboard/resumo` | Relatório filtrado pelos vínculos do admin. Integral requer `relatorios:rede_integral`. |
| `POST/PUT/DELETE /planos`, `/plano-contas` e `/planoContas` | Permissões distintas de catálogo e financeiro da Rede, disponíveis ao dono. O fluxo combinado Contratar/Renovar usa permissão própria de operação. |
| `DELETE /usuarios-internos/:id/vinculo-unidade` | Admin ou dono, com vínculo na unidade selecionada, escopo e hierarquia GS-03. Revoga sessões após desativar o vínculo local. |

## Bloco 1 · Operação completa (22/12/2026)

| Rotas | Permissão | Papéis |
|---|---|---|
| `GET` de `/vendas-produtos`, `/produtos`, `/planos`, `/plano-associado` e aliases | `vendas:visualizar`, `produtos:visualizar`, `planos:visualizar` | Todos, menos `operador_acesso` (`403`). A guarda fica no início do roteador e vale também para as escritas. |
| `/contas-financeiras/fornecedores`, `/series`, `/resumo-pagar`, `/:id/anexos` | `financeiro:acessar` | Financeiro, admin, dono e conta master |
| `GET /relatorios/inadimplencia`, `ausentes`, `frequencia`, `vendas` | `relatorios:visualizar` | Gestor, financeiro, admin, dono e conta master |
| `GET /relatorios/receita-por-plano`, `despesas-por-categoria`, `contas-a-pagar`, `caixa` | `financeiro:acessar` | Financeiro, admin, dono e conta master |
| `/rotinas`, `/rotinas/alertas`, `/rotinas/historico`, `POST /rotinas/:chave/executar` | `platform:rotinas` | Só a conta master |
| `GET /painel` | Sessão e unidade | Todos os papéis da unidade |
| `GET /units/politica-retorno` | Sessão e unidade | Leitura para a tela de Configurações; alterar segue com dono e conta master |

## Bloco 2 · Demonstração no ar (23/12/2026)

| Rotas | Permissão | Papéis |
|---|---|---|
| `/auth/sessoes`, `DELETE /auth/sessoes/:id`, `/auth/senha` | A própria sessão | Todos, só para a própria conta. Com senha temporária, só `/auth/*` responde (`403 TROCAR_SENHA`) |
| `POST /usuarios-internos/:id/senha-temporaria`, `/encerrar-sessoes` | `usuarios:alterar_status` | Admin, dono e conta master, com a hierarquia da GS-03 |
| `GET /mensalidades*` e `GET /pagamentos*` | `mensalidades:visualizar` | Todos, menos `operador_acesso` (`403`) |
| Rotas de dinheiro (`/mensalidades`, `/pagamentos`, `/pendencias`, `/caixa`, `/correcoes-meio`, vendas, contas, fechamento, reversões, relatórios, consolidado e dashboard financeiro) | Mais o motivo, para a conta master | Sem motivo válido na sessão e na Rede: `428 MOTIVO_DO_ACESSO`. Configurações ficam de fora |
| `POST /suporte/acesso` | Conta master | Motivo de 10 letras ou mais, por 1 hora, na auditoria da Rede |
| `GET /units/rede`, `POST /units` | `unidades:criar` | Dono e conta master |
| `GET /caixa/conferencia-do-dia` | `caixa:conferir` | Financeiro, admin, dono e conta master |
| `POST /acessos` com `liberacao_manual` | `acesso:liberacao_manual` | Recepção, gestor, operador de acesso, admin, dono e conta master, com motivo |
| `/integracoes/catalogo`, `/monitor`, `/passagens`, `GET /equipamentos`, `/testar` | `integracoes:monitorar` | Todos, menos financeiro |
| `POST`, `PATCH`, `DELETE /integracoes/equipamentos*`, `/chave` | `integracoes:gerenciar` | Admin, dono e conta master |
| `/integracoes/alunos*`, `/credenciais/:id`, `/teste-de-leitura`, `/passagem-simulada` | `acesso:credenciais_gerenciar` | Recepção, gestor, admin, dono e conta master |
| `/integracoes/equipamento/passagens`, `/sinal` | Cabeçalho `X-Equipamento-Chave` | O equipamento, só na própria unidade |
| `GET /integracoes/computadores` | `integracoes:monitorar` | Todos, menos financeiro |
| `POST`, `DELETE /integracoes/computadores*` | `integracoes:gerenciar` | Admin, dono e conta master |
| `/integracoes/programa/sincronizar`, `/entradas`, `/alunos/:id` | Cabeçalho `X-Programa-Chave` | O computador da recepção, só na própria unidade, até ser desconectado |

Validação em [smoke-bloco2.js](../../tests/scripts/smoke-bloco2.js), [smoke-integracoes.js](../../tests/scripts/smoke-integracoes.js) e [smoke-programa-local.js](../../tests/scripts/smoke-programa-local.js).

## L04 · Escritas de venda, produto e estoque

| Rotas | Permissão | Papéis |
|---|---|---|
| `POST /vendas-produtos`, `POST /vendasProdutos` | `vendas:registrar` | Dono, admin, gestor e recepção |
| `POST /produtos`, `PUT /produtos/:id`, `DELETE /produtos/:id`, `PATCH /produtos/:id/estoque` | `produtos:gerenciar` | Dono, admin e gestor |

Todas essas escritas exigem Rede e Unidade autorizada. Os dois aliases de venda compartilham o mesmo roteador. Validação em [smoke-l04-integridade.js](../../tests/scripts/smoke-l04-integridade.js).

A venda exige `pagamentos` por meio (`dinheiro`, `pix`, `cartao_credito`, `cartao_debito`) somando o total pelo preço de catálogo, em centavos: `400 PAGAMENTOS_OBRIGATORIOS`, `PAGAMENTO_MEIO_INVALIDO` ou `PAGAMENTO_VALOR_INVALIDO`; `422 PAGAMENTO_INCOMPLETO` ou `PAGAMENTO_ACIMA_DO_TOTAL`. Preço informado no pedido: `422 PRECO_MANUAL_NAO_PERMITIDO`. `GET /vendas-produtos`, `GET /vendas-produtos/:id` e `GET /vendas-produtos/conferencia-meios` mostram os meios só da unidade selecionada. Validação em [smoke-l04-venda-pagamento.js](../../tests/scripts/smoke-l04-venda-pagamento.js).

## L04 · Estorno de venda

As rotas valem nos dois aliases, `/vendas-produtos` e `/vendasProdutos`, que montam o mesmo roteador. Cada etapa exige a própria permissão e a unidade selecionada; o serviço repete identidade, papel, Rede e Unidade dentro da transação. Registro de outra Rede ou unidade pelo ID: `404`. Unidade sem vínculo no `X-Unit-Id`: `403 UNIT_FORBIDDEN`. Regras em [L04 — Estorno de venda](requisitos-base.md#l04--estorno-de-venda).

| Rota | Permissão | Papéis e recusas |
|---|---|---|
| `POST /:id/estornos` (solicitar, com `motivo`) | `vendas:estorno_solicitar` | Recepção, gestor, financeiro, admin e dono. Pedido ativo existente: `200` com `Idempotent-Replayed: true` e o pedido existente, sem alterar o estado. |
| `POST /estornos/:estornoId/aprovar` (aprovação direta) | `vendas:estorno_aprovar` | Gestor, admin e dono. Quem solicitou recebe `403 AUTOAPROVACAO_PROIBIDA`, mesmo após mudar de papel. |
| `POST /estornos/:estornoId/autorizacao-externa` (`autorizador_id`, `canal` `whatsapp`/`email`, `autorizado_em` como `AAAA-MM-DDTHH:MM` no fuso da unidade ou ISO com fuso, `referencia`) | `vendas:estorno_registrar_autorizacao` | Recepção, financeiro, admin e dono. Informar a própria conta: `403 AUTOAUTORIZACAO_PROIBIDA`. Autorizador igual ao solicitante: `403 AUTOAPROVACAO_PROIBIDA`. Autorizador inativo, sem vínculo na unidade/Rede ou sem `vendas:estorno_aprovar`: `422 AUTORIZADOR_SEM_PERMISSAO`. Dados inválidos: `400`. Data inexistente no calendário, anterior ao minuto da venda ou posterior ao minuto do registro: `400 DATA_AUTORIZACAO_INVALIDA`. |
| `POST /estornos/:estornoId/executar` (com `itens` e, em venda com pagamento por meio, `devolucoes`, `devolucao_confirmada`, `motivo_troca_meio` e `comprovante_referencia`) | `vendas:estorno_executar` | Recepção, financeiro, admin e dono. Sem aprovação: `409 REVERSAO_APROVACAO_NECESSARIA`. Unidade com três contas distintas e executor igual ao solicitante ou ao autorizador: `403 CONTAS_DISTINTAS_EXIGIDAS`. Venda sem receita original ativa no escopo: `409 VENDA_SEM_RECEITA_ORIGINAL` (conciliação), sem gravar nada. |
| `GET /estornos` (filtros `status` e `venda_id`) | Qualquer uma das quatro acima | Recepção, gestor, financeiro, admin e dono |
| `GET /estornos/autorizadores` | `vendas:estorno_registrar_autorizacao` | Contas ativas da unidade com `vendas:estorno_aprovar`, sem a do operador. |
| `GET /estornos/politica` | Qualquer uma das quatro acima | Lê se a unidade exige três contas distintas. |
| `PATCH /estornos/politica` (`contas_distintas` booleano) | Papel `owner` | Somente o dono; demais: `403 PERMISSAO_NEGADA`. Auditado. |

`operador_acesso` não recebe essas permissões. O `platform_admin` é a conta master e recebe todas as permissões, inclusive estes fluxos (decisão do dono, 16/12/2026). As reversões diretas de venda (`POST /:id/reverter` nos dois aliases e `POST /reversoes/vendas/:id`) continuam bloqueadas com `409 REVERSAO_APROVACAO_NECESSARIA`. Validação em [smoke-l04-estorno-venda.js](../../tests/scripts/smoke-l04-estorno-venda.js), [smoke-l04-estorno-venda-datas.js](../../tests/scripts/smoke-l04-estorno-venda-datas.js) e [ui-l04-estorno-venda.py](../../tests/scripts/ui-l04-estorno-venda.py).

## L04 · Estorno de pagamento do aluno

Rotas em `/pagamentos`. Cada etapa exige a própria permissão e a unidade selecionada; o serviço repete identidade, papel, Rede e Unidade dentro da transação. Registro de outra Rede ou unidade pelo ID: `404`. Regras em [L04 — Estorno de pagamento do aluno](requisitos-base.md#l04--estorno-de-pagamento-do-aluno).

| Rota | Permissão | Papéis e recusas |
|---|---|---|
| `POST /` e contratação em `/planos` (com `forma_pagamento` opcional) | `pagamentos:registrar` | Meio fora de `dinheiro`, `pix`, `cartao_credito`, `cartao_debito`, `transferencia`: `400 FORMA_PAGAMENTO_INVALIDA`, sem gravar. |
| `POST /:id/estornos` (com `motivo`) | `pagamentos:estorno_solicitar` | Recepção, gestor, financeiro, admin e dono. Pedido ativo existente: `200` com `Idempotent-Replayed: true`. Pagamento já estornado: `409 PAGAMENTO_JA_ESTORNADO`. |
| `POST /estornos/:estornoId/aprovar` | `pagamentos:estorno_aprovar` | Admin e dono. Quem solicitou: `403 AUTOAPROVACAO_PROIBIDA`. |
| `POST /estornos/:estornoId/autorizacao-externa` (`autorizador_id`, `canal`, `autorizado_em`, `referencia`) | `pagamentos:estorno_registrar_autorizacao` | Recepção, financeiro, admin e dono. Própria conta: `403 AUTOAUTORIZACAO_PROIBIDA`; solicitante: `403 AUTOAPROVACAO_PROIBIDA`; autorizador sem `pagamentos:estorno_aprovar` na unidade: `422 AUTORIZADOR_SEM_PERMISSAO`; data anterior ao pagamento ou posterior ao registro: `400 DATA_AUTORIZACAO_INVALIDA`. |
| `POST /estornos/:estornoId/executar` (`devolucoes`, `devolucao_confirmada`, `motivo_troca_meio`, `comprovante_referencia`) | `pagamentos:estorno_executar` | Financeiro, admin e dono. Sem aprovação: `409 REVERSAO_APROVACAO_NECESSARIA`. Três contas exigidas: `403 CONTAS_DISTINTAS_EXIGIDAS`. Período fechado: `409` sem gravar. Sem receita original: `409 PAGAMENTO_SEM_RECEITA_ORIGINAL`. Devolução que não soma o valor, sem confirmação ou em outro meio sem motivo e comprovante: recusa sem gravar. |
| `GET /estornos` (filtros `status`, `pagamento_id`, `mensalidade_id`, `aluno_id`) e `GET /estornos/politica` | Qualquer uma das quatro acima | Recepção, gestor, financeiro, admin e dono. |
| `GET /estornos/autorizadores` | `pagamentos:estorno_registrar_autorizacao` | Contas ativas da unidade com `pagamentos:estorno_aprovar`, sem a do operador. |
| `PATCH /estornos/politica` (`contas_distintas`) | Papel `owner` | Demais: `403 PERMISSAO_NEGADA`. Auditado. |

`platform_admin` e `operador_acesso` não recebem essas permissões. `POST /pagamentos/:id/estornar` continua bloqueado com `409 REVERSAO_APROVACAO_NECESSARIA`. Validação em [smoke-l04-estorno-pagamento.js](../../tests/scripts/smoke-l04-estorno-pagamento.js) e [estorno-pagamento.spec.js](../../tests/e2e/playwright/estorno-pagamento.spec.js).

## L04 · Pendências por estorno e contato com o aluno

Rotas em `/pendencias`, sempre na unidade selecionada. Regras em [L04 — Pendências por estorno e contato com o aluno](requisitos-base.md#l04--pendências-por-estorno-e-contato-com-o-aluno).

| Rota | Permissão | Papéis e recusas |
|---|---|---|
| `GET /` (filtro `aluno_id`) e `GET /resumo` | `pendencias:ver` | Recepção, gestor, financeiro, admin e dono. Operador de acesso: `403`. Sem sessão: `401`. |
| `GET /contatos?aluno_id=` | `pendencias:ver` | Aluno de outra unidade ou Rede: `404 ALUNO_NAO_ENCONTRADO`. |
| `POST /contatos` (`aluno_id`, `canal` `whatsapp`/`email`/`telefone`/`presencial`, `mensalidade_id` e `observacao` opcionais) | `alunos:contato_registrar` | Recepção, gestor, financeiro, admin e dono. Canal inválido: `400 CONTATO_CANAL_INVALIDO`; WhatsApp sem telefone ou e-mail sem e-mail: `422 CONTATO_SEM_TELEFONE`/`CONTATO_SEM_EMAIL`; aluno ou mensalidade fora do escopo: `404`. Auditado como `registrar_contato_aluno`. |

`POST /alunos` e `PUT /alunos/:id` aceitam `email` opcional; formato inválido: `400 ALUNO_EMAIL_INVALIDO`. A avaliação de acesso passa a devolver `pendencia` com `meses`, `meses_cobertos`, `cobertura_ate` e `saldo_em_aberto` quando o motivo é `cobertura_proporcional` ou `cobertura_proporcional_encerrada`. `platform_admin` não recebe as duas permissões. Validação em [smoke-l04-pendencias.js](../../tests/scripts/smoke-l04-pendencias.js) e [pendencias.spec.js](../../tests/e2e/playwright/pendencias.spec.js).

## L04 · Estorno de baixa de conta

Rotas em `/contas-financeiras` (atrás de `financeiro:acessar`), sempre na unidade selecionada. Regras em [L04 — Estorno de baixa de conta financeira](requisitos-base.md#l04--estorno-de-baixa-de-conta-financeira).

| Rota | Permissão | Papéis e recusas |
|---|---|---|
| `PATCH /:id/status`, `POST /` e `PUT /:id` com `status: pago` (com `meio_baixa` opcional) | — (rotas existentes) | Grava data, responsável e meio da baixa. Meio inválido: `400 BAIXA_MEIO_INVALIDO`, sem baixar. Voltar conta paga a pendente: `409 REVERSAO_APROVACAO_NECESSARIA`. |
| `POST /:id/estornos-baixa` (com `motivo`) | `contas:baixa_estorno_solicitar` | Financeiro, admin e dono. Pedido ativo existente: `200` com `Idempotent-Replayed: true`. Conta pendente: `409 CONTA_NAO_BAIXADA`; derivada: `409 CONTA_FINANCEIRA_DERIVADA_PROTEGIDA`; outra unidade: `404`. |
| `POST /estornos-baixa/:estornoId/aprovar` | `contas:baixa_estorno_aprovar` | Admin e dono. Quem solicitou: `403 AUTOAPROVACAO_PROIBIDA`. |
| `POST /estornos-baixa/:estornoId/autorizacao-externa` | `contas:baixa_estorno_registrar_autorizacao` | Financeiro, admin e dono. Própria conta: `403 AUTOAUTORIZACAO_PROIBIDA`; autorizador sem `contas:baixa_estorno_aprovar`: `422 AUTORIZADOR_SEM_PERMISSAO`; data anterior à baixa ou posterior ao registro: `400 DATA_AUTORIZACAO_INVALIDA`. |
| `POST /estornos-baixa/:estornoId/executar` | `contas:baixa_estorno_executar` | Financeiro, admin e dono. Sem aprovação: `409 REVERSAO_APROVACAO_NECESSARIA`; três contas exigidas: `403 CONTAS_DISTINTAS_EXIGIDAS`; mês fechado: `423 PERIODO_FECHADO`; repetição: `409 ESTORNO_JA_EXECUTADO`. |
| `GET /estornos-baixa` (filtros `status`, `conta_id`) e `GET /estornos-baixa/politica` | Qualquer uma das quatro acima | Financeiro, admin e dono. |
| `GET /estornos-baixa/autorizadores` | `contas:baixa_estorno_registrar_autorizacao` | Contas ativas da unidade com `contas:baixa_estorno_aprovar`, sem a do operador. |
| `PATCH /estornos-baixa/politica` (`contas_distintas`) | Papel `owner` | Demais: `403 PERMISSAO_NEGADA`. Auditado. |

`platform_admin` não recebe essas permissões. `POST /:id/reverter` (cancelamento com lançamento inverso) segue bloqueado. Validação em [smoke-l04-estorno-baixa.js](../../tests/scripts/smoke-l04-estorno-baixa.js) e [estorno-baixa.spec.js](../../tests/e2e/playwright/estorno-baixa.spec.js).

## L04 · Fechamento mensal

Rotas em `/fechamento-mensal` (atrás de `financeiro:acessar`), sempre na unidade selecionada. Regras em [L04 — Fechamento mensal com conferência por meio](requisitos-base.md#l04--fechamento-mensal-com-conferência-por-meio).

| Rota | Permissão | Papéis e recusas |
|---|---|---|
| `GET /`, `GET /responsaveis`, `GET /:ano/:mes` e `GET /:ano/:mes/analisar` | `financeiro:acessar` | Financeiro, admin e dono. `/:ano/:mes` traz o fechamento gravado (ou nulo), as divergências e a conferência por meio. |
| `POST /:ano/:mes/fechar` (com `ressalva` opcional: `motivo`, `evidencia`, `valor`, `responsavel_id`) | `fechamento:fechar` | Admin e dono. Divergência sem ressalva: `409 FECHAMENTO_COM_DIVERGENCIA`, sem gravar. Ressalva incompleta: `400 RESSALVA_*`; responsável sem acesso ao Financeiro da unidade: `422 RESSALVA_RESPONSAVEL_INVALIDO`. Auditado como `fechar_periodo` ou `fechar_periodo_com_ressalva`. |
| `POST /:ano/:mes/reabrir` (com `motivo`) | `fechamento:reabrir` | Somente o dono. Sem motivo: `400 MOTIVO_OBRIGATORIO`. |

Validação em [smoke-l04-fechamento.js](../../tests/scripts/smoke-l04-fechamento.js) e [fechamento.spec.js](../../tests/e2e/playwright/fechamento.spec.js).

## L04 · Caixa do turno

Rotas em `/caixa`, sempre na unidade selecionada. Regras em [L04 — Caixa do turno por operador](requisitos-base.md#l04--caixa-do-turno-por-operador).

| Rota | Permissão | Papéis e recusas |
|---|---|---|
| `GET /atual`, `POST /abrir` (`troco_inicial`), `POST /:id/movimentos` (`tipo` `sangria`/`reforco`, `valor`, `motivo`) | `caixa:operar` | Recepção, gestor, financeiro, admin e dono. Segundo caixa da mesma pessoa: `409 CAIXA_JA_ABERTO`; movimento no caixa de outra pessoa: `403 CAIXA_DE_OUTRO_OPERADOR`; sangria acima do dinheiro disponível: `422 SANGRIA_ACIMA_DO_DISPONIVEL`. |
| `POST /:id/encerrar` (`contagem` com os cinco meios; `motivo` quando o caixa é de outra pessoa) | `caixa:operar` e, para o caixa de outra pessoa, `caixa:encerrar_outros` | Gestor, admin e dono encerram caixas de outras pessoas. Contagem incompleta: `400 CAIXA_CONTAGEM_OBRIGATORIA`; já encerrado: `409 CAIXA_ENCERRADO`. |
| `POST /:id/conferir` (`explicacao`) | `caixa:conferir` | Financeiro, admin e dono. Quem operou: `403 CAIXA_AUTOCONFERENCIA`; sem diferença: `409 CAIXA_SEM_DIFERENCA`; repetição: `409 CAIXA_JA_CONFERIDO`. |
| `GET /` (filtros `status` `aberto`/`encerrado`/`pendentes`, `data`) e `GET /:id` | `caixa:operar` | Quem tem `caixa:conferir` ou `caixa:encerrar_outros` vê os caixas da unidade; os demais, só os próprios (caixa de outra pessoa: `404`). |
| `GET /politica` / `PATCH /politica` (`caixa_obrigatorio`) | `caixa:operar` / papel `owner` | Demais na alteração: `403 PERMISSAO_NEGADA`. Auditado. |
| `POST /pagamentos`, contratação em `/planos` e `POST /vendas-produtos` | (rotas existentes) | Com a exigência ligada e sem caixa aberto de quem recebe: `409 CAIXA_FECHADO`, sem gravar. Pagamento sem meio indo para o caixa: `400 FORMA_PAGAMENTO_OBRIGATORIA`. |

`platform_admin` e `operador_acesso` não recebem as permissões de caixa. Validação em [smoke-l04-caixa.js](../../tests/scripts/smoke-l04-caixa.js) e [caixa.spec.js](../../tests/e2e/playwright/caixa.spec.js).

## L04 · Correção do meio registrado

Rotas em `/correcoes-meio`, sempre na unidade selecionada. Regras em [L04 — Correção do meio registrado](requisitos-base.md#l04--correção-do-meio-registrado).

| Rota | Permissão | Papéis e recusas |
|---|---|---|
| `POST /` (`tipo` `pagamento`/`venda`/`baixa_conta`/`devolucao_pagamento`/`devolucao_venda`, `registro_id`, `meio` ou `pagamentos` na venda, `motivo`, `evidencia`) | `financeiro:corrigir_meio` | Financeiro, admin e dono. Demais: `403`. Sem motivo: `400 MOTIVO_OBRIGATORIO`; meio inválido: `400 MEIO_INVALIDO`; registro sem meio sem evidência: `400 EVIDENCIA_OBRIGATORIA`; mesmo meio: `409 MEIO_SEM_ALTERACAO`; total da venda diferente: `422 TOTAL_DIFERENTE`; conta pendente: `409 CONTA_NAO_BAIXADA`; conta derivada: `409 CONTA_FINANCEIRA_DERIVADA_PROTEGIDA`; mês fechado: `423 PERIODO_FECHADO`; registro de outra unidade: `404`. |
| `GET /` (filtros `tipo`, `registro_id`) | `financeiro:corrigir_meio` | Histórico das correções da unidade. |

`platform_admin` e `operador_acesso` não recebem a permissão. Validação em [smoke-l04-correcao-meio.js](../../tests/scripts/smoke-l04-correcao-meio.js) e [correcao-meio.spec.js](../../tests/e2e/playwright/correcao-meio.spec.js).

## L04 · Estorno de baixa em mês fechado

Sem rota nova: `POST /contas-financeiras/estornos-baixa/:estornoId/executar` (permissão `contas:baixa_estorno_executar`; financeiro, admin e dono) passa a aceitar `valor_continua_devido`, `meio_ajuste` e `motivo_meio` quando o mês da conta ou da baixa está fechado. Nesse caso: sem `valor_continua_devido`, `400 VALOR_DEVIDO_OBRIGATORIO`; outro meio sem motivo, `400 MOTIVO_MEIO_OBRIGATORIO`; meio inválido, `400 BAIXA_MEIO_INVALIDO`; mês atual fechado, `423 PERIODO_FECHADO`. Conta com baixa já estornada por ajuste: `409 CONTA_BAIXA_JA_ESTORNADA` na solicitação e em `POST /correcoes-meio`. `GET /contas-financeiras/estornos-baixa` informa `modo_previsto` e `periodos_fechados` dos pedidos em aberto. Regras em [L04 — Estorno de baixa em mês fechado](requisitos-base.md#l04--estorno-de-baixa-em-mês-fechado). Validação em [smoke-l04-estorno-baixa-ajuste.js](../../tests/scripts/smoke-l04-estorno-baixa-ajuste.js) e [estorno-baixa-ajuste.spec.js](../../tests/e2e/playwright/estorno-baixa-ajuste.spec.js).

## Categorias encontradas

### 1. Públicas

Rotas sem autenticação obrigatória por desenho atual:

- `GET /health`
- `GET /test-db`
- `POST /auth/login`
- `POST /auth/refresh`
- `GET /relatorios` placeholder

Risco:
- `health` é esperado como público
- `test-db` e `relatorios` merecem revisão futura de exposição em ambiente não local

### 2. Autenticadas sem permissão fina

Rotas que dependem de autenticação manual (`req.operator`, `req.authError`) mas não usam `requirePermission`:

- `POST /auth/logout`
- `POST /auth/logout-all`
- `GET /auth/me`
- `GET /usuarios-internos/me`
- `GET /units/me`

### 3. Autenticadas com escopo tenant/unidade

Rotas que dependem principalmente de `requireScope(req)`.

Padrão atual:
- exigem operador resolvido + unidade válida
- filtram por `tenant_id` / `unit_id`
- não distinguem papel por ação na maior parte do CRUD

Domínios prioritários nessa categoria:

- Alunos: consultas em [backend/routes/alunos.js](../../backend/routes/alunos.js). Escritas seguem a tabela do L02.
- Mensalidades: consultas em [backend/routes/mensalidades.js](../../backend/routes/mensalidades.js). Escritas seguem a tabela do L02.
- Pagamentos: [backend/routes/pagamentos.js](../../backend/routes/pagamentos.js), exceto registrar (`pagamentos:registrar`) e estornar (`reversao:executar`)
- Vendas: consultas em [backend/routes/vendasProdutos.js](../../backend/routes/vendasProdutos.js). Registro segue o L04 e reversão tem guarda própria.
- Acessos: [backend/routes/acessos.js](../../backend/routes/acessos.js), exceto liberação manual
- Plano associado/vínculos: consultas em [backend/routes/planoAssociado.js](../../backend/routes/planoAssociado.js). Criar e excluir exigem `alunos:alterar_plano_com_dependentes`.

Outros domínios no mesmo padrão:

- Consultas de produtos

O módulo Financeiro saiu desta categoria (ver seção 4, "Módulo Financeiro").

### 4. Protegidas por `requirePermission`

Rotas com guarda explícita de permissão:

- Usuários internos:
  - `GET /usuarios-internos`
  - `POST /usuarios-internos`
  - `PATCH /usuarios-internos/:id/papel`
  - `PATCH /usuarios-internos/:id/status`
  - `GET /usuarios-internos/opcoes` (`usuarios:visualizar`; GS-03)
  - `PATCH /usuarios-internos/:id/unidades` (`usuarios:alterar_unidades`; GS-03)
  - Além da permissão, todas aplicam escopo de Rede/unidades e hierarquia no `UserService` (ver `matriz-permissoes.md`, seção 7.1).
- Tenants:
  - `GET /tenants`
  - `GET /tenants/:id`
  - `PATCH /tenants/:id`
- Units administrativas:
  - `GET /units/tenant/:tenantId`
  - `PATCH /units/:id`
- Onboarding:
  - `POST /onboarding/tenants`
- Tenant dashboard:
  - `GET /tenant-dashboard/resumo`
- Reversões:
  - `POST /reversoes/mensalidades/:id`
  - `POST /reversoes/vendas/:id`
  - `POST /reversoes/contas-financeiras/:id`
- Reversões embutidas em domínio:
  - `POST /mensalidades/:id/reverter`
  - `POST /vendasProdutos/:id/reverter`
  - `POST /contasFinanceiras/:id/reverter`
- Fechamento mensal:
  - `POST /fechamento-mensal/:ano/:mes/fechar` (`fechamento:fechar`)
  - `POST /fechamento-mensal/:ano/:mes/reabrir` (`fechamento:reabrir`)

#### Módulo Financeiro (`financeiro:acessar`)

Montado em [backend/server.js](../../backend/server.js) com `requirePermission(PERMISSIONS.FINANCEIRO_ACESSAR)` antes do router, o que cobre todas as rotas e aliases do módulo. Sem sessão: `401`. Papel sem a permissão: `403`. A regra é a mesma do frontend (`NAV_FINANCEIRO`): `platform_admin`, `owner`, `admin` e `financeiro`. `gestor`, `recepcao` e `operador_acesso` não acessam.

| Montagem | Rotas | Permissão adicional por ação |
|---|---|---|
| `/dashboard/financeiro` | `GET /`, `GET /kpis` | `POST /sincronizar`: `financeiro:sincronizar` |
| `/contas-financeiras`, `/contasFinanceiras` | `GET`, `POST`, `PUT /:id`, `PATCH /:id/status`, `DELETE /:id` | `POST /:id/reverter` e `DELETE` de conta paga: `reversao:executar` |
| `/plano-contas`, `/planoContas` | `GET`, `POST`, `PUT /:id`, `DELETE /:id` | Escritas: `plano_contas:gerenciar_rede`, exclusiva do dono |
| `/financeiro/ativos` | `GET`, `POST`, `PUT /:id`, `DELETE /:id` | — |
| `/financeiro/orcamento` | `GET`, `POST`, `PUT /:id`, `DELETE /:id` | — |
| `/fechamento-mensal` | `GET /:ano/:mes/analisar` | `fechar`: `fechamento:fechar`; `reabrir`: `fechamento:reabrir` |
| `/reversoes/contas-financeiras/:id` | — | `financeiro:acessar` + `reversao:executar` |

Escopo dos dados:

- **Plano de contas: compartilhado por Rede.** As categorias são filtradas só por `tenant_id`; todas as unidades da mesma Rede veem e usam as mesmas categorias.
- **Contas financeiras, ativos, orçamento e fechamento mensal: Rede e Unidade.** Filtram por `tenant_id` e `unit_id` da sessão; cada unidade vê e altera apenas os próprios registros, e o fechamento de uma unidade não afeta as demais. O dashboard e os indicadores seguem o mesmo escopo.
- Registro de outra Rede pelo ID (ou, nos domínios por unidade, de outra unidade): `404`, sem efeito. Ativos e orçamento passaram a responder `404` quando nada foi alterado.
- Unidade de outra Rede no `X-Unit-Id`: `403 UNIT_FORBIDDEN`.

Categoria: `plano_contas_id` de conta financeira precisa ser da Rede da operação, conferido na mesma transação da gravação (`422 PLANO_CONTAS_INVALIDO`, sem gravar). A listagem só mostra o nome da categoria quando ela é da Rede do lançamento. Lançamentos automáticos e contrapartidas de estorno só herdam categoria da mesma Rede; sem categoria válida, ficam sem categoria, com valor e origem preservados.

Validação: `tests/scripts/smoke-financeiro-isolamento.js`.

Papéis com permissão ([userRoles.js](../../backend/constants/userRoles.js)). `financeiro:acessar` e `reversao:executar` estão disponíveis a `platform_admin`, `owner`, `admin` e `financeiro`, com a execução direta de estorno bloqueada. `fechamento:fechar` pertence a `owner` e `admin`. `fechamento:reabrir` pertence apenas a `owner` e exige motivo e auditoria.

Em contas manuais, `POST` e `PATCH /:id/status` usam a permissão geral `financeiro:acessar`. A [matriz](matriz-permissoes.md#61-contas-financeiras--divergência-entre-matriz-e-api) registra os 15 cenários observados e as duas decisões em aberto para o perfil financeiro.

### 5. Com checagem manual de papel/permissão

Pontos onde a regra não está só no `requirePermission`:

- Auditoria/logs:
  - [backend/routes/auditLogs.js](../../backend/routes/auditLogs.js)
  - usa `assertActiveOperator`, `roleHasPermission` e filtros de escopo manualmente
- Acesso/liberação manual:
  - [backend/routes/acessos.js](../../backend/routes/acessos.js)
  - usa `assertPermission(req, PERMISSIONS.ACESSO_LIBERACAO_MANUAL)` dentro da rota
- Alunos:
  - [backend/routes/alunos.js](../../backend/routes/alunos.js)
  - `PUT /alunos/:id` só exige permissão explícita se houver mudança de plano com dependentes
- Usuários internos:
  - [backend/services/UserService.js](../../backend/services/UserService.js)
  - `platform_admin` tem regra manual adicional para criação/promoção
- Auth:
  - [backend/routes/auth.js](../../backend/routes/auth.js)
  - usa checks manuais de `req.authError`, `req.operator` e `blocked`

### 6. Legado / fallback por header

O fallback legado continua existindo em:

- [backend/middlewares/operatorContext.js](../../backend/middlewares/operatorContext.js)

Headers aceitos:
- `x-operator-id`
- `x-user-id`

Impacto atual:
- qualquer rota que dependa de `req.operator` ou `requireScope` ainda pode ser influenciada por esse caminho legado
- não substitui `requirePermission`, mas afeta autenticação/contexto

## Domínios prioritários

### Auth

- `login` e `refresh` são públicos por desenho
- `logout`, `logout-all` e `me` usam autenticação manual
- não usam `requirePermission`

### Usuários internos

- CRUD sensível já está protegido por `requirePermission`
- `me` usa apenas autenticação manual
- ainda há regra manual adicional para `platform_admin`

### Alunos

- domínio protegido por escopo
- cadastro e edição exigem `alunos:editar`; campos sensíveis e mudança de plano com dependentes têm guardas adicionais

### Mensalidades e pagamentos

- listagens dependem de escopo; as escritas de mensalidades têm permissões de emissão, gestão ou desconto
- reversão direta de pagamento exige `reversao:executar` e continua bloqueada; o estorno de pagamento do aluno segue o fluxo próprio (seção "L04 · Estorno de pagamento do aluno")
- registrar pagamento exige `pagamentos:registrar`

### Financeiro

- todo o módulo exige `financeiro:acessar` (ver seção 4, "Módulo Financeiro")
- estorno, sincronização, fechar e reabrir exigem também a permissão própria da ação
- `backend/routes/financeiro.js` e as rotas `/financeiro/*` legadas antigas foram removidos; `/financeiro/ativos` e `/financeiro/orcamento` são as rotas atuais

### Vendas

- consultas usam escopo; registro nos dois aliases usa `vendas:registrar`
- estorno segue solicitação (`vendas:estorno_solicitar`), aprovação direta (`vendas:estorno_aprovar`) ou registro de autorização externa (`vendas:estorno_registrar_autorizacao`) e execução (`vendas:estorno_executar`); a unidade pode exigir três contas distintas; a reversão direta continua bloqueada
- estorno de pagamento do aluno segue o mesmo modelo com `pagamentos:estorno_solicitar`, `pagamentos:estorno_aprovar`, `pagamentos:estorno_registrar_autorizacao` e `pagamentos:estorno_executar`

### Fechamento mensal

- `analisar` exige `financeiro:acessar`
- `fechar` exige `financeiro:acessar` + `fechamento:fechar`
- `reabrir` exige `financeiro:acessar` + `fechamento:reabrir`

### Acesso / liberação manual

- consultas e tentativa normal dependem de escopo
- liberação manual exige checagem explícita dentro da rota
- `PUT` e `DELETE` foram endurecidos para sempre negar

### Auditoria / logs

- não usa `requirePermission` diretamente
- faz checagem manual combinando permissão e escopo
- já existe separação entre visão total e visão por escopo

### Tenants / unidades

- área administrativa mais madura
- rotas críticas usam `requirePermission`
- `GET /units/me` usa apenas autenticação manual

## Riscos prioritários

### 1. `planos.js` · cobertura do catálogo

- [backend/routes/planos.js](../../backend/routes/planos.js)

As rotas de leitura resolvem o escopo. As mutações do catálogo exigem permissão de Rede. A comercialização de plano exclusivo ainda depende do modelo de distribuição.

### 2. `POST /dashboard/financeiro/sincronizar` é rota sensível e deve permanecer auditada

- [backend/routes/dashboardFinanceiro.js](../../backend/routes/dashboardFinanceiro.js)

Hoje:
- exige `requirePermission(PERMISSIONS.FINANCEIRO_SINCRONIZAR)`
- exige escopo via `requireScope(req)` dentro da rota
- executa sincronização financeira manual, não agendada

Risco residual:
- continua sendo operação sensível e merece revisão periódica de RBAC, auditoria e escopo

### 3. Leituras operacionais dependem de escopo

Consultas de alunos, mensalidades, vendas e produtos não distinguem papéis por ação na API. As escritas desses domínios têm guardas próprias descritas acima.

### 4. Mistura de estilos de autorização

Hoje coexistem:
- `requirePermission`
- `requireScope`
- checks manuais de `req.operator`
- checks manuais de `roleHasPermission`
- checks in-route com `assertPermission`

Risco:
- difícil auditar cobertura real
- fácil introduzir drift entre domínios

### 5. Fallback legado de operador em teste ou opt-in

Risco:
- em `NODE_ENV=test` ou com `ALLOW_LEGACY_OPERATOR_HEADERS=true`, o caminho legado também pode resolver o operador

## Estratégia incremental recomendada

1. Tratar primeiro as rotas claramente fora do padrão:
   - `planos.js`
   - `POST /dashboard/financeiro/sincronizar`
2. Em seguida, separar por domínio quais operações deveriam continuar apenas com escopo e quais precisam de permissão explícita.
3. Migrar primeiro domínios mais sensíveis:
   - financeiro (feito: `financeiro:acessar` no módulo inteiro)
   - fechamento mensal (feito)
   - pagamentos (registrar e estornar já têm permissão própria)
   - produtos e estoque (escritas cobertas no L04)
   - alunos com impacto financeiro
4. Só depois reduzir checks manuais espalhados, aproximando tudo de helpers centrais sem mudar o comportamento em lote.
