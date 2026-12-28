/**
 * Roda o comando `suap` (repositório suap-acesso) e devolve o conteúdo real.
 *
 * Na saída padrão, o `suap` troca nome e matrícula de estudante por código. O
 * dado real sai só com `-o`, num arquivo de permissão 600. Aqui esse arquivo
 * mora numa pasta temporária privada, que some ao fim da leitura, com ou sem erro.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

function suapEmArquivo(args, comando = 'suap') {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'suap-'));   // permissão 700
  try {
    const arquivo = path.join(pasta, 'resposta');
    execFileSync(comando, [...args, '-o', arquivo], { stdio: ['ignore', 'ignore', 'inherit'] });
    return fs.readFileSync(arquivo, 'utf-8');
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
}

module.exports = { suapEmArquivo };
