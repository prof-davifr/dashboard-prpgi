#!/usr/bin/env node
// validate-data.js — Verifica a integridade do data.json versionado.
// Roda no CI (.github/workflows/ci.yml) e localmente: `npm run validate`.
// Sai com código 1 e um relatório legível se algo estiver errado.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { CAMPUS_TO_CITY } = require('../src/shared');

const RAIZ = path.join(__dirname, '..');
const DATA_PATH = path.join(RAIZ, 'data.json');
const GRUPOS_PATH = path.join(RAIZ, 'data-groups.json');

const ARRAYS = [
  'bibliografica', 'tecnica', 'inovacao', 'concluidas',
  'andamento', 'grupos', 'posgraduacao', 'ic', 'titulacao'
];

// IFBA (sede), REI (Reitoria) e PO são códigos legados vindos de XLSX vazios.
const CODIGOS_VALIDOS = new Set([...Object.keys(CAMPUS_TO_CITY), 'IFBA', 'REI', 'PO']);

// Campos que nunca podem voltar ao data.json público (ver scripts/build.js).
const CAMPO_PII = /nome|matricula|matrícula|e-?mail|cpf|telefone|contato/i;

// ─── LGPD: o que cada dataset pode publicar ──────────────────────────────────
// Lista fechada: campo novo reprova até entrar aqui, e quem o acrescenta decide
// se ele é dado pessoal. Uma lista do que é proibido deixaria passar o que
// ninguém previu.
const PRODUCAO = ['Ano', 'Tipo', 'campus', 'dedupKey', 'Estrato', 'Servidor'];
const CAMPOS = {
  bibliografica: PRODUCAO,
  tecnica: PRODUCAO,
  concluidas: PRODUCAO,
  andamento: PRODUCAO,
  inovacao: ['Ano', 'Tipo', 'campus', 'dedupKey', 'Servidor', 'Alunos', 'Inativo', 'Situacao'],
  grupos: ['Situacao', 'AnoFormacao', 'Pesquisadores', 'Estudantes', 'Tecnicos', 'Area', 'UltimoEnvio', 'Unidade'],
  posgraduacao: ['curso', 'curso_original', 'campus', 'polo', 'situacao', 'ano', 'semestre', 'ano_periodo',
    'modalidade', 'categoria', 'dedupKey'],
  ic: ['ano', 'campus', 'orientador', 'bolsista', 'curso_bolsista', 'titulo', 'area_conhecimento', 'modalidade',
    'titulacao_orientador', 'progresso', 'fomento'],
  titulacao: ['categoria', 'vinculo', 'titulacao', 'servidores', 'comLattes', 'campus'],
};

// Campos que identificam alguém: só o código de `pseudonymize()`.
const CAMPOS_PESSOA = {
  bibliografica: ['Servidor'], tecnica: ['Servidor'], concluidas: ['Servidor'], andamento: ['Servidor'],
  inovacao: ['Servidor', 'Alunos'],
  posgraduacao: ['dedupKey'],
  ic: ['orientador', 'bolsista'],
};
const CODIGO = /^[0-9a-f]{16}$/;

// Título de projeto é o único texto livre. Os demais campos são rótulos, com
// poucas dezenas de valores: uma coluna de nomes passaria desse teto.
const TEXTO_LIVRE = new Set(['ic.titulo']);
const MAX_ROTULOS = 200;

// Números que não são de pessoa: contagens e chaves de produção.
const CAMPOS_NUMERICOS = new Set(['dedupKey', 'servidores', 'comLattes']);

const VINCULO = /Vinculo(Queryset)?\s*[:[]/i;
const CPF = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;

const LIMITE_MB = 50;

function validate(data) {
  const erros = [];

  for (const k of ARRAYS) {
    if (!Array.isArray(data[k])) {
      erros.push(`dataset ausente ou não é array: ${k}`);
    } else if (data[k].length === 0) {
      erros.push(`dataset vazio: ${k}`);
    }
  }

  if (!data.meta) {
    erros.push('meta ausente');
  } else {
    const campi = data.meta.campuses;
    if (!Array.isArray(campi) || campi.length < 25) {
      erros.push(`meta.campuses deveria listar ao menos 25 campi, tem ${(campi || []).length}`);
    } else {
      const invalidos = campi.filter(c => !CODIGOS_VALIDOS.has(c));
      if (invalidos.length) erros.push(`meta.campuses com códigos desconhecidos: ${invalidos.join(', ')}`);
    }
    if (!(data.meta.minYear >= 1900 && data.meta.maxYear >= data.meta.minYear)) {
      erros.push(`faixa de anos inválida: ${data.meta.minYear}-${data.meta.maxYear}`);
    }
  }

  for (const k of ARRAYS) {
    if (!Array.isArray(data[k])) continue;

    const invalidos = [...new Set(data[k].map(r => r.campus).filter(Boolean))]
      .filter(c => !CODIGOS_VALIDOS.has(c));
    if (invalidos.length) erros.push(`${k}: códigos de campus inválidos -> ${invalidos.join(', ')}`);

    const campos = new Set();
    data[k].forEach(r => Object.keys(r).forEach(c => campos.add(c)));
    const vazando = [...campos].filter(c => CAMPO_PII.test(c));
    if (vazando.length) {
      erros.push(`${k}: campo de dado pessoal no arquivo público -> ${vazando.join(', ')} (LGPD)`);
    }
    const semRegra = [...campos].filter(c => !CAMPOS[k].includes(c) && !CAMPO_PII.test(c));
    if (semRegra.length) {
      erros.push(`${k}: campo fora da lista de publicáveis -> ${semRegra.join(', ')} (ver CAMPOS em validate-data.js)`);
    }
    erros.push(...conferirValores(k, data[k]));
  }

  return erros;
}

/**
 * Confere os valores de um dataset. As mensagens trazem campo e contagem, nunca
 * o valor: o log do GitHub Actions também é público.
 */
function conferirValores(k, registros) {
  const ruins = new Map();
  const anotar = (campo, motivo) => {
    const chave = `${campo}: ${motivo}`;
    ruins.set(chave, (ruins.get(chave) || 0) + 1);
  };
  const pessoa = new Set(CAMPOS_PESSOA[k] || []);
  const rotulos = new Map();

  for (const r of registros) {
    for (const [campo, bruto] of Object.entries(r)) {
      if (bruto === null || bruto === undefined || bruto === '') continue;
      if (pessoa.has(campo)) {
        const valores = Array.isArray(bruto) ? bruto : [bruto];
        if (!valores.every(v => typeof v === 'string' && CODIGO.test(v))) anotar(campo, 'pessoa sem código');
        continue;
      }
      if (typeof bruto === 'object') { anotar(campo, 'valor composto'); continue; }
      const v = String(bruto);
      if (VINCULO.test(v)) anotar(campo, 'vínculo do SUAP');
      if (v.search(EMAIL) >= 0) anotar(campo, 'e-mail');
      if (CPF.test(v)) anotar(campo, 'CPF');
      if (CAMPOS_NUMERICOS.has(campo)) continue;
      if (/^\d{5,}$/.test(v.trim())) anotar(campo, 'número com cara de matrícula');
      if (TEXTO_LIVRE.has(`${k}.${campo}`)) continue;
      if (!rotulos.has(campo)) rotulos.set(campo, new Set());
      if (campo !== 'UltimoEnvio') rotulos.get(campo).add(v);
    }
  }
  for (const [campo, valores] of rotulos) {
    if (valores.size > MAX_ROTULOS) anotar(campo, `${valores.size} valores distintos num campo de rótulo`);
  }
  return [...ruins].map(([chave, n]) => `${k}.${chave} (${n}x) (LGPD)`);
}

/** Confere o inpi-campus.json, que também é público. */
function conferirMapaInpi(mapa) {
  const vinculos = Object.values((mapa && mapa.vinculos) || {}).flat();
  const erros = [];
  // Registro que só tem campus, sem servidor resolvido, é legítimo.
  const semCodigo = vinculos.filter(v => v.Servidor !== undefined && !CODIGO.test(v.Servidor)).length;
  if (semCodigo) erros.push(`inpi-campus.json: ${semCodigo} servidor(es) sem código (LGPD)`);
  const extras = [...new Set(vinculos.flatMap(v => Object.keys(v)))].filter(c => c !== 'Servidor' && c !== 'campus');
  if (extras.length) erros.push(`inpi-campus.json: campo fora da lista -> ${extras.join(', ')} (LGPD)`);
  return erros;
}

/** Confere o inpi-alunos.json: só listas de códigos. */
function conferirAlunosInpi(arquivo) {
  const ruins = Object.values((arquivo && arquivo.alunos) || {}).flat().filter(v => !CODIGO.test(v)).length;
  return ruins ? [`inpi-alunos.json: ${ruins} valor(es) sem código (LGPD)`] : [];
}

// ─── Guarda de PII nos arquivos versionados ──────────────────────────────────
// O data.json não é o único caminho para o GitHub Pages: a planilha da DINOV
// chegou a ser versionada em docs/validacao/ com inventores, e-mails e
// telefones. Esta varredura cobre qualquer texto versionado.

const EXT_TEXTO = /\.(md|csv|json|html|txt|js|yml|yaml)$/i;

// TLD alfabético: evita casar especificadores de CDN como `xlsx@0.18.5`.
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-zA-Z]{2,}/g;

// Exige DDD entre parênteses ou celular com o 9 inicial. O caso solto
// NNNN-NNNN é ambíguo demais: colide com números de registro do INPI
// (`BR 102015033175-4`) e com intervalos de ano (`2000-2026`), que aparecem
// legitimamente na documentação. A guarda de e-mail é a rede principal.
const TELEFONE = /\(\d{2}\)\s?9?\d{4}-?\d{4}\b|\b9\d{4}-\d{4}\b/g;

// Vínculo do SUAP com nome e número, como ele vem na planilha.
const VINCULO_COM_NUMERO = /Vinculo:[^()\n]*\((\d{5,})\)/gi;

// Número com rótulo de matrícula. Exemplo inventado começa com "000".
// Até 15 dígitos: um código de 16 pode sair só com algarismos.
const NUMERO_ROTULADO = /(?:siape|matr[ií]cula|servidor(?:\s+id)?|\bID)["'`]?\s*(?:[:=(]|ex:|,)\s*(?:ex:\s*)?["'`(]*(\d{5,15})\b/gi;
const INVENTADO = /^000|^20491290001$/;

// data.json é validado campo a campo acima; package-lock e afins têm "e-mails"
// de mantenedores de pacote, que não são dados pessoais sob nossa guarda.
const ISENTOS = new Set(['data.json', 'package-lock.json', 'package.json']);

function arquivosVersionados() {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: RAIZ, maxBuffer: 1e8 })
      .toString().split('\0').filter(Boolean);
  } catch {
    return null; // fora de um repositório git: guarda não se aplica
  }
}

function verificarPiiVersionada() {
  const erros = [];
  const arquivos = arquivosVersionados();
  if (!arquivos) return erros;

  for (const rel of arquivos) {
    if (ISENTOS.has(rel) || !EXT_TEXTO.test(rel)) continue;

    const abs = path.join(RAIZ, rel);
    if (!fs.existsSync(abs)) continue;

    const texto = fs.readFileSync(abs, 'utf-8');
    const emails = [...new Set(texto.match(EMAIL) || [])]
      // e-mails institucionais genéricos do projeto não são dado pessoal
      .filter(e => !/^(prpgi|dinov|contato|noreply)@/i.test(e))
      // domínio reservado para exemplo não é de ninguém
      .filter(e => !/@exemplo\.br$/i.test(e));
    const telefones = [...new Set(texto.match(TELEFONE) || [])];

    if (emails.length) {
      erros.push(`${rel}: ${emails.length} e-mail(s) em arquivo versionado (LGPD)`);
    }
    if (telefones.length) {
      erros.push(`${rel}: ${telefones.length} telefone(s) em arquivo versionado (LGPD)`);
    }
    const numeros = [VINCULO_COM_NUMERO, NUMERO_ROTULADO].reduce((s, re) =>
      s + [...texto.matchAll(re)].filter(m => !INVENTADO.test(m[1])).length, 0);
    if (numeros) erros.push(`${rel}: ${numeros} matrícula(s) em arquivo versionado (LGPD)`);
  }
  return erros;
}

// ─── Nomes e matrículas conhecidos ───────────────────────────────────────────
// Nome próprio não tem formato que o denuncie. O data-groups.json local, fora
// do git, traz os nomes e as matrículas de verdade, e serve de dicionário. No
// GitHub Actions ele não existe, e só valem as regras de formato acima.

// O responsável pelo projeto assina a documentação.
const ASSINATURA = new Set(['DAVI FRANCO REGO']);

const palavrasDe = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

/** Dicionário de busca a partir de um data-groups.json. */
function indexarPessoas(grupos) {
  const nomes = new Map();
  const matriculas = new Set();
  const addNome = (nome) => {
    const p = palavrasDe(nome);
    // Duas palavras ainda é nome ("Fulana Exemplo"); uma só casaria com tudo.
    if (p.length < 2 || ASSINATURA.has(p.join(' '))) return;
    const chave = p.slice(0, 2).join(' ');
    if (!nomes.has(chave)) nomes.set(chave, new Set());
    nomes.get(chave).add(p.join(' '));
  };
  for (const r of Object.values(grupos.producoes || {}).flat()) {
    if (/^\d{5,}$/.test(r.Servidor || '')) matriculas.add(r.Servidor);
  }
  for (const g of grupos.grupos || []) {
    for (const m of g.membrosMap || []) { addNome(m.nome); if (m.siape) matriculas.add(m.siape); }
    for (const campo of ['Lider', 'ViceLider', 'EstudantesNomes', 'TecnicosNomes']) {
      String(g[campo] || '').split(';').forEach(addNome);
    }
  }
  return { nomes, matriculas };
}

/** Quantos nomes e matrículas conhecidos aparecem no texto. */
function contarPessoas(texto, { nomes, matriculas }) {
  const p = palavrasDe(texto);
  let achados = 0;
  for (let i = 0; i < p.length - 1; i++) {
    for (const nome of nomes.get(`${p[i]} ${p[i + 1]}`) || []) {
      const n = nome.split(' ').length;
      if (p.slice(i, i + n).join(' ') === nome) { achados++; break; }
    }
  }
  // Só as de 7 dígitos: uma contagem de 5 ou 6 pode coincidir com matrícula antiga.
  for (const [numero] of texto.matchAll(/(?<![\w.])\d{7}(?![\w.])/g)) if (matriculas.has(numero)) achados++;
  return achados;
}

function conferirPessoasConhecidas(data, indice, arquivos = arquivosVersionados() || []) {
  const erros = [];
  const textos = new Map(); // campo -> valores distintos
  for (const k of ARRAYS) {
    for (const r of data[k]) {
      for (const [campo, v] of Object.entries(r)) {
        if (typeof v !== 'string' || CODIGO.test(v) || campo === 'dedupKey') continue;
        const chave = `${k}.${campo}`;
        if (!textos.has(chave)) textos.set(chave, new Set());
        textos.get(chave).add(v);
      }
    }
  }
  for (const [chave, valores] of textos) {
    // Título de projeto pode citar o nome de um autor estudado: ali só reprova
    // o valor que é um nome e nada mais.
    const n = [...valores].filter((v) => (TEXTO_LIVRE.has(chave)
      ? (indice.nomes.get(palavrasDe(v).slice(0, 2).join(' ')) || new Set()).has(palavrasDe(v).join(' '))
      : contarPessoas(v, indice) > 0)).length;
    if (n) erros.push(`${chave}: ${n} valor(es) com nome ou matrícula conhecidos (LGPD)`);
  }
  for (const rel of arquivos) {
    if (ISENTOS.has(rel) || !EXT_TEXTO.test(rel)) continue;
    const abs = path.join(RAIZ, rel);
    if (!fs.existsSync(abs)) continue;
    const n = contarPessoas(fs.readFileSync(abs, 'utf-8'), indice);
    if (n) erros.push(`${rel}: ${n} nome(s) ou matrícula(s) conhecidos (LGPD)`);
  }
  return erros;
}

const lerJson = (nome) => JSON.parse(fs.readFileSync(path.join(RAIZ, nome), 'utf-8'));

function main() {
  const erros = [];

  const tamanhoMB = fs.statSync(DATA_PATH).size / 1024 / 1024;
  if (tamanhoMB > LIMITE_MB) {
    erros.push(`data.json tem ${tamanhoMB.toFixed(1)} MB, acima do limite de ${LIMITE_MB} MB`);
  }

  const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8'));
  erros.push(...validate(data));
  erros.push(...conferirMapaInpi(lerJson('inpi-campus.json')));
  erros.push(...conferirAlunosInpi(lerJson('inpi-alunos.json')));
  erros.push(...verificarPiiVersionada());

  const comDicionario = fs.existsSync(GRUPOS_PATH);
  if (comDicionario) {
    erros.push(...conferirPessoasConhecidas(data, indexarPessoas(JSON.parse(fs.readFileSync(GRUPOS_PATH, 'utf-8')))));
  }

  if (erros.length) {
    console.error('data.json inválido:');
    erros.forEach(e => console.error('  - ' + e));
    process.exit(1);
  }

  console.log(`data.json OK (${tamanhoMB.toFixed(1)} MB)`);
  console.log('  ' + ARRAYS.map(k => `${k}=${data[k].length}`).join('  '));
  console.log(`  ${data.meta.campuses.length} campi, ${data.meta.minYear}-${data.meta.maxYear}`);
  console.log(comDicionario
    ? '  nomes e matrículas conferidos com o data-groups.json local'
    : '  sem data-groups.json: nomes conferidos só pelo formato');
}

if (require.main === module) {
  main();
}

module.exports = {
  validate, verificarPiiVersionada, conferirMapaInpi, conferirAlunosInpi,
  indexarPessoas, contarPessoas, conferirPessoasConhecidas, ARRAYS, CODIGOS_VALIDOS, CAMPO_PII,
};
