// Partida na hospedagem: confere o que e obrigatorio, atualiza o banco e sobe a
// API com as telas no mesmo endereco. Uso: npm run start:publicado
require('../config/env');
process.env.NODE_ENV = 'production';
process.env.SERVIR_TELAS = process.env.SERVIR_TELAS || 'true';

const falta = [];
if (!process.env.DATABASE_URL && !process.env.SQLITE_PATH) falta.push('DATABASE_URL (PostgreSQL) ou SQLITE_PATH (arquivo num disco que nao se perde)');
if (String(process.env.CREDENCIAL_CHAVE || '').length < 32) falta.push('CREDENCIAL_CHAVE (32 letras ou mais)');
if (falta.length) {
  console.error(`Falta configurar: ${falta.join('; ')}.`);
  process.exit(1);
}

(async () => {
  if (process.env.DATABASE_URL) {
    const feitas = await require('../database/postgres/migrar').migrar(process.env.DATABASE_URL, (nome) => console.log(`[MIGRACAO] ${nome}`));
    if (!feitas.length) console.log('[MIGRACAO] banco em dia');
  }
  require('../server');
})().catch((erro) => { console.error(erro.message); process.exit(1); });
