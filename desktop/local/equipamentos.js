// Conferencia de rede dos equipamentos TCP/IP: abre e fecha a conexao, sem mandar
// nada. A leitura de cartao e digital entra com o conector de cada modelo.
const net = require('net');

function respondeNaRede(ip, porta, prazo = 3000) {
  return new Promise((pronto) => {
    const s = net.connect({ host: ip, port: Number(porta) });
    const fim = (ok) => { s.destroy(); pronto(ok); };
    s.setTimeout(prazo, () => fim(false));
    s.once('connect', () => fim(true));
    s.once('error', () => fim(false));
  });
}

module.exports = { respondeNaRede };
