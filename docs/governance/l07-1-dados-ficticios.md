# L07.1 · Ano de operação fictícia

Gerador de um ano de uso do sistema, com falhas plantadas e gabarito, para testar relatórios, auditorias e fechamentos com volume. Decisões do dono de 07/12/2026: escala média com Matriz e Filial, período de dezembro de 2025 a novembro de 2026 (dezembro de 2026 fica aberto para operar ao vivo) e quatro tipos de falha plantada.

## Como gerar

Numa base **descartável** já semeada:

```cmd
npm.cmd run db:seed:dev
node backend\scripts\gerarAnoFicticio.js
node tests\scripts\smoke-l071-gabarito.js --db=backend\academia.sqlite --gabarito=backend\academia.sqlite.gabarito.json
```

Parâmetros opcionais do gerador: `--inicio=2025-12-01`, `--fim=2026-11-30`, `--escala=1` (0,05 gera 5% dos alunos e das vendas, para testes rápidos), `--semente=20251201`, `--porta=3390` e `--gabarito=<arquivo>`. O ano completo leva cerca de 10 minutos.

O gerador recusa `NODE_ENV=production`, base sem o seed de desenvolvimento e base que já recebeu o gerador. O gabarito (`backend/*.gabarito.json`) e a base (`backend/*.sqlite`) ficam fora do Git.

## Como funciona

- **Pelas regras do sistema.** O gerador sobe a própria API dentro do processo e opera pelas rotas reais, com o perfil de cada ação: a recepção abre e fecha o caixa, cadastra, emite a cobrança padrão, recebe, registra entradas e vende; o gestor pede estornos e cancela matrículas; o admin aprova; o financeiro executa estornos, paga contas e confere caixas; o admin ou o dono fecham o mês. Caixa obrigatório, idempotência, estoque, permissões, períodos fechados e auditoria valem como na operação real.
- **Relógio simulado.** O relógio do Node anda dia a dia, do início ao fim. As colunas de controle que o SQLite grava com `datetime('now')`, como `created_at` e `updated_at`, ficam com a data real da geração; nenhum relatório depende delas.
- **Mesma semente, mesmo ano.** Nomes, perfis, horários, meios de pagamento e falhas são sorteados por uma semente fixa.
- **Base do seed.** O seed de desenvolvimento cria dados datados pelo dia real da semeadura, que caem dentro do ano simulado. O gerador fotografa a conferência e as divergências de cada mês antes de começar e soma essa base ao esperado.
- **Autoconferência.** A cada fechamento, o gerador exige que a conferência por meio do sistema seja igual ao dinheiro esperado do gabarito e que o fechamento acuse exatamente as falhas plantadas. Para no primeiro desvio.

## O que o ano contém (semente padrão, escala 1)

| Item | Quantidade |
| --- | --- |
| Alunos fictícios | 370 (Matriz cerca de 250, Filial cerca de 120); 55% já matriculados em dezembro, o restante ao longo do ano |
| Pagamentos de mensalidade | 3.810, em Pix, débito, crédito e dinheiro |
| Vendas de produtos | 3.280, algumas em dois meios |
| Entradas na academia | 28.674 (permitidas e negadas) |
| Contas pagas | 120 (aluguel, folha, energia, água e limpeza, por unidade) |
| Caixas do turno | 708 |
| Fechamentos mensais | 24 (12 por unidade) |

Perfis de aluno: pontual, atrasa alguns dias, paga em duas partes, para de pagar (inadimplente), sai da academia (evasão) e sai e volta (retorno).

## Falhas plantadas e gabarito

| Falha | No ano | O que o sistema precisa mostrar |
| --- | --- | --- |
| Dinheiro faltando no caixa (R$ 5 a R$ 80) | 45 caixas; 22 conferidos pelo financeiro no dia seguinte e 23 sem conferência | Diferença registrada no caixa; a sem conferência vira divergência e o mês fecha com ressalva |
| Caixa esquecido aberto no último dia do mês | 12 | O fechamento acusa o caixa aberto; o gestor (ou o dono, na Filial) o encerra com motivo e o mês fecha |
| Estorno de pagamento | 24 | Devolução registrada (parte em outro meio), acesso reavaliado e bloqueado, aluno sai |
| Estorno de venda | 24 | Devolução nos mesmos meios e estoque reposto |
| Estorno de baixa de conta | 2 | Em março (mês aberto) a conta volta a pendente e é paga de novo; em julho (conta de junho, já fechado) vira ajuste no mês atual com nova conta pendente |
| Inadimplência | 15 alunos | A última entrada de cada um é negada |
| Evasão e retorno | 40 saídas, 7 retornos | Quem saiu fica inativo; quem voltou, ativo |

O gabarito registra cada falha (caixa, data, valor, unidade), o dinheiro esperado por meio, mês e unidade, e o que cada fechamento acusou.

## Conferência: `smoke-l071-gabarito.js`

Só lê a base e o gabarito. Confere, mês a mês e por unidade: a conferência por meio gravada no fechamento contra o esperado; as divergências acusadas e as gravadas no fechamento contra as falhas plantadas; com ou sem ressalva. No ano: os conjuntos completos de caixas com diferença, caixas conferidos, caixas encerrados por outra pessoa, pagamentos e vendas estornados (nos dois sentidos: nada a mais no banco, nada faltando); devoluções, acesso bloqueado, estornos de baixa, evasão, retorno e inadimplência.

## Evidências (07/12/2026)

- Ano completo gerado sem erro, com as 24 autoconferências de fechamento aprovadas.
- `smoke-l071-gabarito` 368/368.
- Teste do próprio smoke: com R$ 1,00 alterado no gabarito de maio e uma falha de caixa apagada, o smoke falha em 4 pontos (conferência de maio, meses conferidos, conjunto de caixas com diferença e de caixas conferidos).
- Testes curtos em 5% da escala: dezembro a março e junho a julho, cobrindo os dois estornos de baixa.

## Achados durante a geração

- **FIN-11 · "Hoje" calculado em UTC.** A venda define o dia em UTC (`VendaService.js`), assim como outros pontos (`CoberturaService`, `MensalidadeService`, `ReversaoControladaService`, `VinculoService`, `routes/alunos.js`). Uma venda às 22h do dia 31, no horário da academia, cai no dia 1 do mês seguinte. O gerador vende só até 20h59. Nesta entrega, a venda passou a gravar `data_venda` pela aplicação, no mesmo formato UTC de antes, em vez do padrão do banco. **Decisão do dono (07/12/2026):** usar o fuso da academia em todos os pontos; a venda ganhou `data_operacao` (ver requisitos, "FIN-11 e FIN-12").
- **FIN-12 · Cobrança bloqueada por mês fechado.** Quando um aluno quita com atraso depois do fechamento do mês, a próxima cobrança padrão teria vencimento no mês fechado e o sistema recusa a emissão (`423 PERIODO_FECHADO`). O aluno fica sem cobrança do ciclo seguinte. Aconteceu 2 vezes no ano gerado; o gabarito registra os casos em `achados`. **Decisão do dono (07/12/2026):** a cobrança vence no primeiro dia aberto, sem mudar o ciclo. Com a correção, a emissão desses casos é aceita, com vencimento no primeiro dia aberto.
