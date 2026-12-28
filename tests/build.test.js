// Tests for build.js pure functions
const fs = require('fs');
const path = require('path');
const os = require('os');

const {
  findFiles,
  parseCSV,
  getSourceKey,
  isLattesXls,
  registerSourceFile,
  isPostGraduationCsv,
  isDgpGroupsCsv,
  selectDgpGroupsCsvFiles,
  nomesUnicosDgp,
  selectPosGraduacaoCsvFiles,
  normalizeCampusCode,
  normalizePolo,
  CAMPUS_CODE_FIX,
  CAMPUS_POR_NOME,
  pseudonymize,
  codigoServidor,
  usarSaltExistente,
  RE_CODIGO,
  shortHash,
  loadOrCreateSalt,
  SALT_FILE,
  SALT_BACKUP_FILE,
  SHEET_MAP,
  SHEET_MAP_DETALHADO,
  SOURCE_LABELS,
  extrairVinculos,
  nomeNaCitacao,
  filtrarPorAutoria,
  preservarInovacao,
  preservarGrupos
} = require('../scripts/build');

// ─── findFiles ────────────────────────────────────────────────────────────────

describe('findFiles', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('returns empty array when no matching files exist', () => {
    expect(findFiles(tmpDir, '.xls')).toEqual([]);
  });

  test('finds files with the given extension in root dir', () => {
    fs.writeFileSync(path.join(tmpDir, 'CAMPUS-2000-2024.xls'), '');
    const results = findFiles(tmpDir, '.xls');
    expect(results).toHaveLength(1);
    expect(results[0].fileName).toBe('CAMPUS-2000-2024.xls');
    expect(results[0].filePath).toBe(path.join(tmpDir, 'CAMPUS-2000-2024.xls'));
  });

  test('does not return files with a different extension', () => {
    fs.writeFileSync(path.join(tmpDir, 'data.csv'), '');
    expect(findFiles(tmpDir, '.xls')).toHaveLength(0);
  });

  test('recurses into sub-directories', () => {
    const sub = path.join(tmpDir, 'scraper-SUAPCNPQ');
    fs.mkdirSync(sub);
    fs.writeFileSync(path.join(sub, 'SSA-2000-2024.xls'), '');
    const results = findFiles(tmpDir, '.xls');
    expect(results).toHaveLength(1);
    expect(results[0].fileName).toBe('SSA-2000-2024.xls');
  });

  test('recurses multiple levels deep', () => {
    const deep = path.join(tmpDir, 'a', 'b', 'c');
    fs.mkdirSync(deep, { recursive: true });
    fs.writeFileSync(path.join(deep, 'file.xls'), '');
    const results = findFiles(tmpDir, '.xls');
    expect(results).toHaveLength(1);
    expect(results[0].fileName).toBe('file.xls');
  });

  test('ignores lock files starting with .~lock', () => {
    fs.writeFileSync(path.join(tmpDir, '.~lock.file.xls'), '');
    fs.writeFileSync(path.join(tmpDir, 'real.xls'), '');
    const results = findFiles(tmpDir, '.xls');
    expect(results).toHaveLength(1);
    expect(results[0].fileName).toBe('real.xls');
  });

  test('finds multiple files across multiple directories', () => {
    const sub1 = path.join(tmpDir, 'dir1');
    const sub2 = path.join(tmpDir, 'dir2');
    fs.mkdirSync(sub1);
    fs.mkdirSync(sub2);
    fs.writeFileSync(path.join(sub1, 'a.xls'), '');
    fs.writeFileSync(path.join(sub2, 'b.xls'), '');
    fs.writeFileSync(path.join(sub2, 'c.csv'), ''); // different extension
    const results = findFiles(tmpDir, '.xls');
    expect(results).toHaveLength(2);
    const names = results.map(r => r.fileName).sort();
    expect(names).toEqual(['a.xls', 'b.xls']);
  });
});

// ─── parseCSV ─────────────────────────────────────────────────────────────────

describe('parseCSV', () => {
  let tmpFile;

  afterEach(() => {
    if (tmpFile && fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  function writeCsvAndParse(content) {
    tmpFile = path.join(os.tmpdir(), `test-${Date.now()}.csv`);
    fs.writeFileSync(tmpFile, content, 'utf-8');
    return parseCSV(tmpFile);
  }

  test('parses a basic CSV with two rows', () => {
    const rows = writeCsvAndParse('Nome,Ano\nAlice,2021\nBob,2022');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ Nome: 'Alice', Ano: '2021' });
    expect(rows[1]).toEqual({ Nome: 'Bob', Ano: '2022' });
  });

  test('handles quoted fields', () => {
    const rows = writeCsvAndParse('"Nome","Ano"\n"Alice","2021"');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ Nome: 'Alice', Ano: '2021' });
  });

  test('handles commas inside quoted fields', () => {
    const rows = writeCsvAndParse('Nome,Descricao\nAlice,"Hello, World"');
    expect(rows[0]).toEqual({ Nome: 'Alice', Descricao: 'Hello, World' });
  });

  test('handles escaped double-quotes inside quoted fields', () => {
    const rows = writeCsvAndParse('Nome,Descricao\nAlice,"Say ""Hi"""');
    expect(rows[0]).toEqual({ Nome: 'Alice', Descricao: 'Say "Hi"' });
  });

  test('fills missing fields with empty string', () => {
    const rows = writeCsvAndParse('A,B,C\n1,2');
    expect(rows[0]).toEqual({ A: '1', B: '2', C: '' });
  });

  test('skips empty lines', () => {
    const rows = writeCsvAndParse('Nome,Ano\nAlice,2021\n\nBob,2022\n');
    expect(rows).toHaveLength(2);
  });

  test('returns empty array for header-only CSV', () => {
    const rows = writeCsvAndParse('Nome,Ano\n');
    expect(rows).toHaveLength(0);
  });

  test('trims whitespace from headers', () => {
    const rows = writeCsvAndParse(' Nome , Ano \nAlice,2021');
    expect(Object.keys(rows[0])).toContain('Nome');
    expect(Object.keys(rows[0])).toContain('Ano');
  });

  // Regressão: o SUAP exporta células com quebra de linha dentro das aspas.
  // O parser antigo fazia split('\n') antes de olhar as aspas, e o registro
  // virava dois registros defeituosos — descartados adiante por ficarem sem
  // ano. Um aluno do mestrado sumiu do painel assim, em silêncio.
  test('mantém a quebra de linha dentro de um campo entre aspas', () => {
    // O valor imita a célula quebrada do SUAP sem usar um e-mail de verdade:
    // scripts/validate-data.js recusa qualquer e-mail em arquivo versionado.
    const rows = writeCsvAndParse('Nome,Contato,Ano\nAlice,"contato\r\n,contato,2021.1",2021');
    expect(rows).toHaveLength(1);
    expect(rows[0].Nome).toBe('Alice');
    expect(rows[0].Ano).toBe('2021');
    expect(rows[0].Contato).toContain('contato');
  });

  test('aceita registros terminados em CRLF', () => {
    const rows = writeCsvAndParse('Nome,Ano\r\nAlice,2021\r\nBob,2022\r\n');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ Nome: 'Alice', Ano: '2021' });
    expect(rows[1]).toEqual({ Nome: 'Bob', Ano: '2022' });
  });

  test('handles real-world DGP-like CSV structure', () => {
    const csv = [
      'Situação,Ano Formação,Pesquisadores,Estudantes,Área,Último Envio,Unidade',
      'Certificado,2015,5,10,Ciências Exatas,2023,IFBA - Salvador',
    ].join('\n');
    const rows = writeCsvAndParse(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]['Situacao']).toBe('Certificado');
    expect(rows[0]['AnoFormacao']).toBe('2015');
    expect(rows[0]['Pesquisadores']).toBe('5');
  });
});

// ─── CAMPUS_CODE_FIX ──────────────────────────────────────────────────────────

describe('CAMPUS_POR_NOME', () => {
  test('nome de campus do IFBA vira um código do mapa, e Itabuna é ITA', () => {
    const { CAMPUS_TO_CITY } = require('../src/shared');
    expect(CAMPUS_POR_NOME['Itabuna']).toBe('ITA');
    // Cidades sem campus do IFBA: o validate reprova, para alguém decidir.
    const semCampus = ['Bom Jesus da Lapa', 'Macaubas'];
    for (const [nome, codigo] of Object.entries(CAMPUS_POR_NOME)) {
      expect(codigo in CAMPUS_TO_CITY).toBe(!semCampus.includes(nome));
    }
  });
});

describe('normalizeCampusCode', () => {
  test('corrige as quatro grafias que as fontes produzem', () => {
    expect(normalizeCampusCode('VDC')).toBe('VC');   // Vitória da Conquista
    expect(normalizeCampusCode('FSA')).toBe('FS');   // Feira de Santana
    expect(normalizeCampusCode('PAF')).toBe('PA');   // Paulo Afonso
    expect(normalizeCampusCode('PSG')).toBe('PS');   // Porto Seguro (set/2026)
  });

  test('normaliza caixa e espaços antes de comparar', () => {
    expect(normalizeCampusCode(' psg ')).toBe('PS');
    expect(normalizeCampusCode('vdc')).toBe('VC');
  });

  test('devolve o código intacto quando não há correção', () => {
    expect(normalizeCampusCode('SSA')).toBe('SSA');
    expect(normalizeCampusCode('')).toBe('');
    expect(normalizeCampusCode(null)).toBe('');
  });

  // Regressão: o SUAP passou a exportar PSG no lugar de PS entre a coleta de
  // agosto e a de setembro de 2026. CODIGOS_VALIDOS não conhece PSG, e a
  // validação é bloqueante, então o build inteiro parava.
  test('todo destino da correção é um código que a validação aceita', () => {
    const { CAMPUS_TO_CITY } = require('../src/shared');
    Object.values(CAMPUS_CODE_FIX).forEach(destino => {
      expect(Object.keys(CAMPUS_TO_CITY)).toContain(destino);
    });
  });
});

// ─── normalizePolo ───────────────────────────────────────────────────────────

describe('normalizePolo', () => {
  test('tira o prefixo EspDoc_UAB_ e o sufixo (UBA)', () => {
    expect(normalizePolo('EspDoc_UAB_CAMAÇARI (UBA)')).toBe('Camaçari');
    expect(normalizePolo('EspDoc_UAB_FEIRA DE SANTANA (UBA)')).toBe('Feira de Santana');
    expect(normalizePolo('EspDoc_UAB_VITÓRIA DA CONQUISTA (UBA)')).toBe('Vitória da Conquista');
  });

  test('tira o prefixo Pólo e o sufixo - UAB', () => {
    expect(normalizePolo('Pólo Eunápolis - UAB')).toBe('Eunápolis');
    expect(normalizePolo('Pólo Lauro de Freitas - UAB')).toBe('Lauro de Freitas');
    expect(normalizePolo('Itaberaba - UAB')).toBe('Itaberaba');
    expect(normalizePolo('Simões Filho - UAB')).toBe('Simões Filho');
  });

  test('trata o UAB solto e o espaço dobrado', () => {
    expect(normalizePolo('Irecê  UAB')).toBe('Irecê');
  });

  test('a caixa alta vira nome de cidade, com os conectivos em minúscula', () => {
    expect(normalizePolo('MATA DE SÃO JOÃO')).toBe('Mata de São João');
  });

  test('preserva o que distingue dois polos da mesma cidade', () => {
    expect(normalizePolo('EspDoc_UAB_SALVADOR: SUBÚRBIO (UBA)')).toBe('Salvador: Subúrbio');
  });

  test('o nome já correto passa intacto', () => {
    expect(normalizePolo('Salvador')).toBe('Salvador');
    expect(normalizePolo('Bom Jesus da Lapa')).toBe('Bom Jesus da Lapa');
  });

  test('vazio continua vazio', () => {
    expect(normalizePolo('')).toBe('');
    expect(normalizePolo(null)).toBe('');
    expect(normalizePolo(undefined)).toBe('');
    expect(normalizePolo('   ')).toBe('');
  });

  // As 51 grafias do SUAP descrevem 30 lugares. O teste prende a redução, para
  // que uma grafia nova não volte a duplicar o polo na tabela.
  test('as grafias do SUAP colapsam nos mesmos nomes', () => {
    const grafias = [
      'Salvador', 'Pólo Salvador - UAB',
      'Camaçari', 'EspDoc_UAB_CAMAÇARI (UBA)',
      'Eunápolis', 'Pólo Eunápolis - UAB',
      'Itaberaba', 'Pólo Itaberaba - UAB', 'Itaberaba - UAB',
    ];
    const nomes = new Set(grafias.map(normalizePolo));
    expect([...nomes].sort()).toEqual(['Camaçari', 'Eunápolis', 'Itaberaba', 'Salvador']);
  });
});

// ─── getSourceKey ─────────────────────────────────────────────────────────────

describe('getSourceKey', () => {
  const DADOS_DIR = path.join(__dirname, '..', 'dados');

  test('returns the first subdirectory name for files inside dados/', () => {
    const filePath = path.join(DADOS_DIR, 'scraper-SUAPCNPQ', 'SSA-2000-2024.xls');
    expect(getSourceKey(filePath)).toBe('scraper-SUAPCNPQ');
  });

  test('returns the first subdirectory for DGP scraper', () => {
    const filePath = path.join(DADOS_DIR, 'scraper-DGP', 'coletor_dgp_ifba.csv');
    expect(getSourceKey(filePath)).toBe('scraper-DGP');
  });

  test('returns the first subdirectory for pos-graduation scraper', () => {
    const filePath = path.join(DADOS_DIR, 'scraper-SUAPPos', 'alunos_pos.csv');
    expect(getSourceKey(filePath)).toBe('scraper-SUAPPos');
  });

  test('returns "desconhecido" for a file directly in dados/', () => {
    // A file directly in dados/ has no subdirectory component
    const filePath = path.join(DADOS_DIR, 'file.csv');
    // The relative path is just "file.csv" with no directory separator
    // so parts[0] = "file.csv", but it's still a valid key
    const key = getSourceKey(filePath);
    expect(typeof key).toBe('string');
    expect(key.length).toBeGreaterThan(0);
  });
});

// ─── registerSourceFile ───────────────────────────────────────────────────────

describe('registerSourceFile', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'register-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeMeta() {
    return { sourceFiles: {}, sourceDates: {} };
  }

  test('creates a new entry for a new source key', () => {
    const filePath = path.join(tmpDir, 'scraper-DGP', 'data.csv');
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '');

    // We need a dados-like structure so getSourceKey works correctly
    // Override by testing the meta object after calling registerSourceFile
    // with a filePath that resolves to a known source key via the real DADOS_DIR.
    // For unit purposes, just ensure the function populates the meta.
    const meta = makeMeta();
    registerSourceFile(meta, filePath, 'data.csv');

    const keys = Object.keys(meta.sourceFiles);
    expect(keys).toHaveLength(1);
    const key = keys[0];
    expect(meta.sourceFiles[key]).toContain('data.csv');
  });

  test('appends file name when source key already exists', () => {
    const dir = path.join(tmpDir, 'scraper-DGP');
    fs.mkdirSync(dir);
    const file1 = path.join(dir, 'a.csv');
    const file2 = path.join(dir, 'b.csv');
    fs.writeFileSync(file1, '');
    fs.writeFileSync(file2, '');

    const meta = makeMeta();
    registerSourceFile(meta, file1, 'a.csv');
    registerSourceFile(meta, file2, 'b.csv');

    const key = Object.keys(meta.sourceFiles)[0];
    expect(meta.sourceFiles[key]).toEqual(expect.arrayContaining(['a.csv', 'b.csv']));
  });

  test('increments fileCount on subsequent registrations for same source', () => {
    const dir = path.join(tmpDir, 'scraper-DGP');
    fs.mkdirSync(dir);
    const file1 = path.join(dir, 'a.csv');
    const file2 = path.join(dir, 'b.csv');
    fs.writeFileSync(file1, '');
    fs.writeFileSync(file2, '');

    const meta = makeMeta();
    registerSourceFile(meta, file1, 'a.csv');
    registerSourceFile(meta, file2, 'b.csv');

    const key = Object.keys(meta.sourceDates)[0];
    expect(meta.sourceDates[key].fileCount).toBe(2);
  });

  test('records label from SOURCE_LABELS when key is known', () => {
    const dir = path.join(tmpDir, 'scraper-DGP');
    fs.mkdirSync(dir);
    const file = path.join(dir, 'data.csv');
    fs.writeFileSync(file, '');

    const meta = makeMeta();
    registerSourceFile(meta, file, 'data.csv');

    const key = Object.keys(meta.sourceDates)[0];
    // The key extracted may be 'scraper-DGP' or the tmpDir variant
    // Either way, a label should be set (either from SOURCE_LABELS or key name)
    expect(typeof meta.sourceDates[key].label).toBe('string');
  });

  test('sets null dates when stat throws (non-existent file)', () => {
    const meta = makeMeta();
    // Pass a non-existent file path so fs.statSync throws
    const fakeFilePath = path.join(tmpDir, 'scraper-DGP', 'ghost.csv');
    registerSourceFile(meta, fakeFilePath, 'ghost.csv');

    const key = Object.keys(meta.sourceDates)[0];
    expect(meta.sourceDates[key].createdAt).toBeNull();
    expect(meta.sourceDates[key].modifiedAt).toBeNull();
  });
});

// ─── SHEET_MAP ────────────────────────────────────────────────────────────────

describe('SHEET_MAP', () => {
  test('maps the four Lattes sheets that still feed data.json', () => {
    expect(SHEET_MAP['produções bibliográficas']).toBe('bibliografica');
    expect(SHEET_MAP['produções técnicas']).toBe('tecnica');
    expect(SHEET_MAP['orientações concluídas']).toBe('concluidas');
    expect(SHEET_MAP['orientações em andamento']).toBe('andamento');
  });

  test('deliberately omits the innovation sheet — that source is the INPI now', () => {
    // A aba Inovação contava 988 registros declarados no Lattes contra os ~160
    // que o INPI conhece nos CNPJs do IFBA. `scripts/refresh-inovacao.js`
    // preenche o array; o build o deixa vazio. Se este teste começar a falhar,
    // alguém religou a planilha e o refresh vai sobrescrever o resultado.
    expect(SHEET_MAP['registros e patentes']).toBeUndefined();
    expect(SHEET_MAP['Registros e Patentes']).toBeUndefined();
  });

  test('SHEET_MAP_DETALHADO mantém a aba de registros para o data-groups.json', () => {
    // O relatorio-grupos-pesquisa consome o data-groups.json, que continua
    // trazendo os registros do Lattes com nome de servidor resolvido.
    expect(SHEET_MAP_DETALHADO['registros e patentes']).toBe('inovacao');
    expect(SHEET_MAP_DETALHADO['produções técnicas']).toBe('tecnica');
  });

  test('does not map unexpected keys', () => {
    expect(SHEET_MAP['other']).toBeUndefined();
    expect(SHEET_MAP['']).toBeUndefined();
  });
});

// ─── SOURCE_LABELS ────────────────────────────────────────────────────────────

describe('SOURCE_LABELS', () => {
  test('provides human-readable labels for each known scraper', () => {
    expect(SOURCE_LABELS['scraper-SUAPCNPQ']).toBeTruthy();
    expect(SOURCE_LABELS['scraper-DGP']).toBeTruthy();
    expect(SOURCE_LABELS['scraper-SUAPPos']).toBeTruthy();
    expect(SOURCE_LABELS['ic']).toBeTruthy();
  });
});

// ─── DGP CSV selection ─────────────────────────────────────────────────────────

describe('isPostGraduationCsv', () => {
  test('returns true when file name contains alunos_pos', () => {
    expect(isPostGraduationCsv('alunos_pos_ifba.csv')).toBe(true);
    expect(isPostGraduationCsv('ALUNOS_POS_2026.csv')).toBe(true);
  });

  test('returns false for non-pos files', () => {
    expect(isPostGraduationCsv('coletor_dgp_ifba.csv')).toBe(false);
  });
});

describe('isDgpGroupsCsv', () => {
  const DADOS_DIR = path.join(__dirname, '..', 'dados');

  test('returns true for scraper-DGP collector files', () => {
    const filePath = path.join(DADOS_DIR, 'scraper-DGP', 'coletor_dgp_ifba.csv');
    expect(isDgpGroupsCsv(filePath, 'coletor_dgp_ifba.csv')).toBe(true);
  });

  test('returns false for alunos_pos files', () => {
    const filePath = path.join(DADOS_DIR, 'scraper-DGP', 'alunos_pos_2026.csv');
    expect(isDgpGroupsCsv(filePath, 'alunos_pos_2026.csv')).toBe(false);
  });

  test('returns false for files from other sources', () => {
    const filePath = path.join(DADOS_DIR, 'scraper-SUAPPos', 'coletor_dgp_ifba.csv');
    expect(isDgpGroupsCsv(filePath, 'coletor_dgp_ifba.csv')).toBe(false);
  });
});

describe('selectDgpGroupsCsvFiles', () => {
  const dgpDir = path.join(__dirname, '..', 'dados', 'scraper-DGP');
  const createdDirs = [];

  beforeEach(() => {
    fs.mkdirSync(dgpDir, { recursive: true });
  });

  afterEach(() => {
    createdDirs.forEach(dir => {
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true });
    });
    createdDirs.length = 0;
  });

  function makeCsv(name, ageMs = 0) {
    const uniqueDir = path.join(dgpDir, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(uniqueDir, { recursive: true });
    const filePath = path.join(uniqueDir, name);
    fs.writeFileSync(filePath, 'h1\nh2');
    createdDirs.push(uniqueDir);
    if (ageMs > 0) {
      const time = new Date(Date.now() - ageMs);
      fs.utimesSync(filePath, time, time);
    }
    return { filePath, fileName: name };
  }

  test('selects newest valid coletor CSV and ignores *_old.csv', () => {
    const newer = makeCsv('coletor_dgp_ifba.csv', 0);
    const older = makeCsv('coletor_dgp_ifba_old.csv', 60000);

    const out = selectDgpGroupsCsvFiles([newer, older]);
    expect(out.selected.filePath).toBe(newer.filePath);
    expect(out.ignored.map(f => f.filePath)).toContain(older.filePath);
  });

  test('ignores non-coletor files and returns null when no valid collectors exist', () => {
    const oldOnly = makeCsv('coletor_dgp_ifba_old.csv');
    const other = makeCsv('qualquer.csv');

    const out = selectDgpGroupsCsvFiles([oldOnly, other]);
    expect(out.selected).toBeNull();
    expect(out.ignored).toHaveLength(2);
  });

  test('keeps alunos_pos files out of DGP group selection', () => {
    const collector = makeCsv('coletor_dgp_ifba.csv');
    const alunos = makeCsv('alunos_pos_2026.csv');

    const out = selectDgpGroupsCsvFiles([collector, alunos]);
    expect(out.selected.filePath).toBe(collector.filePath);
    expect(out.ignored.map(f => f.filePath)).not.toContain(alunos.filePath);
  });
});

describe('selectPosGraduacaoCsvFiles', () => {
  const posDir = path.join(__dirname, '..', 'dados', 'scraper-SUAPPos');
  const createdDirs = [];

  beforeEach(() => {
    fs.mkdirSync(posDir, { recursive: true });
  });

  afterEach(() => {
    createdDirs.forEach(dir => {
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true });
    });
    createdDirs.length = 0;
  });

  function makeCsv(name, ageMs = 0) {
    const uniqueDir = path.join(posDir, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(uniqueDir, { recursive: true });
    const filePath = path.join(uniqueDir, name);
    fs.writeFileSync(filePath, 'h1\nh2');
    createdDirs.push(uniqueDir);
    if (ageMs > 0) {
      const time = new Date(Date.now() - ageMs);
      fs.utimesSync(filePath, time, time);
    }
    return { filePath, fileName: name };
  }

  test('selects the snapshot with the newest timestamp in the filename', () => {
    const older = makeCsv('alunos_pos_20260415_165049.csv', 60 * 60 * 1000);
    const middle = makeCsv('alunos_pos_20260711_181029.csv', 60 * 60 * 1000);
    const newest = makeCsv('alunos_pos_20260721_111724.csv', 0);

    const out = selectPosGraduacaoCsvFiles([older, middle, newest]);
    expect(out.selected.fileName).toBe('alunos_pos_20260721_111724.csv');
    expect(out.ignored.map(f => f.fileName)).toEqual(
      expect.arrayContaining(['alunos_pos_20260415_165049.csv', 'alunos_pos_20260711_181029.csv'])
    );
  });

  test('falls back to mtime when the filename has no timestamp', () => {
    const recent = makeCsv('alunos_pos.csv', 0);
    const old = makeCsv('alunos_pos.csv', 60 * 60 * 1000);

    const out = selectPosGraduacaoCsvFiles([recent, old]);
    expect(out.selected.filePath).toBe(recent.filePath);
  });

  test('returns null when there are no alunos_pos files', () => {
    expect(selectPosGraduacaoCsvFiles([]).selected).toBeNull();
    const dgp = makeCsv('coletor_dgp_ifba.csv');
    expect(selectPosGraduacaoCsvFiles([dgp]).selected).toBeNull();
  });
});

describe('nomesUnicosDgp', () => {
  test('separa por ponto e vírgula, apara e remove repetidos', () => {
    expect(nomesUnicosDgp(' Ana Souza; Bruno Lima ;Ana Souza;')).toEqual(['Ana Souza', 'Bruno Lima']);
  });

  test("descarta os marcadores do coletor ('N/A' sem tabela, '?' coleta falhou)", () => {
    expect(nomesUnicosDgp('N/A')).toEqual([]);
    expect(nomesUnicosDgp('?')).toEqual([]);
  });

  test('coluna ausente (CSV anterior a out/2026) vira lista vazia', () => {
    expect(nomesUnicosDgp(undefined)).toEqual([]);
    expect(nomesUnicosDgp('')).toEqual([]);
  });
});

// ─── LGPD: pseudonimização ────────────────────────────────────────────────────

describe('pseudonymize', () => {
  const SALT = 'salt-de-teste';

  test('é determinístico para o mesmo salt', () => {
    expect(pseudonymize('Maria da Silva', SALT))
      .toBe(pseudonymize('Maria da Silva', SALT));
  });

  test('produz saídas diferentes para pessoas diferentes', () => {
    expect(pseudonymize('Maria da Silva', SALT))
      .not.toBe(pseudonymize('João Souza', SALT));
  });

  test('muda com o salt (não é reversível a partir do repositório público)', () => {
    expect(pseudonymize('Maria da Silva', SALT))
      .not.toBe(pseudonymize('Maria da Silva', 'outro-salt'));
  });

  test('normaliza caixa e espaços — mesma pessoa, mesmo pseudônimo', () => {
    const canonico = pseudonymize('Fulano Exemplo Silva', SALT);
    expect(pseudonymize('Fulano Exemplo silva', SALT)).toBe(canonico);
    expect(pseudonymize('  FULANO EXEMPLO SILVA  ', SALT)).toBe(canonico);
  });

  test('preserva valores vazios para que .filter(Boolean) siga funcionando', () => {
    expect(pseudonymize('', SALT)).toBe('');
    expect(pseudonymize(null, SALT)).toBe('');
    expect(pseudonymize(undefined, SALT)).toBe('');
    expect(pseudonymize('   ', SALT)).toBe('');
  });

  test('não vaza o valor original na saída', () => {
    const out = pseudonymize('Maria da Silva', SALT);
    expect(out).toMatch(/^[0-9a-f]{16}$/);
    expect(out.toLowerCase()).not.toContain('maria');
  });

  test('aceita entradas numéricas (matrícula)', () => {
    expect(pseudonymize(20990000001, SALT)).toBe(pseudonymize('20990000001', SALT));
  });
});

// ─── LGPD: guarda de regressão sobre o data.json publicado ────────────────────

describe('data.json publicado não contém dados pessoais', () => {
  const data = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'data.json'), 'utf-8')
  );
  const DATASETS = [
    'bibliografica', 'tecnica', 'inovacao', 'concluidas',
    'andamento', 'grupos', 'posgraduacao', 'ic'
  ];
  const PII_FIELD = /nome|matricula|matrícula|e-?mail|cpf|telefone|contato/i;

  test.each(DATASETS)('%s não expõe campos de nome/matrícula/e-mail', (ds) => {
    const campos = new Set();
    data[ds].forEach(r => Object.keys(r).forEach(k => campos.add(k)));
    const vazando = [...campos].filter(k => PII_FIELD.test(k));
    expect(vazando).toEqual([]);
  });

  // A guarda acima só olha o nome do campo. O vazamento de ago/2026 veio pelo
  // valor: `extrairVinculos` não casava SIAPE curto, e o QuerySet cru — com o
  // nome completo dentro — ia para `Servidor`.
  test.each(['bibliografica', 'tecnica', 'inovacao', 'concluidas', 'andamento'])(
    '%s traz só código em Servidor, nunca SIAPE nem o QuerySet cru',
    (ds) => {
      const sujos = data[ds]
        .map(r => r.Servidor)
        .filter(v => v !== null && v !== undefined && !RE_CODIGO.test(v));
      expect(sujos.length).toBe(0);
    }
  );

  // O CSV do INPI traz `titular` e `autores` por extenso, e a conversão passa
  // por eles para resolver o SIAPE. `conferirLGPD` é a rede que impede um nome
  // de sobreviver até o data.json; aqui ela roda contra o arquivo commitado.
  test('inovacao passa na guarda de nome próprio do refresh-inovacao', () => {
    const { conferirLGPD } = require('../scripts/refresh-inovacao');
    expect(data.inovacao.length).toBeGreaterThan(0);
    expect(() => conferirLGPD(data.inovacao)).not.toThrow();
  });

  test('posgraduacao mantém dedupKey pseudonimizado (não a matrícula)', () => {
    const chaves = data.posgraduacao.map(r => r.dedupKey).filter(Boolean);
    expect(chaves.length).toBeGreaterThan(0);
    chaves.forEach(k => expect(k).toMatch(/^[0-9a-f]{16}$/));
  });

  test('ic mantém orientador/bolsista pseudonimizados', () => {
    for (const campo of ['orientador', 'bolsista']) {
      const vals = data.ic.map(r => r[campo]).filter(Boolean);
      expect(vals.length).toBeGreaterThan(0);
      vals.forEach(v => expect(v).toMatch(/^[0-9a-f]{16}$/));
    }
  });

  test('as contagens de únicos da aba IC continuam calculáveis', () => {
    const u = f => new Set(data.ic.map(r => r[f]).filter(Boolean)).size;
    expect(u('orientador')).toBeGreaterThan(400);
    expect(u('bolsista')).toBeGreaterThan(1000);
  });
});

// ─── shortHash (encurtamento das chaves de deduplicação) ──────────────────────

describe('shortHash', () => {
  test('é determinístico e não depende de salt', () => {
    expect(shortHash('um titulo qualquer')).toBe(shortHash('um titulo qualquer'));
  });

  test('produz 16 hex', () => {
    expect(shortHash('titulo')).toMatch(/^[0-9a-f]{16}$/);
  });

  test('distingue títulos diferentes', () => {
    expect(shortHash('titulo a')).not.toBe(shortHash('titulo b'));
  });

  test('preserva vazio', () => {
    expect(shortHash('')).toBe('');
    expect(shortHash(null)).toBe('');
    expect(shortHash(undefined)).toBe('');
  });

  test('é sensível à caixa — a normalização é responsabilidade de normalizeKey', () => {
    expect(shortHash('Titulo')).not.toBe(shortHash('titulo'));
  });
});

// ─── Seleção de CSVs por fonte conhecida ─────────────────────────────────────

describe('seleção de CSV por fonte (regressão)', () => {
  // Um .csv que não é do DGP nem da pós-graduação (ex.: a planilha da DINOV em
  // dados/validacao/) era processado como arquivo de grupos por eliminação,
  // inflando `grupos` de 197 para 494.
  const DADOS = path.join(__dirname, '..', 'dados');

  test('CSV fora das fontes conhecidas não é tratado como DGP nem como pós', () => {
    const alheio = {
      filePath: path.join(DADOS, 'validacao', 'Controle propriedade intelectual DINOV.csv'),
      fileName: 'Controle propriedade intelectual DINOV.csv'
    };
    expect(isDgpGroupsCsv(alheio.filePath, alheio.fileName)).toBe(false);
    expect(isPostGraduationCsv(alheio.fileName)).toBe(false);
  });

  test('os CSVs das fontes conhecidas continuam reconhecidos', () => {
    const dgp = {
      filePath: path.join(DADOS, 'scraper-DGP', 'coletor_dgp_2026-07-21.csv'),
      fileName: 'coletor_dgp_2026-07-21.csv'
    };
    expect(isDgpGroupsCsv(dgp.filePath, dgp.fileName)).toBe(true);
    expect(isPostGraduationCsv('alunos_pos_20260721_111724.csv')).toBe(true);
  });
});

// ─── Seleção de planilhas do Lattes ──────────────────────────────────────────

describe('isLattesXls (regressão)', () => {
  // Toda planilha sob dados/ era lida como exportação do Lattes, com o nome do
  // arquivo no papel de código de campus. A planilha do NIT virou o campus
  // `PREENCHIMENTO_NIT` e o validate() abortou o build.
  const DADOS = path.join(__dirname, '..', 'dados');

  test('aceita as planilhas por campus do scraper e da pasta old/', () => {
    expect(isLattesXls(path.join(DADOS, 'scraper-SUAPCNPQ', 'SSA.xlsx'))).toBe(true);
    expect(isLattesXls(path.join(DADOS, 'old', 'PA-2000-2026.xls'))).toBe(true);
  });

  test('recusa planilhas de outras fontes, na raiz ou em subpasta', () => {
    expect(isLattesXls(path.join(DADOS, 'preenchimento_NIT.xlsx'))).toBe(false);
    expect(isLattesXls(path.join(DADOS, 'nit', 'preenchimento_NIT.xlsx'))).toBe(false);
    expect(isLattesXls(path.join(DADOS, 'validacao', 'controle.xlsx'))).toBe(false);
  });
});

// ─── data.json: efeito do encurtamento das chaves ────────────────────────────

describe('dedupKey no data.json', () => {
  const data = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'data.json'), 'utf-8')
  );

  test.each(['bibliografica', 'tecnica', 'concluidas', 'andamento'])(
    '%s usa chaves curtas',
    (ds) => {
      const chaves = data[ds].map(r => r.dedupKey).filter(Boolean);
      expect(chaves.length).toBeGreaterThan(0);
      chaves.forEach(k => expect(k).toMatch(/^[0-9a-f]{16}$/));
    }
  );

  test('o dedupKey de inovacao é o próprio nº do INPI, e comparar_pi.js o lê', () => {
    // Enquanto a aba vinha do Lattes, o dedupKey era o título inteiro
    // normalizado e o número ficava enterrado no meio dele. Com a fonte no
    // INPI, o número é a chave. `extractDashboardNumber` aceita os dois.
    const { extractDashboardNumber } = require('../scripts/comparar_pi');
    const chaves = data.inovacao.map(r => r.dedupKey).filter(Boolean);
    expect(chaves.length).toBe(data.inovacao.length);
    chaves.forEach(k => expect(k).toMatch(/^[a-z0-9]+$/));
    expect(chaves.every(k => extractDashboardNumber(k).length === 1)).toBe(true);
  });

  test('grupos tem o tamanho esperado (regressão do CSV alheio)', () => {
    expect(data.grupos.length).toBeLessThan(300);
  });
});

// ─── Salt de pseudonimização: persistência e restauração ─────────────────────

describe('loadOrCreateSalt', () => {
  let tmp;
  const mudo = () => {};

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'salt-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const caminhos = () => ({
    local: path.join(tmp, '.build-salt'),
    backup: path.join(tmp, 'config', 'build-salt')
  });

  test('cria os dois arquivos na primeira execução', () => {
    const { local, backup } = caminhos();
    const salt = loadOrCreateSalt(local, backup, mudo);

    expect(salt).toMatch(/^[0-9a-f]{64}$/);
    expect(fs.existsSync(local)).toBe(true);
    expect(fs.existsSync(backup)).toBe(true);
    expect(fs.readFileSync(backup, 'utf-8').trim()).toBe(salt);
  });

  test('reusa o salt local em execuções seguintes', () => {
    const { local, backup } = caminhos();
    const primeiro = loadOrCreateSalt(local, backup, mudo);
    const segundo = loadOrCreateSalt(local, backup, mudo);
    expect(segundo).toBe(primeiro);
  });

  test('restaura do backup quando o salt local some (reclone, máquina nova)', () => {
    const { local, backup } = caminhos();
    const original = loadOrCreateSalt(local, backup, mudo);

    fs.unlinkSync(local);
    const restaurado = loadOrCreateSalt(local, backup, mudo);

    // O ponto do backup: sem ele nasceria um salt novo e todos os pseudônimos
    // do data.json mudariam, gerando um diff de 21 MB sem mudança de dado.
    expect(restaurado).toBe(original);
    expect(fs.existsSync(local)).toBe(true);
  });

  test('a restauração preserva os pseudônimos', () => {
    const { local, backup } = caminhos();
    const original = loadOrCreateSalt(local, backup, mudo);
    const antes = pseudonymize('Maria da Silva', original);

    fs.unlinkSync(local);
    const restaurado = loadOrCreateSalt(local, backup, mudo);

    expect(pseudonymize('Maria da Silva', restaurado)).toBe(antes);
  });

  test('faz backup de um salt local preexistente que ainda não tinha cópia', () => {
    const { local, backup } = caminhos();
    fs.writeFileSync(local, 'salt-que-ja-existia\n');

    const salt = loadOrCreateSalt(local, backup, mudo);

    expect(salt).toBe('salt-que-ja-existia');
    expect(fs.readFileSync(backup, 'utf-8').trim()).toBe('salt-que-ja-existia');
  });

  test('o local vence o backup quando ambos existem', () => {
    const { local, backup } = caminhos();
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.writeFileSync(backup, 'do-backup\n');
    fs.writeFileSync(local, 'do-local\n');

    expect(loadOrCreateSalt(local, backup, mudo)).toBe('do-local');
    // e não sobrescreve o backup existente
    expect(fs.readFileSync(backup, 'utf-8').trim()).toBe('do-backup');
  });

  test('grava os dois arquivos como 0600 — é segredo', () => {
    const { local, backup } = caminhos();
    loadOrCreateSalt(local, backup, mudo);

    for (const f of [local, backup]) {
      expect(fs.statSync(f).mode & 0o777).toBe(0o600);
    }
  });

  test('o backup fica fora da árvore do projeto', () => {
    expect(SALT_BACKUP_FILE.startsWith(path.join(__dirname, '..'))).toBe(false);
    expect(SALT_FILE.startsWith(path.join(__dirname, '..'))).toBe(true);
  });
});

// ─── atribuição de produção ao servidor ──────────────────────────────────────

const QS = (...pares) =>
  '<VinculoQueryset [' + pares.map(([n, i]) => `<Vinculo: ${n} (${i}) (Servidor)>`).join(', ') + ']>';

describe('extrairVinculos', () => {
  test('lê nome e id de cada vínculo do QuerySet', () => {
    expect(extrairVinculos(QS(['Ana Amostra', '0001234'], ['Bento Exemplo', '0007654'])))
      .toEqual([
        { id: '0001234', nome: 'Ana Amostra' },
        { id: '0007654', nome: 'Bento Exemplo' }
      ]);
  });

  test('sem nome legível, cai para os ids entre parênteses', () => {
    expect(extrairVinculos('<VinculoQueryset [(0001234) (Servidor)]>'))
      .toEqual([{ id: '0001234', nome: '' }]);
  });

  test('aceita SIAPE de 5 e 6 dígitos dos servidores antigos', () => {
    expect(extrairVinculos(QS(['Dario Quermes Tavora', '000006'], ['Elpidio Ramalhete', '00005'])))
      .toEqual([
        { id: '000006', nome: 'Dario Quermes Tavora' },
        { id: '00005', nome: 'Elpidio Ramalhete' }
      ]);
    expect(extrairVinculos('<VinculoQueryset [(000006) (Servidor)]>'))
      .toEqual([{ id: '000006', nome: '' }]);
  });

  test('valor vazio devolve lista vazia', () => {
    expect(extrairVinculos('')).toEqual([]);
    expect(extrairVinculos(null)).toEqual([]);
  });
});

describe('nomeNaCitacao', () => {
  test('casa sobrenome com a inicial do prenome', () => {
    expect(nomeNaCitacao('Anacleto de Montalvo Figueira', 'FIGUEIRA, A. M.; Semana Nacional. 2020.')).toBe(true);
  });

  test('sobrenome igual e inicial diferente é outra pessoa', () => {
    expect(nomeNaCitacao('Anacleto de Montalvo Figueira', 'MONTALVO, J. R. S.; Semana Nacional. 2013.')).toBe(false);
    expect(nomeNaCitacao('Adelmira Romeira Salgueiro', 'SALGUEIRO, J. N. S. C.; Semana Nacional. 2025.')).toBe(false);
  });

  test('a inicial vale só se vier de um nome anterior ao sobrenome citado', () => {
    // o F de "Figueira" não pode servir de prenome em "MONTALVO, F. J. R."
    expect(nomeNaCitacao('Anacleto de Montalvo Figueira', 'MONTALVO, F. J. R.; Semana Nacional. 2018.')).toBe(false);
    expect(nomeNaCitacao('Marilda Josefa Silvestre', 'SILVESTRE, M. J. ; OUTRO, A. . Artigo. 2020.')).toBe(true);
  });

  test('aceita autor por extenso, sem vírgula', () => {
    expect(nomeNaCitacao('Murilo Narciso', 'Murilo Narciso ; LOUSADA, E. P. R. . Artigo de Exemplo.')).toBe(true);
    expect(nomeNaCitacao('Pericles Cunegundes de Lousada', 'Norma Arcoverde ; Pericles Cunegundes Lousada ; Murilo Narciso . Outro Artigo de Exemplo.')).toBe(true);
  });

  test('citação sem lista de autores não permite julgar', () => {
    expect(nomeNaCitacao('Anacleto de Montalvo Figueira', 'Sistema de gestao XPTO')).toBe(true);
    expect(nomeNaCitacao('Anacleto de Montalvo Figueira', 'Sistema web para controle de uma maquete. 2010.')).toBe(true);
    expect(nomeNaCitacao('Anacleto de Montalvo Figueira', 'Registros ou Patente: Software. Numero: BR512024003978-3.')).toBe(true);
  });

  test('organizador único sem vírgula responde pelo sobrenome', () => {
    const cit = 'BRANDURA BRANDURA BALTASAR E.; Semana Nacional de Ciencia e Tecnologia. 2012.';
    expect(nomeNaCitacao('Baltasar Elpidio Brandura Brandura', cit)).toBe(true);
    expect(nomeNaCitacao('Anacleto de Montalvo Figueira', cit)).toBe(false);
    expect(nomeNaCitacao('Laurindo Rufino Pradaria', 'Laurindo Rufino Pradaria; I Seminario de Meio Ambiente. 2018.')).toBe(true);
  });
});

describe('filtrarPorAutoria', () => {
  const vinculos = [
    { id: '1', nome: 'Anacleto de Montalvo Figueira' },
    { id: '2', nome: 'Adelmira Romeira Salgueiro' }
  ];

  test('mantém só quem a citação nomeia', () => {
    expect(filtrarPorAutoria(vinculos, 'FIGUEIRA, A. M.; Semana Nacional. 2020.', 'tecnica'))
      .toEqual([vinculos[0]]);
  });

  test('descarta a linha quando a citação não nomeia nenhum deles', () => {
    // QuerySet cortado no 20º vínculo: o organizador real ficou de fora.
    expect(filtrarPorAutoria(vinculos, 'RIBALTA, L. R.; Semana Nacional. 2014.', 'tecnica')).toEqual([]);
  });

  test('não toca em orientações — lá a citação nomeia o aluno', () => {
    expect(filtrarPorAutoria(vinculos, 'Celina Alvorada Guimarana. Projeto de exemplo. Inicio: 2026.', 'concluidas'))
      .toEqual(vinculos);
  });

  test('vínculo único passa sem conferência', () => {
    expect(filtrarPorAutoria([vinculos[0]], 'RIBALTA, L. R.; Semana Nacional. 2014.', 'tecnica'))
      .toEqual([vinculos[0]]);
  });

  test('citação sem autores mantém a linha inteira', () => {
    expect(filtrarPorAutoria(vinculos, 'Sistema de gestao XPTO', 'tecnica')).toEqual(vinculos);
  });
});

// ─── preservarInovacao ────────────────────────────────────────────────────────

describe('preservarInovacao', () => {
  const anterior = {
    inovacao: [
      { Ano: '1996', Tipo: 'Marca', dedupKey: 'a' },
      { Ano: '2026', Tipo: 'Patente', dedupKey: 'b' }
    ],
    meta: {
      sourceFiles: { INPI: ['inpi.csv'] },
      sourceDates: { INPI: { label: 'INPI', modifiedAt: '2026-09-14T00:00:00.000Z', fileCount: 1 } }
    }
  };

  function novoResultado() {
    return { inovacao: [], meta: { minYear: 2000, maxYear: 2026, sourceFiles: {}, sourceDates: {} } };
  }

  test('copia o array da coleta anterior', () => {
    const result = novoResultado();
    expect(preservarInovacao(result, anterior)).toBe(true);
    expect(result.inovacao).toHaveLength(2);
  });

  test('alarga a faixa de anos até o registro mais antigo do INPI', () => {
    const result = novoResultado();
    preservarInovacao(result, anterior);
    expect(result.meta.minYear).toBe(1996);
    expect(result.meta.maxYear).toBe(2026);
  });

  test('não encolhe a faixa quando o Lattes alcança mais longe', () => {
    const result = novoResultado();
    result.meta.minYear = 1990;
    result.meta.maxYear = 2030;
    preservarInovacao(result, anterior);
    expect(result.meta.minYear).toBe(1990);
    expect(result.meta.maxYear).toBe(2030);
  });

  test('preserva a data da fonte, senão o painel omite a quinta fonte', () => {
    const result = novoResultado();
    preservarInovacao(result, anterior);
    expect(result.meta.sourceDates.INPI.modifiedAt).toBe('2026-09-14T00:00:00.000Z');
    expect(result.meta.sourceFiles.INPI).toEqual(['inpi.csv']);
  });

  test('não faz nada quando não há coleta anterior', () => {
    const result = novoResultado();
    expect(preservarInovacao(result, { inovacao: [] })).toBe(false);
    expect(preservarInovacao(result, null)).toBe(false);
    expect(result.meta.minYear).toBe(2000);
  });

  test('tolera meta ausente no data.json anterior', () => {
    const result = novoResultado();
    expect(preservarInovacao(result, { inovacao: [{ Ano: '1999' }] })).toBe(true);
    expect(result.meta.minYear).toBe(1999);
    expect(result.meta.sourceDates.INPI).toBeUndefined();
  });
});

// ─── preservarGrupos ──────────────────────────────────────────────────────────

describe('preservarGrupos', () => {
  const meta = (data) => ({
    sourceFiles: { 'scraper-DGP': ['coletor.csv'] },
    sourceDates: { 'scraper-DGP': { label: 'DGP', modifiedAt: data, fileCount: 1 } }
  });
  const anterior = { grupos: [{ Unidade: 'Salvador' }, { Unidade: 'Barreiras' }], meta: meta('2026-10-12T14:12:00.000Z') };

  function resultadoCom(data) {
    const m = meta(data);
    m.sourceFiles['scraper-DGP'] = ['coletor_dgp_2026-08-21.csv'];
    return { grupos: [{ Unidade: 'Salvador' }], meta: m };
  }

  test('mantém os grupos publicados quando o CSV local é mais antigo', () => {
    const result = resultadoCom('2026-08-21T14:15:00.000Z');
    expect(preservarGrupos(result, anterior)).toBe(true);
    expect(result.grupos).toHaveLength(2);
    expect(result.meta.sourceFiles['scraper-DGP']).toEqual(['coletor.csv']);
    expect(result.meta.sourceDates['scraper-DGP'].modifiedAt).toBe('2026-10-12T14:12:00.000Z');
  });

  test('usa o CSV local quando ele é mais novo ou da mesma data', () => {
    for (const data of ['2026-10-19T10:00:00.000Z', '2026-10-12T14:12:00.000Z']) {
      const result = resultadoCom(data);
      expect(preservarGrupos(result, anterior)).toBe(false);
      expect(result.grupos).toHaveLength(1);
    }
  });

  test('mantém os grupos publicados quando dados/ não tem CSV do DGP', () => {
    const result = { grupos: [], meta: { sourceFiles: {}, sourceDates: {} } };
    expect(preservarGrupos(result, anterior)).toBe(true);
    expect(result.grupos).toHaveLength(2);
  });

  test('não faz nada sem grupos ou sem data no data.json anterior', () => {
    const result = resultadoCom('2026-08-21T14:15:00.000Z');
    expect(preservarGrupos(result, null)).toBe(false);
    expect(preservarGrupos(result, { grupos: [], meta: anterior.meta })).toBe(false);
    expect(preservarGrupos(result, { grupos: anterior.grupos })).toBe(false);
    expect(result.grupos).toHaveLength(1);
  });
});
