# Publicar a demonstração

Um contêiner com a API e as telas no mesmo endereço, e o banco no Supabase. As telas ficam na raiz e a API em `/api`, então não há CORS para configurar.

**Testado em 23/12/2026:** a partida publicada (`npm run start:publicado`) no Linux, com SQLite e com PostgreSQL 16 local, login, telas, carga e vigia. **Ainda não testado:** montar a imagem do `Dockerfile` (o ambiente do Claude não baixa imagens), o Fly.io e o Supabase de verdade. A primeira publicação confirma os três.

## 1. Onde hospedar (item 2.2 do checklist, aberto)

Preços consultados em 22/12/2026. Confira na página de cada um antes de contratar.

| Opção | Custo por mês | São Paulo? | Endereço com HTTPS sem ter domínio? |
| --- | --- | --- | --- |
| **Fly.io, 1 GB (sugestão para a demonstração)** | cerca de US$ 11, cobrado por uso | Sim | Sim, `https://<nome>.fly.dev` |
| VPS Hostinger KVM 1, 4 GB | R$ 29,99 no contrato de 24 meses pago adiantado; R$ 59,99 na renovação | Sim | Não: precisa de domínio e de um proxy com certificado |
| Render Starter, 512 MB | US$ 7 | Não | Sim |
| Railway Hobby | US$ 5 de mínimo, com US$ 5 de uso | Não | Sim |

- Você não tem domínio, e o Fly já dá endereço com HTTPS. Por isso ele é a sugestão agora. O contêiner é o mesmo: dá para mudar para a VPS quando houver cliente.
- API e banco precisam ficar na mesma região. Com o Supabase em São Paulo e a API nos EUA, cada consulta ganharia a viagem de ida e volta.
- **Supabase grátis** serve para a demonstração, com dois limites: pausa depois de uma semana sem uso e não faz backup. A rotina diária do sistema consulta o banco todo dia e guarda a própria cópia. Com cliente real, o plano pago (US$ 25) é o mínimo.

## 2. Preparar o banco

No seu computador, com os dados fictícios. Escolha uma senha para as contas da demonstração: `dev12345` está no GitHub e não serve para um endereço público.

```cmd
set "SQLITE_PATH=backend\demo.sqlite"
set "SEED_DEV_PASSWORD=<senha das contas da demonstracao>"
set "BOOTSTRAP_ADMIN_PASSWORD=<outra senha, so da conta master>"
npm run db:seed:dev
node backend\scripts\gerarAnoFicticio.js --inicio=2026-01-01 --fim=<ontem, AAAA-MM-DD> --gabarito=backend\demo.gabarito.json
```

Com o fim em ontem, os alunos aparecem com mensalidade em dia e o mês atual fica aberto para vender e receber. Leva cerca de 10 minutos. Gere de novo quando a demonstração envelhecer.

Crie o projeto no Supabase em **São Paulo**. Baixe o certificado em **Database > SSL** e copie a conexão do **session pooler** (porta 5432). Depois:

```cmd
set "DATABASE_URL=postgresql://<usuario>:<senha>@<host>:5432/postgres"
set "DATABASE_CA_FILE=C:\caminho\prod-ca-2021.crt"
npm run db:pg:migrar
npm run db:pg:copiar -- --origem=backend\demo.sqlite
```

## 3. Publicar no Fly.io

Instale o `flyctl`, entre com `fly auth login` e troque o nome do app no `fly.toml`.

```cmd
fly apps create <nome>
fly volumes create dados --region gru --size 1
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
fly secrets set CREDENCIAL_CHAVE=<o codigo gerado acima> DATABASE_URL="<conexao>" BOOTSTRAP_ADMIN_PASSWORD="<senha da conta master>"
type C:\caminho\prod-ca-2021.crt | fly secrets set DATABASE_CA=-
fly deploy
npm run vigiar -- https://<nome>.fly.dev
```

Guarde a `CREDENCIAL_CHAVE` fora do computador. Se ela mudar, todos os cartões e QR Codes precisam de novo cadastro.

Confira depois do primeiro acesso: em **Minha conta**, o endereço da sua sessão tem que ser o seu IP. Se aparecer o do servidor, ajuste `TRUST_PROXY` no `fly.toml`, porque o limite de tentativas de login depende disso.

## 4. Publicar num servidor próprio

```cmd
copy backend\.env.example .env
docker compose up -d --build
```

Preencha o `.env` da raiz antes. O sistema responde só em `127.0.0.1:8080`; o HTTPS fica num proxy na frente (Caddy ou nginx) com o seu domínio.

## 5. Aviso de queda

Aponte um monitor externo para `https://<endereco>/api/health/completo`. O endereço responde `200` com o banco no ar e `503` sem ele. O plano grátis do UptimeRobot confere a cada 5 minutos e avisa por e-mail e no aplicativo. Para conferir na hora: `npm run vigiar -- https://<endereco>`.

As rotinas da madrugada e os erros do sistema aparecem no aviso da conta master ao entrar.

## 6. Atualizar e voltar atrás

- **Atualizar:** `fly deploy`. A partida aplica as migrações que faltam antes de abrir a porta.
- **Voltar a versão:** `fly releases` e `fly deploy --image <imagem anterior>`. As migrações só acrescentam, então a versão anterior continua abrindo o banco.
- **Voltar os dados:** só com ordem do dono (item 1.6). A cópia mais nova fica em `/dados/backups`. Restaure com `pg_restore` num banco vazio, confira e só então troque o `DATABASE_URL`. O `npm run db:restore` é só para o SQLite.

## 7. Conferir antes de mandar o link

- [ ] `npm run vigiar` sem erro e a faixa "Demonstração" aparecendo
- [ ] Repositório do GitHub privado, ou as senhas da demonstração diferentes das que estão nele
- [ ] Conta master com senha própria, que ninguém mais tem
- [ ] `node tests\scripts\carga.js --base-url=https://<endereco>/api --senha=<senha>` dentro das metas. Grava entradas de teste: rode antes de mostrar a alguém
- [ ] `node tests\scripts\aparelho-minimo.js --url=https://<endereco> --senha=<senha>` dentro da meta
- [ ] Rotina de cópia do banco rodada uma vez em **Rotinas e backup**
