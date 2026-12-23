# Gym System · Blocos de trabalho e checklist de decisões

Montado pelo Claude em 22/12/2026 a partir do [Kanban](gym-system-contexto-e-kanban.md), das [decisões](gym-system-decisoes-2026-12-03.md), das [diretrizes de arquitetura](gym-system-diretrizes-arquitetura-em-avaliacao.md), dos [requisitos](requisitos-base.md) e da [matriz de permissões](matriz-permissoes.md). A divisão em blocos e as sugestões são propostas do Claude. Só vale como decisão o que o dono marcar.

**Como responder:** número e letra, vários de uma vez. Exemplo: `1.1a 1.2b 2.4a`. Onde não houver letra, escreva a resposta. "Sugestão em tudo do bloco 1" também serve. Cada resposta vira `[x]` aqui, com a data.

## 1. Blocos

Um bloco por vez. Cada um termina com testes completos, PR e aceite do dono.

| Bloco | O que entra | Lotes | Termina quando |
| --- | --- | --- | --- |
| **1 · Operação completa e PostgreSQL** (integrado: `49da9f8`, PR #24, e `3442c26`, PR #25; as sobras entraram no bloco 2; falta medir no Supabase) | Listas rápidas, achados do L05, contas a pagar, relatórios com CSV e impressão, rotinas, backup e troca do banco | L13, partes de L05, L14 e L22, FIN-09 | As telas e os testes passam no SQLite e no PostgreSQL, e a cópia dos dados bate linha a linha e centavo a centavo |
| **2 · Demonstração no ar** (era "Piloto no ar"; código pronto em 23/12/2026, falta contratar a hospedagem e publicar) | Pacotes vulneráveis, minha conta e sessões, motivo no acesso da conta master, liberação manual por gestor e recepção, rotinas de caixa e de logs, publicação com dados fictícios e verificação de "no ar". Recuperação de senha por e-mail e segundo fator ficam para quando houver cliente. | L05, L14, L15, GS-04 a GS-06 | Um link com dados fictícios funciona no Supabase, com backup restaurado e aviso de queda. O piloto com academia real começa quando houver cliente. |
| **3 · Livro-razão** | Um registro único de movimentos, separando caixa e competência, com todos os relatórios saindo dele; conciliação por extrato | FIN-02, FIN-04 a FIN-06, FIN-08 | Todas as telas de dinheiro leem a mesma fonte e batem com o gabarito do ano fictício |
| **4 · Matriz e Filial** | Matrícula única na rede, unidades do plano, visita à filial | L06 a L09, GS-02 | Um aluno com uma matrícula entra nas unidades do plano, e a mensalidade cai no caixa da unidade do contrato |
| **5 · Conectores e assinatura do SaaS** | Base de plugins, planos do SaaS, primeiro gateway, taxa e repasse do cartão | L10 a L12, L16, L17, FIN-07 | Uma academia assina, paga, atrasa e é suspensa em sandbox, sem mexer no dinheiro dos alunos |
| **6 · Recorrência do aluno** | Cobrança automática, falha, reenvio e cancelamento | L18, L19 | Um pagamento confirmado baixa uma mensalidade, uma vez só |
| **7 · Catraca e academia sem internet** (adiantado em 23/12/2026: o programa local decide sem internet por 24 h e envia as entradas; falta o conector da catraca física) | API local, primeiro equipamento, 24 h sem internet | L20, L21 | A catraca decide sem internet, e as entradas sobem uma única vez quando a conexão volta |
| **8 · Fechamento do produto** | Aceite final e o que sobrar da troca de tecnologia (a casca desktop foi adiantada em 23/12/2026) | L13.1, L22 | Todos os fluxos combinados homologados |

**Mudanças em relação ao Kanban, confirmadas pelo dono em 22/12/2026 (item 0.1):**

- O piloto de uma academia (bloco 2) vai ao ar antes da cobrança do SaaS (bloco 5). No Kanban, a publicação (L15) dependia do gateway (L12).
- O livro-razão ganhou bloco próprio. A proposta de 03/12 o colocava dentro da troca de banco. O bloco 1 troca só o banco e mantém as regras, para os mesmos testes provarem que nada mudou.
- A troca para PostgreSQL já entrou no bloco 1, por decisão sua de 22/12. O ADR-004 a previa depois da homologação do L05.

## 2. Checklist

### 0 · Ordem e escopo

- [x] **0.1 Ordem dos blocos.** a) Como na tabela **(sugestão)** · b) Matriz e Filial antes do livro-razão · c) Outra ordem **→ a (22/12/2026)**
- [x] **0.2 Escopo congelado.** a) Ideia nova vai para a lista "Depois do piloto" e não entra no bloco em andamento **(sugestão)** · b) Pode entrar a qualquer momento **→ a (22/12/2026)**
- [x] **0.3 TypeScript e NestJS (L13.1).** Já aprovado no ADR-004. a) Manter, mas só no bloco 8 **(sugestão)** · b) Tirar do plano · c) Fazer logo depois do bloco 1 **→ só se tiver ganho real: menos travamentos ou erros, código mais fácil de reutilizar, ler e descrever (22/12/2026)**

### 1 · Operação completa e PostgreSQL (integrado)

- [x] **1.1 Contas a pagar, como já fiz:** fornecedor vale para a rede toda; cada parcela é lançada no mês do vencimento; conta mensal fica pronta até o fim do mês seguinte; atraso em 1–7, 8–30, 31–60 e mais de 60 dias. a) Confirmo · b) Mudar: ____ **→ a (22/12/2026)**
- [x] **1.2 Quem vê os relatórios, como já fiz:** gestor vê inadimplência, ausentes, frequência e vendas; financeiro, admin e dono veem todos; recepção não vê nenhum. a) Confirmo · b) Mudar: ____ **→ a (22/12/2026)**
- [x] **1.3 O perfil Financeiro cria contas e dá baixa?** Aberta desde novembro. Hoje ele consegue. a) Sim, as duas coisas **(sugestão)** · b) Só cria · c) Nenhuma **→ a (22/12/2026)**
- [x] **1.4 Onde fica a segunda cópia do backup?** O ADR-006 já exige cópia criptografada fora do provedor. a) Pasta do Google Drive ou OneDrive no computador **(sugestão para começar)** · b) HD externo · c) Armazenamento em nuvem próprio (S3, R2) **→ a (22/12/2026)**
- [x] **1.5 Como você quer ser avisado se uma rotina falhar?** a) Aviso na tela ao entrar com a conta master **(sugestão até haver e-mail)** · b) E-mail · c) WhatsApp **→ a e c (22/12/2026)**. O aviso na tela já existe; o WhatsApp entra com o conector de mensagens (5.6).
- [x] **1.6 "Rollback programado".** a) Automático só num banco de teste; na produção, só com você mandando **(sugestão)** · b) Automático também na produção **→ a (22/12/2026)**
- [x] **1.7 Juros por dia de atraso.** a) 1/30 do percentual mensal por dia, como está **(sugestão)** · b) Mês cheio a partir do 1º dia **→ a (22/12/2026)**
- [x] **1.8 Teto de multa e juros.** a) 2% de multa e 1% ao mês, como está **(sugestão)** · b) Sem teto · c) Outro: ____ **→ a (22/12/2026)**
- [x] **1.9 Estorno devolve também a multa e os juros?** a) Sim, como está **(sugestão)** · b) Não **→ a (22/12/2026)**
- [x] **1.10 Metas de desempenho e aparelho mínimo (ADR-008).** a) Aprovar como metas a medir **(sugestão)** · b) Mudar: ____ **→ a (22/12/2026)**

### 2 · Demonstração no ar

- [x] **2.1 Qual academia é o piloto e quem confere?** **→ sem cliente ainda; o bloco 2 entrega uma demonstração no ar com dados fictícios (22/12/2026)**
- [ ] **2.2 Onde a API fica hospedada?** O banco já é Supabase. a) Fly.io em São Paulo, cerca de US$ 11 por mês, com endereço HTTPS sem precisar de domínio **(sugestão para a demonstração, mudada em 23/12/2026 porque não há domínio)** · b) VPS em São Paulo, a partir de R$ 29,99 por mês pago por 24 meses; precisa de domínio · c) Render ou Railway, mais baratos, mas fora do Brasil. O contêiner é o mesmo nos três. Comparação em [publicacao.md](../setup/publicacao.md).
- [x] **2.3 Domínio e e-mail do sistema.** A recuperação de senha depende de e-mail. **→ não tem domínio nem e-mail; ficam para quando houver cliente (22/12/2026)**
- [x] **2.4 Conta master com segundo fator no login?** a) Sim, antes de ir ao ar **(sugestão)** · b) Depois **→ b (22/12/2026)**
- [x] **2.5 A conta master vê o dinheiro de todas as academias em produção?** Hoje vê e altera tudo. a) Vê, com motivo informado e registrado **(sugestão)** · b) Livre, só com registro · c) Só com autorização do dono da academia **→ a (22/12/2026)**
- [x] **2.6 Recepção e gestor podem liberar a entrada na mão?** Hoje só dono, admin e operador de acesso. a) Gestor sim, recepção sim com motivo **(sugestão)** · b) Só gestor · c) Ninguém a mais **→ a (22/12/2026)**
- [x] **2.7 O gestor vê algum financeiro?** a) Só os relatórios do item 1.2 **(sugestão)** · b) Um resumo do mês · c) Tudo **→ a (22/12/2026)**
- [x] **2.8 Admin cria unidade?** a) Não, só dono e master **(sugestão)** · b) Sim **→ a (22/12/2026)**
- [x] **2.9 Admin tem o mesmo acesso financeiro do dono?** a) Quase: não reabre mês, não mexe no plano de contas da rede nem no consolidado integral, como está **(sugestão)** · b) Igual ao dono **→ a (22/12/2026)**
- [x] **2.10 Monitoramento.** a) Verificação de "no ar" e de erros, com aviso **(sugestão)** · b) Grafana ou Zabbix desde o começo **→ a (22/12/2026)**
- [x] **2.11 "Separação de matrizes, de afazeres".** O que você quis dizer? **→ separar por academia e unidade, e tarefas por pessoa (22/12/2026)**

- [ ] **2.12 Central de integrações, como já fiz:** rosto e digital ficam no equipamento, com autorização do aluno; admin e dono cadastram equipamento; recepção e gestor cadastram o aluno; saída sempre liberada. a) Confirmo **(sugestão)** · b) Mudar: ____
- [ ] **2.13 Operador de acesso sem ver mensalidades nem pagamentos, como já fiz.** a) Confirmo **(sugestão)** · b) Volta a ver
- [ ] **2.14 Deixar o repositório do GitHub privado.** O histórico guarda uma base antiga com 19 alunos. a) Sim **(sugestão)** · b) Fica público. Os dados daquela base eram de gente real? ____

### 3 · Livro-razão

- [ ] **3.1 Regime dos relatórios.** a) Os dois, com botão para trocar entre caixa e competência **(sugestão)** · b) Só caixa
- [ ] **3.2 Conciliação por extrato (FIN-08).** a) Importar OFX **(sugestão)** · b) CSV do banco · c) Deixar para depois
- [ ] **3.3 Compra anual parcelada no cartão.** a) Receita de competência dividida nos 12 meses **(sugestão)** · b) Tudo no mês da compra

### 4 · Matriz e Filial

- [ ] **4.1 CPF no cadastro do aluno.** Ajuda a achar cadastro repetido. Hoje não existe. a) Opcional, com aviso se já existir **(sugestão)** · b) Obrigatório · c) Não ter
- [ ] **4.2 Cadastro repetido entre unidades.** a) O sistema sugere e uma pessoa confirma cada junção **(sugestão)** · b) Junta sozinho quando nome e nascimento baterem
- [ ] **4.3 Qual matrícula fica ao juntar?** a) A mais antiga; a outra continua achando o aluno na busca **(sugestão)** · b) Número novo para todos
- [ ] **4.4 Unidades do plano.** a) O dono marca as unidades em cada plano **(sugestão)** · b) Todo plano vale em toda a rede
- [ ] **4.5 Mudou as unidades de um plano. Vale quando?** a) Na próxima renovação; ciclo pago não muda **(sugestão)** · b) Na hora
- [ ] **4.6 Dependente treina onde?** a) Nas mesmas unidades do titular **(sugestão)** · b) Escolhe por dependente
- [ ] **4.7 Transferir o contrato de unidade.** a) No próximo ciclo; o que já foi pago fica no caixa da unidade antiga **(sugestão)** · b) Na hora, dividindo o valor
- [ ] **4.8 Trocar o dia de vencimento do aluno (D4).** a) Próximo ciclo proporcional até o novo dia **(sugestão)** · b) Não permitir
- [ ] **4.9 Trimestral e semestral (D9).** a) Pago de uma vez, cobre o período inteiro **(sugestão)** · b) Cobrado mês a mês com fidelidade · c) Os dois
- [ ] **4.10 Fuso por unidade (D11).** a) Só quando houver academia fora do horário de Brasília **(sugestão)** · b) Já
- [ ] **4.11 Plano compartilhado (D12).** Quem paga e o que acontece se o titular sair? ____

### 5 · Conectores e assinatura do SaaS

- [ ] **5.1 Como você cobra a academia?** a) Mensalidade por unidade **(sugestão)** · b) Por faixa de alunos ativos · c) Valor único por rede
- [ ] **5.2 Preços e período de teste.** ____
- [ ] **5.3 Academia atrasou o SaaS.** a) Avisa, depois de N dias só leitura, depois suspende; a catraca não para de uma vez **(sugestão)** · b) Suspende no vencimento. Quantos dias? ____
- [ ] **5.4 Academia cancelou.** Por quanto tempo os dados ficam disponíveis para exportar? ____
- [ ] **5.5 Primeiro gateway.** Pix, cartão recorrente e boleto no Brasil. Comparo taxas e contratos quando você quiser. ____
- [ ] **5.6 Segundo conector.** a) Mensagens por WhatsApp **(sugestão)** · b) Emissão fiscal · c) ERP
- [ ] **5.7 Venda no cartão.** a) Fica "a receber" até o repasse, com a taxa como despesa **(sugestão)** · b) Conta como recebida no dia, como hoje

### 6 · Recorrência do aluno

- [ ] **6.1 Meios.** a) Cartão e Pix automático **(sugestão)** · b) Só cartão
- [ ] **6.2 Cobrança falhou.** Quantas tentativas, em quantos dias? O aluno entra nesse meio-tempo? ____
- [ ] **6.3 Aluno cancelou no meio do ciclo.** a) Treina até o fim do ciclo pago, como no cancelamento atual **(sugestão)** · b) Para na hora

### 7 · Catraca e academia sem internet

- [ ] **7.1 Marca e modelo da catraca do piloto.** Sem isso o bloco não começa. ____
- [x] **7.2 Identificação.** **→ todas: a academia escolhe na central de integrações o que aceita (22/12/2026).** A central, o cadastro por aluno e a catraca simulada ficaram prontos no bloco 2.
- [ ] **7.3 O que funciona sem internet?** Feito como a, por ser o que você decidiu em 20/11; confirme. a) Só a entrada **(sugestão)** · b) Também vender e receber. A opção b exige regras novas de caixa e estoque.
- [ ] **7.4 Computador da API local.** O aplicativo serve para os dois. a) O da recepção **(sugestão para o piloto)** · b) Um dedicado, sempre ligado

### 8 · Fechamento e lista "Depois do piloto"

Itens já citados nos documentos, sem regra definida. Sugestão: ficam todos fora até o piloto fechar. Marque só o que não puder esperar, com o bloco.

- [ ] 8.1 Campanhas e promoções, com aprovação
- [ ] 8.2 Recepção pedir desconto e gestor aprovar
- [ ] 8.3 Preço manual na venda
- [ ] 8.4 Registro de perda de estoque
- [ ] 8.5 Estorno de parte de uma venda
- [ ] 8.6 Planos exclusivos de uma unidade
- [ ] 8.7 Aplicativo do aluno
- [x] 8.8 Casca desktop (Electron) **→ adiantada a pedido do dono; código pronto em 23/12/2026, falta testar num Windows. Ver [aplicativo-recepcao.md](../setup/aplicativo-recepcao.md)**
- [ ] 8.9 Exportar todos os dados da academia
- [ ] 8.10 Atualizações do aplicativo: a) repositório público só com os instaladores, `gym-system-instalador` **(sugestão, já configurada; falta criar)** · b) no próprio `gym-system`, que então não pode ficar privado
- [ ] 8.11 Assinatura digital do instalador (paga). a) Quando houver cliente **(sugestão)** · b) Já
