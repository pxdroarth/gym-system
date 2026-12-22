// Comprovantes: PDF ou imagem, decididos pelo conteudo (como em uploadImagem),
// gravados fora de /uploads. So saem por rota autenticada.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const AppError = require('../errors/AppError');
const { tipoPeloConteudo } = require('./uploadImagem');

const PASTA = path.resolve(process.env.ANEXOS_DIR || path.join(__dirname, '../anexos'));
const LIMITE_BYTES = Number(process.env.ANEXO_MAX_BYTES) || 5 * 1024 * 1024;
const PDF = { ext: '.pdf', mime: 'application/pdf' };

const handler = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_BYTES, files: 1, fields: 5, parts: 8 } }).single('arquivo');

function receberAnexo(req, res, next) {
  handler(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError(`Arquivo maior que o limite de ${Math.round(LIMITE_BYTES / 1024 / 1024)} MB`, 413, 'ANEXO_GRANDE_DEMAIS'));
    }
    return next(new AppError(`Upload invalido: ${err.message}`, 400, 'UPLOAD_INVALIDO'));
  });
}

function validarAnexo(file) {
  if (!file?.buffer?.length) throw new AppError('Escolha o arquivo do comprovante', 400, 'ANEXO_OBRIGATORIO');
  const tipo = file.buffer.subarray(0, 5).toString('latin1') === '%PDF-' ? PDF : tipoPeloConteudo(file.buffer);
  if (!tipo) throw new AppError('Comprovante aceito em PDF, JPEG, PNG ou WebP', 400, 'ANEXO_TIPO_INVALIDO');
  return tipo;
}

async function gravarAnexo(file, tipo) {
  await fs.promises.mkdir(PASTA, { recursive: true });
  const arquivo = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${tipo.ext}`;
  await fs.promises.writeFile(path.join(PASTA, arquivo), file.buffer, { flag: 'wx' });
  return arquivo;
}

const caminhoAnexo = (arquivo) => path.join(PASTA, path.basename(arquivo));

module.exports = { PASTA, receberAnexo, validarAnexo, gravarAnexo, caminhoAnexo };
