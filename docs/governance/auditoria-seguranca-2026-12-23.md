# Auditoria de segurança · 23/12/2026 (fim do bloco 2)

Feita com o método da skill [`security-audit`](https://github.com/cloudflare/security-audit-skill), da Cloudflare (licença MIT, commit `ff8913c`), que ficou em `.claude/skills/security-audit`.

## O que foi e o que não foi feito

**Feito:** uma passada de um revisor só, lendo o código novo do bloco 2 e as partes de login, sessão, erros, proxy e cópia do banco, com as listas de ataque da skill para web, autenticação, isolamento de dados e esgotamento de recursos. Mais uma sonda automática em todas as 258 rotas da API, numa base descartável.

**Não feito:** a auditoria completa da skill, que divide o código entre cerca de 90 revisores por 1,7 hora e pede sua autorização. Também não houve teste contra um endereço publicado, porque ainda não existe. Uma passada só não encontra tudo: rode a completa antes da primeira academia real.

## Resultado da sonda

| Teste | Resultado |
| --- | --- |
| Toda rota sem login | Nenhuma entrega dado. Fora as públicas (saúde, login, renovação e porta dos equipamentos), só `/test-db` responde, e ela não existe em produção |
| Dona de outra rede em 605 pedidos com IDs desta rede (ler, alterar, apagar) | Nenhum dado devolvido e **nenhuma tabela desta rede alterada** (comparação antes e depois) |
| Dona de outra rede usando no corpo IDs desta (aluno, plano, mensalidade, produto, equipamento, unidade) | Recusado em todos os casos conclusivos; seis pedidos pararam antes, por campo faltando |
| Unidade alheia no cabeçalho, em todas as rotas | `403` em todas |
| Papéis × rotas de leitura | Uma falha: ver item 1 |
| `npm audit` | 0 vulnerabilidades conhecidas na API e nas telas |

## Achados corrigidos

| # | Gravidade | O que acontecia | Correção |
| --- | --- | --- | --- |
| 1 | Média | O **operador de acesso** lia pela API todas as mensalidades e pagamentos da unidade, com valores | Permissão nova `mensalidades:visualizar`; a tela dele também não mostra mais |
| 2 | Média | Uma rajada de senhas ao mesmo tempo passava na frente do limite de tentativas | A tentativa entra na conta antes de a senha ser conferida. Com 25 ao mesmo tempo, no máximo 5 são conferidas |
| 3 | Média | Um estranho errando a senha de propósito trancava o dono para fora da própria conta | Quem já entrou naquele endereço nos últimos 30 dias não sofre o limite geral da conta |
| 4 | Média | A cópia do banco (`pg_dump`) ia para o servidor sem conferir o certificado | Certificado obrigatório e conferido fora do próprio computador, como na API |
| 5 | Média | Atrás do Fly.io, todo mundo pareceria o mesmo endereço, e 60 erros de senha travariam todos | `TRUST_PROXY` aceita o número de proxies |
| 6 | Baixa | Erro interno em 7 grupos de rotas devolvia o texto do banco | Resposta genérica com código, e o erro vai para o registro |
| 7 | Baixa | Tokens inventados enchiam a trilha de auditoria sem limite, sem precisar de conta | No máximo 20 registros por endereço a cada 15 minutos; erros do sistema, 60 por minuto |
| 8 | Baixa | Login e e-mail da mesma conta tinham limites separados | Somam no mesmo limite |
| 9 | Baixa | Endereço ou cookie malformado virava erro 500 | `400` ou `401` |
| 10 | Baixa | O cabeçalho antigo de operador podia ser ligado em produção por engano de configuração | Nunca vale em produção |
| 11 | Baixa | Dava para fechar o mês 1 do ano 1 | Ano entre 2000 e 2100 |

Os itens 1 a 3 e 7 a 9 e o 11 têm teste no `smoke-bloco2.js`.

## Precisa de você

- **O repositório é público, e o histórico guarda uma base antiga.** O arquivo `academia-backup-antes-limpeza-mensalidades-2026-03-30…sqlite` tem 19 alunos e 3 telefones. Ele sai da pasta neste commit, mas continua no histórico. **Deixe o repositório privado** (Settings > General > Danger Zone). Se algum desses dados for de gente real, o histórico precisa ser reescrito: me avise antes de fazer.
- **Segundo fator da conta master.** Você decidiu deixar para depois. Continua sendo a proteção que mais falta antes do primeiro cliente, porque essa conta alcança todas as academias.

## Aplicativo da recepção (23/12/2026)

Revisão do código novo feita por quem o escreveu, com testes. Não é auditoria independente.

- **Computador roubado ou curioso:** banco cifrado, chave no cofre do Windows, sem telefone nem valor. A chave pode ser cancelada, e a cópia vence em 24 horas mesmo sem internet. Quem entra no Windows daquele usuário continua vendo os nomes.
- **Tela da internet com defeito:** alcança só quatro pedidos do aplicativo, sem arquivo, rede ou Node. Outro site abre no navegador, nunca na janela.
- **Chave do computador:** só sincroniza e envia entradas da própria unidade. Com ela dá para inventar entradas daquela unidade, que ficam marcadas com o nome do computador.
- **Chave de cartões:** cada unidade tem a sua. Antes, a mesma chave valia para todas.
- **Atualização:** o instalador não é assinado. A proteção é a conta do GitHub que publica: ligue a verificação em duas etapas nela.

## Limites conhecidos, sem correção agora

- O equipamento com a chave recebe o primeiro nome do aluno na mensagem de boas-vindas. Quem roubar a chave consegue testar códigos de aluno. A chave é por equipamento e pode ser trocada na hora.
- O simulador deixa a recepção registrar uma entrada sem o aluno estar ali, como o botão "Registrar acesso" já deixa. A trilha mostra o equipamento simulado.
- As fotos de produto são públicas para quem tiver o endereço do arquivo.

## Rodar de novo

No Claude Code, dentro da pasta do projeto: `/security-audit`. Para olhar só uma mudança, peça "revisão de segurança deste PR". Para a completa, peça "auditoria completa" e autorize os revisores.
