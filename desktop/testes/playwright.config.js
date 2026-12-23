// Testes do aplicativo da recepcao. Uso, na raiz do projeto, com as telas geradas:
//   npm --prefix desktop install && npm run build:frontend && npm run desktop:teste
module.exports = { testDir: __dirname, timeout: 120000, workers: 1, retries: 0, reporter: 'list', use: { trace: 'off' } };
