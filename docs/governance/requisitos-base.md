# Requisitos Base — Sistema Academia SA

## 1. Visão do produto

O Sistema Academia SA é um ERP/web app para gestão operacional e administrativa de academias. O produto centraliza a rotina de Rede, Matriz, Filiais e Unidades, com suporte a cadastro de alunos, planos, mensalidades, pagamentos, acessos, produtos, vendas, financeiro restrito, Auditoria técnica e governança multiunidade.

O sistema atual usa backend Node.js + Express, frontend React + Vite e banco SQLite. O PostgreSQL já é aceito e o deploy web está preparado. O aplicativo Electron existe só para o computador da recepção (23/12/2026); o resto do sistema é web.

O objetivo da fase final é consolidar um produto de portfólio premium, com requisitos claros, segurança de sessão, rastreabilidade, documentação versionada e arquitetura preparada para evolução SaaS. Os dados atuais do banco são fictícios/teste e não representam operação comercial real.

## 2. Escopo atual

O sistema contempla atualmente:

- Autenticação interna com token opaco server-side.
- Usuários internos e papéis operacionais.
- Governança de Rede, Unidade, Matriz e Filiais.
- Cadastro e gestão de alunos.
- Cadastro e gestão de planos.
- Mensalidades.
- Pagamentos.
- Produtos.
- Vendas de produtos.
- Financeiro restrito.
- Acessos.
- Vínculos responsável/dependente.
- Auditoria técnica e Histórico de Atividades como módulo visual somente leitura.
- Onboarding da Rede.
- Consolidado da Rede somente leitura.

## 3. Fora de escopo atual

Estão fora do escopo atual:

- Vender, receber e cadastrar sem internet (o aplicativo da recepção cobre só a entrada).
- Billing/checkout público.
- Trial comercial.
- App mobile.
- Aluno logando em portal próprio.
- Microserviços.
- BI avançado.
- Relatórios PDF/Excel avançados.
- Produção comercial real.
- Uso de dados reais de cliente.

## 4. Atores e perfis

**platform_admin**

Responsável pela governança global da plataforma, onboarding de Redes, visão consolidada e operações administrativas de maior alcance. Deve ter visão global quando a regra de permissão permitir.

**owner**

Responsável principal por uma Rede ou operação de academia. Deve ter acesso amplo ao escopo da sua Rede/Unidades, sem assumir responsabilidades globais da plataforma.

**admin**

Perfil administrativo da academia. Atua na gestão operacional, usuários internos, alunos, planos, mensalidades, produtos, vendas, financeiro quando autorizado e Histórico de Atividades escopado.

**gerente**

Perfil gerencial da operação. No código, o equivalente técnico atual pode aparecer como `gestor`. Atua sobre rotinas de acompanhamento e gestão, respeitando permissões mais restritas que admin/owner.

**recepção**

Perfil de atendimento diário. Atua em rotinas operacionais de entrada, consulta e atendimento, sem acesso a áreas sensíveis como financeiro restrito e Histórico de Atividades completo.

**operador_acesso**

Perfil focado na operação de acesso. Deve atuar sobre liberações e verificações de entrada conforme regras de acesso e permissões específicas.

## 5. Domínios funcionais

**Autenticação e sessão**

Login interno, emissão de token opaco, sessão server-side, refresh token em cookie HttpOnly no backend, logout, logout-all, revogação administrativa e Auditoria de eventos de autenticação.

**Governança de Rede/Unidade**

Organização de Rede, Matriz, Filiais e Unidades, com escopo operacional por usuário. Internamente, `tenant` e `unit` podem continuar como termos técnicos.

**Usuários internos**

Cadastro, papéis, status e controle de acesso de operadores internos.

**Alunos**

Cadastro, consulta, status cadastral, status operacional, perfil do aluno e relacionamento com planos, mensalidades, pagamentos e acessos.

**Planos**

Cadastro e manutenção de planos oferecidos pela academia.

**Mensalidades**

Geração, consulta, status, vencimento, pagamento e regras de bloqueio ligadas a acesso.

**Pagamentos**

Registro de pagamentos e preservação histórica de informações relevantes ao momento da transação.

**Produtos e estoque**

Cadastro de produtos, imagens/uploads e controle básico associado a vendas.

**Vendas**

Registro de vendas de produtos e consulta histórica.

**Financeiro**

Módulo restrito para contas, plano de contas, dashboards financeiros, fechamento mensal e reversões controladas.

**Acessos**

Registro, simulação e avaliação de acesso conforme status do aluno, mensalidade, vínculos e regras operacionais.

**Vínculos**

Relacionamento responsável/dependente e associação de planos a alunos vinculados.

**Auditoria**

Mecanismo técnico de registro de eventos, com ator, módulo, ação, registro, antes/depois quando aplicável e metadata.

**Histórico de Atividades**

Módulo visual somente leitura que apresenta registros da Auditoria conforme permissões e escopo.

**Onboarding**

Criação e preparação inicial de Rede, Unidade e usuário principal.

**Consolidado**

Visão consolidada da Rede, somente leitura, voltada a acompanhamento e governança.

## 6. Requisitos funcionais

**RF-001 [feito]** O sistema deve permitir login de usuário interno por login/email e senha.

**RF-002 [feito]** O sistema deve emitir access token opaco bearer validado server-side.

**RF-003 [parcial]** O sistema deve emitir refresh token opaco em cookie HttpOnly no backend, mantendo compatibilidade com o bearer atual.

**RF-004 [parcial]** O sistema deve permitir renovação de sessão por `POST /auth/refresh`, com rotação de refresh token.

**RF-005 [feito]** O sistema deve permitir logout da sessão atual.

**RF-006 [feito]** O sistema deve permitir logout-all para encerrar todas as sessões ativas do usuário autenticado.

**RF-007 [feito]** O sistema deve revogar sessões de usuário quando houver alteração administrativa sensível de papel/status.

**RF-008 [feito]** O sistema deve listar e gerenciar usuários internos conforme permissões.

**RF-009 [feito]** O sistema deve cadastrar e consultar alunos.

**RF-010 [feito]** O sistema deve manter perfil do aluno com informações operacionais e históricas.

**RF-011 [feito]** O sistema deve cadastrar, consultar e atualizar planos.

**RF-012 [feito]** O sistema deve cadastrar e consultar mensalidades.

**RF-013 [feito]** O sistema deve registrar pagamentos.

**RF-014 [feito]** O sistema deve cadastrar e gerenciar produtos.

**RF-015 [feito]** O sistema deve registrar vendas de produtos.

**RF-016 [feito]** O sistema deve manter módulo financeiro restrito.

**RF-017 [feito]** O sistema deve manter plano de contas e contas financeiras.

**RF-018 [feito]** O sistema deve registrar e consultar acessos.

**RF-019 [feito]** O sistema deve avaliar acesso considerando status operacional e mensalidade.

**RF-020 [feito]** O sistema deve manter vínculos responsável/dependente.

**RF-021 [feito]** O sistema deve registrar ações relevantes na Auditoria e disponibilizá-las no Histórico de Atividades quando permitido.

**RF-022 [feito]** O sistema deve oferecer onboarding de Rede/Unidade/usuário inicial.

**RF-023 [feito]** O sistema deve oferecer Consolidado da Rede em modo somente leitura.

**RF-024 [parcial]** O sistema deve aplicar escopo de Rede/Unidade nas consultas e operações conforme permissão do usuário.

**RF-025 [feito]** O frontend deve consumir refresh token via cookie HttpOnly com `withCredentials`.

**RF-026 [feito]** O access token deve deixar de ser persistido em `localStorage` em produção.

**RF-027 [futuro]** O sistema deve operar sobre PostgreSQL em ambiente de deploy web.

**RF-028 [em revisão]** O computador da recepção deve ter um aplicativo Windows com as mesmas telas da web, que decide a entrada por até 24 horas sem internet e envia cada entrada uma única vez (`desktop/`, `smoke-programa-local`).

## 7. Regras de negócio

**RN-001 [feito]** Mensalidade vencida deve bloquear acesso automaticamente; não existe tolerância automática para inadimplência.

**RN-002 [feito]** No dia do vencimento, o acesso ainda deve ser permitido quando a mensalidade ainda não está vencida. Para planos mensais manuais (GS-07), substituída pela decisão D5: sem cobertura quitada, o acesso é bloqueado também no dia do vencimento.

**RN-003 [feito]** Pagamento deve preservar snapshot histórico suficiente para não depender apenas do estado atual de plano, mensalidade ou aluno.

**RN-004 [parcial]** Fechamento mensal deve bloquear alterações diretas do período fechado; a cobertura ainda precisa ser validada em todas as operações sensíveis.

**RN-005 [parcial]** Reversão controlada deve substituir exclusão direta em fluxos financeiros sensíveis; ainda é necessário confirmar que não restam caminhos de exclusão direta indevidos.

**RN-006 [feito]** Financeiro não deve aparecer na dashboard comum como área aberta a todos os perfis.

**RN-007 [feito]** Consolidado da Rede deve ser somente leitura.

**RN-008 [feito]** Histórico de Atividades não pode permitir edição ou exclusão de registros de Auditoria pela interface operacional.

**RN-009 [feito]** Usuário inativo ou bloqueado não deve autenticar.

**RN-010 [feito]** Usuário inativo ou bloqueado não deve executar ações protegidas.

**RN-011 [feito]** Alteração de papel/status deve provocar revogação de sessões do usuário afetado.

**RN-012 [parcial]** Escopo de Unidade deve limitar operações conforme as unidades permitidas para o usuário.

**RN-013 [pendente]** Matriz completa de permissões deve ser congelada antes da migração para PostgreSQL.

**RN-014 [feito]** Aluno sem mensalidade registrada/vigente deve ser bloqueado automaticamente; a única exceção operacional é liberação manual autorizada e auditada.

## 8. Requisitos de segurança

**RS-001 [feito]** O sistema deve usar token opaco server-side, não JWT.

**RS-002 [feito]** Token cru não deve ser salvo em banco, log ou Auditoria.

**RS-003 [parcial]** Refresh token deve ser enviado em cookie HttpOnly.

**RS-004 [parcial]** Refresh token deve ser rotacionado a cada uso.

**RS-005 [parcial]** Reuso de refresh token antigo deve revogar a família de refresh tokens.

**RS-006 [feito]** Logout deve revogar a sessão atual.

**RS-007 [feito]** Logout-all deve revogar todas as sessões do usuário.

**RS-008 [feito]** Alteração de papel/status deve revogar sessões do usuário afetado.

**RS-009 [feito]** Usuário bloqueado/inativo deve ser impedido de autenticar e operar.

**RS-010 [feito]** CORS deve permitir credenciais sem usar origin `*`, preservando localhost.

**RS-011 [parcial]** CSP deve ser configurada para reduzir risco de XSS.

**RS-012 [feito no frontend]** O access token fica em memória. A validação no deploy permanece pendente.

**RS-013 [parcial]** Frontend deve usar refresh cookie com `withCredentials` e access token em memória.

**RS-014 [parcial]** Deploy de produção deve usar HTTPS obrigatório para cookie `Secure`.

## 9. Requisitos de auditoria

**RA-001 [feito]** Auditoria deve registrar eventos técnicos e operacionais relevantes.

**RA-002 [feito]** Histórico de Atividades deve apresentar registros de Auditoria em modo somente leitura.

**RA-003 [feito]** Auditoria deve registrar ator, módulo, ação, tipo de registro, id de registro e data.

**RA-004 [feito]** Auditoria deve registrar antes/depois quando aplicável.

**RA-005 [feito]** Auditoria deve permitir metadata para contexto técnico e operacional.

**RA-006 [parcial]** Histórico de Atividades deve respeitar escopo por Rede/Unidade.

**RA-007 [feito]** `platform_admin` deve ter visão global quando autorizado.

**RA-008 [parcial]** `owner` e `admin` devem ter visão escopada ao seu contexto operacional.

**RA-009 [feito]** Operador/recepção não devem ter acesso ao Histórico de Atividades completo.

**RA-010 [feito]** Eventos de login/logout devem ser auditados.

**RA-011 [feito]** Token inválido/revogado deve ser auditado sem salvar token cru.

**RA-012 [feito]** Refresh bem-sucedido deve auditar `auth_refresh`.

**RA-013 [feito]** Reuso de refresh antigo deve auditar `auth_refresh_reuse_detected`.

**RA-014 [pendente]** Auditoria B1/B2/B3 deve ser revisada e congelada antes do PostgreSQL.

## 10. Requisitos de dados

**RD-001 [feito]** O banco atual deve ser SQLite.

**RD-002 [futuro]** O banco alvo para evolução web/SaaS deve ser PostgreSQL.

**RD-003 [feito]** Dados atuais devem ser tratados como fictícios/teste.

**RD-004 [feito]** Regras de negócio devem prevalecer sobre dados de teste existentes.

**RD-005 [parcial]** Pagamentos e registros financeiros/vendas devem preservar snapshots históricos quando aplicável; a cobertura ainda precisa ser validada em todos os domínios financeiros, vendas e pagamentos.

**RD-006 [feito]** A tabela `auth_session` deve representar sessões/access tokens server-side.

**RD-007 [parcial]** A tabela `auth_refresh_token` deve representar refresh tokens opacos por hash.

**RD-008 [feito]** A tabela `audit_log` deve armazenar registros técnicos de Auditoria.

**RD-009 [feito]** `tenant` representa tecnicamente a Rede.

**RD-010 [feito]** `unit` representa tecnicamente a Unidade, Matriz ou Filial.

**RD-011 [feito]** `usuario_interno` deve armazenar usuários internos e seus papéis/status.

**RD-012 [feito]** O sistema deve manter dados de alunos.

**RD-013 [feito]** O sistema deve manter dados de mensalidades.

**RD-014 [feito]** O sistema deve manter dados de pagamentos.

**RD-015 [feito]** O sistema deve manter dados financeiros.

**RD-016 [pendente]** Antes do PostgreSQL, o schema deve passar por congelamento e revisão de nomes, índices e constraints.

**RD-017 [pendente — bloqueante antes do piloto multiunidade]** O aluno deve ter cadastro e matrícula únicos por Rede; o plano define as Unidades autorizadas e cada entrada é registrada na Unidade onde aconteceu. Detalhe e aceite na pendência GS-02 (seção 14). Até lá, a matrícula é única por Unidade (`UNIQUE(tenant_id, unit_id, matricula)`), por compatibilidade com o código atual (GS-01).

## 11. Requisitos não funcionais

**RNF-001 [parcial]** O sistema deve priorizar segurança de sessão e proteção contra roubo de token.

**RNF-002 [feito]** O sistema deve manter rastreabilidade por Auditoria e Histórico de Atividades.

**RNF-003 [parcial]** A arquitetura deve ser clara e fácil de evoluir.

**RNF-004 [parcial]** O código deve ser manutenível e evitar refactors amplos sem necessidade.

**RNF-005 [pendente]** O sistema deve estar preparado para PostgreSQL antes de deploy web.

**RNF-006 [parcial]** O sistema deve estar preparado para deploy web com configuração segura.

**RNF-007 [parcial]** A interface deve ter responsividade razoável para uso administrativo.

**RNF-008 [parcial]** A performance deve ser suficiente para academia com centenas de alunos.

**RNF-009 [feito]** Documentação deve ser versionada no repositório.

**RNF-010 [feito]** O [roteiro de smokes](smoke-tests.md) documenta os fluxos manuais e a execução automatizada em SQLite descartável.

## 12. Requisitos de integração

**RI-001 [parte feita, bloco 2]** O sistema deve integrar catraca, leitor e câmera. A central de integrações cadastra e monitora equipamentos, guarda quem tem facial, digital, cartão ou QR Code e recebe passagens por HTTP com chave. O equipamento real e o funcionamento sem internet ficam no bloco 7.

**RI-002 [futuro]** O sistema deve prever backup/cloud em ambiente de produção.

**RI-003 [futuro]** Uploads devem poder migrar para storage externo.

**RI-004 [futuro]** O sistema deve suportar deploy web.

**RI-005 [futuro]** O sistema deve migrar para PostgreSQL.

**RI-006 [futuro]** Jobs externos podem ser considerados para rotinas recorrentes, sincronizações e manutenção.

## 13. Requisitos de teste

**RT-001 [feito]** O [roteiro de smoke tests manuais](smoke-tests.md) está versionado.

**RT-002 [pendente]** Testes devem cobrir os principais perfis: platform_admin, owner, admin, gerente, recepção e operador_acesso.

**RT-003 [parcial]** Testes de sessão devem cobrir login, `/auth/me`, logout, logout-all, refresh e reuso de refresh.

**RT-004 [pendente]** Testes de Auditoria e Histórico de Atividades devem validar escopo, leitura e eventos críticos.

**RT-005 [pendente]** Testes devem validar que financeiro é restrito por perfil.

**RT-006 [pendente]** Testes devem validar mensalidade, pagamento e snapshot histórico.

**RT-007 [pendente]** Testes devem validar regras de acesso por cobertura paga vigente, pagamento, vínculo/plano, bloqueio de `em_aberto`/`parcial` e override manual auditado.

**RT-008 [futuro]** Playwright deve ser considerado para fluxos críticos de UI.

## 14. Pendências antes do PostgreSQL

- Validar Bloco 3B de segurança de sessão no frontend em smoke manual amplo.
- Validar Bloco 4 em ambiente de deploy: access token em memória e ausência de persistência em `localStorage`/`sessionStorage`.
- Validar Bloco 5 no ambiente real: HTTPS, proxy, CORS final, CSP do frontend e política final de cookies.
- Congelar matriz de permissões final.
- Revisar Auditoria B1/B2/B3 e sua apresentação no Histórico de Atividades.
- Consolidar helper global de erro e formato padrão de resposta.
- Executar e documentar smoke test geral.
- Fazer schema freeze antes de migrations.
- Revisar nomes técnicos para migração PostgreSQL.
- Estratégia de seed/bootstrap para ambiente limpo: feita na GS-01 (`ensureSchema` cria as tabelas de negócio; `npm run db:seed:dev` gera base sintética reproduzível).
- GS-02 — cadastro e matrícula únicos por Rede (bloqueante antes do piloto multiunidade; ver abaixo).
- GS-03 — Identidade e Acesso, lote 1: feito (ver abaixo).
- GS-04 e GS-05 feitos no bloco 2; GS-06 em parte (ver abaixo).

### GS-02 — Cadastro e matrícula únicos por Rede

**Status:** pendente. **Obrigatória antes do piloto multiunidade.** Fora do escopo da GS-01.

**Contexto:** hoje cada Unidade tem cadastro e matrícula próprios (`aluno.unit_id`, matrícula calculada por `MAX(matricula)` por tenant/unit em `backend/routes/alunos.js`). Um aluno que frequenta duas Unidades precisa de dois cadastros.

**Escopo:**

- Um único cadastro e uma única matrícula do aluno por Rede (tenant).
- O plano define as Unidades autorizadas.
- A decisão de acesso considera a Unidade onde a tentativa acontece e as Unidades autorizadas pelo plano.
- Cada entrada é registrada na Unidade onde aconteceu (`acesso.unit_id` = Unidade do dispositivo/recepção), não na Unidade de cadastro.
- Plano de migração para bases existentes com alunos duplicados entre Unidades.
- ~~Revisar `ensureExistingUserScopes`~~: resolvido na GS-03 (vínculos automáticos com a Matriz removidos; ver `vinculos-escopo-legado.md`).

**Critério de aceite:** um aluno com um único cadastro e uma única matrícula consegue entrar nas Unidades liberadas pelo plano e recebe acesso negado em uma Unidade fora do plano; cada entrada aparece registrada na Unidade onde aconteceu.

### GS-03 — Identidade e Acesso, lote 1 (feito)

- Tela e API de Usuários respeitam Rede e unidades gerenciáveis; papel, status e unidades autorizadas são validados no servidor e auditados (regras em `matriz-permissoes.md`, seção 7.1).
- Removidos os vínculos automáticos com a Matriz no bootstrap, login, resolução de sessão, refresh e criação de usuário; `usuario_unit.origem` registra a origem de cada vínculo novo.
- Vínculos antigos de origem não confirmada: procedimento em `vinculos-escopo-legado.md` e diagnóstico `tests/scripts/diagnostico-vinculos.js`.
- Validação: `tests/scripts/smoke-identidade.js` (Matriz → Filial, Filial → Matriz, Rede A → Rede B, hierarquia, bloqueio de promoção a `platform_admin`), repetido após reinício da API e refresh de sessão.

### Próximos lotes de Identidade e Acesso

**GS-04 — Minha conta [feito, bloco 2].** Tela e API para o próprio usuário ver seus dados, Rede/unidades autorizadas e trocar a própria senha (exigindo a senha atual), sem alterar papel, status ou unidades. Aceite: troca de senha revoga as demais sessões e é auditada; tentativa de alterar papel/unidades pela própria conta é recusada.

**GS-05 — Gerenciamento de sessões [feito, bloco 2].** Listar sessões ativas do próprio usuário (dispositivo, IP, último uso), encerrar uma sessão específica e, para owner/admin no seu escopo, encerrar sessões de um usuário gerenciado. Aceite: sessão encerrada falha no próximo request e no refresh; ações auditadas; admin não vê sessões fora do seu escopo.

**GS-06 — Recuperação de senha [parte feita, bloco 2: quem administra gera uma senha temporária; por e-mail, só quando houver domínio].** Fluxo de "esqueci minha senha" com token de uso único, expiração curta, armazenamento por hash, resposta neutra (não revela se o login existe) e limite de tentativas; redefinição revoga todas as sessões. Depende de decisão sobre canal de envio (e-mail) e de gestão de segredos. Aceite: token reutilizado ou expirado é recusado; nenhuma resposta permite enumerar usuários.

### GS-07 — Planos e Mensalidades (mensal manual)

Diagnóstico e plano completos no documento da GS-07 (commit analisado: `bd74c2d`).

**F0 limitada (P2, P9, P10) — feita na branch `gs-07-f0-acesso-datas`:**

- P2: uma mensalidade futura em aberto não esconde mais a cobertura paga vigente. Quando a mensalidade tem período de cobertura, só ele decide se ela vale hoje; registros legados sem datas mantêm a regra antiga. Débito vencido continua bloqueando (RN-001).
- P9: o acesso usa a data local da operação (`APP_TIMEZONE`, padrão `America/Sao_Paulo`), não a data UTC.
- P10: editar uma mensalidade só altera cobertura e observações quando esses campos vêm no pedido.
- Validação: `tests/scripts/smoke-f0-acesso-datas.js`.

**P1 — pagamentos parciais e estorno por pagamento — feito na branch `gs-07-p1-pagamentos-parciais` (empilhada sobre a F0):**

- Cada pagamento é um registro próprio. A mensalidade fica `parcial` enquanto a soma dos pagamentos válidos (não estornados) for menor que o valor cobrado, e `pago` quando alcança o valor (D6).
- Pagamento acima do saldo em aberto é recusado (`422 PAGAMENTO_ACIMA_DO_SALDO`); mensalidade quitada recusa novo pagamento (`409 MENSALIDADE_QUITADA`). O saldo é comparado em centavos, na mesma transação que grava o pagamento; valores com mais de duas casas decimais são recusados.
- Idempotência: header `Idempotency-Key` (ou campo `chave_idempotencia`), única por Rede/Unidade. Mesma chave com os mesmos dados devolve o resultado original (`200`, header `Idempotent-Replayed: true`) sem gravar pagamento, lançamento ou auditoria, inclusive com saldo zerado ou pagamento já estornado. Mesma chave com dados diferentes: `409 IDEMPOTENCIA_CONFLITO`. Sem chave, cada envio é um pagamento novo.
- Estorno implementado no P1: `POST /pagamentos/:id/estornar` com `motivo` exige `reversao:executar`, valida Rede e Unidade (pagamento de outra unidade: `404`) e confere os períodos do pagamento e do estorno. A implementação do P1 estorna apenas o pagamento selecionado, preserva vencimento e cobertura, recalcula o status pelo saldo restante (D7) e registra `reversao_controlada`, lançamento inverso e auditoria `estornar_pagamento_mensalidade`.
- Estado atual após o L02: a execução direta que passa pelas guardas recebe `409 REVERSAO_APROVACAO_NECESSARIA`. A recusa preserva os pagamentos, o saldo e as datas de cobertura. A liberação depende da [DN-3](#dn-3--permissões-operacionais-do-l02) no L04. O gestor solicita com motivo, o dono ou admin autorizado da unidade aprova e o financeiro executa.
- Financeiro: cada pagamento novo gera o próprio lançamento (`origem = 'pagamento_mensalidade'`) na data do pagamento, para que um pagamento posterior não altere lançamento de mês já fechado. Lançamentos legados (`origem = 'mensalidade'`) são preservados; a sincronização não soma de novo o que já tem lançamento próprio, e o "a receber" agregado é baixado quando a mensalidade passa a ter pagamentos no modelo novo.
- A rota de reversão em bloco (`/reversoes/mensalidades/:id`) é o caminho legado e também depende da aprovação. Com pagamentos no modelo novo, responde `409 USAR_ESTORNO_POR_PAGAMENTO`.
- As transações do processo passaram a ser serializadas (fila em `dbHelper.runTransaction`): com uma única conexão SQLite, requisições simultâneas falhavam com "cannot start a transaction within a transaction".
- Validação: `tests/scripts/smoke-p1-pagamentos.js`.

**P1.1 — idempotência na tela e isolamento de transação — feito na branch `gs-07-p1-1-idempotencia-isolamento` (a partir de `ec335b2`):**

- Perfil do aluno: cada tentativa de pagamento recebe uma `Idempotency-Key`. Depois de timeout (15 s, `VITE_PAGAMENTO_TIMEOUT_MS`), falha de rede ou erro 5xx, a tentativa fica guardada na sessão do navegador e o botão vira "Reenviar pagamento", que repete o mesmo pedido com a mesma chave. A tentativa é descartada quando o servidor responde 2xx ou 4xx. O botão fica desabilitado durante a requisição e uma trava síncrona impede o clique duplo. Mensalidades `parcial` passam a ter o botão "Pagar saldo".
- CORS aceita o header `Idempotency-Key` e expõe `Idempotent-Replayed`.
- Transações usam uma conexão SQLite dedicada. Gravações de outras requisições vão pela conexão principal: esperam a trava e não são desfeitas pelo rollback da transação. Dentro da transação, as funções globais do `dbHelper` continuam usando a conexão dela; trabalho agendado que roda depois do commit volta para a conexão principal.
- `ToastNotification` deixou de repetir o aviso a cada re-render da página.
- Validação: `tests/scripts/smoke-isolamento-transacao.js` (11/11; o mesmo teste falha em 4 itens no `ec335b2`) e `tests/scripts/ui-p1-1-pagamento.py` (clique duplo, falha de rede e timeout pela tela: um pagamento e um lançamento em cada caso).
- Limite conhecido: no SQLite as gravações continuam serializadas pela trava do arquivo; uma transação mais longa que `SQLITE_BUSY_TIMEOUT_MS` (padrão 5 s) faz a gravação concorrente falhar com `SQLITE_BUSY`. O PostgreSQL resolve com pool de conexões.

**Lote separado:** P11 (fechamento e KPIs pela data correta, incluindo receita líquida de estornos) segue em lote próprio.

**Decisões registradas para o mensal manual:**

- **D1 — Ciclo:** do vencimento até a véspera do próximo vencimento. Em mês curto, o vencimento cai no último dia e a âncora original (29, 30 ou 31) é preservada nos meses seguintes.
- **D2 — Adesão:** por plano, com prévia por aluno. Períodos já pagos são preservados e qualquer intervalo de transição é mostrado antes da ativação.
- **D3 — Primeira matrícula fora do vencimento:** cobrança proporcional até a véspera do próximo ciclo, calculada em centavos com a quantidade real de dias do ciclo.
- **D5 — Tolerância zero:** se a cobertura anterior acabou e o novo ciclo ainda não foi quitado, o acesso fica bloqueado, inclusive no dia do vencimento. Para planos mensais manuais, esta decisão substitui RN-002.
- **D6 — Pagamento parcial:** somam-se os pagamentos válidos da mesma mensalidade; o parcial não libera a cobertura daquele ciclo até completar o valor.
- **D7 — Estorno:** estorna-se o pagamento específico, preserva-se a competência e a situação é recalculada pelo saldo dos pagamentos restantes. Se a quitação deixar de existir, o saldo daquele ciclo é reaberto.
- **D8 — Geração no piloto de uma unidade (L03):** no retorno, emitir apenas o ciclo vigente, sob ação do operador. O dono escolhe a política da unidade. Integral cobra o ciclo ancorado inteiro. Proporcional, padrão sem configuração, cobra os dias restantes e inicia a cobertura na data do retorno. Exemplo com âncora 10 e R$ 100 em 15/01: R$ 100 de 10/01 a 09/02 ou R$ 83,87 de 15/01 a 09/02. O ciclo seguinte começa em 10/02. A primeira cobrança fora da âncora continua proporcional. A alteração da política vale para novas emissões. Uma cobrança válida existente é reutilizada com o valor e as datas gravados.
- **D10 — Renovação antecipada no piloto (L03):** com cobertura paga vigente, antecipar somente o ciclo seguinte. Exibir valor e datas antes de confirmar, reutilizar cobrança desse ciclo e recusar sobreposição com cobertura paga.
- **Quitação em atraso (L03):** preservar vencimento e cobertura e contabilizar o recebimento no dia operacional de São Paulo. Quitar dentro do intervalo permite entrada até seu fim se os demais requisitos estiverem satisfeitos. Quitar depois do fim liquida a cobrança anterior. A entrada exige cobertura vigente quitada e segue a regra existente de débito vencido.
- Pendentes fora deste piloto: D4 (troca do dia de vencimento), D9 (trimestral/semestral), D11 (fuso configurável por Rede/unidade) e D12 (planos compartilhados). A aprovação de estornos segue no L04.

### DN-3 — Permissões operacionais do L02

Decisões aprovadas em 10/11/2026 para o piloto. Caixa e recepção usam o papel existente `recepcao`. Gerente usa `gestor`. Cada ação operacional aplica o vínculo ativo e o escopo da unidade no servidor.

| Decisão aprovada | Entrega e dependência |
| --- | --- |
| Financeiro confere o fechamento. Dono e admin autorizado fecham a unidade. Só o dono reabre com motivo e auditoria na operação da academia. | API implementada. Novos controles de interface dependem do L04. A política do suporte master tem sublote próprio. |
| Gestor solicita estorno com motivo, dono ou admin da unidade aprova e financeiro executa. Cada etapa identifica a conta individual e referencia a operação original. **Ajuste para venda (12/11/2026):** o atendente e o gestor também solicitam; o gestor aprova no sistema ou autoriza por WhatsApp ou e-mail, e um operador registra essa autorização; o atendente ou o financeiro executam com aprovação válida. Por padrão a mesma conta pode solicitar, registrar a autorização de outro gestor e executar; a unidade pode exigir três contas distintas. | Vendas: fluxo implementado no L04 (ver [L04 — Estorno de venda](#l04--estorno-de-venda)). Demais tipos: L02 bloqueia execução direta nas rotas canônicas, aliases e exclusão de conta paga. O sublote de aprovação depende de persistência dos estados e atores, aprovação consumida uma vez, transação de execução e telas. Aceite inclui recusa de execução sem aprovação, autorização fora do escopo, repetição e estorno de um só pagamento, preservando competência e saldo dos demais. |
| Recepção cadastra aluno, escolhe plano aprovado, gera primeira cobrança padrão e recebe. Pode emitir cobrança padrão de plano mensal ativo se não houver cobrança correspondente. Gestor também recebe. | API e telas existentes. O servidor calcula D1 e D3 no fuso da operação, serializa a emissão e preserva D5/D6 e a idempotência do recebimento. L03 valida renovação e transições de cobertura, inclusive pacote e sobreposição com legado. |
| Recepção corrige dados básicos. Mudança posterior de plano, vencimento, status ou vínculo exige permissão específica. | API e formulário implementados. Os valores reenviados sem mudança efetiva são aceitos em edição básica. |
| Gestor, financeiro, admin autorizado e dono concedem desconto excepcional no escopo com motivo. Caixa pode solicitar uma exceção. | API e perfil do aluno implementam desconto sobre cobrança aberta sem pagamentos, com valor residual positivo. O sublote de solicitação deve vincular cobrança, solicitante, motivo, decisão e responsável. Aceite inclui caixa solicitando, recusa de concessão direta pelo caixa e trilha completa. |
| Gestor ou financeiro prepara campanha. Dono ou admin autorizado aprova a publicação. Caixa aplica campanha publicada e elegível. | Sublote de campanhas após política de desconto, com estados de preparação e publicação, elegibilidade validada pelo servidor e auditoria. Aceite inclui impedir publicação pelo caixa e aplicação de condição não aprovada ou inelegível. |
| Suporte autorizado configura e publica campanha conforme instrução do cliente. Autorização externa pode vir por WhatsApp e identifica autorizador e condições. | Depende de campanhas e dos controles de suporte. Aceite exige identificar autorização como externa, registrar executor separado e verificar o escopo do cliente. |
| Admin da Filial vê valores das unidades autorizadas. Consolidado integral exige alcance da Rede. | Relatório implementado. L02 concede o alcance integral ao dono pelo papel. Atribuição explícita a admin exige mecanismo posterior de concessão por Rede. |
| Catálogo compartilhado exige permissão de Rede. Planos exclusivos exigem permissão de catálogo na unidade que pode comercializá-los. | L02 concede escrita no compartilhado ao dono. L08 trata planos locais e sua distribuição, com autorização por unidade comercial. Unidades onde o aluno pode treinar pertencem às regras de acesso multiunidade GS-02, L08–L09. Aceite distingue comercialização de entrada e cobre escopo e legado. |
| Categorias compartilhadas do plano de contas são administradas pelo dono ou admin com permissão financeira da Rede. | L02 autoriza o dono e mantém leitura para os papéis financeiros existentes. Admin fica sem escrita até a concessão financeira de Rede estar disponível. |
| Admin autorizado desativa vínculo da sua unidade. Dono desativa na própria Rede conforme hierarquia, preservando vínculos de outras Redes. | API e Usuários implementados. Desativa o vínculo da unidade selecionada, mantém conta e outros vínculos e revoga sessões para novo login. |
| Administrador master atua em empresas e unidades para finalidades de suporte definidas, com contexto explícito, executor, motivo e eventual autorização do cliente. | Sublote de suporte antes da publicação, dependente de definição de finalidades e escopo. Aceite inclui contexto obrigatório, atribuição do ator, autorização externa identificada como tal, proteção de dados de outras Redes e validações financeiras existentes. Contratos comerciais personalizados ficam fora do escopo. |

### L04 — Estorno de venda

Regras aprovadas pelo dono em 12/11/2026 e ajustadas no mesmo dia para a operação da unidade. Valem só para venda de produto; pagamentos, mensalidades e contas financeiras seguem bloqueados até sublote próprio. Na operação, David e o atendente usam o sistema; o gestor tem acesso e pode aprovar nele, mas geralmente autoriza pelo WhatsApp, inclusive em grupo, ou por e-mail. As permissões são dos papéis na unidade, não de contas nomeadas.

| Etapa | Permissão | Papéis |
| --- | --- | --- |
| Solicitar com motivo | `vendas:estorno_solicitar` | `recepcao` (atendente), `gestor`, `financeiro`, `admin`, `owner` |
| Aprovar no sistema | `vendas:estorno_aprovar` | `gestor`, `admin`, `owner` |
| Registrar autorização externa (WhatsApp ou e-mail) | `vendas:estorno_registrar_autorizacao` | `recepcao`, `financeiro`, `admin`, `owner` |
| Executar com aprovação válida | `vendas:estorno_executar` | `recepcao`, `financeiro`, `admin`, `owner` |

`platform_admin` e `operador_acesso` não participam. Cada etapa valida no servidor a identidade, o papel atual, a Rede e a Unidade.

- **Fluxo padrão.** Um operador abre o pedido com motivo. O gestor (ou dono/admin autorizado) aprova no sistema, ou, quando autoriza por WhatsApp ou e-mail, um operador com permissão registra a autorização no pedido antes de executar. O registro guarda quem autorizou, o canal, a data e hora informadas, uma referência à mensagem ou ao e-mail, quem registrou e quando. O autorizador precisa ser conta ativa vinculada à unidade e à Rede, com papel que aprova estorno. A autorização externa fica marcada como declarada pelo operador; nesta entrega o registro é manual e o sistema não confirma a mensagem.
- **Data da autorização externa.** O formulário informa data, horas e minutos no fuso da unidade (`AAAA-MM-DDTHH:MM`, `APP_TIMEZONE`); a API também aceita ISO com fuso. A data precisa existir no calendário (31/02 ou 24:00 são recusados). A autorização pode ser anterior à abertura do pedido, mas precisa estar entre a venda e o momento do registro. A comparação é por minuto: venda, autorização e registro são truncados ao minuto e o intervalo inclui as duas pontas. Exemplo: venda às 10:42:35 e registro às 10:50:10 aceitam de 10:42 a 10:50 e recusam 10:41 e 10:51. Em venda legada gravada só com a data (`AAAA-MM-DD`), o limite inferior é a data civil da venda no fuso da operação: vale autorização a partir das 00:00 desse dia, sem atribuir horário à venda no histórico; o limite superior continua sendo o minuto do registro. Fora disso, `400 DATA_AUTORIZACAO_INVALIDA`. A auditoria guarda o horário informado e a regra de comparação.
- **Contas no fluxo padrão.** A mesma conta pode solicitar, registrar a autorização externa de um gestor distinto e executar. Quem registra nunca se informa como autorizador (`403 AUTOAUTORIZACAO_PROIBIDA`). A conta solicitante nunca autoriza o próprio pedido, nem diretamente nem como autorizadora externa, mesmo após mudar de papel: a comparação é pelo ID da conta (`403 AUTOAPROVACAO_PROIBIDA`).
- **Opção da unidade: três contas distintas.** O dono pode exigir que solicitante, autorizador e executor sejam três contas distintas (`unit.estorno_venda_contas_distintas`, padrão desligado). O servidor compara os IDs na execução, inclusive com autorização externa (`403 CONTAS_DISTINTAS_EXIGIDAS`); quem registrou a autorização externa fica gravado à parte e pode executar se for a terceira conta. A opção vale no momento da execução e a mudança é auditada (`configurar_politica_estorno_venda`).
- **Pedido único.** Cada venda tem no máximo um pedido ativo (`solicitada` ou `aprovada`), garantido por índice único parcial. Reenvio ou solicitação concorrente devolve o pedido existente com o estado preservado (`200`, `Idempotent-Replayed: true`). Na migração, bases com pedidos abertos repetidos mantêm o mais antigo e encerram os demais com motivo.
- **Registro e auditoria.** O pedido guarda a venda original, o estado (`solicitada`, `aprovada`, `executada`, `encerrada`), solicitante, autorizador, canal (`sistema`, `whatsapp`, `email`), referência, responsável pelo registro externo e executor, com papéis e horários, além da data operacional da execução e da quantidade reposta. A auditoria (`solicitar_estorno_venda`, `aprovar_estorno_venda`, `registrar_autorizacao_externa_estorno_venda`, `executar_estorno_venda`) distingue esses atores e marca a autorização externa como declarada.
- **Períodos.** Solicitar e autorizar funcionam com o período fechado. A execução exige abertos, na unidade, o mês da venda original, o mês da contrapartida e, se o lançamento original da receita estiver em outro mês (vendas antigas gravadas em UTC), também esse mês. Com algum mês fechado, a resposta é `423 PERIODO_FECHADO` e a aprovação continua disponível para nova tentativa após a reabertura.
- **Data operacional.** O mês do estorno e a data da contrapartida usam a data operacional da unidade (`APP_TIMEZONE`, padrão São Paulo). O mês da venda é a data civil, no mesmo fuso, do instante gravado em `data_venda`.
- **Receita original.** A execução exige o lançamento de receita original da venda ativo na mesma Rede e Unidade. Sem ele, a resposta é `409 VENDA_SEM_RECEITA_ORIGINAL`, que indica conciliação no Financeiro: nada é gravado (sem contrapartida, reposição, mudança na venda ou evento de execução) e a aprovação continua válida para nova tentativa depois da conciliação.
- **Valor e estoque.** O valor da venda é estornado integralmente. A execução exige a quantidade inteira recebida em condição de revenda, de zero à quantidade vendida, e repõe somente essa quantidade. A auditoria registra quantidade vendida, reposta e fora do estoque.
- **Transação.** Consumo da aprovação, contrapartida financeira, reposição, estado da venda e auditoria ocorrem numa única transação. Execuções repetidas ou concorrentes produzem um único estorno. A execução direta sem aprovação segue recusada em todas as rotas e aliases (`409 REVERSAO_APROVACAO_NECESSARIA`).
- **Fora deste sublote:** demais tipos de estorno, estorno financeiro parcial de venda, registro formal de perdas, confirmação automática da autorização externa (integração com WhatsApp ou e-mail) e as decisões sobre o perfil Financeiro criar contas ou marcá-las como pagas.
- **Validação:** `tests/scripts/smoke-l04-estorno-venda.js`, `tests/scripts/smoke-l04-estorno-venda-datas.js` e `tests/scripts/ui-l04-estorno-venda.py`.

### L04 — Venda no caixa e devolução por meio

Decisões de 16/11/2026 aplicadas à venda de produto.

- **Preço e quitação.** O servidor calcula o total pelo preço de catálogo; preço informado no pedido é recusado (`422 PRECO_MANUAL_NAO_PERMITIDO`). A venda informa os pagamentos por meio (dinheiro, Pix, cartão de crédito ou débito) e só é concluída, com baixa de estoque, quando eles somam exatamente o total, comparados em centavos. A tela mostra total, valor informado e saldo restante.
- **Registro.** Cada valor por meio é um recebimento vinculado à venda. A receita continua sendo um lançamento único por venda; a conferência por meio soma os recebimentos e as devoluções sem duplicar a receita. O reenvio com a mesma `Idempotency-Key` devolve a venda original.
- **Devolução.** No estorno aprovado, o operador informa e confirma o que devolveu, por meio, no valor integral. O padrão sugerido são os meios e valores da venda. Outro meio, combinado com o cliente, exige motivo e referência do comprovante. Ficam registrados os valores devolvidos, o motivo, o comprovante, a confirmação, o autorizador e o executor.
- **Vendas anteriores.** Vendas sem recebimentos registrados aparecem como "Meio não registrado"; nenhum meio é atribuído sem evidência.
- **Validação:** `tests/scripts/smoke-l04-venda-pagamento.js` e `tests/e2e/playwright/vendas-pagamento.spec.js`.

### L04 — Estorno de pagamento do aluno

Decisões de 20/11/2026 (sublote A). Segue o modelo do estorno de venda.

- **Papéis.** Solicitam recepção, gestor, financeiro, admin e dono, sempre com motivo. Aprovam no sistema admin e dono. Recepção, financeiro, admin e dono registram a autorização que o dono ou admin deu por WhatsApp ou e-mail, informando autorizador, canal, data e referência. Executam financeiro, admin e dono. Quem solicitou nunca autoriza o próprio pedido e ninguém se informa como autorizador. O dono pode exigir na unidade três contas distintas entre solicitante, autorizador e executor.
- **Alcance.** Cada pedido estorna um pagamento da mensalidade, sempre pelo valor integral desse pagamento; há no máximo um pedido ativo por pagamento. A competência e as datas de cobertura não mudam.
- **Meio.** Pagamentos novos gravam o meio (dinheiro, Pix, cartão de crédito ou débito, transferência). Pagamentos anteriores aparecem como "Meio não registrado"; nenhum meio é atribuído sem evidência.
- **Devolução.** A execução sugere o meio do pagamento. Outro meio exige motivo e referência do comprovante. O operador confirma a devolução ao aluno; para pagamento sem meio registrado, informar o meio da devolução é opcional.
- **Efeitos.** Numa só transação: pagamento marcado como estornado, contrapartida na data local da unidade, situação da mensalidade recalculada pelo saldo (paga, parcial, em aberto ou vencida), devolução registrada e auditoria. O acesso é reavaliado na hora e o resultado é mostrado ao operador. Mês do pagamento, do lançamento original ou do estorno fechado: recusa sem gravar; após reabertura, a mesma aprovação pode ser executada. Pagamento sem receita original ativa no escopo: `409 PAGAMENTO_SEM_RECEITA_ORIGINAL` (conciliação).
- **Telas.** No perfil do aluno, o recebimento informa o meio e cada mensalidade abre "Pagamentos e estornos". No Financeiro, a fila "Estornos de pagamento" filtra por estado e permite ao dono ligar as três contas distintas.
- **Validação:** `tests/scripts/smoke-l04-estorno-pagamento.js` e `tests/e2e/playwright/estorno-pagamento.spec.js`.

### L04 — Pendências por estorno e contato com o aluno

Decisões de 20/11 e 26/11/2026 (sublote B).

- **Pacote.** Mensalidade cujas datas de cobertura somam dois meses ou mais (30 dias por mês, arredondado). Com pagamento estornado e saldo em aberto, a cobertura passa a ser a dos meses inteiros que o valor que continua pago quita, contados do início da cobertura e arredondados para baixo; dia inexistente no mês de destino cobre até o último dia desse mês. Dentro desse período o acesso é liberado com restrição (`cobertura_proporcional`); depois dele, ou quando o valor não cobre nem o primeiro mês, bloqueia (`cobertura_proporcional_encerrada`).
- **Mensal.** Estorno parcial de uma mensalidade de um mês bloqueia na hora (`sem_cobertura_paga_vigente`), sem tolerância.
- **Pendência.** Mensalidade com estorno de pagamento executado e saldo em aberto. Aparece no Dashboard ("Pendências para contatar", bloqueadas primeiro), no perfil do aluno, no teste de acesso e num aviso de cerca de 10 s ao entrar, que volta no próximo login enquanto houver pendência. Some quando um novo pagamento quita a mensalidade.
- **Contato.** "Contatar aluno" abre WhatsApp (telefone), e-mail (se houver) ou ligação e registra a tentativa com canal, observação, operador e data, auditada. Registrar o contato não encerra a pendência. Recepção, gestor, financeiro, admin e dono veem pendências e registram contatos.
- **E-mail do aluno.** Opcional no cadastro e na edição, com o formato validado só quando preenchido; não impede o cadastro rápido.
- **Validação:** `tests/scripts/smoke-l04-pendencias.js` e `tests/e2e/playwright/pendencias.spec.js`.

### L04 — Estorno de baixa de conta financeira

Decisões de 20/11 e 26/11/2026 (sublote C). Vale para contas manuais; lançamentos automáticos (venda, mensalidade, pagamento, estorno) seguem o fluxo de origem.

- **Baixa.** Ao passar a paga, a conta grava a data da baixa (data operacional da unidade), quem baixou e, opcionalmente, o meio (dinheiro, Pix, cartão de crédito ou débito, transferência, boleto). Contas pagas antes do sublote usam a data da conta como data da baixa, marcada como estimada, sem meio registrado.
- **Efeito do estorno.** A conta volta a pendente e continua existindo; o valor sai do realizado. Não há lançamento inverso. Uma nova baixa grava nova data e permite novo pedido. O cancelamento da conta inteira continua bloqueado.
- **Papéis.** Solicitam financeiro, admin e dono, com motivo. Aprovam no sistema admin e dono. Financeiro, admin e dono registram a autorização dada por admin ou dono por WhatsApp ou e-mail. Executam financeiro, admin e dono. Quem solicitou nunca autoriza o próprio pedido; o dono pode exigir três contas distintas na unidade.
- **Períodos.** O mês da conta e o mês da baixa precisam estar abertos; após reabertura, a mesma aprovação pode ser executada.
- **Validação:** `tests/scripts/smoke-l04-estorno-baixa.js` e `tests/e2e/playwright/estorno-baixa.spec.js`.

### L04 — Fechamento mensal com conferência por meio

Decisão 6 de 16/11/2026 e decisões de 27/11/2026 (sublote D).

- **Conferência.** Para cada meio (dinheiro, Pix, cartão de crédito e de débito, transferência, boleto), o mês mostra o que entrou e saiu: vendas (recebimentos e devoluções, pela data da venda), mensalidades (todos os pagamentos, inclusive os estornados, pela data do pagamento, porque o dinheiro entrou; as devoluções de estorno saem pela data do estorno — correção FIN-01 de 07/12/2026) e contas manuais (baixas a receber e a pagar, pela data da baixa). O que entrou sem meio registrado aparece à parte, sem meio atribuído.
- **Divergências.** Mensalidade paga sem lançamento, venda sem entrada, lançamento sem origem e venda de produto inexistente. Com divergência, o mês não fecha.
- **Ressalva.** Dono ou admin pode fechar com ressalva, informando motivo, evidência, valor opcional e um responsável pelo acompanhamento com acesso ao Financeiro. A ressalva, as divergências e a conferência do momento ficam gravadas no fechamento e na auditoria. As diferenças de caixa do turno entram nessa regra no sublote E.
- **Reabertura.** Só o dono reabre, com motivo e auditoria.
- **Validação:** `tests/scripts/smoke-l04-fechamento.js` e `tests/e2e/playwright/fechamento.spec.js`.

### L04 — Caixa do turno por operador

Decisões de 27/11/2026 (sublote E).

- **Exigência.** Configuração da unidade, ligada por padrão e alterada só pelo dono: com ela ligada, venda e pagamento de mensalidade só são registrados com caixa aberto de quem recebe, e o recebimento fica vinculado ao caixa. Pagamento que vai para o caixa precisa informar o meio. Devoluções entram no caixa aberto de quem executa, se houver.
- **Turno.** Cada pessoa tem no máximo um caixa aberto por unidade, aberto com o troco inicial. Sangria (retirada) e reforço (entrada de troco) exigem motivo; a sangria não passa do dinheiro disponível.
- **Encerramento.** O operador informa o dinheiro contado e os totais da maquininha, do Pix e da transferência sem ver o esperado (contagem cega). O sistema grava esperado, informado e diferença por meio. Dinheiro esperado = troco + recebimentos + reforços − sangrias − devoluções.
- **Conferência.** Financeiro, admin ou dono conferem a diferença com explicação; quem operou não confere o próprio caixa. Gestor, admin ou dono encerram o caixa esquecido de outra pessoa, com motivo.
- **Fechamento.** Caixa aberto ou diferença não conferida no mês são divergências do fechamento mensal.
- **Validação:** `tests/scripts/smoke-l04-caixa.js` e `tests/e2e/playwright/caixa.spec.js`.

### L04 — Correção do meio registrado

Decisão 6 de 16/11/2026, decisão 3 de 27/11/2026 e decisões de 28/11/2026 (sublote F).

- **Alcance.** Pagamento de mensalidade, venda (os meios são redistribuídos no mesmo total), baixa de conta manual e devoluções de estorno de pagamento e de venda. Conta derivada de pagamento ou venda não é corrigida pela baixa: corrige-se a origem.
- **Quem e quando.** Financeiro, admin e dono corrigem diretamente, com motivo, só com o mês do registro aberto. A correção troca por um meio válido e nunca apaga o meio; registro sem meio pode receber um, com evidência obrigatória.
- **Caixa.** Se o registro está num caixa encerrado, o caixa é recalculado: o resultado anterior fica no histórico do caixa; se a diferença zera, o caixa sai das pendências do fechamento; a conferência existente é mantida, com a nota do recálculo.
- **Registro.** Cada correção grava antes, depois, motivo, evidência, caixas recalculados e quem corrigiu, além da auditoria.
- **Validação:** `tests/scripts/smoke-l04-correcao-meio.js` e `tests/e2e/playwright/correcao-meio.spec.js`.

### FIN-01 e FIN-03 — Telas do financeiro coerentes e categoria das receitas automáticas

Lacunas FIN-01 e FIN-03 do diagnóstico do financeiro de 03/12/2026, confirmadas pelo dono; correção decidida em 07/12/2026.

- **FIN-01.** Na conferência por meio do fechamento, o pagamento estornado continua na entrada (o dinheiro entrou) e a devolução sai na data do estorno. Antes o estorno era descontado duas vezes. A conferência, os indicadores do Financeiro e o painel da Rede mostram a mesma variação para a mesma operação. Nos indicadores, o estorno de pagamento ou de venda segue como contrapartida em despesas, conforme a decisão do sublote G; a separação definitiva fica para o livro-razão do L13 (FIN-05).
- **FIN-03.** As receitas automáticas vão para a categoria de receita da própria Rede: "Mensalidades" (mensalidades e pagamentos) e "Vendas de produtos" (vendas), criadas pelo sistema quando faltarem. Antes usavam os ids fixos 1 e 2 do plano de contas, de uma única Rede e de despesa ("Aluguel" e "Água" na base de desenvolvimento). Ao iniciar, a API corrige a categoria dos lançamentos antigos; valor, data e situação não mudam.
- **Validação:** `tests/scripts/smoke-fin-telas-batem.js`, `tests/scripts/smoke-l04-fechamento.js`, `tests/scripts/smoke-l04-integridade.js` e `tests/e2e/playwright/jornada-piloto.spec.js`.

### FIN-10 — Multa e juros por atraso e tela de Configurações

Decisões do dono de 07 e 08/12/2026.

- **Configuração por unidade.** Desligada por padrão. Multa e juros ligam separadamente. Multa de até 2% (padrão 2%) e juros de até 1% ao mês (padrão 1%); a unidade pode baixar, não subir. Só o dono altera; os demais perfis com acesso à tela veem em modo leitura.
- **Cálculo.** Sobre o valor de cada pagamento feito depois do vencimento: multa única e juros proporcionais aos dias de atraso (1/30 do percentual mensal por dia), contados a partir do dia seguinte ao vencimento, no fuso da academia. Em pagamento parcial, cada pagamento leva o encargo sobre o próprio valor. O encargo não abate a mensalidade.
- **Recebimento.** Antes de receber, a tela mostra mensalidade, multa, juros e total. Se o valor mudou entre a tela e o registro, o pagamento é recusado (`409 ENCARGOS_ALTERADOS`). A recepção pode dispensar multa e juros de um pagamento, com motivo obrigatório; a dispensa fica registrada com o valor que seria cobrado e na auditoria.
- **Financeiro.** O encargo é uma receita separada, na categoria "Multas e juros" da Rede, pela data do pagamento. Entra no caixa do turno e na conferência por meio (componente `encargos_entrada`) pelo mesmo meio do pagamento, e nos indicadores (`encargos_recebidos`).
- **Estorno.** O estorno do pagamento devolve também multa e juros: a devolução por meio soma o valor integral recebido, e a receita do encargo recebe contrapartida própria.
- **Configurações.** A tela Configurações (dono e admin) reúne, em abas, as regras da unidade: Cobrança (multa e juros, política de retorno), Caixa (caixa obrigatório) e Estornos e aprovações (pessoas distintas em estorno de venda, de pagamento e de baixa). Cada regra mantém a rota e a permissão que já tinha; os controles antigos nas outras telas continuam. **Conta master (10/12/2026):** alteram as configurações o dono da rede e o admin da plataforma (`podeConfigurarUnidade`, no backend e na tela); o admin da academia vê em modo leitura. A auditoria registra quem alterou. Em 16/12/2026 a conta master passou a ter **todas** as permissões, inclusive as operacionais (caixa, vendas, estornos, fechamento, desconto sem limite), e entra nas listas de autorizadores.
- **Validação:** `tests/scripts/smoke-fin-10-encargos-datas.js`, `tests/e2e/playwright/encargos.spec.js` e `/configuracoes` na `varredura.spec.js`.

### Políticas da unidade (primeiro lote)

Decisões do dono de 09/12/2026: políticas de negócio alteráveis pelo dono, na tela Configurações, como em outros sistemas de academia.

- **Catálogo.** Cada política tem chave, tipo, valor padrão, limites e descrição (`backend/services/PoliticaService.js`) e o valor por unidade em `politica_unidade`. O padrão reproduz a regra que o sistema já aplicava: nada muda até o dono alterar. Só o dono altera; os demais perfis leem. Cada alteração vale a partir do momento em que é salva e vai para a auditoria com o valor anterior e o novo.
- **Acesso · tolerância de atraso** (0 a 30 dias, padrão 0). Com a mensalidade em aberto, o aluno entra até o vencimento mais antigo em aberto + N dias, com aviso na recepção (`tolerancia_atraso`).
- **Acesso · aluno inadimplente** (barrar, padrão; ou deixar entrar e avisar). No modo aviso, quem está em atraso depois da tolerância entra com aviso (`inadimplente_com_aviso`). Aluno inativo, sem matrícula ou com vínculo irregular continua barrado.
- **Desconto manual máximo por perfil** (percentual do valor do plano; em branco, sem limite; o dono não tem limite). Vale na prévia e na contratação ou renovação (`403 DESCONTO_ACIMA_DO_LIMITE`). Hoje só admin e dono têm permissão de dar desconto manual.
- **Diferença de caixa tolerada** (R$ 0 a 50 por meio, padrão 0). Abaixo dela o caixa não fica marcado com diferença, não pede conferência e não vira divergência no fechamento; o contado continua registrado e o resultado informa a tolerância usada.
- **Troco inicial sugerido** (R$ 0 a 1.000). Vem preenchido ao abrir o caixa; quem abre pode mudar.
- **Prazo para pedir estorno** (0 a 365 dias, padrão 0 = sem prazo). Conta da venda, do pagamento ou da baixa da conta até o pedido (`422 ESTORNO_FORA_DO_PRAZO`).
- **Cadastro · telefone e e-mail obrigatórios** (padrão: não). Valem no cadastro e na edição do aluno (`400 ALUNO_CAMPO_OBRIGATORIO`). O cadastro não tem campo de CPF nem de atestado; ficam para quando os campos existirem.
- **Aviso de vencimento** (0 a 30 dias, padrão 3). Guardado para o envio automático do plugin de Mensagens.
- **Segundo lote (decisões do dono de 10/12/2026), parte A:**
  - **Horário de acesso por plano.** Faixas por dia da semana, no cadastro do plano (`plano.horario_acesso_json`; dia sem faixa = fechado; sem horário = qualquer hora). Cada faixa vale do início ao fim, sem incluir o minuto final, no fuso da academia. Fora do horário, a entrada é barrada (`bloqueado_horario`, motivo `fora_do_horario_plano`, com as faixas do dia); a recepção pode liberar manualmente, com motivo.
  - **Fidelidade no plano.** Meses de fidelidade (0 a 60; 0 = sem fidelidade) e multa de cancelamento antecipado em percentual das mensalidades que faltam (0 a 100). Plano sem fidelidade não tem multa. A cobrança da multa entra com o cancelamento (parte B).
  - **Proporcional na primeira matrícula** (política da unidade, padrão ligado). Desligado: a primeira cobrança é o mês cheio a partir do dia da matrícula, e o dia de vencimento do aluno passa a ser o dia da matrícula (a prévia mostra `dia_vencimento_novo`).
- **Segundo lote, parte B (10/12/2026):** cancelamento e trancamento, com pedido da recepção (com motivo) no perfil do aluno e decisão do gestor na fila **Cancelamentos** (`/solicitacoes-aluno`). O cálculo é refeito na aprovação, com a data do dia, e tudo vai para a auditoria. Um pedido pendente por aluno.
  - **Cancelamento.** O aluno entra até o fim do último ciclo cobrado e fica inativo no dia seguinte; nenhum ciclo novo é emitido depois dessa data. Política `contrato.aviso_previo_dias` (0 a 90, padrão 0): pedido com menos dias que isso para o próximo vencimento cobra o próximo ciclo, que passa a ser o último. Com fidelidade no plano, a multa é o percentual do plano sobre as mensalidades que faltam (fidelidade menos os meses completos desde o primeiro ciclo até o fim do último ciclo cobrado), lançada como cobrança avulsa do aluno, paga na recepção como uma mensalidade, na categoria de receita "Multa de cancelamento". A multa não conta como ciclo para acesso nem para cobertura.
  - **Trancamento.** Adia o fim do ciclo pago e o vencimento pelos dias trancados, sem taxa; durante o período a entrada é barrada. Exige o aluno sem mensalidade em atraso, o ciclo do início pago e início a partir de hoje. Políticas `trancamento.min_dias` (padrão 7) e `trancamento.max_dias_ano` (padrão 60, por ano civil, somando os trancamentos aprovados).
  - **Permissões.** `alunos:contrato_solicitar` (recepção, gestor) e `alunos:contrato_aprovar` (gestor); admin e dono têm as duas.
- **Validação:** `tests/scripts/smoke-politicas-datas.js`, `tests/scripts/smoke-politicas-lote2-datas.js`, `tests/scripts/smoke-politicas-lote2b-datas.js`, `tests/e2e/playwright/politicas.spec.js` e `tests/e2e/playwright/contrato.spec.js`.

### Bloco 1 — Operação completa (22/12/2026)

**FIN-09 — Contas a pagar.**

- **Fornecedor** da Rede, com nome único sem diferenciar acento e maiúscula, CNPJ ou CPF opcional, contato e situação. Inativo some da escolha e continua nas contas antigas.
- **Parcelada:** 2 a 60 parcelas mensais. O centavo que sobra da divisão vai na primeira. Cada parcela é lançada no mês do vencimento; mês fechado recusa a criação inteira (`423`).
- **Todo mês:** a rotina diária deixa as contas prontas até o fim do mês seguinte, pula mês fechado e não recria a que alguém apagou. Reajuste vale para as pendentes de hoje em diante. Encerrar remove as pendentes futuras e preserva vencidas e pagas.
- **Vencidas** em quatro faixas: 1 a 7, 8 a 30, 31 a 60 e mais de 60 dias. O cartão, a lista filtrada e o relatório usam a mesma regra.
- **Comprovante** em PDF, JPEG, PNG ou WebP até 5 MB, conferido pelo conteúdo, fora da pasta pública. Só abre com sessão e na unidade da conta. Removido sai da lista, e o arquivo fica.
- **Aceite:** `smoke-fin-09-contas-pagar` 46/46 e `operacao-completa.spec.js`.

**REL-01 — Relatórios.** Inadimplência, ausentes, frequência, vendas por produto, receita por plano, despesas por categoria, contas a pagar e caixas, com CSV para Excel e impressão. Gestor vê os quatro primeiros; financeiro, admin e dono veem todos. Os totais batem com o Dashboard Financeiro. Aceite: `smoke-relatorios` 29/29, também sobre o ano fictício.

**OPS-01 — Rotinas e backup (ADR-006).** Todo dia depois das 3h, ou quando a API subir: contas recorrentes, cópia do banco e conferência dos dados. Uma execução por dia mesmo com duas APIs, até três tentativas, com histórico. A cópia só vale depois de restaurada e conferida. Retenção de 7 dias, 4 semanas e 12 meses. A segunda cópia sai cifrada (AES-256-GCM) para a pasta escolhida. Só a conta master vê a tela e recebe o aviso de falha, porque a cópia tem dados de todas as Redes. Aceite: `smoke-rotinas` 39/39.

**ACE-01 — Entrada com operador e listas no servidor.** A entrada grava quem registrou, o dia e a hora no fuso da academia. Alunos, acessos, mensalidades e pagamentos têm busca, filtro e página no banco; sem `pagina`, a lista para em 200 itens e o cabeçalho `X-Lista-Limitada` avisa.

### FIN-11 e FIN-12 — Dia no fuso da academia e cobrança com vencimento em mês fechado

Achados do L07.1; decisões do dono de 07/12/2026.

- **FIN-11.** Todo "hoje" de regra de negócio segue o fuso da academia (`APP_TIMEZONE`, padrão `America/Sao_Paulo`), e não o UTC: trava de período em vendas, estornos, mudança de plano e de vínculo; data de emissão manual de cobrança; cobertura; diagnóstico de consistência; e os períodos dos indicadores (diário, semanal, mensal, trimestre, semestre e anual). A venda passa a ter `data_operacao` (o dia da venda no fuso da academia), usada pela conferência, pelo fechamento, pelos indicadores, pelo filtro de vendas e pelo lançamento da receita; `data_venda` continua guardando o instante em UTC. Ao iniciar, a API preenche `data_operacao` das vendas antigas a partir do próprio `data_venda`. Uma venda às 22h30 do último dia do mês fica nesse mês.
- **FIN-12.** Na cobrança padrão, se o vencimento proposto cai num mês já fechado, a cobrança vence no primeiro dia do primeiro mês aberto. O ciclo coberto (início e fim) e o dia de vencimento do aluno não mudam. A prévia mostra o vencimento ajustado e informa o original (`vencimento_original`). Se nenhum mês até hoje estiver aberto, a emissão continua recusada (`423 PERIODO_FECHADO`).
- **Validação:** `tests/scripts/smoke-fin-11-12-datas.js`; regressão do `smoke-sqlite.ps1`.

### L04 — Estorno de baixa em mês fechado

Decisão 5 de 16/11/2026 e decisões de 28/11/2026 (sublote G).

- **Quando.** O fluxo de pedido segue o do sublote C (solicitar, autorizar, executar). Se o mês da conta ou o mês da baixa estiver fechado na execução, o estorno vira ajuste no mês atual; com os dois abertos, a conta volta a pendente como antes. O mês atual precisa estar aberto. A fila avisa o modo previsto.
- **Baixa original.** Fica intacta no mês fechado (status, data, meio e valor) e ganha a marca de estornada, com a data do ajuste. Não aceita novo estorno nem correção do meio.
- **Ajuste.** Lançamento `ajuste_estorno_baixa` pago na data de hoje, com o tipo invertido (despesa estornada vira entrada; receita estornada vira saída), vinculado ao pedido. O meio sugerido é o da baixa; quem executa pode trocar, com motivo.
- **Valor devido.** Quem executa informa se o valor continua devido. Se sim, nasce uma conta pendente no mês atual, com a mesma descrição, tipo, valor e categoria, citando a original e o pedido.
- **Relatórios.** O ajuste fica em "Estornos e ajustes", separado das receitas e despesas comuns, e entra no saldo do período: indicadores do Financeiro, conferência por meio do fechamento e painel da Rede. Estornos de pagamento e de venda seguem como estão.
- **Validação:** `tests/scripts/smoke-l04-estorno-baixa-ajuste.js` e `tests/e2e/playwright/estorno-baixa-ajuste.spec.js`.

## 15. Critérios de aceite do produto

O produto pode ser considerado pronto para PostgreSQL/deploy de portfólio quando:

- Login, logout, logout-all, refresh e `/auth/me` funcionam conforme critério de segurança definido.
- Access token cru não é salvo em banco, log ou Auditoria.
- Refresh token opera por cookie HttpOnly com rotação.
- Matriz de permissões está documentada, revisada e validada por perfil.
- Segurança de sessão frontend/produção está concluída ou documentada como pendência bloqueante antes de produção comercial.
- Frontend não depende de token persistente em `localStorage` em modo de produção, ou essa dependência está formalmente bloqueada para produção.
- Financeiro permanece restrito por perfil.
- Consolidado da Rede permanece somente leitura.
- Histórico de Atividades permanece somente leitura e escopado.
- Regras de mensalidade, pagamento, fechamento, reversão e acesso estão testadas ou listadas como pendência antes do deploy.
- Smoke test geral foi executado e documentado antes de PostgreSQL/deploy.
- Schema foi congelado para migração.
- Dados fictícios/teste foram separados de qualquer dado real.
- Deploy web tem configuração mínima segura para CORS, cookies, HTTPS e variáveis de ambiente.
