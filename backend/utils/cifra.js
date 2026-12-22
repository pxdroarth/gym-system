// Arquivo cifrado com senha (AES-256-GCM, chave por scrypt), para a copia que
// sai deste computador. Formato: 'GYMBK1' | sal 16 | iv 12 | dados | selo 16.
// Sem a senha nao ha como abrir: guarde-a fora do computador.
const fs = require('fs');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');

const MARCA = Buffer.from('GYMBK1');
const CABECALHO = MARCA.length + 16 + 12;
const chave = (senha, sal) => crypto.scryptSync(senha, sal, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

async function cifrarArquivo(origem, destino, senha) {
  const sal = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv('aes-256-gcm', chave(senha, sal), iv);
  const parcial = `${destino}.parcial`;
  await fs.promises.writeFile(parcial, Buffer.concat([MARCA, sal, iv]));
  await pipeline(fs.createReadStream(origem), cifra, fs.createWriteStream(parcial, { flags: 'a' }));
  await fs.promises.appendFile(parcial, cifra.getAuthTag());
  await fs.promises.rename(parcial, destino);
}

async function decifrarArquivo(origem, destino, senha) {
  const { size } = await fs.promises.stat(origem);
  const fh = await fs.promises.open(origem, 'r');
  const inicio = Buffer.alloc(CABECALHO);
  const selo = Buffer.alloc(16);
  try {
    await fh.read(inicio, 0, CABECALHO, 0);
    await fh.read(selo, 0, 16, size - 16);
  } finally {
    await fh.close();
  }
  if (size < CABECALHO + 16 || !inicio.subarray(0, MARCA.length).equals(MARCA)) throw new Error('o arquivo nao e uma copia cifrada do Gym System');
  const decifra = crypto.createDecipheriv('aes-256-gcm', chave(senha, inicio.subarray(6, 22)), inicio.subarray(22, 34));
  decifra.setAuthTag(selo);
  try {
    if (size === CABECALHO + 16) { decifra.final(); await fs.promises.writeFile(destino, ''); return; }
    await pipeline(fs.createReadStream(origem, { start: CABECALHO, end: size - 17 }), decifra, fs.createWriteStream(destino));
  } catch {
    await fs.promises.rm(destino, { force: true });
    throw new Error('senha errada ou arquivo alterado');
  }
}

module.exports = { cifrarArquivo, decifrarArquivo };
