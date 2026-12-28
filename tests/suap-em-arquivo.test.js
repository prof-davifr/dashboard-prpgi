// O dado real do comando `suap` vem de um arquivo temporário privado, que some
// sempre. O `suap` daqui é um script falso, chamado pelo caminho: o jest não
// passa o process.env do teste aos processos filhos.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { suapEmArquivo } = require('../scripts/suap-em-arquivo');

describe('suapEmArquivo', () => {
  let raiz, temporaria, comando;

  const suapFalso = (corpo) => {
    fs.writeFileSync(comando, `#!/bin/sh\n${corpo}\n`, { mode: 0o755 });
  };

  beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'teste-suap-'));
    temporaria = path.join(raiz, 'tmp');
    fs.mkdirSync(temporaria);
    comando = path.join(raiz, 'suap-falso');
    jest.spyOn(os, 'tmpdir').mockReturnValue(temporaria);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(raiz, { recursive: true, force: true });
  });

  test('pede -o, lê o arquivo de uma pasta 700 e apaga tudo', () => {
    suapFalso('echo mascarado; printf "%s %s real " "$1" "$2" > "$4"; stat -c %a "$(dirname "$4")" >> "$4"');
    expect(suapEmArquivo(['ler', 'edu/x/'], comando)).toBe('ler edu/x/ real 700\n');
    expect(fs.readdirSync(temporaria)).toEqual([]);
  });

  test('apaga o arquivo também quando o comando falha', () => {
    suapFalso('echo real > "$4"; exit 1');
    expect(() => suapEmArquivo(['ler', 'edu/x/'], comando)).toThrow();
    expect(fs.readdirSync(temporaria)).toEqual([]);
  });
});
