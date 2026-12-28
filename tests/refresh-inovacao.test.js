// scripts/refresh-inovacao.js — troca da fonte da aba Inovação, do Lattes para o INPI.
//
// O que estes testes protegem:
//   - a cascata de campus, porque o INPI não informa campus em lugar nenhum;
//   - o fan-out por autor, que mantém o KPI "p/ Servidor" correto;
//   - a guarda de LGPD, porque o CSV do INPI traz nomes por extenso e o
//     data.json é servido publicamente pelo GitHub Pages.

const {
  TIPO_POR_BASE, anoDe, chaveINPI, normalizeName,
  indexarLattes, resolverVinculos, converter, conferirLGPD, lerEstruturaNit, lerInativosNit, lerAlunosInpi,
} = require('../scripts/refresh-inovacao');

// ─── utilidades ──────────────────────────────────────────────────────────────

describe('anoDe', () => {
  test('tira o ano de uma data dd/mm/aaaa do INPI', () => {
    expect(anoDe('21/05/2024')).toBe('2024');
    expect(anoDe('04/01/2019')).toBe('2019');
  });

  test('valor ausente ou ilegível vira string vazia', () => {
    expect(anoDe('')).toBe('');
    expect(anoDe(null)).toBe('');
    expect(anoDe('sem data')).toBe('');
  });
});

describe('chaveINPI', () => {
  test('o espaçamento do INPI não muda a chave', () => {
    // O mesmo pedido aparece com espaçamentos diferentes entre as telas do
    // pePI, e o Lattes o registra em terceiro formato.
    expect(chaveINPI('BR 10 2024 010097 2')).toBe('1020240100972');
    expect(chaveINPI('BR1020240100972')).toBe('1020240100972');
    expect(chaveINPI('br 10 2024 010097-2')).toBe('1020240100972');
  });

  test('o prefixo do tipo sai da chave', () => {
    expect(chaveINPI('PI0802052-3')).toBe('08020523');
    expect(chaveINPI('MU8903003-6')).toBe('89030036');
  });
});

describe('normalizeName', () => {
  test('acento e caixa não impedem o casamento com a base do SUAP', () => {
    expect(normalizeName('VINÍCIUS SOUTELO COSTEIRA')).toBe('vinicius soutelo costeira');
    expect(normalizeName('  Ana   Carolina  ')).toBe('ana carolina');
  });
});

// ─── cascata de campus ───────────────────────────────────────────────────────

const LATTES = [
  { Ano: '2024', Tipo: 'Software', campus: 'BAR', Servidor: '0000001',
    dedupKey: 'registrosoupatentesoftwarenumerodoregistrobr5120240039597dataderegistro22102024titulox' },
  { Ano: '2022', Tipo: 'Patente', campus: 'SSA', Servidor: '0001111',
    dedupKey: 'registrosoupatentepatentenumerodoregistrobr102022024466dataderegistro30112022titulos' },
];

describe('indexarLattes', () => {
  test('indexa pelo número INPI que está dentro do dedupKey', () => {
    const idx = indexarLattes(LATTES);
    expect(idx.get('5120240039597')).toEqual([{ Servidor: '0000001', campus: 'BAR' }]);
  });

  test('o mesmo número com dois servidores vira uma lista de dois', () => {
    const idx = indexarLattes([...LATTES, { ...LATTES[0], Servidor: '0002222', campus: 'VC' }]);
    expect(idx.get('5120240039597')).toHaveLength(2);
  });

  test('o mesmo servidor repetido não duplica', () => {
    const idx = indexarLattes([...LATTES, { ...LATTES[0] }]);
    expect(idx.get('5120240039597')).toHaveLength(1);
  });
});

describe('resolverVinculos', () => {
  const idxLattes = indexarLattes(LATTES);
  const mapaNomes = new Map([['vinicius soutelo costeira', { Servidor: '0009999', campus: 'FS' }]]);
  const contexto = { idxLattes, mapaNomes, mapaSalvo: {} };

  test('nível 1: o número INPI casa com o Lattes e herda campus e servidor', () => {
    const r = resolverVinculos({ numeroPedido: 'BR 51 2024 003959 7' }, contexto);
    expect(r.nivel).toBe(1);
    expect(r.vinculos).toEqual([{ Servidor: '0000001', campus: 'BAR' }]);
  });

  test('nível 1: o mapa versionado responde quando o Lattes já não está lá', () => {
    // Depois da primeira troca de fonte, os registros do Lattes somem do
    // data.json. Sem o inpi-campus.json, o campus se perderia na execução
    // seguinte — e é essa a execução que roda no GitHub Actions.
    const r = resolverVinculos({ numeroPedido: 'BR 10 2019 000139 9' }, {
      idxLattes: new Map(), mapaNomes: null,
      mapaSalvo: { 1020190001399: [{ Servidor: '0005555', campus: 'JEQ' }] },
    });
    expect(r.nivel).toBe(1);
    expect(r.vinculos).toEqual([{ Servidor: '0005555', campus: 'JEQ' }]);
  });

  test('nível 2: sem número casado, o nome do autor resolve o SIAPE', () => {
    const r = resolverVinculos(
      { numeroPedido: 'BR 51 2026 006597 6', autores: 'VINÍCIUS SOUTELO COSTEIRA' }, contexto);
    expect(r.nivel).toBe(2);
    expect(r.vinculos).toEqual([{ Servidor: '0009999', campus: 'FS' }]);
  });

  test('nível 2: autor que não é do IFBA é ignorado, não inventa vínculo', () => {
    const r = resolverVinculos(
      { numeroPedido: 'BR 51 2026 000000 0', autores: 'PESSOA DE FORA' }, contexto);
    expect(r.nivel).toBe(3);
    expect(r.vinculos).toEqual([]);
  });

  test('nível 3: sem dados/, o nível 2 fica desligado e o registro fica sem campus', () => {
    const r = resolverVinculos(
      { numeroPedido: 'BR 51 2026 006597 6', autores: 'VINÍCIUS SOUTELO COSTEIRA' },
      { idxLattes: new Map(), mapaNomes: null, mapaSalvo: {} });
    expect(r.nivel).toBe(3);
    expect(r.vinculos).toEqual([]);
  });
});

// ─── conversão ───────────────────────────────────────────────────────────────

describe('converter', () => {
  const contexto = { idxLattes: indexarLattes(LATTES), mapaNomes: null, mapaSalvo: {} };

  test('cada rótulo do CSV vira o Tipo que a aba exibe', () => {
    const linhas = Object.keys(TIPO_POR_BASE).map((base, i) => ({
      base, numeroPedido: `BR 10 2020 00000${i} 0`, dataDeposito: '01/01/2020',
    }));
    const { inovacao } = converter(linhas, contexto);
    expect(inovacao.map((r) => r.Tipo).sort())
      .toEqual(['Desenho Industrial', 'Marca', 'Patente', 'Software']);
  });

  test('um registro com dois autores vira dois registros', () => {
    // É o mesmo fan-out de coautoria de build.js. Sem ele, o KPI "p/ Servidor"
    // contaria uma pessoa onde há duas.
    const mapaNomes = new Map([
      ['ana carolina', { Servidor: '111', campus: 'SSA' }],
      ['joao silva', { Servidor: '222', campus: 'VC' }],
    ]);
    const { inovacao } = converter(
      [{ base: 'programa', numeroPedido: 'BR 51 2026 000001 0', dataDeposito: '13/08/2026',
         autores: 'ANA CAROLINA / JOÃO SILVA' }],
      { idxLattes: new Map(), mapaNomes, mapaSalvo: {} });
    expect(inovacao).toHaveLength(2);
    expect(inovacao.map((r) => r.campus).sort()).toEqual(['SSA', 'VC']);
    expect(new Set(inovacao.map((r) => r.dedupKey)).size).toBe(1);
  });

  test('sem vínculo, o campo campus não é emitido', () => {
    // `validate-data.js` filtra com `.filter(Boolean)`, então a ausência passa.
    // Um código inventado como "NA" quebraria CODIGOS_VALIDOS.
    const { inovacao } = converter(
      [{ base: 'marca', numeroPedido: '942841395', dataDeposito: '25/02/2026' }],
      { idxLattes: new Map(), mapaNomes: null, mapaSalvo: {} });
    expect(inovacao[0]).not.toHaveProperty('campus');
    expect(inovacao[0]).not.toHaveProperty('Servidor');
    expect(inovacao[0].Ano).toBe('2026');
  });

  test('a contagem por nível fecha com o total de linhas', () => {
    const linhas = [
      { base: 'patente', numeroPedido: 'BR 10 2022 024466 0', dataDeposito: '30/11/2022' },
      { base: 'marca', numeroPedido: '942841395', dataDeposito: '25/02/2026' },
    ];
    const { porNivel } = converter(linhas, { ...contexto, estruturaNit: { '942841395': 'SSA' } });
    expect(porNivel[0]).toBe(1);
    expect(porNivel[0] + porNivel[1] + porNivel[2] + porNivel[3]).toBe(linhas.length);
  });

  // ─── nível 0: estrutura do NIT ──────────────────────────────────────────────

  test('nível 0: a estrutura do NIT põe todos os autores no mesmo campus', () => {
    // Sem o NIT, o ativo contava uma vez em cada campus dos autores: 161 ativos
    // somavam 190 no mapa. Com ele, cada ativo fica numa estrutura só, e o
    // SIAPE de cada autor continua lá para o KPI "p/ Servidor".
    const mapaNomes = new Map([
      ['ana carolina', { Servidor: '111', campus: 'SSA' }],
      ['joao silva', { Servidor: '222', campus: 'VC' }],
    ]);
    const { inovacao, vinculosNovos } = converter(
      [{ base: 'programa', numeroPedido: 'BR 51 2026 000001 0', dataDeposito: '13/08/2026',
         autores: 'ANA CAROLINA / JOÃO SILVA' }],
      { idxLattes: new Map(), mapaNomes, mapaSalvo: {}, estruturaNit: { '5120260000010': 'REI' } });
    expect(inovacao.map((r) => [r.Servidor, r.campus])).toEqual([['111', 'REI'], ['222', 'REI']]);
    // O mapa versionado guarda o campus dos autores, para a cascata valer sem o NIT.
    expect(vinculosNovos['5120260000010'].map((v) => v.campus)).toEqual(['SSA', 'VC']);
  });

  test('nível 0: ativo sem autor identificado recebe o campus do NIT', () => {
    const { inovacao } = converter(
      [{ base: 'marca', numeroPedido: '942841395', dataDeposito: '25/02/2026' }],
      { idxLattes: new Map(), mapaNomes: null, mapaSalvo: {}, estruturaNit: { '942841395': 'SAM' } });
    expect(inovacao).toEqual([{ Ano: '2026', Tipo: 'Marca', dedupKey: '942841395', campus: 'SAM' }]);
  });

  test('nível 0: lerEstruturaNit cobre os ativos publicados até a planilha do NIT', () => {
    const estrutura = lerEstruturaNit();
    // A planilha é uma foto: o ativo depositado depois dela ainda não tem
    // estrutura e segue pela cascata. O data.json só guarda o ano, então o
    // ano da planilha fica de fora da cobrança.
    const { planilhaModificadaEm } = require('../nit-estrutura.json');
    const anoDaPlanilha = Number(planilhaModificadaEm.slice(0, 4));
    const publicados = new Set(require('../data.json').inovacao
      .filter((r) => Number(r.Ano) < anoDaPlanilha)
      .map((r) => r.dedupKey));
    expect(publicados.size).toBeGreaterThan(100);
    const cobertos = [...publicados].filter((k) => estrutura[k]);
    // Três marcas trazem situação, não campus, na coluna de estrutura.
    expect(cobertos.length).toBeGreaterThanOrEqual(publicados.size - 3);
  });

  // ─── situação do NIT ────────────────────────────────────────────────────────

  test('o ativo que o NIT marcou como Inativo leva Inativo em todos os registros', () => {
    const mapaNomes = new Map([
      ['ana carolina', { Servidor: '111', campus: 'SSA' }],
      ['joao silva', { Servidor: '222', campus: 'VC' }],
    ]);
    const { inovacao } = converter(
      [{ base: 'patente', numeroPedido: 'MU 9002752-3', dataDeposito: '10/05/2010',
         autores: 'ANA CAROLINA / JOÃO SILVA' },
       { base: 'marca', numeroPedido: '942841395', dataDeposito: '25/02/2026' }],
      { idxLattes: new Map(), mapaNomes, mapaSalvo: {}, inativosNit: new Set(['90027523']) });
    expect(inovacao.filter((r) => r.dedupKey === '90027523').map((r) => r.Inativo)).toEqual([true, true]);
    // Fora da lista do NIT o ativo conta como ativo, e o campo nem é emitido.
    expect(inovacao.find((r) => r.dedupKey === '942841395')).not.toHaveProperty('Inativo');
  });

  test('lerInativosNit lê só a situação Inativo da planilha do NIT', () => {
    const { ativos } = require('../nit-estrutura.json');
    const esperado = Object.values(ativos).filter((a) => a.situacao === 'Inativo').length;
    const inativos = lerInativosNit();
    expect(inativos.size).toBe(esperado);
    // As três marcas arquivadas e o modelo de utilidade de 2010 (SSA).
    for (const k of ['819210110', '821444689', '901437174', '90027523']) expect(inativos.has(k)).toBe(true);
  });

  // ─── alunos inventores ──────────────────────────────────────────────────────

  test('os pseudônimos de inpi-alunos.json vão para todos os registros do ativo', () => {
    const mapaNomes = new Map([
      ['ana carolina', { Servidor: '111', campus: 'SSA' }],
      ['joao silva', { Servidor: '222', campus: 'VC' }],
    ]);
    const { inovacao } = converter(
      [{ base: 'programa', numeroPedido: 'BR 51 2026 000001 0', dataDeposito: '13/08/2026',
         autores: 'ANA CAROLINA / JOÃO SILVA / ALUNA QUALQUER' },
       { base: 'marca', numeroPedido: '942841395', dataDeposito: '25/02/2026' }],
      { idxLattes: new Map(), mapaNomes, mapaSalvo: {}, alunosInpi: { '5120260000010': ['ab12cd34ef56ab78'] } });
    const doPrograma = inovacao.filter((r) => r.dedupKey === '5120260000010');
    expect(doPrograma.map((r) => r.Alunos)).toEqual([['ab12cd34ef56ab78'], ['ab12cd34ef56ab78']]);
    expect(inovacao.find((r) => r.dedupKey === '942841395')).not.toHaveProperty('Alunos');
    // Pseudônimo é hex: passa pela guarda de dado pessoal.
    expect(() => conferirLGPD(inovacao)).not.toThrow();
  });

  test('inpi-alunos.json só traz pseudônimos de 16 hex, nunca nome', () => {
    const alunos = lerAlunosInpi();
    const todos = Object.values(alunos).flat();
    expect(todos.length).toBeGreaterThan(0);
    for (const p of todos) expect(p).toMatch(/^[0-9a-f]{16}$/);
  });

  test('base desconhecida no CSV aborta em vez de sumir com a linha', () => {
    expect(() => converter([{ base: 'cultivar', numeroPedido: 'X1' }], contexto))
      .toThrow(/base desconhecida/);
  });

  test('número de pedido ilegível aborta', () => {
    expect(() => converter([{ base: 'marca', numeroPedido: '' }], contexto))
      .toThrow(/ilegível/);
  });
});

// ─── LGPD ────────────────────────────────────────────────────────────────────

describe('conferirLGPD', () => {
  test('aceita o registro que só tem código, ano e rótulo', () => {
    expect(() => conferirLGPD([
      { Ano: '2024', Tipo: 'Software', campus: 'BAR', Servidor: '0000001', dedupKey: '5120240039597' },
      { Ano: '2026', Tipo: 'Marca', dedupKey: '942841395', Situacao: 'Aguardando exame de mérito' },
    ])).not.toThrow();
  });

  test('recusa o nome do autor que escapou para um campo', () => {
    expect(() => conferirLGPD([
      { Ano: '2024', Tipo: 'Software', dedupKey: '512', Servidor: 'VINÍCIUS SOUTELO COSTEIRA' },
    ])).toThrow(/dado pessoal/);
  });

  test('recusa o titular por extenso', () => {
    expect(() => conferirLGPD([
      { Ano: '2024', Tipo: 'Patente', dedupKey: '102', titular: 'INSTITUTO FEDERAL DA BAHIA' },
    ])).toThrow(/dado pessoal/);
  });
});
