// Telas e API no mesmo endereco (SERVIR_TELAS=true): telas na raiz, API em /api.
// Um endereco so dispensa CORS e deixa o cookie da sessao restrito ao site.
const fs = require('fs');
const path = require('path');
const express = require('express');

const PASTA = path.join(__dirname, '../../frontend/dist');
const ligadas = () => process.env.SERVIR_TELAS === 'true';

// O cookie de renovacao so vai para a rota de login, agora em /api/auth.
if (ligadas() && !process.env.COOKIE_PATH) process.env.COOKIE_PATH = '/api/auth';

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  "img-src 'self' data: blob:", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

function montar(api) {
  if (!fs.existsSync(path.join(PASTA, 'index.html'))) throw new Error('Telas nao encontradas em frontend/dist. Rode: npm run build:frontend');
  const raiz = express();
  raiz.disable('x-powered-by');
  raiz.set('trust proxy', api.get('trust proxy'));
  raiz.use('/api', api);
  raiz.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      ...(process.env.NODE_ENV === 'production' ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
    });
    next();
  });
  // Arquivos com hash no nome nunca mudam; index.html e o service worker, sempre.
  raiz.use('/assets', express.static(path.join(PASTA, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  raiz.use(express.static(PASTA, { index: false, maxAge: 0 }));
  raiz.use((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
    if (path.extname(req.path)) return res.status(404).end();
    return res.set('Cache-Control', 'no-cache').sendFile(path.join(PASTA, 'index.html'));
  });
  raiz.use((erro, _req, res, _next) => { res.status(erro.status || 500).end(); });
  return raiz;
}

module.exports = { ligadas, montar, PASTA };
