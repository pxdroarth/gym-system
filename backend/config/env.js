// Carrega backend/.env, se existir. O que ja veio do ambiente tem prioridade.
const fs = require('fs');
const path = require('path');

const arquivo = path.join(__dirname, '../.env');
if (fs.existsSync(arquivo)) process.loadEnvFile(arquivo);
