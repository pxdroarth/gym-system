// Acesso ao banco. Com DATABASE_URL, PostgreSQL (Supabase); sem ela, o SQLite
// local. As duas implementacoes tem a mesma interface.
require('./config/env');

module.exports = process.env.DATABASE_URL
  ? require('./database/postgres/cliente')
  : require('./database/clienteSqlite');
