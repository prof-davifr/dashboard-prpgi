#!/usr/bin/env node
/**
 * Troca o SIAPE pelo código do servidor num data.json e num inpi-campus.json já
 * gerados, sem refazer o build (LGPD).
 *
 * Uso: npm run codigos
 *
 * Serve quando um data.json de antes da troca chega por `git pull` ou por
 * conflito de merge. O arquivo tem uma linha só, então o git não o mescla:
 * fique com a versão mais nova inteira e rode este script sobre ela.
 *
 * Rodar de novo não muda nada: valor que já é código fica como está. Os
 * pseudônimos dos alunos inventores voltam do inpi-alunos.json.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { codigoServidor, usarSaltExistente, RE_CODIGO } = require('./build');
const { validate, conferirMapaInpi } = require('./validate-data');

const RAIZ = path.resolve(__dirname, '..');
const DATASETS = ['bibliografica', 'tecnica', 'inovacao', 'concluidas', 'andamento'];

/** Troca `Servidor` em cada registro da lista. Devolve quantos mudaram. */
function trocar(registros, salt) {
  let n = 0;
  for (const r of registros || []) {
    if (!r.Servidor || RE_CODIGO.test(r.Servidor)) continue;
    r.Servidor = codigoServidor(r.Servidor, salt);
    n++;
  }
  return n;
}

/** Altera `data` e `mapa` no lugar e devolve as contagens do que mudou. */
function aplicarCodigos(data, mapa, alunos, salt) {
  const servidores = DATASETS.reduce((s, k) => s + trocar(data[k], salt), 0);
  const vinculos = Object.values(mapa.vinculos || {}).reduce((s, lista) => s + trocar(lista, salt), 0);
  let listasDeAlunos = 0;
  for (const r of data.inovacao || []) {
    const novos = alunos[r.dedupKey];
    if (!r.Alunos || !novos || JSON.stringify(r.Alunos) === JSON.stringify(novos)) continue;
    r.Alunos = novos;
    listasDeAlunos++;
  }
  return { servidores, vinculos, listasDeAlunos };
}

function main() {
  const ler = (nome) => JSON.parse(fs.readFileSync(path.join(RAIZ, nome), 'utf-8'));
  const data = ler('data.json');
  const mapa = ler('inpi-campus.json');
  const n = aplicarCodigos(data, mapa, ler('inpi-alunos.json').alunos || {}, usarSaltExistente());

  const erros = [...validate(data), ...conferirMapaInpi(mapa)];
  if (erros.length) {
    console.error('Abortado, nada foi escrito:');
    erros.forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }
  if (n.servidores || n.listasDeAlunos) fs.writeFileSync(path.join(RAIZ, 'data.json'), JSON.stringify(data));
  if (n.vinculos) fs.writeFileSync(path.join(RAIZ, 'inpi-campus.json'), JSON.stringify(mapa, null, 1) + '\n');
  console.log(`data.json: ${n.servidores} registros trocados, ${n.listasDeAlunos} listas de alunos atualizadas`);
  console.log(`inpi-campus.json: ${n.vinculos} vínculos trocados`);
}

if (require.main === module) main();

module.exports = { aplicarCodigos };
