# Troca para PostgreSQL (Supabase)

Lote L13, bloco 1. O sistema continua funcionando com SQLite. O PostgreSQL só entra quando `DATABASE_URL` existe, sem mudar regra de negócio nem tela.

## Como funciona

- **Um SQL só.** O código segue escrito uma vez. `backend/database/postgres/dialeto.js` traduz as diferenças, e as funções de data ficam no banco (`001_compatibilidade.sql`).
- **Mesma lógica de dados.** Datas continuam em texto ISO e sim/não continua em 0/1. Dinheiro deixa de ser ponto flutuante e vira `NUMERIC(14,2)`, exato em centavos.
- **Uma gravação por vez.** As transações entram em fila no banco, como no SQLite. Saldo, estoque, caixa e reenvio seguem corretos com mais de uma API no ar. O custo é o limite de gravações simultâneas. Se um dia pesar, a fila passa a ser por unidade, com teste próprio.
- **Vínculos conferidos.** O SQLite deste projeto não verifica chave estrangeira. O PostgreSQL recusa registro que aponta para algo que não existe.
- **Acesso só pela API.** As chaves públicas do Supabase (`anon` e `authenticated`) ficam sem permissão em todas as tabelas, com RLS ligada e sem política. O isolamento entre Redes e unidades continua na API.

## Preparar o Supabase

1. Crie o projeto na região São Paulo e guarde a senha do banco fora do computador.
2. Em **Database**, baixe o certificado SSL.
3. Copie a conexão **direta** ou do **session pooler** (porta 5432). Não use o transaction pooler (6543) para migrar ou copiar.
4. Em `backend\.env`:

```
DATABASE_URL=postgresql://<usuario>:<senha>@<host>:5432/postgres
DATABASE_CA_FILE=C:\caminho\certificado.crt
```

Em hospedagem que só guarda variáveis, use `DATABASE_CA` com o texto do certificado.

Caracteres especiais na senha precisam ser codificados na URL (`@` vira `%40`). Fora do próprio computador, a conexão sem certificado válido é recusada.

## Copiar os dados

Com a API parada, na pasta do projeto:

```cmd
npm run db:backup
npm run db:pg:migrar
npm run db:pg:copiar -- --origem=backend/academia.sqlite
npm start
```

`http://localhost:3001/test-db` mostra qual banco está em uso.

A cópia não altera o SQLite. Ela trabalha numa transação só e desfaz tudo se algo não bater:

| Conferência | Como |
| --- | --- |
| Linhas e colunas | Cada linha gravada é lida de volta e comparada, campo por campo |
| IDs | Preservados; a numeração continua depois do maior |
| Vínculos | Todas as chaves estrangeiras validadas |
| Dinheiro | Somas em centavos por Rede e unidade, calculadas em cada banco |

O destino precisa estar vazio. Se a API já subiu nele, crie outro banco. O relatório fica em `backups\migracao-<data>.json`.

## Voltar para o SQLite

1. Pare a API.
2. Tire `DATABASE_URL` do `backend\.env`.
3. Rode `npm start`. O SQLite está como estava na hora da cópia.

O que foi registrado no PostgreSQL depois da cópia **não volta** para o SQLite. Por isso, a volta só é simples logo após a troca. Na troca de verdade: escolha um horário sem atendimento, confira caixas, saldo do mês e cinco alunos nos dois bancos, e só então libere o uso. Depois do primeiro dia de operação, um problema se resolve no PostgreSQL, com a cópia de segurança.

## Backup no PostgreSQL

A rotina diária usa `pg_dump`. Instale o cliente do PostgreSQL na mesma versão do servidor ou mais nova e informe `PG_BIN_DIR`. Com `RESTORE_TEST_DATABASE_URL` (um banco vazio, só para isso), cada cópia é restaurada de verdade. Sem ele, só o arquivo é conferido, e a tela diz isso.

O cliente 17 ou mais novo pede ao servidor 16 um ajuste que ele não conhece (`transaction_timeout`). O ajuste não muda os dados, então a conferência aceita só essa recusa. Qualquer outra falha reprova a cópia. Testado com o cliente 16 e o 18.

## Mudanças no banco daqui para a frente

Cada mudança de tabela entra em dois lugares: no `ensure...` do SQLite e num arquivo novo `backend/database/postgres/NNN_nome.sql`. Arquivo já aplicado não muda: a API confere o hash e recusa subir. O `smoke-postgres-esquema` acusa coluna que falte de um dos lados.

## Evidências (22/12/2026)

- `node tests/scripts/smoke-postgres.js`: 33 testes, 26 deles com duas APIs no ar, sem falha. É a mesma suíte do SQLite, menos o `smoke-diagnostico-consistencia`, que testa a ferramenta de linha de comando do SQLite; a conferência em si roda no `smoke-rotinas`.
- Playwright sobre PostgreSQL: 59 cenários sem falha. Um deles, o do backup, passou na segunda rodada, depois que o texto esperado passou a aceitar a cópia sem banco de teste.
- Cópia do ano fictício: 68.789 linhas em 40 tabelas, em 7,4 s, sem diferença.
- Com esses dados, 20 de 21 consultas devolveram resposta idêntica, byte a byte, nos dois bancos. A diferença, no histórico de atividades, é o registro do login de cada teste. A mais lenta levou 242 ms.
- Duas APIs ao mesmo tempo: um pagamento em dez reenvios, três vendas para três itens, um caixa aberto em seis tentativas.

**Bloco 2 (23/12/2026).** A migração `004_bloco2.sql` entrou, com 35 testes nos dois bancos. Um índice novo derrubou a lista de acessos de 120 ms para 8 ms com o ano fictício. Com 50 pessoas ao mesmo tempo, 95% das leituras em 94 ms e das gravações em 21 ms, sem erro (`tests/scripts/carga.js`, banco na mesma máquina).

**Ainda não testado:** o Supabase de verdade. A distância até o servidor soma tempo a cada consulta, e as metas do ADR-008 precisam ser medidas lá.
