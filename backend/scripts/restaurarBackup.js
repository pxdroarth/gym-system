// Restaura uma copia do SQLite. Sem --confirmar, so confere a copia.
//   npm run db:restore -- backups/gym-system-2026-12-22-060000.sqlite.gz
//   npm run db:restore -- backups/gym-system-2026-12-22-060000.sqlite.gz --confirmar
// A segunda copia (.enc) abre com a BACKUP_SENHA.
// O banco atual nunca e apagado: fica ao lado, com a data da restauracao no nome.
// Para PostgreSQL, ver docs/governance/migracao-postgresql.md.
const fs = require('fs');
const path = require('path');

const arquivo = process.argv.slice(2).find((a) => !a.startsWith('--'));
const confirmar = process.argv.includes('--confirmar');
const destino = path.resolve(__dirname, '../academia.sqlite');

async function apiNoAr() {
  try {
    await fetch(`http://localhost:${process.env.PORT || 3001}/health`, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}

(async () => {
  if (!arquivo || !fs.existsSync(arquivo)) throw new Error('Informe o arquivo da copia, ex.: backups/gym-system-2026-12-22-060000.sqlite.gz');
  // O BackupService abre o banco em uso; aqui ele so empresta as conferencias.
  const { conferirSqlite, descompactar, decifrarArquivo, comPastaTemporaria } = require('../services/BackupService');
  await comPastaTemporaria(async (tmp) => {
    const restaurado = path.join(tmp, 'restaurado.sqlite');
    let origem = arquivo;
    if (arquivo.endsWith('.enc')) {
      if (!process.env.BACKUP_SENHA) throw new Error('Copia cifrada: defina BACKUP_SENHA para abrir.');
      origem = path.join(tmp, path.basename(arquivo, '.enc'));
      await decifrarArquivo(arquivo, origem, process.env.BACKUP_SENHA);
    }
    if (origem.endsWith('.gz')) await descompactar(origem, restaurado);
    else await fs.promises.copyFile(origem, restaurado);
    const linhas = await conferirSqlite(restaurado);
    console.log('Copia integra. Linhas das tabelas principais:');
    for (const t of ['tenant', 'unit', 'aluno', 'mensalidade', 'pagamento', 'venda_produto', 'conta_financeira', 'acesso']) console.log(`  ${t}: ${linhas[t] ?? '-'}`);
    if (!confirmar) {
      console.log('\nNada foi alterado. Para restaurar, pare a API e repita com --confirmar.');
      return;
    }
    if (await apiNoAr()) throw new Error('A API esta no ar. Pare a API antes de restaurar.');
    const db = require('../database');
    await new Promise((ok) => db.close(ok));
    const guardado = path.join(path.dirname(destino), `academia.antes-da-restauracao-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
    for (const sufixo of ['-wal', '-shm']) if (fs.existsSync(destino + sufixo)) throw new Error(`Existe ${path.basename(destino + sufixo)}: outro programa esta com o banco aberto.`);
    if (fs.existsSync(destino)) await fs.promises.rename(destino, guardado);
    await fs.promises.copyFile(restaurado, destino);
    console.log(`\nBanco restaurado. O anterior ficou em ${path.basename(guardado)}.`);
  });
})().then(() => process.exit(0)).catch((erro) => { console.error('Falha:', erro.message); process.exit(1); });
