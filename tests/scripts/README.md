# Scripts de Teste

Os scripts PowerShell/CMD são os primeiros testes automatizados do projeto. Eles servem para smoke rápido e validação local repetível.

Eles não substituem Playwright, Insomnia, k6 ou JMeter; cada ferramenta cobre uma camada diferente da qualidade.

## `smoke-auth.ps1`

### Objetivo

Validar rapidamente o fluxo crítico de autenticação backend do Sistema Academia SA.

### Pré-requisitos

- Backend rodando em `http://localhost:3001`, salvo uso de `-BaseUrl`.
- Usuário local válido.
- PowerShell disponível no Windows.
- Banco SQLite local e dados fictícios/teste preparados.

### Execução

```powershell
powershell -ExecutionPolicy Bypass -File tests\scripts\smoke-auth.ps1 -Login admin
```

Se `-Senha` não for informado, o script solicita a senha no terminal.

Exemplo completo:

```powershell
powershell -ExecutionPolicy Bypass -File tests\scripts\smoke-auth.ps1 -BaseUrl "http://localhost:3001" -Login admin -Senha "SUA_SENHA" -UnitId 1
```

### Parâmetros

- `BaseUrl`: URL base da API. Padrão: `http://localhost:3001`.
- `Login`: login do usuário que executará o smoke. Obrigatório.
- `Senha`: senha do usuário. Opcional; se ausente, o script solicita no terminal.
- `UnitId`: unidade enviada em `X-Unit-Id`. Padrão: `1`.

### Resultado

- `exit code 0`: passou.
- `exit code 1`: falhou.

### Validações feitas

- `/test-db`
- login
- cookie HttpOnly
- `/auth/me`
- refresh
- token antigo inválido
- logout
- logout-all

## `smoke-acesso.js`

### Objetivo

Validar a regra critica de acesso/mensalidade do DOM-ACESSO-01 sem depender do frontend nem de senha real.

### Pre-requisitos

- Node.js disponivel.
- Dependencias ja instaladas na raiz do projeto.
- Banco SQLite local/demo disponivel.
- Usar somente em ambiente local/demo, nunca em producao.

### Execucao

```cmd
tests\scripts\smoke-acesso.cmd
```

Alternativa direta com Node:

```cmd
node tests\scripts\smoke-acesso.js
```

### Fixtures

- O teste cria tenant, unidade, plano, alunos, mensalidades, acessos e auditoria com prefixo `SMOKE_ACESSO_`.
- A limpeza antes/depois remove apenas registros associados a esse prefixo e aos alunos criados pelo teste.
- O script nao altera schema, nao cria migration e nao usa dados reais.

### Validacoes feitas

- aluno ativo sem mensalidade bloqueado.
- mensalidade vencida bloqueada.
- mensalidade parcial vencida bloqueada.
- mensalidade parcial dentro do prazo bloqueada por ausencia de cobertura paga vigente.
- mensalidade em aberto dentro do prazo bloqueada por ausencia de cobertura paga vigente.
- vencimento no dia atual com mensalidade em aberto bloqueado por ausencia de cobertura paga vigente.
- mensalidade paga liberada.
- `POST /acessos` comum nao burla a regra.
- liberacao manual sem motivo bloqueada.
- liberacao manual com motivo/operador auditada em `audit_log`.
- `PUT /acessos/:id` bloqueado com `ACESSO_REGISTRO_IMUTAVEL`.
- `DELETE /acessos/:id` bloqueado com `ACESSO_REGISTRO_IMUTAVEL`.

## `reset-admin-password.js`

### Objetivo

Resetar senha de usuario interno/admin no SQLite local usando o mesmo hash do AuthService.

### Uso seguro (somente local/admin)

```cmd
tests\scripts\reset-admin-password.cmd admin
```

- Informe a nova senha apenas no prompt interativo do terminal.
- Nunca passe senha por argumento.
- Nunca commitar senha real.
- O script revoga sessoes/tokens ativos do usuario informado.
- Ao finalizar, execute `tests\scripts\smoke-auth.cmd` para validar o login.

## Diagnostico de consistencia operacional

### `diagnostico-consistencia.js`

Objetivo:
inspecionar o banco SQLite local real em modo somente leitura para procurar inconsistencias entre cobertura, mensalidade, pagamento, plano e financeiro.

Execucao:

```cmd
tests\scripts\diagnostico-consistencia.cmd
```

Observacoes:

- abre o SQLite com `sqlite3.OPEN_READONLY`
- nao altera dados
- nao executa `INSERT`, `UPDATE` ou `DELETE`
- nao sincroniza financeiro
- nao cria mensalidade
- nao registra pagamento
- pode retornar achados informativos esperados, como aluno `AVULSO_MENSAL` ativo sem cobertura paga vigente
- achados `critico` ou `alto` indicam inconsistencia que exige revisao operacional

### `smoke-diagnostico-consistencia.js`

Objetivo:
testar o proprio diagnostico, validando se ele detecta inconsistencias controladas.

Execucao:

```cmd
tests\scripts\smoke-diagnostico-consistencia.cmd
```

Observacoes:

- cria uma copia temporaria do banco local
- injeta inconsistencias controladas apenas nessa copia
- roda o diagnostico contra a copia temporaria
- valida se checks `critico` e `alto` sao detectados
- remove os arquivos temporarios ao final
- nao altera o banco real

### Diferenca entre os comandos

- `diagnostico-consistencia`: inspeção read-only do banco real local
- `smoke-diagnostico-consistencia`: teste automatizado do proprio diagnostico

### Regras de seguranca

- nenhum dos dois corrige dados
- nenhum dos dois e scheduler
- nenhum dos dois e `node-cron`
- nenhum dos dois gera mensalidades
- nenhum dos dois sincroniza financeiro
- nenhum dos dois deve ser confundido com reconciliacao automatica

### Quando usar

- apos mudancas em mensalidades, pagamentos, financeiro, cobertura ou planos
- antes de criar scheduler futuro
- antes ou depois de manutencao operacional sensivel
- como apoio a auditoria local

## `smoke-identidade.js` (GS-03)

### Objetivo

Validar isolamento de identidade e escopo pela API: Matriz → Filial, Filial → Matriz, Rede A → Rede B, hierarquia de papéis, bloqueio de promoção a `platform_admin`, unidade obrigatória, revogação de sessão ao mudar unidades, auditoria e repetição após refresh de sessão.

### Pré-requisitos

- API rodando sobre base criada com `npm run db:seed:dev`. **Não rodar em base real**: o smoke cria a Rede B `smoke-identidade-rede-b` e usuários `smoke.*`.
- Senhas: `SEED_DEV_PASSWORD` (padrão `dev12345`) e `SMOKE_PLATFORM_PASSWORD` (padrão `BOOTSTRAP_ADMIN_PASSWORD` ou `admin123`).

### Execução

```cmd
node tests\scripts\smoke-identidade.js --base-url=http://localhost:3001
```

Rode de novo depois de reiniciar a API para cobrir o cenário de reinício. Exit code `0` passou, `1` falhou.

## `diagnostico-vinculos.js` (GS-03)

Diagnóstico **somente leitura** dos vínculos usuário ↔ Rede/Unidade. Abre o SQLite em modo leitura e lista vínculos de origem não confirmada, usuários em mais de uma Rede, mais de uma unidade padrão e usuários ativos sem unidade.

```cmd
node tests\scripts\diagnostico-vinculos.js [caminho\academia.sqlite]
```

Tratamento dos achados: `docs/governance/vinculos-escopo-legado.md`.

## `smoke-f0-acesso-datas.js` (GS-07 F0)

Valida em processo, com relógio fixo: P2 (mensalidade futura em aberto não esconde cobertura paga vigente; débito vencido, pré-pago e legado sem datas mantêm a regra atual), P9 (data local da operação, inclusive na virada das 21h de Brasília) e P10 (edição preserva cobertura e observações não enviadas). Use base descartável criada com `npm run db:seed:dev`; as fixtures `SMOKE_F0_*` são removidas no fim.

```cmd
node tests\scripts\smoke-f0-acesso-datas.js
```

## `smoke-p1-pagamentos.js` (GS-07 P1)

Valida pela API o pagamento parcial e o estorno por pagamento: mensalidade de R$ 80, paga 50 (saldo 30), 31 recusado, paga 30 (quitada), reenvio com a mesma chave sem duplicar, recusa de estorno direto dos 30 (quitação e competência preservadas, sem contrapartida), 403 para quem não tem `reversao:executar`, 404 de outra unidade e concorrência (dois pagamentos simultâneos sobre o mesmo saldo; a mesma chave em paralelo). Com `--db`, confere também lançamentos, reversão e auditoria na base (somente leitura). Use base descartável criada com `npm run db:seed:dev` e a API rodando sobre ela.

```cmd
node tests\scripts\smoke-p1-pagamentos.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

## `smoke-isolamento-transacao.js` (GS-07 P1.1)

Valida em processo que uma gravação de outra requisição fica fora da transação aberta: abre a transação, dispara uma gravação independente, força o rollback e confere que a independente persistiu. Cobre também leitura não confirmada, trabalho agendado após o commit, transações simultâneas e `runTransaction` aninhado. Usa só a tabela temporária `smoke_isolamento_tx`. Base descartável.

```cmd
node tests\scripts\smoke-isolamento-transacao.js
```

## `ui-p1-1-pagamento.py` (GS-07 P1.1)

Teste de tela (Playwright para Python) do botão de pagamento do perfil do aluno: clique duplo, resposta perdida por falha de rede e timeout do cliente. Em todos os casos deve existir um único pagamento e um único lançamento. Pré-requisitos e uso no cabeçalho do arquivo; o frontend precisa subir com `VITE_PAGAMENTO_TIMEOUT_MS=2000`.

## `smoke-s1-p0.js` (S1-P0 · Contenção)

Valida pela API, com resultado por requisito:

- **FV-02a:** reversões de venda, conta e mensalidade pela Rede B e pela Filial sobre registros da Matriz da Rede A, nas rotas legadas `/reversoes/*` e nas rotas de domínio (404, com estoque, lançamentos, reversões e auditoria inalterados); recepção sem `reversao:executar` (403); lançamento derivado (409); execução direta aguarda aprovação e deixa estoque, saldos e auditoria intactos.
- **FV-05:** uploads recusados (sem login, token inválido, unidade não permitida, HTML disfarçado de PNG, SVG, payload inválido, acima de 2 MB, nome duplicado) não deixam arquivo em disco; PNG, JPEG e WebP válidos continuam funcionando; arquivos ativos já existentes em `/uploads` (html, svg, js, html com extensão .png) não são publicados.
- **FV-02c:** mesmo mês fechado numa unidade e aberto na outra; a venda na unidade fechada é bloqueada sem baixa de estoque e a da unidade aberta segue.

Rode depois do `smoke-identidade` (que cria a Rede B), em base descartável criada com `npm run db:seed:dev` e a API rodando sobre ela. O smoke fecha e reabre o mês corrente e planta arquivos de teste em `backend/uploads/produtos` (removidos no fim).

```cmd
node tests\scripts\smoke-s1-p0.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

## `smoke-a06-conta-fechamento.js` (achado A-06)

Valida pela API que a edição de conta financeira confere o mês original e o mês de destino do lançamento, na unidade da operação: fechado → aberto, aberto → fechado e fechado → fechado recusam com `423 PERIODO_FECHADO`, deixando o lançamento intacto e sem auditoria nova; aberto → aberto continua funcionando; o fechamento de uma unidade não afeta a outra. Base descartável criada com `npm run db:seed:dev` e a API rodando sobre ela; o smoke fecha e reabre o mês anterior na Matriz e na Filial.

```cmd
node tests\scripts\smoke-a06-conta-fechamento.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

## `smoke-financeiro-isolamento.js` (S1 · Financeiro)

Cria pelo onboarding duas academias fictícias (Alfa e Beta), cada uma com uma unidade e usuários owner, financeiro, recepção, gestor e operador, e valida pela API:

- **R1 isolamento:** listagens só com dados próprios; unidade da outra Rede no `X-Unit-Id` → 403; registro da outra Rede pelo ID → 404, sem efeito.
- **R2 acesso ao Financeiro:** sem sessão → 401; recepção, gestor e operador → 403 em dashboard e indicadores, contas, plano de contas, ativos, orçamento e análise do fechamento (com aliases); recepção segue consultando alunos e registrando entrada.
- **R3 categoria:** conta com plano de contas de outra Rede → 422, sem gravar; categoria própria funciona; nome da categoria só aparece quando ela é da Rede do lançamento, inclusive em registro antigo; lançamentos automáticos sem categoria válida ficam sem categoria, com valor e origem preservados. Reversões sem aprovação não geram contrapartida.
- **R4 estorno e fechamento:** recepção → 403 ao estornar; financeiro recebe 409 no estorno direto e 403 ao fechar e ao reabrir. Owner fecha e reabre com motivo; negativas preservam pagamento e fechamento.

Use **apenas base descartável**: para simular um registro antigo, o smoke grava uma linha direto na base.

```cmd
node tests\scripts\smoke-financeiro-isolamento.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

## `smoke-l02.js` (DN-3 · Permissões operacionais)

Use base descartável semeada e rode após `smoke-identidade.js`. O parâmetro `--db` é obrigatório e deve apontar para o mesmo SQLite que a API usa. O smoke lê o banco sem escrever diretamente. Não rode outras operações nessa base durante as comparações.

```cmd
node tests/scripts/smoke-l02.js --base-url=http://localhost:3001 --db=backend/academia.sqlite
node tests/scripts/smoke-l02-ciclos.js
```

- **HTTP e SQLite.** Três requisições simultâneas ao mesmo processo da API, para o mesmo aluno e ciclo, devem devolver uma criação e duas reutilizações. No banco, confira uma cobrança, um lançamento pendente do mesmo valor, nenhum pagamento criado e uma única auditoria de emissão concluída. A transação SQLite serializa a operação nessa configuração. Esta evidência não cobre múltiplas instâncias da API.
- **Recusas.** Emissão e desconto comparam as linhas de mensalidade, pagamento e conta financeira antes e depois. As respostas de recusa ficam no log HTTP. O teste verifica separadamente que não houve evento de operação concluída em `audit_log`. Não exige a criação de um evento de auditoria para cada tentativa negada.
- **Relógio controlado.** O smoke de ciclos chama o serviço real e usa o SQLite da cópia descartável onde o script roda. Ele injeta instantes de referência no relógio de negócio e mantém a conversão para São Paulo. Com plano de R$ 100 e vencimento dia 31, a primeira cobrança em 27/02/2025 cobre um dia de um ciclo de 28 dias (R$ 3,57). Em 28/02/2024, cobre um dia de um ciclo de 29 dias (R$ 3,45). O próximo vencimento cai no último dia de fevereiro, a virada para março reutiliza a cobrança daquele ciclo, e o vencimento volta ao dia 31 em março. As datas e os valores esperados são explícitos. Este smoke exercita o serviço em sequência.
- **Reemissão proporcional.** No smoke de ciclos, o dono cancela a cobrança de 27/02/2025 sem pagamento e a recepção reemite na mesma data. O teste exige R$ 3,57 com vencimento em 27/02, reutilização da substituta em nova tentativa, preservação do histórico cancelado e um único lançamento a receber ativo.
- **Catálogo da Rede.** O smoke HTTP cadastra titulares na Matriz e na Filial com o mesmo plano individual e verifica a edição apenas do nome pelo dono. Um plano familiar com titular e dois dependentes na Filial impede a redução para duas pessoas a partir da Matriz. A redução é aceita após encerrar um vínculo. O teste preserva a recusa de edição pelo admin e a recusa de exclusão de plano em uso em outra unidade.

### Adaptações dos smokes anteriores pela DN-3

| Smoke | Mudança e regra aprovada | Cobertura que ficou pendente |
| --- | --- | --- |
| `smoke-s1-p0.js` | Reversão direta agora exige aprovação. Testa `409` e estado preservado na venda, conta e mensalidade legada, nos aliases e na exclusão de conta paga. A reabertura da preparação usa o dono com motivo obrigatório. As verificações de upload, escopo e venda em mês fechado continuam. | Reversão executada após aprovação, consumo único da aprovação, reposição de estoque, contrapartida e trilha dos atores e da unidade. |
| `smoke-p1-pagamentos.js` | O lançamento de R$ 80 da fixture fornece motivo para valor excepcional. Estorno direto bloqueado mantém os dois pagamentos, a competência e R$ 80 líquidos, sem contrapartida ou auditoria de execução. Parcial, saldo, idempotência e concorrência de pagamentos continuam testados. | Estorno aprovado dos R$ 30, preservação dos R$ 50, saldo reaberto de R$ 30, contrapartida, novo pagamento e recusa de segunda execução. |
| `smoke-a06-conta-fechamento.js` | O dono reabre as unidades da fixture com motivo, conforme a DN-3. As verificações A-06 de meses de origem e destino e de isolamento permanecem. | A interface nova de fechamento é de outro sublote. A regra A-06 mantém sua cobertura neste smoke. |
| `smoke-financeiro-isolamento.js` | Financeiro pode conferir, mas o estorno direto fica bloqueado e não gera contrapartida. Reabertura exige dono com motivo. A Rede Beta agora fecha e reabre de fato seu período, com status e unidade verificados, antes de confirmar que o período da Alfa permaneceu intacto. Os testes de categorias de Rede para leitura e lançamentos automáticos continuam. | Contrapartida de execução aprovada preserva valor e origem e usa somente categoria válida da própria Rede, inclusive nos registros legados. |

O estorno de mensalidade inteira e o cancelamento de conta com lançamento inverso permanecem bloqueados. O estorno de baixa de conta tem fluxo próprio, validado em `smoke-l04-estorno-baixa.js`. O estorno de venda e o estorno de pagamento do aluno já têm solicitação, autorização (direta ou externa registrada) e execução, validados nos smokes `smoke-l04-estorno-venda*` e `smoke-l04-estorno-pagamento.js` abaixo. A rota direta `POST /pagamentos/:id/estornar` continua bloqueada.

## `smoke-l04-estorno-venda.js` (L04 · Estorno de venda pela API)

Rode em base descartável semeada, com a API sobre ela. O smoke cria produtos, vendas, um gestor da Matriz, um gestor e um admin da Filial e uma Rede B pelo onboarding, fecha e reabre o mês corrente na Matriz, liga e desliga a opção de três contas na Matriz e lê o SQLite só para conferir os efeitos.

```cmd
node tests\scripts\smoke-l04-estorno-venda.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre permissões por etapa e papel, pedido único por venda (reenvio e solicitações concorrentes devolvem o existente), execução sem aprovação (inclusive pelas rotas diretas legadas), escopo de Rede e Unidade (também do autorizador externo), autoaprovação antes e depois da mudança de papel, autoautorização, validação da autorização externa, aprovação direta do gestor, autorização externa por WhatsApp e e-mail registrada pelo atendente e pelo financeiro, o atendente solicitando e executando, quantidades inválidas, reposição parcial e zero, corrida entre aprovação direta e registro externo, a mesma aprovação executada em paralelo, repetição, mês fechado com nova tentativa após reabertura e a opção de três contas distintas. Cada recusa confere venda, estoque, lançamentos, estados e auditoria antes e depois.

## `smoke-l04-venda-pagamento.js` (L04 · Pagamento dividido e devolução por meio)

Rode em base descartável semeada, com a API sobre ela. O smoke cria produtos "L04P" na Matriz, vende com pagamento em mais de um meio, solicita, aprova e executa estornos e lê o SQLite só para conferir os efeitos.

```cmd
node tests\scripts\smoke-l04-venda-pagamento.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre preço manual recusado, quitação exata em centavos (saldo restante, excedente, meio e valor inválidos), venda de R$ 5 com R$ 2 em dinheiro e R$ 3 no Pix (uma venda, uma baixa, uma receita e dois recebimentos), reenvio e envio simultâneo com a mesma `Idempotency-Key`, recusas por perfil e unidade, vendas anteriores sem meio atribuído, devolução pelos meios originais, devolução de R$ 5 no Pix com motivo e comprovante (R$ 2 líquidos em dinheiro, −R$ 2 no Pix, R$ 0 no total) e a conferência por meio da unidade. Cada recusa confere estoque, vendas, lançamentos, meios, estornos e auditoria antes e depois.

## `smoke-l04-estorno-pagamento.js` (L04 · Estorno de pagamento do aluno)

Rode em base descartável semeada, com a API sobre ela. O smoke cria alunos "L04A" com mensalidades de R$ 100 na Matriz, registra pagamentos com e sem meio, solicita, autoriza e executa estornos, fecha e reabre o mês corrente, liga e desliga a opção de três contas e lê o SQLite só para conferir os efeitos.

```cmd
node tests\scripts\smoke-l04-estorno-pagamento.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre o meio gravado nos pagamentos novos (meio inválido recusado), permissões por etapa e papel (recepção solicita e registra autorização, só dono e admin aprovam, financeiro executa), pedido único por pagamento, execução sem aprovação e rota direta bloqueada, escopo de Rede e Unidade, autoaprovação e autoautorização, aprovação direta com devolução pelo meio original (mensalidade volta a parcial, acesso bloqueado, contrapartida na data local), repetição, autorização externa com devolução em outro meio (motivo e comprovante obrigatórios), pagamento sem meio registrado, execuções concorrentes, mês fechado com nova tentativa após reabertura, três contas distintas e a fila do Financeiro. Cada recusa confere pagamentos, mensalidade, lançamentos, estados e auditoria antes e depois.

## `smoke-l04-pendencias.js` (L04 · Pendências por estorno e contato com o aluno)

Rode em base descartável semeada, com a API sobre ela. O smoke cria alunos "L04B" na Matriz com pacotes do Plano Trimestral iniciados há 45 dias e mensalidades do Plano Basico, estorna pagamentos pelo fluxo do sublote A e lê o SQLite só para conferir os efeitos.

```cmd
node tests\scripts\smoke-l04-pendencias.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre o e-mail opcional (normalizado, vazio, inválido recusado sem gravar, edição que mantém ou limpa), o pacote com cobertura proporcional ainda vigente (acesso `liberado_com_restricao`), encerrada e sem nenhum mês coberto (bloqueio com `cobertura_proporcional_encerrada`), a mensal com estorno parcial (bloqueio na hora), a lista, a ordem, o resumo e o filtro de pendências, permissões e escopo de Rede e Unidade, o registro de contato (WhatsApp, e-mail, canal inválido, aluno sem e-mail, outro aluno, outra unidade e operador de acesso, sempre sem gravar nas recusas) e a quitação, que encerra a pendência e preserva o histórico de contatos.

## `smoke-l04-estorno-baixa.js` (L04 · Estorno de baixa de conta)

Rode em base descartável semeada, com a API sobre ela. O smoke cria contas "L04C" na Matriz, dá baixa com e sem meio, solicita, autoriza e executa estornos de baixa, fecha e reabre o mês corrente, liga e desliga a opção de três contas e lê o SQLite só para conferir os efeitos.

```cmd
node tests\scripts\smoke-l04-estorno-baixa.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre a baixa com data, responsável e meio (inválido recusado sem baixar, conta criada já paga, meio opcional), a data estimada das contas pagas antes do sublote, a volta direta a pendente bloqueada, permissões por etapa e papel, conta pendente, sem motivo, de outra unidade ou derivada, pedido único (reenvio e concorrência), execução sem aprovação, autoaprovação, autorização externa (data anterior à baixa, registrador como autorizador, autorizador sem permissão), execução com a conta voltando a pendente sem lançamento inverso, repetição, nova baixa e novo pedido, mês fechado com nova tentativa após reabertura, três contas distintas e a fila do Financeiro. Cada recusa confere conta, estornos e auditoria antes e depois.

## `smoke-l04-fechamento.js` (L04 · Fechamento mensal com conferência por meio e ressalva)

Rode em base descartável semeada, com a API sobre ela. O smoke registra pagamentos, uma venda, baixas de contas e um estorno com devolução em outro meio no mês corrente da Matriz, e grava direto no SQLite um lançamento órfão em 03/2032 (mês sem uso nos demais smokes) para criar a divergência; ao final o lançamento é removido e o mês fica reaberto.

```cmd
node tests\scripts\smoke-l04-fechamento.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre a soma por meio (pagamento estornado fora da entrada, devolução em outro meio na saída, venda, baixas a receber e a pagar), o que entrou sem meio registrado, o isolamento da Filial, o bloqueio por divergência sem gravar, as recusas da ressalva (motivo, evidência, valor, responsável ausente ou sem acesso ao Financeiro), o Financeiro sem permissão de fechar, o fechamento com ressalva e sua auditoria, a trava de lançamentos no mês fechado, o histórico, a reabertura só pelo dono com motivo e o fechamento normal sem divergência.

## `smoke-l04-caixa.js` (L04 · Caixa do turno por operador)

Rode em base descartável semeada, com a API sobre ela. A base de desenvolvimento não exige caixa; o smoke liga a exigência na Matriz, abre, movimenta, encerra e confere caixas, registra pagamentos, uma venda e uma devolução e, ao final, desliga a exigência e deixa os caixas do smoke encerrados e conferidos.

```cmd
node tests\scripts\smoke-l04-caixa.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre a política só do dono, a recusa de pagamento e venda sem caixa (sem gravar nem baixar estoque), abertura e caixa duplicado, pagamento sem meio recusado com caixa, vínculo dos recebimentos, contagem cega no caixa atual, sangria acima do disponível, sem motivo ou no caixa de outra pessoa, devolução no caixa de quem executa, contagem incompleta, encerramento com diferença por meio (troco, recebimentos, reforço, sangria), recebimento após encerrar, reflexo no fechamento mensal, conferência (papel, explicação, repetição e autoconferência), caixa esquecido encerrado pelo gestor com motivo e auditoria, listagem por papel e isolamento da Filial.

## `smoke-l04-correcao-meio.js` (L04 · Correção do meio registrado)

Rode em base descartável semeada, com a API sobre ela. O smoke liga a exigência de caixa na Matriz para testar o recálculo e, ao final, desliga a exigência e deixa os caixas do smoke encerrados e conferidos. Usa julho de 2032 para o teste de mês fechado e reabre esse mês.

```cmd
node tests\scripts\smoke-l04-correcao-meio.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre a correção do meio de pagamento em caixa encerrado (recálculo, diferença zerada, histórico do recálculo, saída das divergências do fechamento e auditoria), a redistribuição dos meios de uma venda no mesmo total mantendo o caixa, a baixa de conta (troca de meio, registro sem meio com e sem evidência, conta pendente e conta derivada recusadas), as devoluções de estorno de pagamento e de venda, as recusas (recepção e gestor sem permissão, sem motivo, meio inválido, mesmo meio, tipo inválido, total diferente), o mês fechado (`423`), o histórico e o isolamento da Filial.

## `smoke-l04-estorno-baixa-ajuste.js` (L04 · Estorno de baixa em mês fechado)

Rode em base descartável semeada, com a API sobre ela. O smoke cria contas pagas com data em março e abril de 2021 (meses sem movimento), aprova os estornos, fecha esses meses e executa. Fecha e reabre o mês corrente para testar a trava. Ao final, reabre todos os meses que fechou.

```cmd
node tests\scripts\smoke-l04-estorno-baixa-ajuste.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Cobre a previsão do modo na fila, as recusas sem gravar (recepção, Filial, sem dizer se o valor continua devido, meio inválido, outro meio sem motivo, mês atual também fechado), o ajuste de uma despesa (baixa original intacta e marcada, ajuste invertido hoje no meio da baixa, vínculo ao pedido, auditoria, lista de contas), a conta estornada protegida (nova solicitação, correção do meio, ajuste derivado, repetição), a receita com valor devido em outro meio (nova conta pendente), a baixa sem meio, os números do mês atual (KPIs, conferência por meio, painel da Rede, com "Estornos e ajustes" fora das receitas e despesas e dentro do saldo), o mês fechado preservado e o mês aberto voltando a pendente como antes.

## `smoke-fin-telas-batem.js` (FIN-01 e FIN-03 · Telas do financeiro coerentes)

Rode em base descartável semeada, com a API sobre ela. No mês corrente da Matriz, registra um pagamento de mensalidade em Pix estornado e devolvido em Pix, uma venda em dinheiro e Pix e duas baixas de conta. O dinheiro que de fato ficou na unidade é R$ 25,00.

```cmd
node tests\scripts\smoke-fin-telas-batem.js --base-url=http://localhost:3001 --db=backend\academia.sqlite
```

Exige a mesma variação de R$ 25,00 na conferência por meio do fechamento, nos indicadores do Financeiro (lucro do mês) e no painel da Rede (saldo). Confere também que as receitas automáticas de mensalidade e de venda estão na categoria de receita da própria Rede ("Mensalidades" e "Vendas de produtos"), que nenhum lançamento antigo ficou com categoria de despesa, de outra Rede ou sem categoria, e que cada Rede tem uma única categoria de cada. No código anterior à correção, o smoke falha em 5 pontos (conferência em −R$ 75,00 contra +R$ 25,00 nas outras telas, e receitas em "Aluguel" ou sem categoria).

## `smoke-fin-11-12-datas.js` (FIN-11 e FIN-12 · Dia no fuso da academia e vencimento em mês fechado)

Rode em base descartável semeada, **sem** a API no ar: o smoke sobe a própria API (porta 3391, ou `--porta=`) com o relógio do Node simulado em janeiro e fevereiro de 2027, fora das datas do seed.

```cmd
node tests\scripts\smoke-fin-11-12-datas.js
```

- **FIN-11:** uma venda às 22h30 de 31/01/2027, no horário da academia (01/02 em UTC), fica com `data_operacao` 31/01, aparece no filtro de vendas do dia 31, entra na conferência de janeiro e não na de fevereiro, soma nos indicadores de janeiro e fecha o caixa do turno sem diferença. O `data_venda` continua guardando o instante em UTC.
- **FIN-12:** aluno com vencimento no dia 25 quita a primeira cobrança em janeiro. Em 03/02, com janeiro fechado, a cobrança do ciclo 25/01 a 24/02 é emitida com vencimento em 01/02 (primeiro dia aberto); a prévia informa `vencimento_original` 25/01, e o ciclo e o dia de vencimento do aluno não mudam. Com o mês aberto, nada é ajustado.

No código anterior à correção, o smoke falha em 10 dos 16 pontos (a venda vai para fevereiro e a emissão é recusada com `423 PERIODO_FECHADO`). No `smoke-sqlite.ps1` roda por último, porque fecha janeiro de 2027 na base.

## `smoke-fin-10-encargos-datas.js` (FIN-10 · Multa e juros por atraso)

Rode em base descartável semeada, **sem** a API no ar: o smoke sobe a própria API (porta 3392, ou `--porta=`) com o relógio do Node em março de 2027.

```cmd
node tests\scripts\smoke-fin-10-encargos-datas.js
```

- **Configuração:** vem desligada; só o dono e o admin da plataforma (conta master) alteram; multa acima de 2% e juros acima de 1% ao mês são recusados.
- **Cálculo:** cobrança vencida em 10/03 paga pela metade em 20/03: multa de 2% e juros de 1% ao mês por 10 dias, sobre o valor pago; a tela que mostrar outro valor é recusada (409 `ENCARGOS_ALTERADOS`). O encargo não abate a mensalidade.
- **Dispensa:** o restante pago em 25/03 com dispensa da recepção; sem motivo é recusado (422); com motivo fica registrado com o valor que seria cobrado.
- **Dinheiro:** o encargo vira receita em "Multas e juros", entra no caixa do turno, na conferência por meio (`encargos_entrada`) e nos indicadores (`encargos_recebidos`).
- **Estorno:** o pedido registra o valor integral recebido; devolver só a mensalidade é recusado; a execução cria duas contrapartidas (mensalidade e encargo) e o diagnóstico de consistência não acusa lançamento duplicado.
- **Separação:** com os juros desligados, só a multa é calculada.

No código anterior, o smoke para na configuração (rota inexistente). No `smoke-sqlite.ps1` roda depois do `smoke-fin-11-12-datas`.

## `smoke-politicas-datas.js` (Políticas da unidade)

Rode em base descartável semeada, **sem** a API no ar: o smoke sobe a própria API (porta 3393, ou `--porta=`) com o relógio do Node em abril de 2027.

```cmd
node tests\scripts\smoke-politicas-datas.js
```

Confere o catálogo e os padrões (iguais à regra anterior), que só o dono e o admin da plataforma (conta master) alteram, e os limites; a tolerância de atraso e o modo "deixar entrar e avisar" no acesso; o desconto máximo do admin (o dono sem limite); a diferença de caixa tolerada (R$ 0,50 a menos sem diferença, R$ 2,00 com); o troco sugerido; o prazo para pedir estorno de venda e de pagamento; e telefone e e-mail obrigatórios no cadastro e na edição. No fim, devolve as políticas ao padrão. No `smoke-sqlite.ps1` roda depois do `smoke-fin-10-encargos-datas`.

## `smoke-politicas-lote2-datas.js` (Políticas da unidade, 2º lote, parte A)

Rode em base descartável semeada, **sem** a API no ar: o smoke sobe a própria API (porta 3394, ou `--porta=`) com o relógio do Node em maio de 2027.

```cmd
node tests\scripts\smoke-politicas-lote2-datas.js
```

Confere a validação da fidelidade e do horário no plano; a entrada pelo horário do plano (dentro da faixa entra; no fim da faixa, antes do início do sábado e no domingo é barrada, com a faixa do dia) e a liberação manual fora do horário; e o proporcional da primeira matrícula desligado (mês cheio, vencimento no dia da matrícula) e ligado de novo.

## `smoke-politicas-lote2b-datas.js` (Políticas da unidade, 2º lote, parte B: cancelamento e trancamento)

Rode em base descartável semeada, **sem** a API no ar: o smoke sobe a própria API (porta 3395, ou `--porta=`) com o relógio do Node entre julho e setembro de 2027.

```cmd
node tests\scripts\smoke-politicas-lote2b-datas.js
```

Confere o cancelamento com aviso prévio (pedido com menos dias que o aviso cobra o próximo ciclo) e multa de fidelidade (percentual das mensalidades que faltam, como cobrança avulsa paga na recepção, na categoria "Multa de cancelamento"), a entrada até o fim do último ciclo cobrado e o aluno inativo no dia seguinte, a recusa de ciclo novo depois do cancelamento, o pedido da recepção e a decisão do gestor (recepção não aprova, recusa exige motivo, pedido decidido não muda, um pedido pendente por aluno), e o trancamento (mínimo por pedido, máximo por ano, início no passado, aluno em atraso, ciclo e vencimento adiados, entrada barrada no período). A tela tem o teste `tests/e2e/playwright/contrato.spec.js`.

## `smoke-fin-09-contas-pagar.js` (Contas a pagar)

Base descartável com a API no ar. Confere fornecedor, parcelas (centavos e fim de mês), recorrência (sem duplicar, sem recriar mês apagado, duas execuções ao mesmo tempo), reajuste, encerramento, limites das faixas de atraso, comprovante (tipo pelo conteúdo, sessão e unidade) e mês fechado.

## `smoke-relatorios.js` (Relatórios)

Só lê, e aceita qualquer base, inclusive o ano fictício (`--de=` e `--ate=`). Confere a permissão de cada relatório por perfil e que os totais batem com o Dashboard Financeiro e com o banco, na Matriz e na Filial.

## `smoke-rotinas.js` (Rotinas e backup)

A API e o smoke precisam da mesma `BACKUP_DIR` e de `ROTINAS_DESATIVADAS=true`. Confere a retenção 7/4/12, a cópia restaurada com as mesmas linhas, arquivo corrompido, segunda cópia cifrada (sem senha, senha errada e arquivo alterado), execução única com duas APIs, três tentativas e o aviso de falha.

## `smoke-bloco2.js` (Login, minha conta, conta master, unidades e rotinas novas)

Base descartável com a API no ar. Confere o limite de tentativas (inclusive 25 ao mesmo tempo), sessões, troca de senha e senha temporária, motivo da conta master em todas as rotas de dinheiro, liberação manual, criação de unidade, conferência do caixa, verificação dos logs, paginação e o que o operador de acesso não vê.

## `smoke-integracoes.js` (Central de integrações)

Base descartável com a API no ar. Confere permissões, chave do equipamento, credenciais e autorização do aluno, 12 reenvios ao mesmo tempo da mesma passagem, teste sem virar entrada, regras da unidade e isolamento. Com `--base-url-2=`, divide os pedidos entre duas APIs.

## `smoke-programa-local.js` (Entrada sem internet)

Base descartável com a API no ar. Usa o programa local de verdade (`desktop/local`), com internet e relógio simulados: queda, resposta perdida, reenvio sem duplicar, limite de 24 horas, relógio atrasado, banco local com defeito, chave cancelada, isolamento e o que não pode sair para a recepção.

O aplicativo em si tem testes próprios: `npm --prefix desktop install`, `npm run build:frontend` e `npm run desktop:teste`.

## `carga.js` e `aparelho-minimo.js` (Metas do ADR-008)

```cmd
node tests\scripts\carga.js --base-url=http://localhost:3001 --usuarios=50 --segundos=60
node tests\scripts\aparelho-minimo.js --url=http://localhost:8080
```

O primeiro simula 50 pessoas no balcão e grava entradas e contatos: use base descartável, de preferência com o ano fictício. O segundo mede o sistema publicado (`npm run build:frontend` e `npm run start:publicado`) numa tela de 360 px, com processador 4 vezes mais lento e 4G lento. Os dois saem com erro fora da meta. O peso das telas é conferido em todo `npm run build:frontend`.

## `smoke-concorrencia.js` (Duas APIs no mesmo banco)

Reenvio do mesmo pagamento, saldo, último item do estoque, cobrança do ciclo e caixa, com pedidos simultâneos. Com `--base-url-2=`, divide os pedidos entre duas APIs.

Os seis usam `tests/scripts/lib/smoke.js` e rodam no `smoke-sqlite.ps1`.

## `smoke-postgres.js` (A suíte no PostgreSQL)

```cmd
set "PG_ADMIN_URL=postgresql://postgres:<senha>@localhost:5432/postgres"
node tests\scripts\smoke-postgres.js
```

Precisa de um PostgreSQL local, de teste, e do `pg_dump` (`PG_BIN_DIR`). Cria bancos `gym_smoke_*`, roda as migrações, compara o esquema com o SQLite (`smoke-postgres-esquema.js`), sobe duas APIs, roda a suíte e apaga os bancos. Aceita nomes de smokes para rodar só alguns; `smoke-l02` e `smoke-l04-integridade` dependem do `smoke-identidade`. `lib/usar-postgres.js` faz os testes que liam o SQLite direto lerem o PostgreSQL.

## `smoke-l04-estorno-venda-datas.js` (L04 · Períodos, data operacional e rollback)

Roda em processo, sobre o SQLite da cópia descartável semeada, e controla só o relógio de negócio (como o `smoke-l02-ciclos.js`). Usa os anos de 2030 e 2031 e grava fechamentos e datas de venda direto na base.

```cmd
node tests\scripts\smoke-l04-estorno-venda-datas.js
```

Cobre mês da venda fechado, mês do estorno fechado, mês do lançamento original gravado em UTC, nova tentativa com a mesma aprovação após reabertura, virada do dia e do mês em Brasília (22h–24h, quando a data em UTC já é o dia seguinte), rollback completo quando a última gravação da transação falha, venda sem receita original ativa no escopo (excluída ou em outra unidade: `409 VENDA_SEM_RECEITA_ORIGINAL`, sem contrapartida nem evento de execução, e execução após a conciliação) e a data da autorização externa: limites da janela por minuto, data e hora inexistentes, um minuto antes da venda, horário futuro, autorização válida anterior à abertura do pedido e venda legada só com data (dia anterior recusado; mesmo dia e dia seguinte aceitos até o minuto do registro, sem horário gravado na venda).

## `ui-l04-estorno-venda.py` (L04 · Estorno de venda pela tela)

Playwright para Python. Com a API em `localhost:3001` e o frontend em `localhost:5173` sobre base descartável, o atendente solicita pela tela de Vendas, registra a autorização que o gestor deu por WhatsApp e executa; o gestor aprova no sistema outro pedido e vê bloqueada a aprovação do próprio; o dono liga a opção de três contas na aba Financeiro → Estornos de venda e o atendente deixa de poder executar o próprio pedido. Cobre a recusa sem motivo, a lista de autorizadores sem a própria conta, a origem da autorização e quem atuou em cada etapa, a quantidade acima da vendida, a mensagem de período fechado com a aprovação preservada, a execução após reabertura e a visão no celular. Os prints vão para `test-results/ui-l04-estorno` (variável `GS_SHOTS`).

```cmd
python tests\scripts\ui-l04-estorno-venda.py
```
