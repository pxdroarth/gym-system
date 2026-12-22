// Copia do banco pela linha de comando, com o mesmo teste de restauracao e a
// mesma retencao da rotina diaria: npm run db:backup
const BackupService = require('../services/BackupService');

BackupService.gerar()
  .then((r) => {
    console.log(`Copia criada e conferida: ${r.nome} (${(r.tamanho / 1024 / 1024).toFixed(1)} MB)`);
    console.log(`Pasta: ${BackupService.PASTA}`);
    process.exit(0);
  })
  .catch((erro) => {
    console.error('Falha ao criar a copia:', erro.message);
    process.exit(1);
  });
