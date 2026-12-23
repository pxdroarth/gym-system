# Gym System · Decisões de 03/12/2026, propostas de ADR-007 e ADR-008 e lacunas do financeiro

Registro das decisões que o dono descreveu em 03/12/2026 e que ainda não constavam da documentação do projeto. A parte 1 registra as decisões com as palavras do dono. A parte 1.1 e as partes 2 e 3 são do Claude: notas, perguntas e propostas para revisão: só valem depois de aprovadas e incorporadas às [diretrizes de arquitetura](gym-system-diretrizes-arquitetura-em-avaliacao.md).

## 1. Decisões do dono (03/12/2026)

Esta parte registra só o que o dono disse, com as palavras dele. Notas e perguntas do Claude ficam na parte 1.1.

### Banco de dados

- O SQLite continua no desenvolvimento local, porque é muito mais fácil alterar tabelas e usar migrations nele do que no PostgreSQL, já que o ambiente é local.
- O sistema vai usar PostgreSQL e Supabase.
- O SQLite **não sai do sistema como um todo**: ele é usado numa parte do sistema. O sistema funciona tanto localmente quanto na web e tem um SQLite próprio para guardar as informações de que precisa. Ele recolhe informações da API e grava num banco local. Outras informações são guardadas localmente, com uma rotina rodando, para que, se o sistema ficar offline, não perca a disponibilidade e mantenha a tríade da segurança da informação ("disponibilidade, integridade e a outra").
- Depois da troca para o PostgreSQL, a IA vai popular o banco com dados fictícios de pelo menos um ano de utilização do sistema: mensalidades, vendas, contas a pagar e a receber. As auditorias terão dinheiro faltando de propósito, para verificar se estão batendo corretamente.

### Topologia

- O sistema é multi-tenant e funciona também como um ERP da própria academia. Serve a múltiplas funções, não só a liberação do aluno e o pagamento das mensalidades.
- Há uma API local e uma API web. A API web vai rodar múltiplos serviços e rotinas.

### Rotinas

O dono acredita em usar `node-cron`. Algumas rotinas são necessárias para a funcionalidade do sistema, e outras rodam em determinado tempo, dia, data ou mês. Rotinas citadas:

- Verificação de integridade sobre o acesso à biometria: verificar se realmente está consultando o aluno correto via ID, com separação de matrizes, de afazeres.
- Backups automatizados com rollbacks programados.
- Verificação de caixa e de fluxo.
- Determinação de caixa por usuário.
- Separar o usuário por ações.
- Verificação de logs.
- Múltiplas outras rotinas.

### Testes

- Testes próprios para os jobs.
- Testes de carga e outros, de caixa preta e de caixa branca.
- Verificação de peso e de funcionalidade mínima.
- Determinação mínima de dispositivo para o sistema, para manter a mesma qualidade de utilização, fluidez e rapidez em plataformas diferentes, com um piso fixo para o sistema manter o padrão.
- O teto de peso do frontend deve ser maior que os 200 KB propostos, porque ainda faltam muitas telas a implementar: toast notifications, muitas notificações, muitos alertas e muitos modais.
- Tudo será paginado e bem filtrado, para evitar tanto o retorno mais lento da API quanto o peso no frontend.

### Cobrança e encargos (07/12/2026)

- FIN-10: os encargos por atraso são configuráveis por unidade. A recepção pode dispensar a multa e os juros de um pagamento. O encargo entra como receita separada, fora da mensalidade.
- Em pagamento parcial com atraso, o encargo é calculado sobre o valor pago.
- (08/12/2026) Os juros são habilitáveis ou não. Não aplicar licença aberta (MIT) no Gym System nem no PDV.
- (08/12/2026) Criar uma parte de configurações do sistema com múltiplas abas, para deixar modificável e alterável por quem precisa operar.
- (09/12/2026) Adicionar nas configurações políticas alteráveis, que podem mudar de acordo com o que o dono deseja: múltiplas políticas, além das configurações da própria aplicação, como outros sistemas têm. Primeiro lote escolhido: tolerância de atraso; bloquear ou só avisar o inadimplente; horário de acesso por plano; fidelidade e multa; trancamento; aviso prévio de cancelamento; pró-rata na 1ª matrícula; desconto máximo por perfil; diferença de caixa tolerada; prazo para pedir estorno; troco inicial padrão; campos obrigatórios; aviso de vencimento.
- (10/12/2026) Enquanto não há versão final do app, a validação não precisa ser feita a cada entrega: commits normais, e os testes e a validação só no fechamento de cada bloco, para economizar tempo.
- (10/12/2026) Regras do 2º lote de políticas: horário de acesso por plano em faixas por dia da semana; aluno fora do horário do plano é barrado; multa de fidelidade em percentual das mensalidades que faltam; duração da fidelidade e percentual da multa em cada plano; trancamento adia o vencimento, sem taxa; aviso prévio de cancelamento de N dias antes do vencimento; cancelamento e trancamento: a recepção pede e o gestor aprova; com o pró-rata da 1ª matrícula desligado, cobra o mês cheio e o vencimento passa a ser o dia da matrícula.
- (10/12/2026) Regras da parte B (cancelamento e trancamento): no cancelamento, o aluno entra até o fim do último ciclo cobrado; a multa de fidelidade vira cobrança no aluno, paga na recepção; trancamento de no mínimo 7 dias e no máximo 60 por ano; só pode trancar quem está em dia, sem atraso.
- (10/12/2026) Quer uma conta master: o admin da plataforma altera tudo nas configurações (políticas, encargos, caixa e estornos) de qualquer unidade, com registro na auditoria.
- (16/12/2026) A conta master ainda não deixava acessar muita coisa (estornos, caixa): o admin da plataforma passa a ter acesso a tudo. Configurações saem do menu lateral para uma engrenagem no topo, e o menu é agrupado em subabas.
- (22/12/2026) Organizar um bloco grande de alterações e aplicar. Entram as quatro partes: listas rápidas, relatórios, contas a pagar completas e rotinas com backup. A troca para PostgreSQL também entra neste bloco.
- (22/12/2026) A entrada do aluno grava o operador que registrou. O operador de acesso fica bloqueado em vendas, produtos e planos, na tela e na API.
- (22/12/2026) Fazer blocos com as partes que faltam e um checklist do que não foi decidido: ver [blocos-e-checklist.md](blocos-e-checklist.md). Ordem dos blocos aprovada: piloto no ar, livro-razão, Matriz e Filial, assinatura do SaaS, recorrência, catraca e fechamento. O piloto vai ao ar antes de cobrar pelo SaaS.
- (22/12/2026) A segunda cópia do backup, criptografada, fica no Google Drive ou OneDrive. Rotina que falhar avisa na tela, ao entrar com a conta master, e por WhatsApp.
- (22/12/2026) Aprovou as sugestões dos itens 1.1 a 1.3 e 1.6 a 1.10 do checklist: contas a pagar e relatórios como foram feitos; o Financeiro cria conta e dá baixa; restauração automática só em banco de teste, produção só com ordem dele; juros por dia de atraso (1/30 do mês); teto de 2% de multa e 1% ao mês; o estorno devolve também multa e juros; metas de desempenho e aparelho mínimo como metas a medir.
- (22/12/2026) Não tem academia piloto, cliente, domínio nem e-mail. O bloco 2 vira uma demonstração no ar com dados fictícios.
- (22/12/2026) A conta master informa o motivo antes de ver o dinheiro de uma academia. Segundo fator no login: depois. Gestor e recepção podem liberar a entrada na mão, com motivo.
- (22/12/2026) O gestor vê só os relatórios de operação. O admin fica quase igual ao dono, como está. Só dono e master criam unidade.
- (22/12/2026) Ideia nova vai para a lista de depois. Conferência diária do caixa e verificação de logs entram no bloco 2. Monitoramento: verificação simples com aviso.
- (22/12/2026) TypeScript e NestJS: "só se ela tirar lags ou possíveis bugs, deixar código mais fácil de reutilizar, ler, comentar, descrever, se tiver ganho real".
- (22/12/2026) "Separação de matrizes, de afazeres" quer dizer separar por academia e unidade, e tarefas por pessoa.
- (22/12/2026) Tirar do Financeiro a barra de abas que repetia o menu lateral.
- (22/12/2026) Quer uma central de integrações: um encaixe universal onde a academia adiciona, monitora e verifica os equipamentos (catracas com chave, outras com TCP/IP, cartão de acesso, facial e digital), vê se o aluno já tem a biometria coletada, testa a facial e a digital, e escolhe nas configurações o que deixa ligado. Entra no bloco 2, com catraca simulada.
- (22/12/2026) Quer um produto pronto: terminar o que faltava do bloco 1 e fazer o bloco 2 inteiro.
- (22/12/2026) Colocar no projeto a skill de auditoria de segurança da Cloudflare e verificar a segurança no fim do bloco 2.
- (23/12/2026) Fazer o empacotamento Electron "pra o que precisa, porque vai ser um app meio hospedado e meio web, como conversamos".
- A fidelidade pode existir ou não, conforme a academia. Exemplo do dono: numa academia que ele frequenta não há fidelidade; a recorrência é cobrada automaticamente e só funciona via cartão, informado na hora da assinatura.

## 1.1. Notas e perguntas do Claude (não são decisões)

- **FIN-10, suposições do Claude de 08/12/2026, confirmadas pelo dono em 22/12/2026.** Juros proporcionais por dia (1/30 do percentual mensal por dia de atraso); limites de 2% para a multa e 1% ao mês para os juros, que a unidade pode baixar e não subir; o estorno do pagamento devolve também multa e juros.
- **Políticas da unidade, divisão do Claude (09/12/2026).** Entregues primeiro as políticas que só parametrizam regras que já existem, com padrão igual ao comportamento anterior. Ficam para um segundo lote, porque criam funções novas e pedem regras do dono: horário de acesso por plano, fidelidade e multa, trancamento, aviso prévio de cancelamento e pró-rata da 1ª matrícula (o que cobrar quando desligado). Campos obrigatórios cobrem telefone e e-mail; CPF e atestado não existem no cadastro.
- **Relação com decisões anteriores.** O uso do SQLite no desenvolvimento e a migração depois do L05 estão no ADR-004. As APIs local e web estão no ADR-001. O ano de dados fictícios corresponde ao L07.1.
- **Tríade.** A terceira ponta citada ("a outra") é a confidencialidade.
- **Pendências do combinado, conferidas pelo Claude em 22/12/2026 e resolvidas no bloco 2 (23/12/2026).** Paginação no servidor em produtos, planos, plano de contas, usuários e pendências; rotinas de conferência do caixa e de logs; carga, peso das telas e aparelho mínimo medidos. O aviso por WhatsApp continua esperando o conector (bloco 5).
- **Central de integrações, escolhas do Claude (23/12/2026), a confirmar pelo dono.** (a) Rosto e digital ficam no equipamento; o sistema guarda só "tem ou não tem", a data, quem cadastrou e a autorização do aluno, que é obrigatória. (b) Admin e dono cadastram equipamento; recepção e gestor cadastram a facial, a digital, o cartão e o QR do aluno; só dono e conta master mudam as regras. (c) A saída é sempre liberada. (d) Cada aluno tem uma credencial de cada tipo. (e) Equipamento só com TCP/IP fica cadastrado, mas só funciona com o programa local do bloco 7, porque a API na nuvem não alcança o IP da academia.
- **Operador de acesso, escolha do Claude (23/12/2026), a confirmar pelo dono.** A auditoria mostrou que ele lia mensalidades e pagamentos pela API. Foi bloqueado, seguindo a decisão de 22/12 sobre vendas, produtos e planos.
- **Aplicativo da recepção, escolhas do Claude (23/12/2026), a confirmar pelo dono.** (a) O aplicativo é só do computador da recepção; os outros continuam no navegador. (b) A central manda a decisão pronta de cada aluno para hoje e amanhã, então a regra de acesso continua escrita uma vez só (ADR-001) e nenhum valor sai para a recepção. (c) Sem internet, o registro mostra o nome de quem estava no sistema ou o digitado na hora, marcado "(sem internet)", porque não há login para conferir. (d) Vencidas as 24 horas, as decisões e os cartões são apagados; os nomes ficam mais 7 dias só para a liberação com motivo. (e) O programa local roda dentro do aplicativo, que abre com o Windows, e não como serviço (regra 7 da proposta do ADR-007): instala sem administrador. Vira serviço se um computador dedicado for escolhido (item 7.4). (f) Os cartões passaram a ter uma chave por unidade; os cadastrados antes continuam valendo e entram na cópia local depois de passar uma vez com internet.
- **Versão.** O sistema passou a se chamar `0.9.0-alpha`, proposta do Claude de 22/12/2026, ainda sem resposta do dono.
- **Senhas novas** têm no mínimo 8 caracteres e não podem ser das mais comuns. O login trava por 15 minutos depois de 5 erros na mesma conta e endereço.
- **TypeScript e NestJS, avaliação do Claude (proposta).** Não reduzem travamentos. O TypeScript acusa erros de tipo antes de rodar e facilita ler e reutilizar, e pode entrar aos poucos. O NestJS reescreve as rotas e traz menos ganho. Proposta: testar o TypeScript num módulo e decidir pelo resultado.
- **Pergunta ao dono: escopo do offline.** As decisões de 20/11/2026 deixam vendas, caixa e financeiro só na API central, e o offline vale apenas para o acesso (ADR-003). Se a recepção também precisar vender e receber sem internet, é necessário um ADR próprio, cobrindo sincronização de caixa, estoque e pagamentos e o tratamento de conflitos.
- **Diferenças entre as propostas abaixo e o que o dono disse.** A parte 2 propõe fila de jobs no PostgreSQL em vez de `node-cron` puro, e restauração automática só em ambiente isolado em vez de rollback programado na produção. São sugestões para o dono avaliar.

## 2. Proposta do Claude · ADR-007 · Rotinas agendadas e operação

**Estado:** proposta do Claude. Aprovada pelo dono em 22/12/2026 só a regra 6 (restauração automática apenas em banco de teste). Rotinas de backup, consistência e contas recorrentes entregues no bloco 1; o restante segue como proposta.

### Onde cada coisa roda

| Item | Onde | Tipo |
| --- | --- | --- |
| Caixa por usuário, separação por ações (RBAC), trava de período | API central, a cada requisição | Regra de negócio (já existe: L02, L04 E). Não vira rotina. |
| Conferência diária: soma dos caixas × conferência por meio × lançamentos | API central | Rotina diária, por unidade |
| Diagnóstico de consistência (`ConsistencyDiagnosticService`) | API central | Rotina noturna, por rede |
| Verificação de logs (padrões fora do normal, falhas de login, ações fora do horário) | API central | Rotina diária |
| Backup do PostgreSQL | API central | Diário, com retenção 7/4/12 (ADR-006) |
| Teste de restauração | Ambiente isolado | Semanal ou mensal. Nunca sobrescreve a produção. |
| Integridade do acesso: credencial do equipamento × aluno × rede e unidade | API local, comparando com a central | Diária e após cada sincronização |
| Busca de atualizações na central; envio das entradas em lote | API local | A cada poucos minutos (ADR-003) |
| Expurgo da cópia local vencida (mais de 24 h sem sincronizar) | API local | Contínuo |
| Backup do SQLite local | API local | Diário (ADR-006) |

### Regras propostas

1. **Execução única.** A API central roda em várias réplicas (ADR-001), e o `node-cron` dentro do processo rodaria cada rotina uma vez por réplica. Proposta: uma fila de jobs no próprio PostgreSQL, como o pg-boss, ou o `pg_cron` do Supabase para as rotinas simples. Assim, uma única execução por agendamento, com nova tentativa e histórico, sem banco adicional.
2. **Idempotência.** Rodar a mesma rotina duas vezes produz o mesmo efeito que rodar uma vez.
3. **Escopo.** A rotina percorre rede por rede e unidade por unidade. A falha em uma não interrompe as outras.
4. **Registro.** Cada execução grava início, fim, situação, escopo e resultado (por exemplo, "2 diferenças de caixa encontradas").
5. **Alerta.** Rotina que falha ou que não roda no horário gera alerta (L15; Grafana ou Zabbix).
6. **Rollback.** O restore automático só vai para um ambiente isolado, para provar que o backup funciona. Voltar a produção a um ponto anterior é decisão humana, registrada e auditada, porque descarta o que aconteceu depois.
7. **API local como serviço.** No Windows, a API local roda como serviço do sistema (NSSM ou node-windows) e volta sozinha após reiniciar.
8. **Confidencialidade local.** O SQLite local guarda só o necessário para decidir o acesso: aluno, credencial, validade da cobertura e situação. Fica criptografado (SQLCipher ou BitLocker). Os templates de biometria ficam no equipamento, por serem dado sensível (LGPD). O dispositivo tem credencial própria e revogável (L20).

**Lotes afetados:** L13 (fila sobre PostgreSQL), L14 (backup e restauração), L15 (alertas), L20 e L21 (API local).

## 3. Proposta do Claude · ADR-008 · Piso de qualidade e testes

**Estado:** metas e aparelho mínimo aprovados pelo dono em 22/12/2026 como metas a medir. As metas e o piso de dispositivo são estimativas iniciais do Claude, para medir e ajustar; o único valor medido é a linha de base abaixo.

### Linha de base medida (03/12/2026, `main` em `a995a01`)

| Item | Tamanho | Compactado (gzip) |
| --- | --- | --- |
| JavaScript inicial (`index-*.js`) | 572 KB | 165 KB |
| Gráficos (`MovementChartContent-*.js`, arquivo separado) | 345 KB | 101 KB |
| CSS | 97 KB | 17 KB |
| Build completo (`dist`) | 3,3 MB | — |

### Tipos de teste

| Tipo | O que verifica | Ferramenta proposta | Onde roda |
| --- | --- | --- | --- |
| Caixa preta | Comportamento visto de fora: telas e API | Playwright e smokes (já existem) | CI a cada PR |
| Caixa branca | Lógica interna e cobertura dos caminhos | Testes de unidade com cobertura (`node:test` + `c8`) nos serviços financeiros e na regra de acesso | CI a cada PR |
| Rotinas | Idempotência (rodar duas vezes), concorrência (duas réplicas), falha e alerta, relógio controlado | Mesmo padrão do `smoke-l02-ciclos` (relógio de negócio) | CI |
| Auditorias | Gabarito de divergências: a auditoria acusa exatamente as falhas inseridas, nem mais nem menos | Gerador do L07.1 com semente fixa | CI ou rodada noturna |
| Carga | Tempo de resposta e erros sob uso simultâneo | k6 (scripts em JavaScript) | Ambiente de homologação, antes de cada versão |
| Peso | Tamanho do frontend não ultrapassa o orçamento | Verificação de tamanho no build | CI a cada PR |
| Desempenho de tela | Tempo de carregamento e de resposta no dispositivo do piso | Lighthouse CI e Playwright com CPU e rede reduzidas | CI a cada PR |
| Funcionalidade mínima | A jornada principal funciona no dispositivo do piso | `jornada-piloto.spec.js` com emulação do piso | CI |

### Metas iniciais propostas

- **API central:** leituras com p95 abaixo de 300 ms e gravações com p95 abaixo de 800 ms, com 50 usuários simultâneos por rede; erro abaixo de 0,1 %.
- **Decisão de acesso na API local:** abaixo de 500 ms do pedido do equipamento até a resposta, com ou sem internet.
- **Frontend (revisado após a decisão do dono de subir o teto):** o orçamento se divide em duas partes.
  - **Carga inicial:** JavaScript até 300 KB compactado (hoje em 165 KB), com folga para toasts, notificações, alertas e componentes comuns.
  - **Cada tela ou módulo:** até 150 KB compactado, carregado sob demanda ao abrir a tela, como já acontece com os gráficos. O total do sistema não tem teto; cresce com as telas.
  - Tela principal utilizável em até 3 s no dispositivo do piso, em rede 4G.

### Paginação e filtros (decisão do dono; detalhes propostos pelo Claude)

**Padrão proposto para toda listagem:**

- Paginação no servidor com `pagina` e `limite`: padrão de 20 itens e máximo de 100. Esse padrão já existe em `AccessDeviceService.js`. As contas financeiras usam `page` e `perPage`; vale unificar os nomes.
- Resposta com `data`, `total`, `pagina` e `limite`, para a tela montar a navegação.
- Filtros e ordenação feitos no SQL, nunca no navegador depois de baixar tudo.
- Índice no banco para cada filtro usado nas telas, como data, aluno, situação e meio.
- Exportação (CSV, planilha, relatório do L22) gerada como job em segundo plano, não pela listagem paginada.
- Teste de carga das listagens com o ano de dados fictícios do L07.1.

**Lacunas encontradas no código (03/12/2026, `main` em `a995a01`):**

| Listagem | Situação |
| --- | --- |
| `GET /acessos` (`routes/acessos.js:11-25`) | Devolve todas as entradas da unidade, sem limite. É a tabela que mais cresce. |
| `GET /pagamentos` (`routes/pagamentos.js:125-140`) | Devolve todos os pagamentos da unidade, sem limite. |
| `GET /mensalidades`, `/mensalidades/alunos`, `/mensalidades/vigentes` | Sem paginação. |
| `GET /produtos`, `/planos`, `/plano-contas`, `/usuarios-internos` | Sem paginação. São listas menores, mas crescem por unidade. |
| Fila de estornos (venda, pagamento, baixa), pendências e correções de meio | Cortadas em 200 itens fixos, sem página seguinte. Acima de 200, o restante não aparece. |
| `GET /alunos/pesquisa`, `/contas-financeiras`, `/vendas-produtos`, `/audit-logs`, `/acessos/aluno/:id` | Já paginadas. |

### Piso de dispositivo proposto

| Uso | Mínimo proposto |
| --- | --- |
| Computador da recepção | Windows 10 ou 11, 4 GB de RAM (8 GB recomendado), processador de 2 núcleos, SSD, Chrome ou Edge nas duas últimas versões |
| Celular | Android 10 ou mais novo com 3 GB de RAM, ou iPhone com iOS 15 ou mais novo; tela a partir de 360 px de largura |
| Máquina da API local | A mesma do computador da recepção, ou um mini-PC dedicado, sempre ligado, com Windows como serviço |
| Rede | 10 Mbps na academia; o acesso continua sem internet por até 24 h (ADR-003) |

**Regra proposta:** uma mudança que faça o piso falhar (orçamento de peso, tempo de tela ou jornada no dispositivo emulado) não entra na `main`, do mesmo jeito que um teste quebrado.

**Lotes afetados:** L05 (jornada no piso), L07.1 (gabarito de auditoria), L13 (carga sobre PostgreSQL), L15 (homologação e monitoramento).

## 4. Lacunas do financeiro (diagnóstico do Claude, confirmado pelo dono em 03/12/2026)

Diagnóstico feito na `main` em `a995a01`. O dono revisou os itens e confirmou que estão corretos. A ordem de correção da seção 4.3 é proposta do Claude.

### 4.1. Críticas: números errados ou divergentes

| ID | Lacuna | Evidência | Efeito |
| --- | --- | --- | --- |
| FIN-01 | Cada tela aplica uma regra diferente ao estorno de pagamento. A conferência exclui o pagamento estornado da entrada **e** soma a devolução na saída. Os indicadores mantêm o pagamento como receita e contam o estorno como "despesa paga". O painel da Rede soma `conta_financeira` por outro caminho. | `ConferenciaMeiosService.js` (filtro `estornado_em IS NULL`); `FinanceiroKpiService.js:17-28`; `ReversaoControladaService.criarLancamentoInverso`; `TenantDashboardService.js` | A conferência fica negativa pelo valor devolvido (achado 1 do L05). Receita e despesa ficam infladas nos indicadores. As três telas mostram números diferentes para o mesmo dinheiro. |
| FIN-02 | Valores em `REAL` (ponto flutuante) em mensalidade, pagamento, conta financeira e venda. Só as tabelas novas (caixa, meios da venda, devoluções) usam centavos inteiros. | `ensureSchema.js:958`, `977`, `1019`, `1032` | Diferenças de arredondamento em somas grandes; conversões com `ROUND(... * 100)` espalhadas pelo código. |
| FIN-03 | Categoria da receita de mensalidade fixa em `plano_contas_id: 1`. Como o plano de contas é por rede, as demais redes ficam com a receita sem categoria. | `FinanceiroService.js:150`; `MensalidadeService.js:805`; `categoriaDaRede` em `FinanceiroService.js:47` | Relatórios por categoria saem errados em todas as redes, menos na dona da categoria 1. |
| FIN-04 | Mensalidades pagas no modelo antigo usam `updated_at` como data do pagamento. | `FinanceiroKpiService.js:44` | Editar uma mensalidade antiga muda o mês em que a receita aparece. |

### 4.2. Estruturais: o que falta para um financeiro completo

| ID | Lacuna | Situação atual |
| --- | --- | --- |
| FIN-05 | **Sem livro-razão.** Não existe um registro único e imutável de movimentos de dinheiro do qual todos os relatórios derivem. | A verdade está espalhada entre `pagamento`, `mensalidade.status`, `conta_financeira`, `venda_pagamento`, `pagamento_devolucao` e `caixa_movimento`, com reconciliação complexa (`FinanceiroService.js:121-195`). |
| FIN-06 | **Sem separação entre regime de caixa e de competência.** | Os relatórios misturam vencimento, data de pagamento e data de lançamento. Não há base para DRE (lucro por competência) nem para fluxo de caixa correto. |
| FIN-07 | **Cartão tratado como dinheiro à vista.** | Sem taxa da operadora, sem prazo de repasse e sem parcelamento. O "repasse a receber da operadora" da decisão 6 de 16/11/2026 não foi implementado. Receita e saldo ficam acima do que cai no banco. |
| FIN-08 | **Sem conciliação bancária.** | A conferência compara o sistema com ele mesmo. Não há importação de extrato (OFX ou CSV) para casar Pix, transferências e repasses. |
| FIN-09 | **Contas a pagar básicas.** | Sem fornecedor, parcelas, recorrência (aluguel lançado à mão todo mês), anexo de comprovante e relatório de vencidas por faixa de atraso. |
| FIN-10 | **Atraso sem encargos.** | A tolerância zero bloqueia a entrada, mas não há multa nem juros. **Decidido pelo dono (07 e 08/12/2026):** configurável por unidade, multa e juros ligam separadamente; ver seção 1 e requisitos. |

### 4.2.1. Achados do L07.1 (07/12/2026, diagnóstico do Claude; regras decididas pelo dono no mesmo dia)

Encontrados ao gerar o ano fictício (ver [l07-1-dados-ficticios.md](l07-1-dados-ficticios.md)).

| ID | Lacuna | Evidência | Efeito | Decisão |
| --- | --- | --- | --- | --- |
| FIN-11 | O "hoje" do negócio é calculado em UTC em vários pontos, e não no horário da academia. | `VendaService.js` (data da venda), `CoberturaService`, `ConsistencyDiagnosticService`, `MensalidadeService.js:162`, `ReversaoControladaService.js:97` e `:389`, `VinculoService`, `routes/alunos.js:358` | Depois das 21h (horário de Brasília), a operação cai no dia seguinte; no último dia do mês, cai no mês seguinte e pode ir para um período já fechado ou ficar fora da conferência do caixa do dia. | **Decidido pelo dono (07/12/2026):** usar o fuso da academia em todos os pontos. |
| FIN-12 | Cobrança do ciclo seguinte recusada quando o vencimento proposto cai em mês fechado. | `POST /mensalidades/padrao` responde `423 PERIODO_FECHADO`; 2 casos no ano gerado (gabarito, `achados.cobranca_bloqueada_mes_fechado`) | Aluno que quita com atraso depois do fechamento fica sem a cobrança seguinte, e a recepção não tem como emitir. | **Decidido pelo dono (07/12/2026):** vencer no primeiro dia do primeiro mês aberto, sem mudar o ciclo nem o dia de vencimento do aluno. |

### 4.3. Ordem de correção proposta

1. **Imediato (pilha atual):** corrigir FIN-01 na conferência; corrigir FIN-03 (categoria da própria rede); criar o teste "as telas batem entre si", que roda a jornada do piloto e exige o mesmo número na conferência, nos indicadores, no painel da Rede e na soma dos caixas. **Integrado em 07/12/2026** (`62bf067`, PR #16), com o `smoke-fin-telas-batem`. A FIN-03 também cobria a receita de venda, que usava o id fixo 2 ("Água", de despesa, na base de desenvolvimento).
2. **Na migração para o PostgreSQL (L13):** livro-razão de movimentos imutáveis em centavos inteiros, com data de caixa e data de competência; todos os relatórios derivados dele; estorno como movimento de saída, nunca como despesa. Resolve FIN-01, FIN-02, FIN-04, FIN-05 e FIN-06. Fazer antes da migração obrigaria a refazer o trabalho.
3. **Com o plugin de pagamentos (L10 a L12):** FIN-07 (taxa, repasse e parcelamento do cartão).
4. **Depois:** FIN-08 (conciliação por extrato). FIN-09 (contas a pagar completas) **feita no bloco de 22/12/2026**, com o `smoke-fin-09-contas-pagar`. FIN-10 **integrada em 10/12/2026** (`8b97374`, PR #19), com o `smoke-fin-10-encargos-datas` e a tela Configurações.
5. **Antes do piloto:** FIN-11 e FIN-12. **Integrado em 07/12/2026** (`4cbf9e6`, PR #18), com o `smoke-fin-11-12-datas`.
