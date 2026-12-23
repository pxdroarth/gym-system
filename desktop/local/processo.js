// Programa local num processo separado da janela: se a tela travar ou for
// fechada, a catraca continua funcionando. Conversa com o principal por mensagem.
const fs = require('fs');
const path = require('path');
const { net } = require('electron');
const { criarPrograma } = require('./programa');
const { criarServidor } = require('./servidor');

const porta = process.parentPort;
let programa = null;
let servidor = null;
let registro = null;

function aviso(mensagem) {
  try {
    if (fs.existsSync(registro) && fs.statSync(registro).size > 1024 * 1024) fs.renameSync(registro, `${registro}.antigo`);
    fs.appendFileSync(registro, `${new Date().toISOString()} ${mensagem}\n`);
  } catch (_) { /* disco cheio ou somente leitura: a entrada importa mais */ }
}

const ACOES = {
  async ligar(c) {
    registro = path.join(c.pasta, 'registro.txt');
    fs.mkdirSync(c.pasta, { recursive: true });
    programa = criarPrograma({
      ...c, aviso, aoMudar: (situacao) => porta.postMessage({ evento: 'situacao', situacao }),
      // A rede do Electron usa o proxy e os certificados do Windows, como o Chrome.
      buscar: (url, opcoes) => net.fetch(url, { ...opcoes, credentials: 'omit' }),
    });
    servidor = criarServidor({ programa, porta: c.porta, rede: c.rede, versao: c.versao, aviso });
    let erroPorta = null;
    try { await servidor.abrir(); } catch (erro) { servidor = null; erroPorta = erro.code === 'EADDRINUSE' ? `A porta ${c.porta} já está em uso neste computador` : erro.message; aviso(`porta dos equipamentos: ${erro.message}`); }
    await programa.iniciar();
    return { ...programa.situacao(), erro_porta: erroPorta };
  },
  async desligar() {
    await servidor?.fechar();
    await programa?.parar();
    servidor = null; programa = null;
  },
  situacao: () => programa.situacao(),
  sincronizar: async () => { await programa.sincronizar(); return programa.situacao(); },
  buscar: (termo) => programa.buscarAlunos(termo),
  registrar: (dados) => programa.registrarEntrada(dados),
  liberar: (dados) => programa.liberar(dados),
  ultimas: () => programa.ultimasEntradas(),
};

porta.on('message', async ({ data: { id, acao, dados } }) => {
  try {
    if (!Object.hasOwn(ACOES, acao)) throw new Error('Acao desconhecida');
    if (!programa && !['ligar', 'desligar'].includes(acao)) throw new Error('O programa local ainda nao abriu');
    porta.postMessage({ id, ok: true, resultado: await ACOES[acao](dados) });
  } catch (erro) { porta.postMessage({ id, ok: false, erro: erro.message, code: erro.code || null }); }
});
