// Regra de senha nova (criacao, troca e onboarding). Senhas antigas continuam
// entrando; a regra vale quando a senha e definida pela API.
const AppError = require('../errors/AppError');

const MINIMO = 8;
const MAXIMO = 128;
const COMUNS = new Set([
  '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', 'password', 'password1',
  'senha123', 'senha1234', 'senha12345', 'mudar123', 'admin123', 'admin1234', 'academia', 'academia1',
  'academia123', 'qwerty123', 'qwertyui', 'abc12345', 'abcd1234', 'gym12345', 'gymsystem',
]);

function validarSenhaNova(senha, { login = null, email = null } = {}) {
  const texto = String(senha ?? '');
  const erro = (mensagem, code) => { throw new AppError(mensagem, 400, code); };
  if (texto.length < MINIMO) erro(`A senha precisa de pelo menos ${MINIMO} caracteres`, 'SENHA_CURTA');
  if (texto.length > MAXIMO) erro(`A senha pode ter no maximo ${MAXIMO} caracteres`, 'SENHA_LONGA');
  const baixa = texto.toLowerCase();
  const iguais = [login, email, String(email || '').split('@')[0]].filter(Boolean).map((v) => String(v).toLowerCase());
  if (COMUNS.has(baixa) || new Set(baixa).size < 3 || iguais.includes(baixa)) {
    erro('Senha muito facil de adivinhar. Escolha outra.', 'SENHA_FRACA');
  }
  return texto;
}

module.exports = { validarSenhaNova, MINIMO };
