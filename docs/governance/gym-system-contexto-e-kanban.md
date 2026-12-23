# Gym System · Contexto e Kanban da reformulação

## Como usar este arquivo

Coloque este arquivo em `docs/governance/gym-system-contexto-e-kanban.md` no repositório `C:\Projetos\gym-system`. Versione as decisões e os aceites junto do projeto. Para revisar com o ChatGPT, compartilhe a versão atual deste arquivo e o resumo do último lote. Os detalhes técnicos e as evidências continuam nos documentos, no histórico e nos testes do repositório.

**Para preparar o próximo prompt no Claude Code**

```text
Leia docs/governance/gym-system-contexto-e-kanban.md. Confira o estado atual do repositório em modo leitura. Identifique o próximo lote com dependências e regras resolvidas. Entregue só o prompt desse lote, com escopo, critérios de aceite e testes. Se houver um bloqueio, diga qual decisão ou evidência falta.
```

**Para executar um lote no Claude Code**

```text
Leia docs/governance/gym-system-contexto-e-kanban.md. Execute somente o L01 conforme o prompt desse lote. Registre o andamento e os resultados no quadro. Entregue o diff e a evidência para minha revisão. Eu faço a integração pelo CMD.
```

Troque `L01` pelo ID autorizado na execução seguinte.

## Contexto estável

- **Objetivo.** Evoluir o Gym System para um SaaS de academias. O primeiro piloto é de uma academia com uma unidade. Matriz e Filial entram no piloto multiunidade. O escopo também inclui assinatura SaaS, integrações, recorrência do aluno, catraca e relatórios.
- **Referência histórica.** O diagnóstico foi feito na `main` do commit `89903bd`. Nesse ponto, o backend usa Node.js e Express, o frontend usa React e Vite, e a base de desenvolvimento é SQLite. Confira branch, commit, estado do trabalho e documentação antes de assumir que uma regra ou pendência continua igual.
- **Rede e unidade.** Rede é o tenant. Matriz e Filial são unidades da mesma rede. Teste isolamento com duas redes fictícias, mesmo no piloto de uma única unidade por academia.
- **GS-02.** O alvo multiunidade tem um cadastro e uma matrícula por aluno na rede. A unidade do contrato recebe a mensalidade e registra o valor em seu caixa e fechamento. O plano define onde a pessoa pode treinar. A visita fica registrada na unidade visitada. A migração preserva o histórico dos cadastros, contratos, pagamentos e entradas.
- **Regressões financeiras.** Preserve os pagamentos parciais, a proteção contra cobrança duplicada em reenvios, o estorno por pagamento e o bloqueio A-06 da edição de conta em mês de origem ou de destino fechado.
- **Dois fluxos de cobrança.** A plataforma cobra a assinatura do SaaS da academia. A academia recebe a mensalidade do aluno. Cada fluxo tem seu próprio ciclo e seus registros financeiros, mesmo quando usa o mesmo provedor.
- **Encaixe das integrações.** O Gym System tem um catálogo interno. Configurar, ativar, trocar e desligar seguem um fluxo comum. Pagamento, catraca e demais categorias têm contratos próprios. Cada fornecedor entra por um adaptador. Use configuração e credenciais no escopo da rede ou da plataforma, conforme quem opera a conexão.
- **Troca de gateway.** Cada cobrança registra o fornecedor e a conexão que a emitiram. Use a conexão ativa para novas cobranças e a de origem para conciliar ou estornar cobranças anteriores. Valide a desativação com pendências em sandbox.
- **Relatórios.** No L22, comece pelo fechamento de caixa. Imprimir ou salvar como PDF usa o layout A4 da tela de impressão. CSV ou Excel serve à análise. O relatório mantém o escopo, os filtros e os totais exibidos, inclusive em várias páginas.

### Decisões a confirmar antes dos lotes afetados

| Lote | Ponto para decisão do dono do produto |
| --- | --- |
| L02 | DN-3 aprovada em 10/11/2026. Veja [requisitos e estados da entrega](requisitos-base.md#dn-3--permissões-operacionais-do-l02). |
| L03 | Retorno por unidade, quitação em atraso e antecipação de um ciclo aprovados. Veja [GS-07](requisitos-base.md#gs-07--planos-e-mensalidades-mensal-manual). |
| L04 | Sete decisões operacionais aprovadas em 16/11/2026. Veja [escopo restante e critérios de aceite](#l04--decisões-aprovadas-em-16112026). Preço manual fora da regra de catálogo do piloto, registro formal de perdas, estorno financeiro parcial de venda e permissões de criação e baixa de contas pelo Financeiro seguem no backlog. |
| L07–L09 | Tratamento de cadastros duplicados, seleção das unidades do plano, momento em que mudanças afetam um ciclo pago, dependentes e transferência de unidade do contrato. |
| L11–L12 | Oferta SaaS, ativação, atraso, suspensão e primeiro gateway. |
| L16, L18–L21 | Segundo fornecedor, política de recorrência do aluno e modelo de catraca. A conduta durante indisponibilidade foi decidida em 20/11/2026 (ADR-003). |
| L05 em diante | Arquitetura, migração, plugins, interface, acesso local e backup decididos em 20/11/2026. Veja [diretrizes de arquitetura](gym-system-diretrizes-arquitetura-em-avaliacao.md#decisões-de-arquitetura-aprovadas-em-20112026). |

Registre cada decisão com data, cenário, regra aprovada e lotes afetados. Quando uma escolha já constar dos requisitos aprovados, referencie o registro existente.

## Fluxo de trabalho

**Fila** aguarda dependências ou refinamento. **Pronto** tem escopo, decisões e aceite definidos. **Em execução** começa após sua autorização. **Em revisão** já tem diff e evidências. **Concluído** exige sua aprovação e o registro do commit ou da integração acordada. **Bloqueado** registra o motivo e a condição para retomar. Trabalhe em um lote por vez entre execução e revisão.

**RACI no projeto solo.** Você executa e aprova como responsável A/R. Claude Code apoia o levantamento, a implementação autorizada e os testes. ChatGPT pode preparar prompts, organizar o quadro e revisar evidências. Você decide as regras, homologa a entrega e faz commit e push pelo CMD.

**Antes.** Leia este arquivo e as fontes do lote. Registre `git status -sb`, a branch e o commit. Confira o estado real do código e os testes. Combine a branch do lote, use base descartável ou sandbox e trate decisões abertas antes de implementar a parte afetada.

**Durante.** No modo execução, mova apenas o lote autorizado para Em execução. Preserve alterações locais do usuário e dados operacionais. Para correções, reproduza primeiro quando possível e rode o mesmo cenário depois. Para regras novas, valide o caminho permitido, o bloqueado e as regressões pertinentes. Mantenha credenciais fora dos prompts, diffs e evidências.

**Depois.** Entregue arquivos alterados, resumo do diff, comandos e resultados dos testes, pendências e evidências do aceite. Registre a branch e atualize para Em revisão. Se uma dependência impedir a entrega, marque Bloqueado e descreva a condição para retomar. O dono confirma o aceite, integra e registra a conclusão.

## Blocos (22/12/2026)

O trabalho segue em 8 blocos, na ordem aprovada pelo dono, com um checklist do que falta decidir: [blocos-e-checklist.md](blocos-e-checklist.md). O bloco 1 foi integrado (`49da9f8`, PR #24; ajustes em `3442c26`, PR #25), com os checks verdes no Windows e no PostgreSQL. Falta medir no Supabase, o que passa para o bloco 2. O bloco 2 virou uma demonstração no ar com dados fictícios, porque ainda não há cliente.

**Bloco 2, em revisão (23/12/2026).** Código pronto e testado; falta o dono integrar, escolher a hospedagem e publicar.

| Parte | Estado |
| --- | --- |
| Sobras do bloco 1: paginação, peso das telas no build, carga e aparelho mínimo | Pronto. Com 50 pessoas no PostgreSQL local, 95% das leituras em 94 ms e das gravações em 21 ms |
| Pacotes sem vulnerabilidade conhecida, login com limite, minha conta, sessões e senha temporária (GS-04 e GS-05) | Pronto |
| Conta master com motivo, liberação manual, criação de unidade | Pronto |
| Conferência diária do caixa e verificação dos logs | Pronto |
| Central de integrações com catraca simulada, HTTP com chave e cadastro TCP/IP | Pronto. Adianta parte do L10 e do L20 |
| Publicação: um endereço só, contêiner, vigia e guia | Pronto. Imagem, Fly.io e Supabase ainda não testados |
| Auditoria de segurança | Uma passada feita: 11 achados corrigidos. Ver [auditoria](auditoria-seguranca-2026-12-23.md) |

## Kanban inicial

O dono aprovou o L01, integrado em `ba5e23c`. O L02 foi concluído e integrado à `main` em `fb5656b`. O L03 e o sublote de integridade do L04 também estão integrados. O estorno de venda foi integrado à `main` em `d28c250` (PR #3). O L04 segue aberto para as regras operacionais aprovadas em 16/11/2026, com implementação e homologação pendentes. As dependências abaixo organizam o trabalho. Ajuste a ordem quando houver evidência ou decisão que justifique a mudança.

| ID | Lote | Depende de | Estado | Aceite resumido |
| --- | --- | --- | --- | --- |
| L01 | Isolamento e acesso ao Financeiro | Base do diagnóstico | Concluído (`ba5e23c`) | Duas redes isoladas na API. Papel e categoria de conta validados no servidor. |
| L02 | Permissões operacionais por função | L01, DN-3 | Concluído (`fb5656b`) | A matriz aprovada de ações por perfil bate com a API e com as telas. |
| L03 | Contrato, renovação manual e entrada | L02, decisões da GS-07 | Integrado (`6cd16bd`) | Aluno contrata, paga, renova e tem acesso decidido conforme a cobertura. |
| L04 | Contas, venda, estoque e fechamento | L02–L03, regras financeiras | Aberto. Integridade (`e6220b1`), estorno de venda (`d28c250`) e pagamento dividido com devolução por meio (`ebf08ba`) estorno de pagamento do aluno (`835445a`, PR #7) e pendências por estorno com contato com o aluno (`4f8af69`, PR #8) e estorno de baixa de conta (`a9d4c0b`, PR #9; ajuste do E2E `7d27314`, PR #10) integrados. Conciliação e fechamento: sublotes D a G concluídos (PR #11 a #14) | Completar quitação e devolução por meio, estornos de pagamento e baixa, reavaliação do acesso, conciliação e fechamento. |
| L05 | Homologação do piloto de uma unidade | L01–L04 | Em execução: jornada e varredura integradas (`a995a01`, PR #15); correções FIN-01 e FIN-03 (`62bf067`, PR #16) e FIN-11 e FIN-12 (`4cbf9e6`, PR #18) integradas; FIN-10 e Configurações integradas (`8b97374`, PR #19); primeiro lote das políticas da unidade integrado (`22a294b`, PR #20) | Fluxo de cadastro ao fechamento demonstrado com dados fictícios e perfis da operação. |
| L06 | Modelo da matrícula única e unidade do contrato | L05, GS-02 | Fila | Identidade única dentro de cada rede e vínculo explícito do contrato à unidade. |
| L07 | Migração dos cadastros existentes | L06 | Fila | Conflitos revisáveis e totais, vínculos e histórico reconciliados em ensaio. |
| L07.1 | Histórico fictício de 12 meses para desenvolvimento | L04 e L06 | Integrado (`62bf067`, PR #16); achados FIN-11 e FIN-12 integrados (`4cbf9e6`, PR #18) | Carga reproduzível com cadastros e operações datados durante os 12 meses. Vendas, pagamentos, estoque e caixa conciliáveis por unidade. |
| L08 | Unidades do plano e direitos por ciclo | L06, regra de vigência | Fila | Cobertura do titular e dependentes segue as unidades e o ciclo aprovados. |
| L09 | Visita à filial e aceite multiunidade | L07–L08 | Fila | Uma mensalidade no caixa da unidade do contrato e visita na unidade autorizada. |
| L10 | Base dos conectores | L05, contratos das categorias | Fila | Plugins registrados por categoria, com configuração e credenciais no escopo correto: serviços da internet na API central e equipamentos na API local de acesso (ADR-002). Ordem: Acesso, Pagamentos, Mensagens e Fiscal. |
| L11 | Ativação e ciclo da assinatura SaaS | L09, oferta e política de ativação | Fila | Ativação, atraso e encerramento seguem os estados comerciais aprovados. |
| L12 | Primeiro gateway e webhooks da assinatura SaaS | L10–L11 | Fila | Aviso autenticado e repetido gera uma baixa no fluxo e na rede corretos, em sandbox. |
| L13 | Ensaio da migração do banco | L05, modelo alvo (ADR-004) | Integrado no bloco 1 (PR #24), por decisão do dono de 22/12/2026. Ensaio feito em PostgreSQL 16 local; falta o Supabase. | IDs, totais e isolamento reconciliados em PostgreSQL gerenciado (Supabase), trocando só a camada de banco, com smokes e Playwright aprovados e procedimento de reversão. |
| L13.1 | TypeScript e NestJS por módulo | L13 (ADR-004) | Fila | Módulos migrados um a um com as rotas Express legadas rodando no NestJS durante a transição; smokes e Playwright inalterados aprovados a cada módulo. |
| L14 | Exportação de dados, backup e restauração | L13 | Parte integrada no bloco 1 (PR #24): cópia diária com restauração conferida, retenção 7/4/12 e segunda cópia cifrada. Falta a exportação e o backup da academia. | Rotinas agendadas de backup na central e na academia, retenção 7/4/12, cópia criptografada fora do provedor, teste periódico de restauração e alerta de falha (ADR-006). Exportação autorizada e restauração ensaiada em ambiente isolado. |
| L15 | Preparação da publicação e monitoramento | L12–L14 | Fila | Ambiente de homologação, publicação e reversão documentadas, com sinais de operação monitoráveis. |
| L16 | Segundo conector de referência | L10, L12, fornecedor escolhido | Fila | Outra categoria, como mensagens ou ERP, usa o fluxo comum de conectores. |
| L17 | Gestão de conectores por academia | L12, L16 | Fila | Duas redes ativam, trocam e desligam conexões. Cobranças novas e anteriores seguem a conexão adequada. |
| L18 | Cobrança recorrente do aluno | L03, L12, L17 | Fila | Pagamento confirmado atualiza uma vez a mensalidade e a cobertura do aluno no escopo do contrato. |
| L19 | Conciliação, falhas e cancelamento da recorrência | L18 | Fila | Falha, reenvio, estorno e cancelamento têm efeitos financeiros e de cobertura verificáveis. |
| L20 | API local de acesso e catraca piloto | L09, L17, equipamento definido (ADR-001, ADR-002) | Parte pronta em 23/12/2026, em revisão: programa local no aplicativo da recepção, chave cancelável e porta HTTP. Falta o conector da catraca física. | API local na academia decide com a regra compartilhada, aplica o plugin da catraca e registra entradas em disco local, com credencial de dispositivo revogável. |
| L21 | Indisponibilidade e conciliação das entradas | L20 (ADR-003) | Pronto em 23/12/2026, em revisão (`smoke-programa-local`); falta homologar num Windows. | Decisão pela cópia local por até 24 horas sem sincronizar, depois só liberação manual. Envio das entradas em lote à central, com reenvios gerando um único evento. |
| L22 | Relatórios, impressão e aceite final | L15, L17, L19, L21 | Parte integrada no bloco 1 (PR #24): oito relatórios com CSV e impressão | Tela, papel, PDF e planilha apresentam escopo e totais consistentes. Fluxos acordados homologados. |

## L01 · Prompt pronto para execução

> No Gym System, use duas academias fictícias, cada uma com uma unidade, em base descartável. Confira a branch e o commit. O diagnóstico de referência é o `89903bd`. Reproduza a leitura ou alteração indevida de dados financeiros por uma conta da recepção e o vínculo de uma conta a uma categoria de outra rede.
>
> Aplique no backend a regra de acesso ao módulo financeiro já adotada pela interface para `platform_admin`, `owner`, `admin` e `financeiro`. Verifique dashboard e indicadores, contas, plano de contas, ativos, orçamento, análise do fechamento e aliases. Preserve a autorização específica de estorno, fechamento e reabertura. Valide `plano_contas_id` no escopo da rede e na transação da gravação. Na leitura, mostre o nome da categoria somente quando pertencer à rede do lançamento, inclusive em registros legados. Nos lançamentos automáticos e estornos, quando faltar categoria válida da própria rede, preserve valor e origem e registre o lançamento sem categoria.
>
> Em ambos os sentidos, valide listagens restritas à rede. A seleção de unidade de outra rede recebe 403 e o acesso direto a um registro externo no próprio escopo recebe 404. Verifique 401 sem sessão e 403 para perfis sem acesso ao módulo. A recepção pode atender alunos e registrar entradas no seu escopo. Categorias da própria rede funcionam. A recepção recebe 403 no estorno. O perfil `financeiro` pode estornar no próprio escopo e recebe 403 ao reabrir. Um perfil autorizado consegue reabrir um período da própria unidade. As recusas por perfil, categoria externa ou escopo preservam dados, saldos e o fechamento.
>
> Rode o mesmo teste antes e depois e os smokes de identidade, S1-P0, pagamentos P1 e A-06. Atualize a cobertura de autorização das rotas afetadas. Entregue diff, comandos e evidências para revisão. Registre GS-02 e decisões de mudança de papéis da DN-3 como lotes separados.

## L02 a L04 · Rascunhos para revisar quando chegarem à vez

### L02 · Permissões operacionais por função

> Aplique a [DN-3 aprovada](requisitos-base.md#dn-3--permissões-operacionais-do-l02) nas rotas e telas existentes. Teste ações permitidas e recusadas em duas Redes fictícias e preserve o escopo da unidade. Registre o estado de cada fluxo e os sublotes necessários.

### L03 · Contrato, renovação manual e entrada

> Confirme o aceite do L02 e consulte as decisões da GS-07. Mapeie, em uma única unidade, contratação, geração de mensalidade manual, pagamento, início e fim da cobertura, renovação e decisão de entrada. Corrija as lacunas confirmadas para o piloto segundo as regras aprovadas. Teste cobrança em aberto, pagamento parcial, quitação, ciclo vencido, renovação e efeito de estorno no acesso conforme a política registrada. Valide pelo fluxo normal da aplicação. Registre qualquer regra sem decisão como bloqueio do trecho afetado.

### L04 · Contas, vendas, estoque e fechamento

A primeira entrega valida a data de lançamento e preserva a data atual se omitida no PUT. Venda e gestão de produtos seguem a matriz de papéis. O registro de venda aceita `Idempotency-Key` por rede e unidade. A mesma chave com os mesmos dados devolve a venda original, e dados diferentes com a mesma chave recebem `409 IDEMPOTENCIA_CONFLITO`. O lançamento usa categoria de receita da própria rede ou fica sem categoria.

**Preço no piloto:** a venda usa o preço de catálogo. Permissões e regras para substituir esse preço seguem no backlog.

> Confirme o aceite do L03. Reproduza e trate as validações A-13 confirmadas, incluindo a edição de conta com `data_lancamento` ausente ou inválida. Use o contrato de erros da API. Verifique a venda com baixa de estoque e lançamento de receita, as reversões previstas e a proteção de período fechado. Corrija os defeitos reproduzidos dentro das regras financeiras aprovadas. Teste que tentativas recusadas preservam estoque, lançamentos e fechamento. Rode os smokes de pagamentos e A-06 e registre o que precisa de decisão em lote próprio.

## Modelo para preparar um novo prompt

```text
Lote e objetivo
Base atual, dependências e decisão de produto aplicável
Mudança autorizada e limites do lote
Fluxo normal de uso e critérios de aceite
Testes e regressões, com comandos para repetir
Evidências esperadas, branch e devolução para revisão do dono
```

## Registro de execução e aceite

Para cada entrega, registre ID do lote, data, branch, commit-base, arquivos alterados, testes executados, resultados, pendências e decisão do dono. Após integrar, registre o commit resultante e atualize o estado no quadro. Na primeira rodada, use o L01 como entrada e preencha o registro com os resultados reais da execução.

### L01 · Isolamento e acesso ao Financeiro

- **Estado:** Concluído, com aprovação do dono em 10/11/2026.
- **Branch e base:** `s1-financeiro-isolamento`, criada a partir da `main` no commit `89903bd`. Alterações sem commit.
- **Arquivos alterados:** `backend/constants/userRoles.js`, `backend/server.js`, `backend/routes/contasFinanceiras.js`, `backend/routes/ativos.js`, `backend/routes/orcamento.js`, `backend/routes/reversoes.js`, `backend/services/FinanceiroService.js`, `backend/services/ReversaoControladaService.js`, `docs/governance/rbac-route-coverage.md`, `tests/scripts/README.md`, `tests/scripts/smoke-financeiro-isolamento.js` (novo) e este arquivo.
- **Regra aplicada:** permissão `financeiro:acessar` (`platform_admin`, `owner`, `admin`, `financeiro`) em dashboard e indicadores, contas, plano de contas, ativos, orçamento e fechamento, com os aliases. Estorno, fechar, reabrir e sincronizar mantêm a permissão própria. `plano_contas_id` validado na Rede, na transação da gravação (`422 PLANO_CONTAS_INVALIDO`). Nome da categoria só aparece quando ela é da Rede do lançamento. Lançamentos automáticos e contrapartidas de estorno sem categoria válida da Rede ficam sem categoria, com valor e origem preservados. Ativos e orçamento de outra Rede pelo ID respondem `404`.
- **Teste do lote** (`smoke-financeiro-isolamento.js`, duas academias fictícias com uma unidade cada, base descartável, 10/11/2026):

| Requisito | Antes (`89903bd`) | Depois |
| --- | --- | --- |
| R1 Isolamento entre Redes | 48/56 | 56/56 |
| R2 Acesso ao Financeiro (401, 403, recepção operando) | 5/20 | 20/20 |
| R3 Categoria de outra Rede | 3/12 | 12/12 |
| R4 Estorno, fechamento e reabertura | 10/10 | 10/10 |

- **Regressão (depois):** `smoke-identidade` 71/71, `smoke-s1-p0` 33/33, 31/31 e 12/12, `smoke-p1-pagamentos` 42/42, `smoke-a06-conta-fechamento` 18/18, checagem HTTP da GS-01 sem falhas, nenhum erro 500.
- **Comandos:** em `tests/scripts/README.md`, seção `smoke-financeiro-isolamento.js`.
- **Pendências fora do lote:** mudanças de papéis da DN-3 (L02), GS-02 (L06 a L09), categorias de receita lançadas em contas de despesa na Rede do seed (A-10, a tratar no L04) e a `matriz-permissoes.md`, que ainda não descreve o papel `financeiro` (L02).
- **Decisão do dono:** L01 aprovado.
- **Commit resultante:** `ba5e23c`, presente em `main` e na referência local de `origin/main`.

### L02 · Permissões operacionais por função

- **Estado:** Concluído e integrado à `main` em `fb5656b`. Base do lote `ba5e23c`.
- **Regra de produto:** [DN-3 aprovada, cobertura e dependências](requisitos-base.md#dn-3--permissões-operacionais-do-l02). [Matriz por ação](matriz-permissoes.md#8-dn-3-aprovada--ações-e-escopo) e [cobertura de rotas](rbac-route-coverage.md#l02--cobertura-da-dn-3).
- **Sublotes:** aprovação de estorno e novas telas de caixa no L04. Solicitações de desconto e campanhas após os fluxos de cobrança do L03, antes de liberar campanhas. Catálogo local em L08 e entrada multiunidade em L08–L09. Concessões explícitas de alcance de Rede e controles master antes da publicação no L15. Cada dependência tem critérios de aceite na DN-3.
- **Evidência final em base descartável com Node 22.19.0:** L02 HTTP e SQLite 111/111, L02 ciclos com relógio controlado 24/24, identidade 71/71, S1-P0 37/37 + 30/30 + 12/12, P1 41/41, isolamento de transação 11/11, A-06 18/18, isolamento financeiro 102/102, F0 20/20 e cobertura 6/6. Build de produção do frontend aprovado. A verificação em Edge das telas e do bloqueio por URL direta pertence à rodada anterior.
- **Correções integradas:** a reemissão no mesmo dia da primeira cobrança sem pagamento preserva o proporcional e o vencimento após cancelamento ou exclusão lógica. No caso de exclusão lógica, o smoke confirma R$ 3,57 com vencimento em 27/02/2025, um único lançamento a receber ativo e o registro excluído preservado no histórico. O limite do plano é avaliado por titular e seus dependentes quando o dono o reduz. O teste cobre edição do nome entre unidades e exclusão recusada para plano em uso na Filial.
- **Limite da evidência:** três emissões simultâneas para o mesmo aluno e ciclo chegaram a um único processo da API, no mesmo SQLite. A prova inclui uma cobrança, um lançamento a receber e nenhum pagamento criado pela emissão. O teste de datas chama o serviço real em sequência com relógio de negócio controlado. Concorrência entre instâncias está fora da rodada. [Comandos, adaptação dos smokes e casos pendentes](../../tests/scripts/README.md#smoke-l02js-dn-3--permissões-operacionais).
- **Liberação:** estornos permanecem bloqueados até a entrega do fluxo de solicitação, aprovação e execução. O aceite desse fluxo precisa demonstrar execução positiva e contrapartida financeira. A homologação do piloto continua no L05, após os aceites operacionais de L03 e L04.

### L03 · Contratação, renovação manual e entrada

- **Estado:** Revisado em 12/11/2026 e integrado à `main` em `6cd16bd`. Branch de trabalho `codex/l03-contratacao-renovacao-entrada`, base `fb5656b`.
- **Regra aplicada:** política de retorno por unidade configurada pelo dono, com proporcional como padrão. Emissão padrão, prévia e contratação/renovação do mensal manual compartilham o cálculo de ciclo. Cobrança existente mantém valor e datas. Recebimentos pela tela podem ser parciais e usam o dia operacional. Renovação antecipada limita-se ao próximo ciclo.
- **Evidências em base descartável, Node 22.19.0:** ciclos 39/39, HTTP L02/L03 118/118, cobertura 6/6, pagamentos P1 41/41, acesso F0 20/20, identidade 71/71, S1-P0 37/37 + 30/30 + 12/12, isolamento de transação 11/11, A-06 18/18, isolamento financeiro 102/102 e build de produção aprovado. No Edge, confira configuração e retorno nas duas políticas, reutilização após troca de política, emissão, pagamento parcial com resposta perdida, recusa acima do saldo, quitação, entrada e renovação antecipada.
- **Dependência:** aprovação de estornos permanece no L04. A execução direta continua bloqueada.

### L04 · Integridade de contas, vendas e estoque

- **Estado:** Sublote integrado à `main` pelo PR #2 em `e6220b1`, com a implementação em `faf8fe3` e base `2ce352b` (Node 24.22.3).
- **Entrega:** A-13 valida as datas de lançamento e preserva a data omitida no `PUT`, com trava na origem e no destino. A matriz rege as escritas de venda e estoque. A venda grava estoque e receita em uma transação e aceita reenvio por chave de idempotência. O A-10 restringe a categoria da receita de venda a uma categoria compatível da própria rede.
- **Evidências em base descartável, Node 24.22.3:** 13 smokes aprovados, incluindo 66/66 verificações de integridade do L04, e build de produção aprovado. No Chrome, a recepção reenviou a mesma chave após perda simulada da resposta e recebeu o ID original. O SQLite confirmou uma venda, uma baixa e uma receita de R$ 50.
- **Permissões de escrita:** dono, admin, gestor e recepção podem registrar vendas com `vendas:registrar`, aplicada tanto em `POST /vendas-produtos` quanto em `POST /vendasProdutos`. Criar, editar e excluir produtos e ajustar estoque exige `produtos:gerenciar`, concedida ao dono, admin e gestor. Todas essas operações exigem escopo da Rede e da Unidade autorizada.
- **Contas financeiras, comportamento atual:** a matriz lista dono e admin para criar contas e marcá-las como pagas. A API usa `financeiro:acessar` nas duas ações, permissão que também inclui o perfil `financeiro`. Em SQLite descartável, na Matriz autorizada, os três perfis criaram conta pendente (`POST`, 201) e marcaram outra conta como paga (`PATCH /:id/status`, 200), com auditoria por ator e unidade. A seleção de unidade sem vínculo devolveu `403 UNIT_FORBIDDEN` para ambas as ações. Com a Matriz selecionada, tentar baixar uma conta externa devolveu `404 CONTA_NAO_ENCONTRADA`. As recusas preservaram as contas e a auditoria de conclusão. Foram verificados 15 cenários com Node 24.22.3.
- **Decisão pendente sobre contas:** confirmar separadamente se o perfil `financeiro` pode criar contas e se pode marcá-las como pagas. O teste registra o comportamento atual da API para embasar a decisão de produto.
- **Pendências do L04:** solicitação, aprovação e execução dos estornos de pagamento do aluno e de baixa de conta, devolução por meio e telas de fechamento. A regra do piloto usa preço de catálogo.
- **Estorno por pagamento na versão atual:** o P1 registrou a implementação do estorno individual. Após passar pelas validações de permissão, escopo e período, a tentativa de execução direta recebe `409 REVERSAO_APROVACAO_NECESSARIA`. A recusa preserva os pagamentos, o saldo e as datas de cobertura da mensalidade.
- **Aceite para liberar o estorno (DN-3):** aplique as permissões aprovadas em 16/11/2026. Demonstre que o estorno afeta o pagamento selecionado, recalcula o saldo com os pagamentos restantes, aplica a regra de cobertura e registra a contrapartida e a auditoria.

### L04 · Estorno de venda

- **Estado:** Integrado à `main` pelo PR #3 (`d28c250`), com implementação em `257b887`. Regras adicionais de devolução por meio foram aprovadas em 16/11/2026 e entram no escopo restante do L04.
- **Base:** branch `l04-estorno-vendas`, criada a partir da `main` em `0a88b0d`.
- **Regra padrão:** [L04 — Estorno de venda](requisitos-base.md#l04--estorno-de-venda). Atendente, gestor, financeiro, admin ou dono solicitam com motivo. O gestor (ou dono/admin) aprova no sistema; quando autoriza por WhatsApp ou e-mail, um operador registra a autorização com autorizador, canal, data e referência, marcada como declarada. Atendente, financeiro, admin ou dono executam com aprovação válida. A mesma conta pode solicitar, registrar a autorização de outro gestor e executar; ninguém se informa como autorizador e quem solicitou nunca autoriza o próprio pedido.
- **Opção por unidade:** o dono pode exigir três contas distintas entre solicitante, autorizador e executor, conferidas pelo ID no servidor, inclusive com autorização externa; quem registrou a autorização fica gravado à parte.
- **Fechado na revisão:** venda sem receita original ativa no escopo não é executada (`409 VENDA_SEM_RECEITA_ORIGINAL`, conciliação) e preserva aprovação, venda, estoque e lançamentos. A autorização externa informa data e hora em minutos no fuso da unidade, com data de calendário válida e janela do minuto da venda ao minuto do registro; pode ser anterior à abertura do pedido. Em venda legada só com data, o limite inferior é a data civil da venda.
- **Regras mantidas:** um pedido ativo por venda (reenvio devolve o existente), solicitar e autorizar com período fechado, execução conferindo o mês da venda, o da contrapartida e o do lançamento original quando diferente, `423` que preserva a aprovação, valor integral, reposição de 0 até o vendido e uma transação para consumo da aprovação, contrapartida, estoque, estado da venda e auditoria.
- **Entrega:** tabela `venda_estorno` com origem da autorização e responsável pelo registro externo, índice de pedido ativo único (com encerramento de duplicados na migração), coluna `unit.estorno_venda_contas_distintas`, permissões `vendas:estorno_solicitar`, `vendas:estorno_aprovar`, `vendas:estorno_registrar_autorizacao` e `vendas:estorno_executar`, serviço `EstornoVendaService`, rotas nos dois aliases de vendas (incluindo autorização externa, autorizadores e política), modal na tela de Vendas com etapas e origem da autorização, aba "Estornos de venda" no Financeiro com a opção do dono.
- **Evidências em base descartável, Node 24.22.3:** `smoke-l04-estorno-venda` 175/175, `smoke-l04-estorno-venda-datas` 61/61, migração de pedidos duplicados conferida, build de produção do frontend aprovado. Regressão: identidade 71/71, L02 118/118, L04 integridade 66/66, S1-P0 37/37 + 32/32 + 12/12, P1 41/41, A-06 18/18, isolamento financeiro 102/102, ciclos L02/L03 39/39, F0 20/20, isolamento de transação 11/11, acesso, cobertura e diagnóstico de consistência aprovados. Teste de tela `ui-l04-estorno-venda.py` 17/17 (Chromium, desktop e celular), executado em ambiente com Node 22.
- **Backlog após a integração:** devolução por meio e fluxos restantes do L04, além de estorno financeiro parcial de venda, registro formal de perdas, confirmação automática da autorização externa, preço manual e permissões do Financeiro para criar e baixar contas.
- **Commit resultante:** `d28c250` (PR #3).

### L04 · Venda com pagamento dividido e devolução por meio

- **Estado:** Concluído. Integrado à `main` pelo PR #6 em 20/11/2026 (`ebf08ba`), com os checks validate, Playwright E2E e GitGuardian aprovados e o Playwright de vendas 9/9 também rodado no Windows do dono.
- **Base:** branch `l04-venda-pagamento-dividido`, criada a partir da `main` em `94a6fb3` (PR #5), com a atualização local deste Kanban preservada.
- **Regra aplicada:** decisões 1 e 2 de 16/11/2026, restritas a venda de produto. A venda usa o preço de catálogo calculado pelo servidor; `preco_unitario` ou `valor_total` no pedido recebem `422 PRECO_MANUAL_NAO_PERMITIDO`, inclusive em chamada direta. O caixa informa produto, quantidade e pagamentos por meio (dinheiro, Pix, cartão de crédito ou débito). A venda só é gravada, e o estoque só é baixado, quando os valores somam exatamente o total, comparados em centavos: falta gera `422 PAGAMENTO_INCOMPLETO` com o restante e sobra gera `422 PAGAMENTO_ACIMA_DO_TOTAL`. Cada valor fica em `venda_pagamento` como recebimento ligado à venda; a receita continua sendo um único lançamento por venda, então a conferência soma por meio sem duplicar a receita. Rede, Unidade, permissões, fechamento, transação e idempotência foram preservados: o reenvio com a mesma `Idempotency-Key` devolve a venda original sem repetir estoque, receita ou pagamentos.
- **Devolução:** o detalhe do estorno mostra os meios e valores originais e sugere devolver pelos mesmos meios. Na execução de um estorno aprovado, o operador informa os valores devolvidos por meio, que somam o total (estorno integral), e confirma que a devolução foi feita. Outro meio, combinado com o cliente, exige motivo e referência do comprovante. O estorno grava os valores devolvidos, o motivo, o comprovante e a confirmação, além do autorizador e do executor já registrados; a auditoria guarda os meios originais e os devolvidos. Exemplo conferido: venda de R$ 5 com R$ 2 em dinheiro e R$ 3 no Pix, devolvida com R$ 5 no Pix, resulta em R$ 2 líquidos em dinheiro, −R$ 2 no Pix e R$ 0 no total. Reposição só do que voltou em condição de revenda, aprovação de uso único, regras de período e política de três contas distintas continuam como no PR #3.
- **Vendas anteriores:** vendas gravadas antes do pagamento por meio aparecem como "Meio não registrado". Nenhum meio é atribuído a elas; no estorno, a devolução por meio é opcional e, se informada, registra só o meio efetivamente usado na devolução.
- **Entrega:** tabela `venda_pagamento` e colunas de devolução em `venda_estorno`; `VendaPagamentoService`; validação de pagamento e preço em `VendaService`; devolução em `EstornoVendaService`; meios na lista e no detalhe das vendas e `GET /vendas-produtos/conferencia-meios` com os totais por meio da unidade; componente `PagamentoPorMeio` com total, valor informado e saldo na tela de Vendas e no estorno, no visual do PR #4.
- **Evidências em base descartável, Node 24.22.3:** `smoke-l04-venda-pagamento` 82/82 (novo), `smoke-l04-estorno-venda` 175/175, `smoke-l04-estorno-venda-datas` 61/61, `smoke-l04-integridade` 66/66, identidade 71/71, S1-P0, P1 41/41, A-06 18/18, isolamento financeiro, L02 118/118, ciclos 39/39, F0 20/20, isolamento de transação 11/11, acesso, cobertura e consistência aprovados. Playwright 11/11 com o runner em SQLite descartável (`auth`, `smoke`, `vendas` e o novo `vendas-pagamento`, desktop e celular), executado em ambiente Linux com o Chromium disponível. Teste de tela `ui-l04-estorno-venda.py` 17/17. Build de produção do frontend aprovado.
- **Correção na revisão (20/11/2026):** com token de acesso inválido, expirado ou ausente, as rotas que só exigem escopo (Vendas, Produtos, Alunos, Planos e o dashboard financeiro) respondiam `403 SCOPE_NOT_RESOLVED` ou `500` com a mensagem "Escopo de tenant/unidade nao resolvido". Como o frontend só renova a sessão ao receber `401`, a tela ficava com o erro. `requireScope` passou a responder `401` (código do token ou `OPERADOR_NAO_RESOLVIDO`) e os `catch` genéricos dessas rotas preservam o status de erros de domínio. Conferido em base descartável: 401 sem token e com token inválido, 200 com token válido; regressão completa e Playwright 11/11 aprovados.
- **Fora deste sublote:** fechamento mensal e caixa do turno, estornos de mensalidade e de baixa de conta, jornada do aluno e acesso, correção de meio registrado errado e a carga fictícia de 12 meses (L07.1).
- **Decisão do dono:** aceito e integrado em 20/11/2026.
- **Commit resultante:** `ebf08ba` (PR #6), com `a230897`, `59a8430` e `5fce85d`.

### L04 · Estornos de pagamento do aluno e de baixa de conta

- **Diagnóstico (20/11/2026, modo leitura):** `ReversaoControladaService.estornarPagamento` já estorna um pagamento, recalcula saldo e status da mensalidade e faz a contrapartida, mas toda execução recebe `409 REVERSAO_APROVACAO_NECESSARIA`; a data do estorno é calculada em UTC. O acesso mensal já reflete o novo status da mensalidade. `reverterContaFinanceira` desfaz a conta inteira e recusa mês fechado. Faltam: fluxo de solicitação, aprovação e execução; meio do pagamento (a tabela `pagamento` não grava `forma_pagamento`); regra de pendência no pacote quitado; alerta na Recepção e "Contatar aluno" (o cadastro não tem e-mail); data da baixa de conta (a baixa é só a troca de status); telas de estorno de pagamento e de conta.
- **Decisões do dono (20/11/2026):**
  1. Estorno de pagamento do aluno: a Recepção também solicita, além do Gestor. Dono ou Admin autorizado aprova; Financeiro, Dono ou Admin executa após aprovação.
  2. Estorno de baixa de conta: Financeiro, Admin e Dono solicitam.
  3. Mesmo modelo do estorno de venda: aprovação direta ou autorização externa registrada por outra pessoa, autoaprovação proibida e opção da unidade por três contas distintas.
  4. Pagamentos novos gravam o meio. O estorno pede a devolução por meio, sugerindo o meio original; outro meio exige motivo e comprovante. Pagamentos antigos ficam como "meio não registrado".
  5. O estorno parcial é o de um dos pagamentos da mensalidade, sempre pelo valor integral desse pagamento.
  6. E-mail do aluno opcional no cadastro, com sugestão de preenchimento e sem impedir o cadastro rápido.
  7. Contas já pagas usam a data da conta como data da baixa, marcada como estimada.
  8. Escopo dividido em três sublotes, um PR cada: **A** estorno de pagamento do aluno; **B** pendência do pacote, alerta na Recepção e "Contatar aluno"; **C** estorno de baixa de conta.
- **Estado:** sublote A **Concluído** (`835445a`, PR #7, 20/11/2026). Sublote B **Concluído** (`4f8af69`, PR #8, 26/11/2026). Sublote C **Concluído** (`a9d4c0b`, PR #9, 26/11/2026). O Playwright E2E do PR #9 falhou depois do merge no teste do e-mail opcional (`pendencias.spec.js`): o teste digitava antes de o formulário de edição carregar o aluno. Corrigido em 27/11/2026 na branch `l04-ajuste-e2e-email`, que também registra este estado.
- **Decisões do dono para o sublote B (26/11/2026):**
  1. Pacote (mensalidade que cobre vários meses) com pagamento estornado: a cobertura passa a ser a dos meses inteiros que o valor que continua pago quita, contados do início (arredonda para baixo). Ex.: trimestral de R$ 300 com R$ 200 pagos cobre 2 meses. Dentro desse período o acesso segue liberado com pendência; depois, ou se o valor não cobre nem o primeiro mês, bloqueia.
  2. Mensal (um mês) com estorno parcial bloqueia na hora, como já acontecia. Não há tolerância em dias.
  3. Alerta no Dashboard ("Pendências para contatar"), no perfil do aluno, no teste de acesso e num toast de cerca de 10 s ao entrar, que reaparece no próximo login enquanto houver pendência.
  4. "Contatar aluno" abre WhatsApp, e-mail ou ligação e registra a tentativa (canal, observação, operador e data). A pendência some quando um novo pagamento quita a mensalidade.
- **Entregue no sublote B:** e-mail opcional no cadastro e na edição (formato validado só se preenchido); cobertura proporcional do pacote aplicada na avaliação de acesso (`liberado_com_restricao` com motivo `cobertura_proporcional`; depois do fim, `cobertura_proporcional_encerrada`); `GET /pendencias`, `GET /pendencias/resumo`, `GET` e `POST /pendencias/contatos`; permissões `pendencias:ver` e `alunos:contato_registrar` para recepção, gestor, financeiro, admin e dono; tabela `aluno_contato` auditada; painel no Dashboard, destaque e histórico de contatos no perfil, toast ao entrar e mensagem no teste de acesso.
- **Decisões do dono para o sublote C (26/11/2026):**
  1. O estorno de baixa devolve a conta a pendente; a conta continua existindo e o valor sai do realizado. O cancelamento da conta inteira (reversão com lançamento inverso) segue bloqueado.
  2. Financeiro, Admin e Dono solicitam; Admin e Dono aprovam (ou a autorização dada por WhatsApp ou e-mail é registrada por outra pessoa); Financeiro, Admin e Dono executam. Mesmo modelo de autoaprovação proibida e opção de três contas distintas.
  3. Baixas novas gravam data (data operacional da unidade), responsável e meio opcional. Contas já pagas usam a data da conta como data da baixa, marcada como estimada, e ficam com meio não registrado.
- **Entregue no sublote C:** colunas de baixa em `conta_financeira` com preenchimento idempotente das contas manuais já pagas; tabela `conta_baixa_estorno`; permissões `contas:baixa_estorno_*`; rotas `/contas-financeiras/estornos-baixa` (fila, política, autorizadores, aprovar, autorização externa, executar) e `POST /contas-financeiras/:id/estornos-baixa`; meio opcional na baixa (`meio_baixa`); tela de Contas com modal de baixa, data e meio da baixa na lista e "Estorno da baixa"; fila "Estornos de baixa" no Financeiro com a opção de três contas do dono.
- **Evidências do sublote C (26/11/2026, Node 24.22.3, bases descartáveis):** `smoke-l04-estorno-baixa` 64/64; regressão dos 19 smokes da lista do `smoke-sqlite.ps1` sem falha e sem 500 inesperado; Playwright completo 24/24, incluindo `estorno-baixa.spec.js` 4/4 (baixa com Pix e solicitação, execução pela fila com a conta voltando a pendente, autoaprovação e baixa estimada, celular 390×844); build do frontend sem erro.
- **Evidências do sublote B (26/11/2026, Node 24.22.3, bases descartáveis):** `smoke-l04-pendencias` 49/49; regressão dos 18 smokes da lista do `smoke-sqlite.ps1` sem falha e sem 500 inesperado; Playwright completo 20/20, incluindo `pendencias.spec.js` 4/4 (aviso ao entrar e contato pelo WhatsApp no Dashboard, pacote no perfil com teste de acesso e quitação, e-mail opcional, celular 390×844); build do frontend sem erro.
- **Entregue no sublote A:** meio gravado nos pagamentos novos (perfil do aluno e contratação), quatro permissões `pagamentos:estorno_*`, rotas de solicitar, aprovar, registrar autorização externa, executar, listar e política de três contas; devolução por meio com sugestão do meio original; contrapartida na data local; mensalidade recalculada pelo saldo e acesso reavaliado na execução; modal "Pagamentos e estornos" no perfil e fila "Estornos de pagamento" no Financeiro. A rota direta `POST /pagamentos/:id/estornar` segue bloqueada.
- **Evidências (20/11/2026, Node 24.22.3, bases descartáveis):** `smoke-l04-estorno-pagamento` 95/95; regressão dos 17 smokes da lista do `smoke-sqlite.ps1` sem falha e sem 500 inesperado; Playwright completo 16/16, incluindo `estorno-pagamento.spec.js` 5/5 (perfil, autorização externa pela recepção, fila do Financeiro com devolução em outro meio, pagamento sem meio e autoaprovação, celular 390×844); build do frontend sem erro. A suíte crítica do PR passou a incluir `estorno-pagamento.spec.js`.

### L04 · Conciliação e fechamento

- **Diagnóstico (27/11/2026, modo leitura):** o fechamento mensal tinha rotas de análise, fechar e reabrir, sem tela; a análise só detectava lançamentos faltando ou órfãos e o mês fechava mesmo com inconsistências. Não havia conferência por meio no fechamento (só nas vendas), caixa do turno, correção do meio registrado nem repasse de operadora. O sublote C recusa o estorno de baixa em mês fechado, enquanto a decisão 5 de 16/11 pede ajuste no período atual.
- **Decisões do dono (27/11/2026):**
  1. Caixa do turno por operador: a Recepção abre com troco inicial; ao encerrar, conta o dinheiro e confere Pix e cartão; a diferença fica registrada para o Financeiro.
  2. Recorrência com link de pagamento e cartão no caixa (referência: Next Fit) é integração com gateway e vai para o plugin de Pagamentos (decisões de arquitetura de 20/11), fora do L04. Até lá, o cartão no caixa conta como recebido na data, com o meio registrado.
  3. Correção do meio registrado: Financeiro, Admin e Dono corrigem diretamente, com motivo e auditoria, só em mês aberto.
  4. Ordem, um PR por sublote: **D** fechamento com conferência por meio, bloqueio por divergência e ressalva, com tela; **E** caixa do turno; **F** correção do meio; **G** estorno de baixa em mês fechado como ajuste no mês atual (decisão 5).
- **Estado:** sublote D **Concluído** (`d97db8f`, PR #11, 27/11/2026). Sublote E **Concluído** (`3314df9`, PR #12, 28/11/2026). Sublote F **Concluído** (`b41cd1a`, PR #13, 28/11/2026). Sublote G **Concluído** (`1d5c205`, PR #14, 29/11/2026). Todos os sublotes planejados do L04 estão entregues; falta o aceite do dono e a correção do achado 1 do L05.
- **Decisões do dono para o sublote E (27/11/2026):**
  1. Com a exigência da unidade ligada, venda e pagamento de mensalidade só são registrados com caixa aberto de quem recebe. A exigência é configuração da unidade, ligada por padrão; o dono pode desligar (por exemplo, academia sem recepção).
  2. No encerramento, o operador informa o dinheiro contado e os totais da maquininha, do Pix e da transferência; o sistema compara com o registrado e mostra a diferença por meio.
  3. Sangria e reforço com motivo entram no dinheiro esperado e no histórico do caixa.
  4. Abre e encerra quem recebe (recepção, gestor, financeiro, admin, dono), com um caixa aberto por pessoa. Financeiro, admin ou dono conferem a diferença com explicação. Gestor, admin ou dono encerram o caixa esquecido de outra pessoa, com motivo. Caixa aberto ou diferença não conferida bloqueiam o fechamento do mês.
- **Entregue no sublote E:** tabelas `caixa_sessao` e `caixa_movimento`, vínculo `caixa_id` em pagamentos, recebimentos e devoluções de venda e devoluções de estorno; `unit.caixa_obrigatorio` (padrão 1; a base de desenvolvimento roda com 0); rotas `/caixa` (atual, abrir, movimentos, encerrar, conferir, lista, detalhe, política); contagem cega (o esperado só aparece depois do encerramento); quem operou não confere a própria diferença; pagamento sem meio recusado quando vai para o caixa; divergências `caixa_aberto` e `caixa_diferenca_nao_conferida` no fechamento; tela "Caixa" para quem opera (com os caixas abertos de outras pessoas para gestor, admin e dono) e aba "Caixas" no Financeiro com conferência e a opção do dono.
- **Evidências do sublote E (27/11/2026, Node 24.22.3, bases descartáveis):** `smoke-l04-caixa` 46/46; regressão dos 21 smokes da lista do `smoke-sqlite.ps1` sem falha e sem 500 inesperado (o `smoke-financeiro-isolamento` passa a desligar a exigência nas Redes que cria e confere que unidade nova nasce exigindo caixa; o `smoke-cobertura` cria sua unidade de teste sem a exigência); Playwright completo 32/32, incluindo `caixa.spec.js` 4/4 (abertura, sangria e encerramento com diferença, conferência pelo Financeiro com reflexo no fechamento, caixa esquecido encerrado pelo gestor, celular 390×844); build do frontend sem erro.
- **Decisões do dono para o sublote F (28/11/2026):**
  1. Alcance: pagamento de mensalidade, venda (redistribui os meios no mesmo total), baixa de conta e devoluções de estorno (pagamento e venda).
  2. Registro em caixa encerrado: o caixa é recalculado; o resultado anterior fica no histórico; se a diferença zera, sai das pendências; a conferência existente é mantida, com nota.
  3. Só troca por meio válido, nunca apaga; registro sem meio pode receber um, com evidência.
- **Entregue no sublote F:** tabela `correcao_meio` (antes, depois, motivo, evidência, caixas recalculados, quem corrigiu) e histórico de recálculos em `caixa_sessao.recalculos_json`; permissão `financeiro:corrigir_meio` (financeiro, admin e dono); rotas `POST /correcoes-meio` e `GET /correcoes-meio`; recusa em mês fechado (`423`), conta pendente ou derivada, mesmo meio e total diferente na venda; recálculo do caixa encerrado com auditoria; botão "Corrigir meio" nos pagamentos do perfil do aluno, nas vendas, nas contas pagas do Financeiro e nas devoluções de estorno executadas.
- **Evidências do sublote F (28/11/2026, Node 24.22.3, bases descartáveis):** `smoke-l04-correcao-meio` 35/35; regressão dos 22 smokes da lista do `smoke-sqlite.ps1` sem falha e sem 500 inesperado (o único 500 é a falha injetada do `smoke-l04-integridade`); Playwright `correcao-meio.spec.js` 4/4 (Pix corrigido para dinheiro pelo perfil com o caixa encerrado zerando a diferença, venda redistribuída em dois meios, baixa de conta pelo Financeiro, recepção recusada e modal no celular 390×844); build do frontend sem erro.
- **Decisões do dono para o sublote G (28/11/2026):**
  1. Valor devido: quem executa informa; se continua devido, nasce uma conta pendente no mês atual, vinculada à original.
  2. Meio do ajuste: sugere o da baixa; quem executa pode trocar, com motivo.
  3. "Estornos e ajustes" recebe só os ajustes de baixa; estornos de pagamento e de venda seguem como estão.
- **Entregue no sublote G:** execução do estorno de baixa em dois modos (volta a pendente com os meses abertos; ajuste no mês atual com o mês da conta ou da baixa fechado); baixa original preservada e marcada (`conta_financeira.baixa_estorno_id` e `baixa_estornada_em`); lançamento `ajuste_estorno_baixa` com tipo invertido; nova conta pendente quando o valor continua devido; pedido com modo, ajuste, meio, motivo do meio e nova conta; `modo_previsto` na fila; "Estornos e ajustes" nos indicadores do Financeiro (dentro do saldo), na conferência por meio do fechamento e no painel da Rede; formulário de ajuste no painel de estorno, baixa riscada na lista de contas e coluna na conferência.
- **Evidências do sublote G (28/11/2026, Node 24.22.3, bases descartáveis):** `smoke-l04-estorno-baixa-ajuste` 55/55; regressão dos 23 smokes da lista do `smoke-sqlite.ps1` sem falha e sem 500 inesperado; Playwright completo com `estorno-baixa-ajuste.spec.js` 3/3 (despesa estornada com ajuste e baixa riscada, receita com valor devido em outro meio e nova conta pendente, formulário no celular 390×844); build do frontend sem erro.
- **Entregue no sublote D:** conferência por meio do mês (vendas pela data da venda; mensalidades pela data do pagamento e devoluções de estorno pela data do estorno; contas manuais pela data da baixa), com o que entrou sem meio registrado à parte; divergência sem ressalva bloqueia o fechamento (`409 FECHAMENTO_COM_DIVERGENCIA`); dono ou admin fecham com ressalva (motivo, evidência, valor opcional e responsável com acesso ao Financeiro), gravada no fechamento com as divergências e a conferência do momento; `GET /fechamento-mensal`, `/responsaveis` e `/:ano/:mes`; tela "Fechamento mensal" no Financeiro com fechar, fechar com ressalva e reabrir (só o dono, com motivo).
- **Evidências do sublote D (27/11/2026, Node 24.22.3, bases descartáveis):** `smoke-l04-fechamento` 32/32; regressão dos 20 smokes da lista do `smoke-sqlite.ps1` sem falha e sem 500 inesperado; Playwright completo 28/28, incluindo `fechamento.spec.js` 4/4 (conferência pelo Financeiro sem fechar, fechamento pelo admin e reabertura pelo dono, ressalva completa, celular 390×844); build do frontend sem erro.

### L05 · Homologação do piloto de uma unidade

- **Estado:** jornada do piloto e varredura de telas **integradas** (`a995a01`, PR #15, 29/11/2026). Correção FIN-01 e FIN-03 **integrada** (`62bf067`, PR #16, 07/12/2026), com checks verdes (validate, Playwright E2E, GitGuardian). O L07.1 (ano de dados fictícios) entrou no mesmo PR. FIN-11 e FIN-12 **integradas** (`4cbf9e6`, PR #18, 07/12/2026). FIN-10 (multa e juros por atraso) e a tela Configurações **integradas** (`8b97374`, PR #19, 10/12/2026), com checks verdes. A partir de 10/12/2026, por decisão do dono, os commits vão direto e os testes e a validação rodam no fechamento de cada bloco.
- **Políticas da unidade, 2º lote (10/12/2026):** na branch de bloco `politicas-lote-2`, com commits diretos e validação no fechamento do bloco. Parte A entregue: horário de acesso por plano (faixas por dia da semana; fora delas, barrado), fidelidade e multa no plano e proporcional da primeira matrícula como política. Parte B entregue: cancelamento com aviso prévio e multa de fidelidade (cobrança avulsa paga na recepção) e trancamento (mín. 7 dias, máx. 60 por ano, só em dia), com pedido da recepção e aprovação do gestor na fila Cancelamentos. Testes: `smoke-politicas-lote2-datas` 14/14, `smoke-politicas-lote2b-datas` 31/31, `contrato.spec` 2/2; regressão de smokes completa verde. Falta fechar o bloco: Playwright completo, PR e CI.
- **Políticas da unidade (09/12/2026):** primeiro lote escolhido pelo dono, sobre a FIN-10: catálogo de políticas por unidade, alterado só pelo dono na tela Configurações, com padrão igual à regra anterior. Entram tolerância de atraso, deixar entrar e avisar o inadimplente, desconto máximo por perfil, diferença de caixa tolerada, troco sugerido, prazo para pedir estorno, telefone e e-mail obrigatórios e aviso de vencimento. Segundo lote, com decisões pendentes: horário de acesso por plano, fidelidade e multa, trancamento, aviso prévio de cancelamento e pró-rata da primeira matrícula. **Integrado** (`22a294b`, PR #20, 10/12/2026), com checks verdes. Evidências (Node 22, base descartável): `smoke-politicas-datas` 22/22; regressão dos 23 smokes e dos 4 smokes com relógio sem falha (o único 500 é a falha injetada de propósito); Playwright completo 49/49 com `politicas.spec.js`; build do frontend sem erro.
- **FIN-10 e Configurações (08/12/2026):** decisões do dono: encargos configuráveis por unidade e desligados por padrão, multa e juros ligam separadamente, calculados sobre o valor de cada pagamento, dispensa pela recepção com motivo, receita separada; tela de Configurações com abas para quem precisa operar. Suposições do Claude, a confirmar: juros proporcionais por dia, limites de 2% e 1% ao mês, estorno devolve também o encargo. Evidências (Node 22, base descartável): `smoke-fin-10-encargos-datas` 28/28; regressão dos 23 smokes e dos dois smokes com relógio sem falha (um 500 é a falha injetada de propósito); Playwright completo 48/48, incluindo `encargos.spec.js` 2/2, e `varredura.spec.js` 6/6 com `/configuracoes`; build do frontend sem erro.
- **Correção FIN-01 e FIN-03 (07/12/2026):** a conferência mantém o pagamento estornado na entrada e lança a devolução na saída; as receitas automáticas vão para "Mensalidades" e "Vendas de produtos" da própria Rede, com correção dos lançamentos antigos ao iniciar a API. Evidências (Node 24.22.3, bases descartáveis): `smoke-fin-telas-batem` 14/14 (no código anterior, 9/14: conferência em −R$ 75,00 contra +R$ 25,00 nos indicadores e no painel da Rede); `smoke-l04-integridade` 67/67 e `smoke-l04-fechamento` 32/32, ajustados à regra nova; regressão dos 24 smokes do `smoke-sqlite.ps1` sem falha e sem 500 inesperado. O Playwright não rodou localmente (navegador indisponível no ambiente de testes); a jornada reforçada e o fechamento rodam no CI do PR.
- **Decisões do dono para o L07.1 (07/12/2026):** gerar o ano de dados depois desta correção; escala média com Matriz e Filial (cerca de 250 e 120 alunos); período de dez/2025 a nov/2026, com dezembro de 2026 aberto para operação ao vivo; falhas plantadas com gabarito: dinheiro faltando no caixa, estornos e devoluções, caixa esquecido aberto, inadimplência e evasão.
- **Entregue no diagnóstico:** `jornada-piloto.spec.js` (do caixa e cadastro ao estorno, bloqueio, aviso e conferência do mês, pela tela e com o perfil de cada passo) e `varredura.spec.js` (6 perfis × 23 rotas).
- **Evidências (29/11/2026, Node 24.22.3, base descartável):** jornada 1/1; varredura 6/6 sem erro de JavaScript e sem 5xx; Playwright completo 46/46 sem 500.
- **Achados:**
  1. **Conferência por meio conta o estorno de pagamento duas vezes (correção).** A entrada das mensalidades exclui o pagamento estornado e a saída soma a devolução. Na jornada, R$ 29,33 recebidos e devolvidos em Pix deram entrada +0 e saída +29,33 no mês, em vez de +29,33 e +29,33. O líquido do mês cai pelo valor devolvido, a conferência deixa de bater com a soma dos caixas e um estorno posterior altera a entrada de um mês já conferido. Origem: filtro `estornado_em IS NULL` em `ConferenciaMeiosService` (sublote D); o `smoke-l04-fechamento` foi escrito com a mesma premissa.
  2. **Entrada sem operador (decisão).** A tabela `acesso` não guarda quem registrou a entrada; a coluna "Operador" do histórico fica sempre vazia. Só a liberação manual identifica o operador, na auditoria.
  3. **Operador de acesso lê vendas (decisão).** O menu não mostra Vendas, Produtos e Planos para o operador de acesso, mas as telas abrem pela URL e a API devolve os dados, inclusive valores de vendas. A matriz descreve o papel como focado na operação de acesso.
  4. **Telas restritas chamam a API antes de recusar (menor).** Histórico de atividades e Visão da Rede mostram "Área restrita" corretamente, mas disparam a consulta e recebem 403.
  5. **Formulário do aluno sem rótulos associados (menor).** Os campos de nome, nascimento, vencimento e plano não têm `label` ligado ao campo, o que prejudica leitores de tela e testes por rótulo.
- **Confirmado como regra:** contratar e renovar pelo modal é de admin e dono; a recepção emite a cobrança padrão e recebe (DN-3).

### Bloco 1 · Operação completa (22/12/2026)

- **Estado:** integrado em 22/12/2026 (`49da9f8`, PR #24; ajustes em `3442c26`, PR #25).
- **Achados do L05 resolvidos:** o achado 1 já estava corrigido (FIN-01). Achado 2: a entrada grava e mostra o operador; as liberações manuais antigas foram preenchidas pela auditoria. Achado 3: operador de acesso recebe `403` em vendas, produtos e planos. Achado 4: a tela recusa antes de chamar a API. Achado 5: rótulos ligados aos campos do cadastro.
- **Listas rápidas:** na base do ano fictício, o Dashboard baixava 3,6 MB e passou a 4 KB. As janelas nativas do navegador (`prompt` e `confirm`) saíram das telas.
- **Contas a pagar (FIN-09), relatórios, rotinas e backup:** regras em [requisitos](requisitos-base.md#bloco-1--operação-completa-22122026).
- **Evidências (base descartável, Node 22):** 32 smokes sem falha, incluindo `smoke-fin-09-contas-pagar` 46/46, `smoke-relatorios` 29/29 (também sobre o ano fictício) e `smoke-rotinas` 39/39; os dois erros 500 são as falhas injetadas de propósito. Playwright completo 59 cenários: 57 passaram na rodada cheia e os dois de `vendas.spec.js` passaram depois de ajustados à regra nova e à tela carregada sob demanda. Build do frontend sem erro. CI aprovado no PR #24.
- **PostgreSQL (L13):** liga com `DATABASE_URL`; sem ela, o SQLite segue igual. Guia, cópia conferida, volta e evidências em [migracao-postgresql.md](migracao-postgresql.md).
- **Falta:** medir no Supabase (passa para o bloco 2).

### Aplicativo da recepção · partes do L20 e do L21 (23/12/2026)

- **Pedido do dono:** empacotar em Electron só o que precisa, com o sistema hospedado.
- **Entregue:** pasta `desktop` (aplicativo e programa local), rotas `/integracoes/programa/*` e `/integracoes/computadores`, migração `005`, aba Computador da recepção e aviso na rotina de logs quando um computador passa 24 horas sem sinal.
- **Regra única:** a cópia usa o próprio `AccessService`. No ano fictício, 3.570 decisões da cópia foram comparadas com as da API, sem diferença.
- **Evidências:** `smoke-programa-local` no SQLite e no PostgreSQL 16, 7 testes do aplicativo, e o mesmo fluxo com o aplicativo empacotado no Linux.
- **Pendente:** Windows de verdade, atualização automática, catraca física. Detalhes em [aplicativo-recepcao.md](../setup/aplicativo-recepcao.md).

## L04 · Decisões aprovadas em 16/11/2026

As decisões abaixo descrevem o escopo restante. A conclusão depende de implementação, testes e aceite.

1. **Venda e estoque.** Use preço de catálogo. Aceite pagamento em mais de um meio e mostre o saldo restante. Conclua a venda e baixe o estoque após a quitação. Ajustes de estoque são registrados na data atual com auditoria.
2. **Devolução de venda.** Devolva pelos mesmos meios e valores da venda como padrão. Se houver motivo, como falta de dinheiro no caixa, registre a devolução combinada com o cliente em outro meio no estorno aprovado. Vincule recebimentos e devoluções à venda e registre motivo, autorização, executor e referência do comprovante. A conciliação usa o meio efetivamente movimentado.
3. **Estorno e acesso do aluno.** Em ciclo mensal, o estorno parcial que deixar o ciclo sem quitação bloqueia o acesso se faltar outra cobertura válida. Em pacote de vários meses já quitado, o estorno parcial mantém a entrada liberada com pendência durante a vigência. O alerta aparece na Recepção enquanto a pendência estiver aberta. O estorno integral retira a cobertura da compra afetada e o sistema verifica se existe outra cobertura válida. Vincule o estorno ao pagamento original, registre origem e auditoria e reavalie o acesso. A ação **Contatar aluno** abre o WhatsApp ou e-mail do cadastro com mensagem pronta para revisão e envio manual. Registre o contato no histórico. Uma eventual integração de envio automático fica para depois.
4. **Permissões de estorno.** Para pagamento do aluno e baixa de conta, o Dono ou Admin autorizado aprova no seu escopo. Financeiro, Dono ou Admin autorizado executa após aprovação. O Gestor pode solicitar estorno de pagamento do aluno. Quem solicita não aprova o próprio pedido. O Admin da plataforma atua mediante autorização auditada do Dono no sublote de suporte. Para venda, aplique o fluxo integrado.
5. **Baixa de conta em período fechado.** Preserve o fechamento original e registre, após aprovação, um ajuste no período atual aberto, vinculado à baixa original. Na consulta ao histórico, a baixa original aparece riscada e marcada como estornada. No relatório atual, o ajuste afeta o saldo em **Estornos e ajustes**, separado das receitas e despesas comuns. Se o valor continuar devido, a conta volta a receber ou a pagar. Pagamentos de alunos e vendas seguem suas travas próprias de período.
6. **Conferência e fechamento.** Confira o valor efetivamente recebido por meio de pagamento. Ao confirmar erro no meio registrado, corrija a mesma venda com auditoria. O caixa do turno pode encerrar com a diferença registrada para conferência pelo Financeiro. Diferença sem explicação bloqueia o fechamento mensal. Diferença temporária comprovada permite que Dono ou Admin autorizado feche com ressalva, registrando valor, evidência e responsável pelo acompanhamento. Repasse confirmado dentro do prazo fica a receber da operadora. Só o Dono reabre o mês, com motivo e auditoria.
7. **Dados de teste.** A base atual é inteiramente fictícia. Os cenários positivos de estorno usam um pagamento original de teste ligado ao registro correspondente, com data, valor, meio, unidade e referência quando aplicável. Se houver apenas o status **Pago**, o estorno é bloqueado até o pagamento original ser identificado e vinculado. Conciliação de dados reais importados fica para o lote de migração aplicável.

**Aceite do restante do L04:** validar no Playwright as jornadas de venda, pagamento dividido, estoque, devolução e fechamento, e de cadastro, compra, pagamento, entrada, estorno, nova tentativa de acesso, alerta e histórico. Cobrir as recusas, diferenças no caixa, fechamento com ressalva, isolamento por rede e unidade e preservação dos períodos fechados.

### Evolução dos planos · GS-07

No piloto, o acesso é pré-pago por período. Uma compra anual quitada, inclusive parcelada no cartão, pode aparecer como 12 meses de cobertura na matrícula e como uma compra vinculada a seus pagamentos no Financeiro. O fim da vigência encerra a cobertura e, por si só, não gera dívida. Compras antecipadas de pacotes promocionais com períodos em sequência ficam no backlog da GS-07. Para outras academias, prever cobrança manual por ciclo e, no L18, cobrança automática por ciclo, com regras de contrato e fidelidade configuráveis separadamente.

### L07.1 · Histórico fictício de 12 meses

Ampliar o gerador de desenvolvimento para criar 12 meses consecutivos de registros exclusivamente sintéticos, com cadastros e matrículas de alunos distribuídos ao longo do ano. Incluir planos e vigências, mensalidades e pagamentos, vendas e devoluções, estoque, contas a pagar e a receber, caixa, fechamentos e acessos, conforme os módulos disponíveis. Usar Matriz e Filial nos cenários de multiunidade. A carga deve ser reproduzível em base de desenvolvimento descartável, com relacionamentos válidos e valores conciliáveis por unidade, mês e meio de pagamento. Incluir casos de quitação, pagamento parcial, vencimento, estorno e divergência registrada. O L04 e a homologação inicial do L05 usam dados de teste focados nas respectivas jornadas.

- **Estado (07/12/2026):** **integrado** junto com a correção FIN (`62bf067`, PR #16). `smoke-l071-gabarito` 368/368 também no Windows do dono. Gerador `backend/scripts/gerarAnoFicticio.js`, conferência `tests/scripts/smoke-l071-gabarito.js` e guia [l07-1-dados-ficticios.md](l07-1-dados-ficticios.md).
- **Evidência:** ano completo (dez/2025 a nov/2026) gerado com 370 alunos, 3.810 pagamentos, 3.280 vendas, 28.674 acessos, 708 caixas e 24 fechamentos, todos autoconferidos; `smoke-l071-gabarito` 368/368; o smoke falha em 4 pontos quando o gabarito é adulterado.
- **Achados FIN-11 e FIN-12 (07/12/2026):** o dono decidiu usar o fuso da academia em todo "hoje" de regra de negócio (FIN-11) e, quando o vencimento da cobrança padrão cai em mês fechado, vencer no primeiro dia aberto, sem mudar o ciclo nem o dia de vencimento do aluno (FIN-12). **Integrado** (`4cbf9e6`, PR #18). Evidências (Node 24.22.3, bases descartáveis): `smoke-fin-11-12-datas` 16/16 (no código anterior, 6/16: venda das 22h30 de 31/01 caía em fevereiro e a emissão era recusada com 423); regressão dos 23 smokes do `smoke-sqlite.ps1` sem falha e sem 500 inesperado; gerador do L07.1 em 5% de dez/2025 a fev/2026 com `smoke-l071-gabarito` 97/97.

## Decisões de arquitetura de 20/11/2026

Registradas como ADR-001 a ADR-006 nas [diretrizes de arquitetura](gym-system-diretrizes-arquitetura-em-avaliacao.md#decisões-de-arquitetura-aprovadas-em-20112026). Resumo:

- **Topologia:** API central SaaS modular (gestão, login, financeiro, relatórios) e API local de acesso em cada academia, com a regra de acesso compartilhada.
- **Plugins:** contrato por categoria, mantidos pela equipe. Internet na central, equipamentos na API local. Ordem: Acesso, Pagamentos, Mensagens, Fiscal.
- **Acesso sem internet:** decisão local por até 24 horas e envio das entradas em lote à central.
- **Migração:** depois do L05; primeiro PostgreSQL (Supabase), depois TypeScript e NestJS módulo a módulo.
- **Interface:** uma interface web responsiva, Electron como casca desktop, instalação pelo navegador no celular; app do aluno depois do piloto final.
- **Backup:** rotinas agendadas na central e na academia, retenção 7/4/12, perda máxima de 24 horas e teste de restauração.

O L04 segue na pilha atual. Os lotes L10, L13, L13.1, L14, L20 e L21 foram ajustados no quadro.

## Atualização auditada em 16/11/2026

- **Base:** Kanban completo enviado pelo responsável. O conteúdo corresponde ao arquivo de governança da `main` em `94a6fb3` após a normalização da formatação do Markdown colado.
- **Integrações verificadas no Git:** L01 em `ba5e23c`, L02 em `fb5656b`, L03 em `6cd16bd`, integridade do L04 em `e6220b1` (PR #2) e estorno de venda em `d28c250` (PR #3). A integração de estorno substitui a indicação anterior de revisão. O histórico de testes anotado no arquivo foi preservado.
- **Decisões de produto:** as sete decisões de 16/11/2026 orientam o restante do L04. O aceite desse escopo exige implementação e evidências de teste. A auditoria documental conferiu os commits e os registros existentes. Os testes da aplicação ficam para a execução do lote.
- **Planejamento da base fictícia:** o L07.1 fica em fila após o L04 e o L06, com a carga anual disponível como apoio à homologação multiunidade. O aceite inicial do L05 usa seus próprios dados de teste.

## Fontes para a revisão técnica

- `docs/governance/requisitos-base.md` para requisitos, decisões e lotes anteriores.
- `docs/governance/matriz-permissoes.md` e `docs/governance/rbac-route-coverage.md` para papéis e cobertura de rotas.
- `docs/governance/error-contracts.md` e `tests/scripts/README.md` para erros e testes reproduzíveis.
- Código, histórico Git e evidências recentes para confirmar o estado implementado.
