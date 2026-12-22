// Configuracao da conexao PostgreSQL a partir de DATABASE_URL.
// Fora da propria maquina a conexao exige TLS com certificado conferido; no
// Supabase, baixe o certificado em Database > SSL e aponte DATABASE_CA_FILE.
const fs = require('fs');

const LOCAIS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '']);

function configuracao(texto = process.env.DATABASE_URL) {
  if (!texto) throw new Error('DATABASE_URL nao definida');
  const url = new URL(texto);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL deve comecar com postgresql://');
  const base = {
    host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port) || 5432,
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)) || 'postgres',
    application_name: 'gym-system',
  };
  if (LOCAIS.has(url.hostname)) return base;
  const ca = process.env.DATABASE_CA_FILE ? fs.readFileSync(process.env.DATABASE_CA_FILE, 'utf8') : undefined;
  return { ...base, ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) } };
}

module.exports = { configuracao };
