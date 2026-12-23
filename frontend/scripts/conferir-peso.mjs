// Teto de peso das telas (ADR-008), conferido em todo build: 300 KB compactados
// na carga inicial e 150 KB por tela. Passou do teto, o build falha.
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const INICIAL_KB = 300;
const TELA_KB = 150;
const pasta = new URL('../dist/', import.meta.url);
const kb = (nome) => gzipSync(readFileSync(new URL(nome, pasta))).length / 1024;

const html = readFileSync(new URL('index.html', pasta), 'utf8');
const iniciais = new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]));
const inicial = [...iniciais].reduce((t, n) => t + kb(n), 0);
const telas = readdirSync(new URL('assets/', pasta)).filter((n) => n.endsWith('.js') && !iniciais.has(`assets/${n}`)).map((n) => [n, kb(`assets/${n}`)]).sort((a, b) => b[1] - a[1]);

console.log(`Carga inicial: ${inicial.toFixed(0)} KB de ${INICIAL_KB}. Maior tela: ${telas[0][0]}, ${telas[0][1].toFixed(0)} KB de ${TELA_KB}.`);
const acima = telas.filter(([, n]) => n > TELA_KB);
if (!iniciais.size || inicial > INICIAL_KB || acima.length) {
  console.error('Peso acima do teto do ADR-008:', !iniciais.size ? 'nenhum JS inicial encontrado' : [inicial > INICIAL_KB && 'carga inicial', ...acima.map(([n]) => n)].filter(Boolean).join(', '));
  process.exit(1);
}
