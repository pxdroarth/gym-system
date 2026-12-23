// O que o aplicativo guarda neste computador. Endereco e preferencias em texto;
// chave do programa local e do banco cifradas pelo Windows (safeStorage/DPAPI),
// presas ao usuario do Windows que instalou.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, safeStorage } = require('electron');

const PADRAO = { endereco: null, api: null, porta: 3790, rede: false, abrir_com_windows: true, janela: null, avisou_bandeja: false, computador: null };
const arquivo = () => path.join(app.getPath('userData'), 'config.json');
const segredos = () => path.join(app.getPath('userData'), 'segredos.bin');

function gravar(destino, conteudo) {
  const temporario = `${destino}.novo`;
  fs.writeFileSync(temporario, conteudo);
  fs.renameSync(temporario, destino);
}

// So nos testes em Linux, que nao tem cofre: no Windows o cofre sempre existe.
if (!app.isPackaged && process.env.GYM_PASTA && process.platform === 'linux') app.whenReady().then(() => safeStorage.setUsePlainTextEncryption(true));

let atual = null;
function ler() {
  if (!atual) { try { atual = { ...PADRAO, ...JSON.parse(fs.readFileSync(arquivo(), 'utf8')) }; } catch (_) { atual = { ...PADRAO }; } }
  return atual;
}
function mudar(dados) {
  atual = { ...ler(), ...dados };
  gravar(arquivo(), JSON.stringify(atual, null, 2));
  return atual;
}

function lerSegredos() {
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(segredos()))); } catch (_) { return null; }
}
// A chave do banco local continua a mesma ao reconectar: a fila que ainda nao
// subiu precisa dela.
function guardarSegredos({ chave }) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('O Windows não liberou o cofre de senhas para este usuário');
  const dados = { chave, chaveBanco: lerSegredos()?.chaveBanco || crypto.randomBytes(32).toString('hex') };
  gravar(segredos(), safeStorage.encryptString(JSON.stringify(dados)));
  return dados;
}

module.exports = { ler, mudar, lerSegredos, guardarSegredos };
