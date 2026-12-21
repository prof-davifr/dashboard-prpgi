// Aba Qualificação (nome interno titulacao): regras de contagem (scripts/titulacao-suap.js), cruzamento da
// coleta (scripts/coletar-titulacao.js), seleção no build, contas da tela e
// trava de lançamento (src/titulacao.js), e a guarda do data.json publicado.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createBrowserContext, loadDashboard } = require('./helpers/browserEnv');
const {
  agregarTitulacao, nivelDaTitulacao, vinculoDoCargo, TITULACOES_SUAP, NIVEL_POR_CODIGO
} = require('../scripts/titulacao-suap');
const { cruzar, nomeNoCache } = require('../scripts/coletar-titulacao');
const { normalizeCampusCode, selecionarTitulacaoJson, preservarTitulacao } = require('../scripts/build');
const { CODIGOS_VALIDOS, CAMPO_PII } = require('../scripts/validate-data');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data.json'), 'utf-8'));

describe('regras de contagem', () => {
  test('o RSC conta pelo título, não pela retribuição', () => {
    expect(nivelDaTitulacao(32)).toBe('Mestrado');       // Mestre+RSC-III
    expect(nivelDaTitulacao(31)).toBe('Especialização'); // Pós-graduação+RSC-II
    expect(nivelDaTitulacao(30)).toBe('Graduação');      // Graduação+RSC-I
  });

  test('pós-doutorado é doutorado; aperfeiçoamento e especialização de nível médio são nível médio', () => {
    expect(nivelDaTitulacao(19)).toBe('Doutorado');
    expect(nivelDaTitulacao(12)).toBe('Ensino médio ou técnico');
    expect(nivelDaTitulacao(13)).toBe('Ensino médio ou técnico');
  });

  test('sem código é "Sem registro no SUAP"; código fora de nível é "Outra"', () => {
    expect(nivelDaTitulacao(null)).toBe('Sem registro no SUAP');
    expect(nivelDaTitulacao(33)).toBe('Outra');
  });

  test('todo código mapeado existe na lista que o coletor consulta', () => {
    Object.keys(NIVEL_POR_CODIGO).forEach(c => expect(TITULACOES_SUAP[c]).toBeTruthy());
  });

  test('vínculo sai do cargo', () => {
    expect(vinculoDoCargo('PROFESSOR ENS BASICO TECN TECNOLOGICO')).toBe('Efetivo');
    expect(vinculoDoCargo('PROF ENS BAS TEC TECNOLOGICO-SUBSTITUTO')).toBe('Substituto');
    expect(vinculoDoCargo('PROFESSOR VISITANTE')).toBe('Visitante');
  });
});

describe('agregação para o data.json', () => {
  const servidores = [
    { matricula: '1', categoria: 'docente', campus: 'FSA', cargo: 'PROFESSOR', codigo_titulacao: 18, tem_lattes: true },
    { matricula: '2', categoria: 'docente', campus: 'FSA', cargo: 'PROFESSOR', codigo_titulacao: 19, tem_lattes: false },
    { matricula: '3', categoria: 'docente', campus: 'XYZ', cargo: 'PROFESSOR SUBSTITUTO', codigo_titulacao: null, tem_lattes: false },
    { matricula: '4', categoria: 'tecnico_administrativo', campus: 'REI', cargo: 'ASSISTENTE', codigo_titulacao: 16, tem_lattes: true },
    { matricula: '5', categoria: 'estagiario', campus: 'SSA', cargo: '', codigo_titulacao: 18, tem_lattes: true }
  ];
  const agregado = agregarTitulacao(servidores, normalizeCampusCode, CODIGOS_VALIDOS);

  test('soma servidores, normaliza o campus e descarta categoria fora do escopo', () => {
    const doutoresFS = agregado.find(r => r.campus === 'FS' && r.titulacao === 'Doutorado');
    expect(doutoresFS).toEqual({
      categoria: 'Docente', vinculo: 'Efetivo', titulacao: 'Doutorado', campus: 'FS', servidores: 2, comLattes: 1
    });
    expect(agregado.reduce((s, r) => s + r.servidores, 0)).toBe(4);
  });

  test('campus desconhecido sai sem o campo — nunca um código inventado', () => {
    const semCampus = agregado.find(r => r.vinculo === 'Substituto');
    expect(semCampus.campus).toBeUndefined();
    expect(agregado.find(r => r.categoria === 'Técnico administrativo').campus).toBe('REI');
  });

  test('nenhum identificador de pessoa passa', () => {
    agregado.forEach(r => expect(Object.keys(r).sort())
      .toEqual(expect.arrayContaining(['categoria', 'vinculo', 'titulacao', 'servidores', 'comLattes'])));
    agregado.forEach(r => expect(r.matricula).toBeUndefined());
  });
});

describe('coletor', () => {
  test('cruza pela matrícula e deixa fora quem saiu e quem não é das duas categorias', () => {
    const api = [
      { matricula: 'A', categoria: 'docente', campus: 'SSA', cargo: 'X', curriculo_lattes: ' http://lattes.cnpq.br/1 ', data_fim_servico_na_instituicao: null, nome: 'N', email: 'e' },
      { matricula: 'B', categoria: 'docente', campus: 'SSA', cargo: 'X', curriculo_lattes: '', data_fim_servico_na_instituicao: '2020-01-01' },
      { matricula: 'C', categoria: 'outro', campus: 'SSA', cargo: 'X', data_fim_servico_na_instituicao: null }
    ];
    const r = cruzar(api, { A: 18 });
    expect(r).toEqual([{ matricula: 'A', categoria: 'docente', campus: 'SSA', cargo: 'X', codigo_titulacao: 18, tem_lattes: true }]);
    expect(r[0].nome).toBeUndefined();
    expect(r[0].email).toBeUndefined();
  });

  test('o nome no cache é o mesmo do coletor original em Python', () => {
    expect(nomeNoCache(['api', 'v2/rh/servidores/?limit=100&page=3']))
      .toBe('api_v2_rh_servidores_limit_100_page_3.txt');
    expect(nomeNoCache(['ler', 'admin/rh/servidor/?categoria=docente&excluido__exact=0&titulacao__id__exact=18&p=3']))
      .toBe('ler_admin_rh_servidor_categoria_docente_excluido_exact_0_titulacao_id_exact_18_p_3.txt');
  });
});

describe('build', () => {
  test('escolhe a coleta mais nova pela data do nome', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'titulacao-'));
    try {
      ['servidores_titulacao_2026-11-01.json', 'servidores_titulacao_2026-12-10.json', 'outro.json']
        .forEach(f => fs.writeFileSync(path.join(dir, f), '{}'));
      expect(path.basename(selecionarTitulacaoJson(dir))).toBe('servidores_titulacao_2026-12-10.json');
      expect(selecionarTitulacaoJson(path.join(dir, 'nao-existe'))).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('sem coleta em dados/, preserva a titulação publicada', () => {
    const result = { titulacao: [], meta: { sourceFiles: {}, sourceDates: {} } };
    const anterior = {
      titulacao: [{ categoria: 'Docente', vinculo: 'Efetivo', titulacao: 'Doutorado', servidores: 3, comLattes: 3 }],
      meta: { titulacaoColetadaEm: '2026-12-10', sourceFiles: {}, sourceDates: { 'scraper-SUAPTitulacao': { label: 'x' } } }
    };
    expect(preservarTitulacao(result, anterior)).toBe(true);
    expect(result.titulacao).toBe(anterior.titulacao);
    expect(result.meta.titulacaoColetadaEm).toBe('2026-12-10');
    expect(result.meta.sourceDates['scraper-SUAPTitulacao']).toEqual({ label: 'x' });
  });

  test('com coleta nova, não preserva', () => {
    const result = { titulacao: [{ servidores: 1 }], meta: {} };
    expect(preservarTitulacao(result, { titulacao: [{ servidores: 2 }], meta: {} })).toBe(false);
  });
});

describe('data.json publicado', () => {
  const tit = data.titulacao;

  test('tem só contagens, com os seis campos conhecidos', () => {
    const campos = new Set();
    tit.forEach(r => Object.keys(r).forEach(c => campos.add(c)));
    expect([...campos].sort()).toEqual(['campus', 'categoria', 'comLattes', 'servidores', 'titulacao', 'vinculo']);
    [...campos].forEach(c => expect(CAMPO_PII.test(c)).toBe(false));
  });

  test('traz docentes e técnicos administrativos, com a data da coleta', () => {
    const soma = cat => tit.filter(r => r.categoria === cat).reduce((s, r) => s + r.servidores, 0);
    expect(soma('Docente')).toBeGreaterThan(1500);
    expect(soma('Técnico administrativo')).toBeGreaterThan(800);
    expect(data.meta.titulacaoColetadaEm).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test('comLattes nunca passa de servidores', () => {
    tit.forEach(r => expect(r.comLattes).toBeLessThanOrEqual(r.servidores));
  });
});

describe('tela', () => {
  const ctx = loadDashboard(createBrowserContext());
  const registros = [
    { categoria: 'Docente', vinculo: 'Efetivo', titulacao: 'Doutorado', campus: 'SSA', servidores: 6, comLattes: 6 },
    { categoria: 'Docente', vinculo: 'Efetivo', titulacao: 'Mestrado', campus: 'SSA', servidores: 3, comLattes: 2 },
    { categoria: 'Docente', vinculo: 'Substituto', titulacao: 'Sem registro no SUAP', campus: 'SSA', servidores: 1, comLattes: 0 },
    { categoria: 'Docente', vinculo: 'Efetivo', titulacao: 'Especialização', campus: 'BAR', servidores: 4, comLattes: 4 },
    { categoria: 'Docente', vinculo: 'Efetivo', titulacao: 'Doutorado', servidores: 1, comLattes: 1 }
  ];

  test('o resumo soma servidores, não linhas', () => {
    const { n, pct } = ctx.resumoTitulacao(registros);
    expect(n.servidores).toBe(15);
    expect(n.doutores).toBe(7);
    expect(n.mestresOuDoutores).toBe(10);
    expect(n.comPos).toBe(14);
    expect(n.semRegistro).toBe(1);
    expect(n.comLattes).toBe(13);
    expect(pct.doutores).toBe(46.7);
  });

  test('o quadro por vínculo dá o percentual sobre o próprio vínculo', () => {
    const q = ctx.quadroTitulacaoPorVinculo(registros);
    expect(q.vinculos).toEqual(['Efetivo', 'Substituto']);
    expect(q.totais).toEqual({ Efetivo: 14, Substituto: 1 });
    expect(q.linhas.map(l => l.nivel)).toEqual(['Doutorado', 'Mestrado', 'Especialização', 'Sem registro no SUAP']);
  });

  test('o quadro por campus ordena pelo tamanho do quadro e deixa "Sem campus" por último', () => {
    const q = ctx.quadroTitulacaoPorCampus([
      ...registros,
      { categoria: 'Docente', vinculo: 'Efetivo', titulacao: 'Doutorado', campus: 'ITA', servidores: 1, comLattes: 1 }
    ]);
    expect(q.linhas.map(l => l.campus)).toEqual(['SSA', 'BAR', 'ITA', '']);
    expect(q.linhas[0].pctDoutores).toBe(60);
    expect(q.total.total).toBe(16);
    expect(ctx.rotuloCampusTitulacao('SSA')).toBe('Salvador (SSA)');
    expect(ctx.rotuloCampusTitulacao('REI')).toBe('Reitoria (REI)');
    expect(ctx.rotuloCampusTitulacao('')).toBe('Sem campus');
  });

  test('o mapa recebe um objeto por doutor com campus', () => {
    expect(ctx.doutoresParaMapa(registros)).toHaveLength(6);
  });

  test('a exportação tem quatro abas, sem identificador de pessoa', () => {
    const abas = ctx.abasTitulacao(registros, [['Período', 'Todo'], ['Campus', 'Todos os campi']], [['Categoria', 'Docentes']], '2026-12-10');
    expect(abas.map(a => a.nome)).toEqual(['Filtros', 'Resumo', 'Titulacao', 'Por Campus']);
    const capa = abas[0].aoa.map(l => l[0]);
    expect(capa).toContain('Campus');
    expect(capa).not.toContain('Período');
    const texto = JSON.stringify(abas);
    expect(texto).not.toMatch(/matr[ií]cula"|siape"/i);
    const porCampus = abas[3].aoa;
    expect(porCampus[porCampus.length - 1][0]).toBe('IFBA');
  });
});

describe('lançamento', () => {
  const ctx = loadDashboard(createBrowserContext());
  const antes = Date.parse('2026-12-23T17:59:59-03:00');
  const depois = Date.parse('2026-12-23T18:00:00-03:00');
  const anoQueVem = Date.parse('2027-12-31T23:59:59-03:00');

  test('sem data marcada, o site não mostra a aba (lançamento adiado para 2027)', () => {
    expect(ctx.titulacaoLiberada(antes, 'prof-davifr.github.io')).toBe(false);
    expect(ctx.titulacaoLiberada(depois, 'prof-davifr.github.io')).toBe(false);
    expect(ctx.titulacaoLiberada(anoQueVem, 'prof-davifr.github.io')).toBe(false);
  });

  test('em localhost aparece sempre, para conferência', () => {
    expect(ctx.titulacaoLiberada(antes, 'localhost')).toBe(true);
    expect(ctx.titulacaoLiberada(antes, '127.0.0.1')).toBe(true);
  });

  test('tudo o que fala da aba no index.html nasce oculto', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf-8');
    const marcados = [...html.matchAll(/<[^>]*data-lancamento="titulacao"[^>]*>/g)].map(m => m[0]);
    expect(marcados.length).toBe(4); // botão, painel, fonte e seção da metodologia
    marcados.forEach(t => expect(t).toMatch(/\shidden[\s>]/));
  });

  test('o botão da aba se chama Qualificação', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf-8');
    expect(html).toMatch(/id="aba-titulacao"[^>]*>Qualificação<\/button>/);
  });
});
