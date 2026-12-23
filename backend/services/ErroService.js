// Guarda os erros 500 para a rotina de verificacao de logs. Sem corpo do pedido
// e sem parametros da consulta: podem ter dado pessoal. Falha aqui nao derruba nada.
const { runExecute } = require('../dbHelper');

// Teto de 60 registros por minuto: um erro repetido em massa nao enche o banco.
let minuto = { inicio: 0, n: 0 };
async function registrar(erro, req) {
  if (Date.now() - minuto.inicio > 60000) minuto = { inicio: Date.now(), n: 0 };
  minuto.n += 1;
  if (minuto.n > 60) return;
  try {
    await runExecute('INSERT INTO erro_sistema (criado_em, correlation_id, metodo, rota, nome, mensagem) VALUES (?, ?, ?, ?, ?, ?)', [
      new Date().toISOString(), req?.correlationId || null, req?.method || null,
      String(req?.originalUrl || '').split('?')[0].slice(0, 200), String(erro?.name || 'Error').slice(0, 80), String(erro?.message || '').slice(0, 300),
    ]);
  } catch (falha) { console.error('[ERRO_SISTEMA]', falha.message); }
}

module.exports = { registrar };
