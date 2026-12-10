#!/usr/bin/env node
/**
 * coletar-titulacao.js — titulação dos docentes e dos técnicos administrativos
 * do IFBA, a partir do SUAP.
 *
 *   node scripts/coletar-titulacao.js [--cache <pasta>]
 *
 * Duas fontes, as duas só de leitura, pelo comando `suap` (repositório
 * suap-acesso, credencial no cofre do sistema):
 *
 * 1. API `v2/rh/servidores/`: servidores com vínculo, com categoria, cargo,
 *    campus e link do Lattes. Não traz a titulação.
 * 2. Lista de servidores do admin (`admin/rh/servidor/`), filtrada por
 *    categoria e por titulação (`?titulacao__id__exact=<código>`). A tela não
 *    mostra esse filtro, mas o endereço aceita. 20 linhas por página.
 *
 * O cruzamento é pela matrícula SIAPE. Entram os servidores das duas
 * categorias sem data de fim de serviço; aposentados ficam de fora.
 *
 * Saída: `dados/scraper-SUAPTitulacao/servidores_titulacao_<AAAA-MM-DD>.json`,
 * uma linha por servidor com matrícula, categoria, campus, cargo, código da
 * titulação e se há link do Lattes. Sem nome e sem e-mail. Fica em dados/, fora
 * do git; o data.json recebe só as contagens que o build agrega.
 *
 * Cerca de 250 requisições ao SUAP (o limite é 1000 por dia). As respostas
 * ficam num cache do dia, em `dados/scraper-SUAPTitulacao/cache/<data>/`, para
 * uma segunda rodada no mesmo dia não repetir as requisições. `--cache` aponta
 * outra pasta com o mesmo formato de nome.
 *
 * Piso: se a coleta trouxer menos de 90% dos servidores que o data.json publica
 * (PISO_PCT), nada é gravado e o script sai com erro. Uma coleta pela metade não
 * esvazia a aba.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { TITULACOES_SUAP, CATEGORIAS } = require('./titulacao-suap');

const RAIZ = path.join(__dirname, '..');
const PASTA = path.join(RAIZ, 'dados', 'scraper-SUAPTitulacao');
const DATA_JSON = path.join(RAIZ, 'data.json');
const PISO_PCT = Number(process.env.PISO_PCT || 90);

function hoje() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Mesmo nome de arquivo do coletor original (docentes-titulacao/coletar.py),
// para um cache poder servir aos dois.
function nomeNoCache(args) {
  return args.join(' ').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') + '.txt';
}

function criarSuap(pastaCache) {
  return (...args) => {
    const arquivo = path.join(pastaCache, nomeNoCache(args));
    if (fs.existsSync(arquivo)) return fs.readFileSync(arquivo, 'utf-8');
    const saida = execFileSync('suap', args, { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
    fs.mkdirSync(pastaCache, { recursive: true });
    fs.writeFileSync(arquivo, saida);
    return saida;
  };
}

function servidoresDaApi(suap) {
  const linhas = [];
  for (let pagina = 1; ; pagina++) {
    const dados = JSON.parse(suap('api', `v2/rh/servidores/?limit=100&page=${pagina}`));
    linhas.push(...dados.results);
    if (!dados.next) return linhas;
  }
}

const LINHA_ADMIN = /^\| \[Visualizar\]\(\/rh\/servidor\/(\d+)\//;

/** Matrículas da categoria, não excluídas, com a titulação dada. */
function matriculasPorTitulacao(suap, categoria, codigo) {
  const achadas = new Set();
  for (let p = 0; ; p++) {
    const caminho = `admin/rh/servidor/?categoria=${categoria}&excluido__exact=0` +
      `&titulacao__id__exact=${codigo}` + (p ? `&p=${p}` : '');
    const texto = suap('ler', caminho);
    let novas = 0;
    for (const linha of texto.split('\n')) {
      const m = LINHA_ADMIN.exec(linha);
      if (m) { achadas.add(m[1]); novas++; }
    }
    const total = Number((/Mostrando (\d+)/.exec(texto) || [])[1] || 0);
    if (novas === 0 || achadas.size >= total) return achadas;
  }
}

/** Junta as duas fontes. Pura, para o teste. */
function cruzar(api, titulacaoPorMatricula) {
  return api
    .filter(s => CATEGORIAS[s.categoria] && !s.data_fim_servico_na_instituicao)
    .map(s => ({
      matricula: s.matricula,
      categoria: s.categoria,
      campus: s.campus || '',
      cargo: s.cargo || '',
      codigo_titulacao: titulacaoPorMatricula[s.matricula] ?? null,
      tem_lattes: Boolean((s.curriculo_lattes || '').trim())
    }));
}

function totalPublicado() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_JSON, 'utf-8'));
    return (data.titulacao || []).reduce((s, r) => s + (r.servidores || 0), 0);
  } catch {
    return 0;
  }
}

function main() {
  const i = process.argv.indexOf('--cache');
  const data = hoje();
  const pastaCache = i > 0 ? path.resolve(process.argv[i + 1]) : path.join(PASTA, 'cache', data);
  const suap = criarSuap(pastaCache);

  console.log(`Titulação: lendo a API de servidores do SUAP (cache em ${path.relative(RAIZ, pastaCache)})…`);
  const api = servidoresDaApi(suap);

  const titulacao = {};
  for (const categoria of Object.keys(CATEGORIAS)) {
    for (const codigo of Object.keys(TITULACOES_SUAP)) {
      for (const matricula of matriculasPorTitulacao(suap, categoria, codigo)) {
        titulacao[matricula] = Number(codigo);
      }
    }
    console.log(`  ${CATEGORIAS[categoria]}: titulações lidas.`);
  }

  const servidores = cruzar(api, titulacao);
  const publicado = totalPublicado();
  if (servidores.length === 0 || (publicado && servidores.length < publicado * PISO_PCT / 100)) {
    console.error(`ERRO: a coleta trouxe ${servidores.length} servidores; o data.json publica ${publicado}. ` +
      `Abaixo do piso de ${PISO_PCT}%, nada foi gravado.`);
    process.exit(1);
  }

  fs.mkdirSync(PASTA, { recursive: true });
  const destino = path.join(PASTA, `servidores_titulacao_${data}.json`);
  fs.writeFileSync(destino, JSON.stringify({ coletadoEm: data, servidores }, null, 1));

  const porCat = {};
  servidores.forEach(s => { porCat[s.categoria] = (porCat[s.categoria] || 0) + 1; });
  console.log(`Gravado ${path.relative(RAIZ, destino)}: ` +
    Object.entries(porCat).map(([c, n]) => `${n} ${CATEGORIAS[c].toLowerCase()}`).join(', ') + '.');
}

if (require.main === module) {
  main();
}

module.exports = { cruzar, matriculasPorTitulacao, nomeNoCache };
