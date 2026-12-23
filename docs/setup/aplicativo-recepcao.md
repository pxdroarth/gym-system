# Aplicativo da recepção (Windows)

O sistema continua na web. O aplicativo existe só para o computador da recepção e faz o que o navegador não consegue:

| Fica na web | Fica no aplicativo |
| --- | --- |
| Todas as telas e regras, para dono, gestor e recepção, no navegador ou no celular | Uma janela com essas mesmas telas |
| Banco, dinheiro, relatórios, rotinas | **Programa local:** cópia de quem pode entrar, decisão por até 24 horas sem internet e fila das entradas |
| Tela nova chega ao publicar, sem reinstalar | Porta para os equipamentos da rede da academia, ícone perto do relógio, abrir junto com o Windows e atualização do próprio aplicativo |

Só vender, receber e cadastrar é que param sem internet. Isso segue a decisão de 20/11 (ADR-003).

## Instalar numa academia

1. Rode o `Gym-System-Recepcao-<versão>.exe`. Não pede administrador. Como o instalador ainda não tem assinatura digital, o Windows mostra um aviso azul: **Mais informações > Executar assim mesmo**.
2. Digite o endereço do sistema (por exemplo `academia.fly.dev`).
3. Entre como dono ou admin, abra a engrenagem, **Integrações**, aba **Computador da recepção**, e clique em **Conectar este computador**. A chave vai direto para o aplicativo, sem digitar nada.
4. Saia e deixe a recepção entrar com a conta dela.

Fechar a janela só esconde o aplicativo, porque a entrada depende dele. Para desligar: ícone perto do relógio, **Sair**.

## Quando a internet cai

- Aparece uma faixa amarela com o botão **Registrar entrada**. Se o computador ligar já sem internet, a tela de entrada abre direto.
- A recepção acha o aluno por nome, matrícula ou cartão. Leitor USB que "digita" o número e dá Enter funciona ali, sem integração.
- Quem está em dia entra. Para os outros, **Liberar com motivo**, com o nome de quem atendeu.
- Quando a internet volta, tudo sobe sozinho, uma vez só. No histórico aparece "Ana (sem internet)".
- Passadas 24 horas sem falar com o sistema, só resta a liberação com motivo. Voltar o relógio do Windows não estica o prazo.

## Equipamentos

- **HTTP:** ligue **Receber equipamentos da rede** no ícone perto do relógio e aponte o equipamento para `http://<ip-do-computador>:3790/integracoes/equipamento/passagens`, com a mesma chave da central. O Windows pergunta uma vez se libera a rede, e isso pede administrador. Deixe o IP do computador fixo no roteador.
- **TCP/IP:** o aplicativo confere a cada minuto se o equipamento responde no IP e na porta cadastrados. **Ler cartão, digital e rosto e girar a catraca dependem do conector do modelo**, que só dá para fazer com o modelo definido (item 7.1 do checklist).
- **Negou, mas a pessoa acabou de pagar:** com internet, o aplicativo confere na hora com o sistema antes de responder.

Na rede da academia, a chave do equipamento passa sem criptografia, porque a maioria dos equipamentos não aceita HTTPS. Use uma rede separada da dos clientes. Essa chave só serve para avisar passagens.

## O que fica guardado no computador

Nome, matrícula e a decisão de entrada de cada aluno ativo, mais os cartões em código. **Não vão:** telefone, valor, vencimento, foto, rosto ou digital. O banco local é cifrado, e a chave fica no cofre do Windows, presa ao usuário que instalou.

- Vencidas as 24 horas, as decisões e os cartões são apagados. Sete dias depois, os nomes também.
- **Desconectar** (na mesma aba) apaga a cópia assim que o computador falar com o sistema. Faça isso se ele for vendido, trocado ou roubado. Sem internet, a cópia vence sozinha.
- Desinstalar apaga tudo. Antes, confira se não há entradas para enviar.
- Arquivos em `%APPDATA%\Gym System`. O `registro.txt` ajuda no suporte e não tem nome de aluno.

## Gerar o instalador

No Windows, na pasta do projeto:

```cmd
npm --prefix desktop install
npm run desktop:instalador
```

Sai em `desktop\dist`. Para abrir sem instalar, com o sistema rodando no seu computador: `npm run desktop`, e o endereço `localhost:5173`.

## Publicar uma versão nova

O aplicativo procura atualização ao abrir e a cada 6 horas no repositório `pxdroarth/gym-system-instalador`. Ele baixa sozinho e instala quando alguém sai ou clica em **Reiniciar para atualizar**. Nunca reinicia sozinho.

1. Uma vez só: crie no GitHub o repositório **público** `gym-system-instalador`, vazio. Ele guarda só instaladores. Assim o código do sistema pode ficar privado, e nenhum computador precisa de senha do GitHub.
2. Aumente `version` em `desktop/package.json` e gere o instalador.
3. **Ligue a verificação em duas etapas na sua conta do GitHub.** Quem publica nesse repositório instala programa em todas as recepções.
4. Crie um release `v<versão>` nesse repositório e anexe os três arquivos: `.exe`, `.exe.blockmap` e `latest.yml`.

Para o botão **Baixar o aplicativo** aparecer no sistema, defina `INSTALADOR_URL` na hospedagem com o endereço do `.exe`. Mudança nas telas ou nas regras não precisa de nada disso: basta publicar o sistema.

## Testado e não testado

**Testado em 23/12/2026, no Linux:** o aplicativo contra o sistema publicado, com internet que cai e volta (7 testes de tela); o mesmo fluxo com o aplicativo empacotado e as travas ligadas; o programa local (`smoke-programa-local`) com SQLite e PostgreSQL; e o instalador do Windows gerado e conferido por dentro.

**Ainda não testado:** instalar e usar num Windows de verdade, atualização automática e qualquer catraca física. A primeira instalação confirma os dois primeiros.

**Assinatura digital:** sem ela, o aviso azul continua a cada instalação nova. O certificado é pago e só vale a pena com cliente.
