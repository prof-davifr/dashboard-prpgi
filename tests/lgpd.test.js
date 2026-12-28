/**
 * Regras de publicação (LGPD): código no lugar do SIAPE, troca idempotente e
 * verificação que reprova dado pessoal. Nomes e números são inventados.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  codigoServidor, pseudonymize, preservarInovacao, usarSaltExistente, RE_CODIGO,
} = require('../scripts/build');
const { aplicarCodigos } = require('../scripts/aplicar-codigos');
const {
  validate, conferirMapaInpi, conferirAlunosInpi, indexarPessoas, contarPessoas, conferirPessoasConhecidas,
} = require('../scripts/validate-data');

const SALT = 'salt-de-teste';
const NUMERO = '0000001';
const publicado = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data.json'), 'utf-8'));

/** data.json publicado com um registro de `dataset` alterado. */
function comRegistro(dataset, mudanca) {
  const [primeiro, ...resto] = publicado[dataset];
  return { ...publicado, [dataset]: [{ ...primeiro, ...mudanca }, ...resto] };
}

describe('codigoServidor', () => {
  test('troca o número por código estável e não mexe no que já é código', () => {
    const codigo = codigoServidor(NUMERO, SALT);
    expect(codigo).toMatch(RE_CODIGO);
    expect(codigoServidor(` ${NUMERO} `, SALT)).toBe(codigo);
    expect(codigoServidor(codigo, SALT)).toBe(codigo);
    expect(codigoServidor('0000002', SALT)).not.toBe(codigo);
  });

  test('vazio vira null, que o build não escreve', () => {
    for (const v of [null, undefined, '', '  ']) expect(codigoServidor(v, SALT)).toBeNull();
  });

  test('sem salt, falha em vez de gerar código que qualquer um refaz', () => {
    expect(() => pseudonymize(NUMERO, null)).toThrow(/salt/);
    expect(() => pseudonymize(NUMERO, '')).toThrow(/salt/);
  });

  test('usarSaltExistente nunca cria salt', () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'salt-'));
    try {
      const [a, b] = ['a', 'b'].map((n) => path.join(pasta, n));
      expect(() => usarSaltExistente(a, b)).toThrow(/não encontrado/);
      expect(fs.readdirSync(pasta)).toEqual([]);
      fs.writeFileSync(b, `${SALT}\n`);
      expect(usarSaltExistente(a, b)).toBe(SALT);
      // o salt ligado passa a valer para as chamadas sem salt explícito
      expect(codigoServidor(NUMERO)).toBe(codigoServidor(NUMERO, SALT));
      const novo = { inovacao: [], meta: { minYear: 2000, maxYear: 2026, sourceFiles: {}, sourceDates: {} } };
      preservarInovacao(novo, { inovacao: [{ Ano: '2020', Servidor: NUMERO }, { Ano: '2021' }] });
      expect(novo.inovacao).toEqual([{ Ano: '2020', Servidor: codigoServidor(NUMERO, SALT) }, { Ano: '2021' }]);
    } finally {
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  });
});

describe('aplicarCodigos', () => {
  const novo = () => ({
    data: {
      tecnica: [{ Servidor: NUMERO }, { Servidor: '0000002' }, { Servidor: NUMERO }],
      inovacao: [{ dedupKey: '51', Servidor: NUMERO, Alunos: ['velho'] }, { dedupKey: '52' }],
    },
    mapa: { vinculos: { 51: [{ Servidor: NUMERO, campus: 'SSA' }, { campus: 'VC' }] } },
  });

  test('troca nos dois arquivos com o mesmo código, e a segunda vez não muda nada', () => {
    const { data, mapa } = novo();
    const alunos = { 51: ['0123456789abcdef'] };
    expect(aplicarCodigos(data, mapa, alunos, SALT)).toEqual({ servidores: 4, vinculos: 1, listasDeAlunos: 1 });
    expect(data.inovacao[0].Servidor).toBe(mapa.vinculos[51][0].Servidor);
    expect(new Set(data.tecnica.map((r) => r.Servidor)).size).toBe(2);
    expect(data.inovacao[0].Alunos).toEqual(alunos[51]);
    const antes = JSON.stringify([data, mapa]);
    expect(aplicarCodigos(data, mapa, alunos, SALT)).toEqual({ servidores: 0, vinculos: 0, listasDeAlunos: 0 });
    expect(JSON.stringify([data, mapa])).toBe(antes);
  });
});

describe('verificação do que é publicado', () => {
  test('o data.json e os mapas do INPI versionados passam', () => {
    expect(validate(publicado)).toEqual([]);
    const ler = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', n), 'utf-8'));
    expect(conferirMapaInpi(ler('inpi-campus.json'))).toEqual([]);
    expect(conferirAlunosInpi(ler('inpi-alunos.json'))).toEqual([]);
  });

  test.each([
    ['matrícula em Servidor', 'tecnica', { Servidor: NUMERO }],
    ['matrícula como número', 'tecnica', { Servidor: 1 }],
    ['nome em Servidor', 'inovacao', { Servidor: 'Fulana de Exemplo' }],
    ['nome entre os alunos', 'inovacao', { Alunos: ['Fulana de Exemplo'] }],
    ['matrícula em dedupKey da pós', 'posgraduacao', { dedupKey: '20491290001' }],
    ['nome de bolsista', 'ic', { bolsista: 'Fulana de Exemplo' }],
    ['vínculo do SUAP num rótulo', 'tecnica', { Tipo: `<Vinculo: Fulana (${NUMERO})>` }],
    ['e-mail num título', 'ic', { titulo: 'contato fulana@exemplo.br' }],
    ['CPF num título', 'ic', { titulo: '529.982.247-25' }],
    ['matrícula solta num rótulo', 'grupos', { Area: NUMERO }],
    ['campo que ninguém liberou', 'grupos', { Lider: 'x' }],
  ])('reprova %s, sem repetir o valor na mensagem', (_, dataset, mudanca) => {
    const erros = validate(comRegistro(dataset, mudanca));
    expect(erros).toHaveLength(1);
    expect(erros[0]).not.toMatch(/Fulana|0000001|529\.982|20491290001/);
  });

  test('reprova uma coluna de nomes posta num campo de rótulo', () => {
    const tecnica = publicado.tecnica.map((r, i) => (i < 300 ? { ...r, Tipo: `Pessoa ${'a'.repeat(i + 1)}` } : r));
    expect(validate({ ...publicado, tecnica }).join()).toMatch(/tecnica\.Tipo: \d+ valores distintos/);
  });

  test('os mapas do INPI só aceitam código', () => {
    expect(conferirMapaInpi({ vinculos: { 1: [{ Servidor: NUMERO, campus: 'SSA' }] } })).toHaveLength(1);
    expect(conferirMapaInpi({ vinculos: { 1: [{ campus: 'SSA', autor: 'x' }] } })).toHaveLength(1);
    expect(conferirAlunosInpi({ alunos: { 1: ['Fulana'] } })).toHaveLength(1);
  });

  test('com o dicionário local, acha nome e matrícula conhecidos', () => {
    const indice = indexarPessoas({
      grupos: [{ membrosMap: [{ nome: 'Fulana Amostra de Exemplo', siape: NUMERO }], EstudantesNomes: 'Beltrano Teste' }],
      producoes: { tecnica: [{ Servidor: '0000002' }] },
    });
    expect(contarPessoas('orientado por FULANA AMOSTRA DE EXEMPLO em 2020', indice)).toBe(1);
    expect(contarPessoas('Beltrano Testeiro, Fulana Amostra', indice)).toBe(0);
    expect(contarPessoas('ids 0000001, 0000002 e 0000003', indice)).toBe(2);
    expect(conferirPessoasConhecidas(comRegistro('grupos', { Area: 'Beltrano Teste' }), indice, [])).toHaveLength(1);
    expect(conferirPessoasConhecidas(comRegistro('ic', { titulo: 'A obra de Beltrano Teste' }), indice, [])).toEqual([]);
    expect(conferirPessoasConhecidas(comRegistro('ic', { titulo: 'Beltrano Teste' }), indice, [])).toHaveLength(1);
  });
});
