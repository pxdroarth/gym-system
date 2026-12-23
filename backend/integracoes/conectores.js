// Catalogo de conectores de equipamento (ADR-002). O sistema fala uma lingua so:
// cadastrar pessoa, testar e receber passagem. Cada conector traduz isso.
//
//   simulador  demonstracao e testes; tudo acontece aqui dentro.
//   http       equipamento, ou programa ligado a ele, que chama a API com a
//              propria chave (POST /integracoes/equipamento/passagens).
//   tcp        equipamento so com TCP/IP. Quem fala com ele e o programa local da
//              recepcao (pasta desktop); a API na nuvem nunca abre conexao para o
//              IP informado. Hoje confere se ele responde; a leitura entra com o
//              conector do modelo.
//
// Marca nova: uma entrada aqui e, se o protocolo pedir, um tradutor em `ler`.
const METODOS = Object.freeze({ facial: 'Facial', digital: 'Digital', cartao: 'Cartão', qrcode: 'QR Code' });
const TIPOS = Object.freeze({ catraca: 'Catraca', leitor: 'Leitor', porta: 'Porta' });
const SENTIDOS = Object.freeze({ entrada: 'Entrada', saida: 'Saída', ambos: 'Entrada e saída' });
const BIOMETRIA = Object.freeze(['facial', 'digital']);

const texto = (v, max) => String(v ?? '').trim().slice(0, max);

const CONECTORES = Object.freeze({
  simulador: {
    nome: 'Catraca simulada',
    descricao: 'Para demonstração e treino. Não abre catraca de verdade.',
    metodos: Object.keys(METODOS), situacao: 'pronto', simulado: true, usa_chave: false, usa_endereco: false,
  },
  http: {
    nome: 'Equipamento com HTTP',
    descricao: 'O equipamento, ou o programa que o controla, avisa cada passagem usando a chave gerada aqui.',
    metodos: Object.keys(METODOS), situacao: 'pronto', simulado: false, usa_chave: true, usa_endereco: true,
    // Corpo recebido -> passagem no formato do sistema.
    ler: (corpo = {}) => ({
      tipo: texto(corpo.tipo, 20), identificador: texto(corpo.identificador, 120),
      sentido: texto(corpo.sentido, 10), id_passagem: texto(corpo.id_passagem, 80),
    }),
  },
  tcp: {
    nome: 'Equipamento por TCP/IP',
    descricao: 'O programa do computador da recepção confere se ele responde na rede. Ler cartão e digital depende do conector do modelo.',
    metodos: Object.keys(METODOS), situacao: 'so_pelo_programa_local', simulado: false, usa_chave: false, usa_endereco: true,
  },
});

const publico = () => ({
  metodos: METODOS, tipos: TIPOS, sentidos: SENTIDOS, biometria: BIOMETRIA,
  conectores: Object.entries(CONECTORES).map(([chave, { ler, ...c }]) => ({ chave, ...c })),
});

module.exports = { METODOS, TIPOS, SENTIDOS, BIOMETRIA, CONECTORES, publico };
