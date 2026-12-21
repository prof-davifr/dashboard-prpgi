// titulacao.js — aba Qualificação: titulação dos docentes e dos técnicos
// administrativos do IFBA.
//
// Fonte: o array `titulacao` do data.json, que o build agrega da coleta do SUAP
// (scripts/coletar-titulacao.js). Cada registro já é uma contagem:
//
//     { categoria, vinculo, titulacao, campus?, servidores, comLattes }
//
// então toda soma aqui soma `servidores`, nunca linhas. Não há ano: a coleta é
// uma fotografia do cadastro numa data (meta.titulacaoColetadaEm), e o filtro
// de período não se aplica. O campus vem da barra do topo, como nas outras abas.

// ─── Lançamento ──────────────────────────────────────────────────────────────
//
// A aba entra no site em 2027, numa data ainda não marcada (o lançamento de
// 23/12/2026 foi adiado). Enquanto TITULACAO_LANCAMENTO for null, o botão, o
// painel e o trecho da metodologia ficam com `hidden` no site; o data.json já
// traz os dados, que são só contagens. Em localhost a aba aparece sempre, para
// conferência. Para lançar, ponha aqui a data e a hora, no formato
// '2027-MM-DDTHH:MM:00-03:00'. Passada a data, este bloco pode sair.
const TITULACAO_LANCAMENTO = null;

function titulacaoLiberada(agora = Date.now(), host = (typeof location !== 'undefined' ? location.hostname : '')) {
  if (host === 'localhost' || host === '127.0.0.1') return true;
  if (!TITULACAO_LANCAMENTO) return false;
  return agora >= Date.parse(TITULACAO_LANCAMENTO);
}

function liberarAbaTitulacao() {
  if (!titulacaoLiberada()) return false;
  document.querySelectorAll('[data-lancamento="titulacao"]').forEach(el => { el.hidden = false; });
  return true;
}

// ─── Constantes ──────────────────────────────────────────────────────────────

const TITULACAO_NIVEIS = [
  'Doutorado', 'Mestrado', 'Especialização', 'Aperfeiçoamento', 'Graduação',
  'Ensino médio ou técnico', 'Ensino fundamental', 'Outra', 'Sem registro no SUAP'
];

// Verdes do mais escuro (doutorado) ao mais claro; cinza para o que não é nível.
// Mesma escala da imagem do Quadro 1 enviada à PRPGI.
const TITULACAO_COR = {
  'Doutorado': '#1b5e20',
  'Mestrado': '#388e3c',
  'Especialização': '#66bb6a',
  'Aperfeiçoamento': '#a5d6a7',
  'Graduação': '#c8e6c9',
  'Ensino médio ou técnico': '#dcedc8',
  'Ensino fundamental': '#f1f8e9',
  'Outra': '#9e9e9e',
  'Sem registro no SUAP': '#e0e0e0'
};

const TITULACAO_VINCULOS = ['Efetivo', 'Substituto', 'Visitante'];
const TITULACAO_VINCULO_COR = { 'Efetivo': '#4D90FE', 'Substituto': '#FFC107', 'Visitante': '#9C27B0' };

// Códigos que o SUAP usa e que CAMPUS_TO_CITY não tem.
const TITULACAO_CAMPUS_EXTRA = { 'REI': 'Reitoria' };

function rotuloCampusTitulacao(codigo) {
  if (!codigo) return 'Sem campus';
  const cidade = CAMPUS_TO_CITY[codigo] || TITULACAO_CAMPUS_EXTRA[codigo];
  return cidade ? `${tituloSuave(cidade)} (${codigo})` : codigo;
}

// ─── Contas (puras) ──────────────────────────────────────────────────────────

function somaServidores(registros, filtro = () => true) {
  return registros.reduce((s, r) => s + (filtro(r) ? (r.servidores || 0) : 0), 0);
}

function percentual(parte, total) {
  return total > 0 ? Math.round(1000 * parte / total) / 10 : 0;
}

function formatarPct(valor) {
  return `${valor.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

const POS_GRADUACAO = new Set(['Doutorado', 'Mestrado', 'Especialização']);

// Os indicadores da faixa de KPIs. A planilha "Resumo" do Excel lê daqui.
const TITULACAO_KPIS = [
  { chave: 'servidores', rotulo: 'Servidores', ajuda: 'Servidores com vínculo ativo no recorte, sem aposentados.' },
  { chave: 'doutores', rotulo: 'Doutores', ajuda: 'Doutorado ou pós-doutorado no cadastro do SIAPE.', pct: true },
  { chave: 'mestresOuDoutores', rotulo: 'Mestres ou doutores', ajuda: 'Mestrado (inclusive Mestre+RSC-III) ou doutorado.', pct: true },
  { chave: 'comPos', rotulo: 'Com pós-graduação', ajuda: 'Especialização, mestrado ou doutorado.', pct: true },
  { chave: 'semRegistro', rotulo: 'Sem titulação no SUAP', ajuda: 'Servidores ativos sem titulação registrada no SIAPE. Não quer dizer sem título.', pct: true },
  { chave: 'comLattes', rotulo: 'Com Lattes no SUAP', ajuda: 'Servidores com o link do currículo Lattes no cadastro do SUAP.', pct: true }
];

function resumoTitulacao(registros) {
  const total = somaServidores(registros);
  const n = {
    servidores: total,
    doutores: somaServidores(registros, r => r.titulacao === 'Doutorado'),
    mestresOuDoutores: somaServidores(registros, r => r.titulacao === 'Doutorado' || r.titulacao === 'Mestrado'),
    comPos: somaServidores(registros, r => POS_GRADUACAO.has(r.titulacao)),
    semRegistro: somaServidores(registros, r => r.titulacao === 'Sem registro no SUAP'),
    comLattes: registros.reduce((s, r) => s + (r.comLattes || 0), 0)
  };
  const pct = {};
  Object.keys(n).forEach(k => { pct[k] = percentual(n[k], total); });
  return { n, pct };
}

// Níveis × vínculos, com o percentual sobre o total de cada vínculo.
function quadroTitulacaoPorVinculo(registros) {
  const vinculos = TITULACAO_VINCULOS.filter(v => registros.some(r => r.vinculo === v && r.servidores > 0));
  const totais = {};
  vinculos.forEach(v => { totais[v] = somaServidores(registros, r => r.vinculo === v); });
  const totalGeral = somaServidores(registros);
  const linhas = TITULACAO_NIVEIS
    .map(nivel => {
      const porVinculo = {};
      vinculos.forEach(v => { porVinculo[v] = somaServidores(registros, r => r.vinculo === v && r.titulacao === nivel); });
      const total = somaServidores(registros, r => r.titulacao === nivel);
      return { nivel, porVinculo, total };
    })
    .filter(l => l.total > 0);
  return { vinculos, totais, totalGeral, linhas };
}

// Campus × nível, com os percentuais do Quadro 2 da PRPGI. Ordem: tamanho do
// quadro, do maior ao menor; "Sem campus" por último. A ordem por % de doutores
// punha no topo unidades de 1 a 5 servidores (100% com um único doutor).
function quadroTitulacaoPorCampus(registros) {
  const porCampus = {};
  registros.forEach(r => {
    const c = r.campus || '';
    if (!porCampus[c]) porCampus[c] = {};
    porCampus[c][r.titulacao] = (porCampus[c][r.titulacao] || 0) + (r.servidores || 0);
  });
  const niveis = TITULACAO_NIVEIS.filter(nv => registros.some(r => r.titulacao === nv && r.servidores > 0));
  const linha = (campus, cont) => {
    const total = Object.values(cont).reduce((s, x) => s + x, 0);
    const d = cont['Doutorado'] || 0;
    const m = cont['Mestrado'] || 0;
    const e = cont['Especialização'] || 0;
    return {
      campus,
      contagem: cont,
      total,
      pctDoutores: percentual(d, total),
      pctMestresOuDoutores: percentual(d + m, total),
      pctComPos: percentual(d + m + e, total)
    };
  };
  const linhas = Object.entries(porCampus)
    .map(([c, cont]) => linha(c, cont))
    .filter(l => l.total > 0)
    .sort((a, b) => (!a.campus) - (!b.campus) || b.total - a.total || a.campus.localeCompare(b.campus));
  const geral = {};
  registros.forEach(r => { geral[r.titulacao] = (geral[r.titulacao] || 0) + (r.servidores || 0); });
  return { niveis, linhas, total: linha('IFBA', geral) };
}

// ─── Filtros locais ──────────────────────────────────────────────────────────

function filtrarTitulacao(registros, categoria, vinculo) {
  return registros.filter(r =>
    (categoria === 'all' || r.categoria === categoria) &&
    (vinculo === 'all' || r.vinculo === vinculo));
}

// O seletor de vínculo só oferece o que existe na categoria escolhida: os
// técnicos administrativos são todos efetivos.
function popularVinculosTitulacao() {
  const select = $('titulacao-vinculo-filter');
  const cat = $('titulacao-categoria-filter');
  if (!select || !cat || !select.options) return;
  const presentes = TITULACAO_VINCULOS.filter(v =>
    (STATE.raw.titulacao || []).some(r => r.vinculo === v && (cat.value === 'all' || r.categoria === cat.value)));
  const atual = select.value;
  select.innerHTML = '<option value="all">Todos os Vínculos</option>' +
    presentes.map(v => `<option value="${v}">${v}</option>`).join('');
  select.value = presentes.includes(atual) ? atual : 'all';
}

// ─── Tela ────────────────────────────────────────────────────────────────────

function renderKPIsTitulacao(data) {
  const { n, pct } = resumoTitulacao(data);
  $('kpi-titulacao').innerHTML = TITULACAO_KPIS.map(k => {
    const valor = k.pct ? formatarPct(pct[k.chave]) : n[k.chave].toLocaleString('pt-BR');
    const sub = k.pct ? `<div class="kpi-sub">${n[k.chave].toLocaleString('pt-BR')} de ${n.servidores.toLocaleString('pt-BR')}</div>` : '';
    return `<div class="kpi-card" title="${k.ajuda}"><div class="kpi-label">${k.rotulo}</div><div class="kpi-value">${valor}</div>${sub}</div>`;
  }).join('\n    ');
}

// Servidores por nível, empilhados por vínculo.
function renderTitulacaoPorNivel(data) {
  const { vinculos, linhas, totalGeral } = quadroTitulacaoPorVinculo(data);
  createChart('chart-titulacao-niveis', 'bar', {
    labels: linhas.map(l => l.nivel),
    datasets: vinculos.map(v => ({
      label: v,
      data: linhas.map(l => l.porVinculo[v]),
      backgroundColor: TITULACAO_VINCULO_COR[v]
    }))
  }, {
    indexAxis: 'y',
    scales: {
      x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
      y: { stacked: true, ticks: { autoSkip: false } }
    },
    plugins: {
      legend: { display: vinculos.length > 1 },
      tooltip: {
        callbacks: {
          footer: itens => {
            const l = linhas[itens[0].dataIndex];
            return `Total: ${l.total.toLocaleString('pt-BR')} (${formatarPct(percentual(l.total, totalGeral))} do recorte)`;
          }
        }
      }
    }
  });
}

// Composição de cada campus em percentual do quadro do próprio campus. Barras
// de 100%: um campus de 5 servidores e um de 500 ficam comparáveis.
function renderTitulacaoPorCampus(data) {
  const { niveis, linhas } = quadroTitulacaoPorCampus(data);
  createChart('chart-titulacao-campus', 'bar', {
    labels: linhas.map(l => `${rotuloCampusTitulacao(l.campus)} — ${l.total}`),
    datasets: niveis.map(nv => ({
      label: nv,
      data: linhas.map(l => percentual(l.contagem[nv] || 0, l.total)),
      backgroundColor: TITULACAO_COR[nv],
      borderColor: '#9bbf9e',
      borderWidth: 0.5
    }))
  }, {
    indexAxis: 'y',
    scales: {
      x: { stacked: true, min: 0, max: 100, ticks: { callback: v => `${v}%` } },
      y: { stacked: true, ticks: { autoSkip: false } }
    },
    plugins: {
      tooltip: {
        callbacks: {
          label: item => {
            const l = linhas[item.dataIndex];
            const nv = item.dataset.label;
            return `${nv}: ${formatarPct(item.raw)} (${(l.contagem[nv] || 0).toLocaleString('pt-BR')})`;
          }
        }
      }
    }
  });
}

// O mapa conta registros; aqui um registro é um grupo. Um objeto por doutor
// deixa renderGenericMap contar pessoas sem mudar a função comum.
function doutoresParaMapa(data) {
  const saida = [];
  data.forEach(r => {
    if (r.titulacao !== 'Doutorado' || !r.campus) return;
    for (let i = 0; i < r.servidores; i++) saida.push({ campus: r.campus });
  });
  return saida;
}

function renderTableTitulacao(data) {
  const container = $('table-titulacao-content');
  if (!container) return;
  const { niveis, linhas, total } = quadroTitulacaoPorCampus(data);

  let html = '<table class="data-table"><caption>Servidores por campus e titulação</caption><thead><tr><th scope="col">Campus</th>';
  niveis.forEach(nv => { html += `<th scope="col">${nv}</th>`; });
  html += '<th scope="col">Total</th><th scope="col">% doutores</th><th scope="col">% mestres ou doutores</th><th scope="col">% com pós-graduação</th></tr></thead><tbody>';
  const linhaHtml = (l, rotulo, forte) => {
    const td = v => `<td>${forte ? `<strong>${v}</strong>` : v}</td>`;
    let h = `<tr><th scope="row">${rotulo}</th>`;
    niveis.forEach(nv => { h += td(l.contagem[nv] || 0); });
    h += td(l.total) + td(formatarPct(l.pctDoutores)) + td(formatarPct(l.pctMestresOuDoutores)) + td(formatarPct(l.pctComPos));
    return h + '</tr>';
  };
  linhas.forEach(l => { html += linhaHtml(l, rotuloCampusTitulacao(l.campus), false); });
  html += linhaHtml(total, 'IFBA', true);
  html += '</tbody></table>';
  container.innerHTML = html;
}

function renderDataTitulacao() {
  const el = $('titulacao-data');
  if (!el) return;
  const data = STATE.meta && STATE.meta.titulacaoColetadaEm;
  el.textContent = data
    ? `Cadastro do SUAP em ${data.split('-').reverse().join('/')}.`
    : '';
}

function renderChartsTitulacao() {
  if (!titulacaoLiberada()) return;
  const data = STATE.filtered.titulacao || [];
  popularVinculosTitulacao();
  renderDataTitulacao();
  renderKPIsTitulacao(data);
  renderTitulacaoPorNivel(data);
  renderTitulacaoPorCampus(data);
  renderGenericMap(doutoresParaMapa(data), 'map-titulacao', '#1b5e20', 'doutores');
  renderTableTitulacao(data);
}

// ─── Exportação ──────────────────────────────────────────────────────────────
//
// Quatro abas: capa, resumo, titulação por vínculo e o quadro por campus. As
// mesmas contas da tela. Não há o que tirar por LGPD: o data.json só tem
// contagens.

function filtrosLocaisTitulacao() {
  const texto = (id, padrao) => {
    const select = $(id);
    if (!select || !select.options) return padrao;
    const opcao = select.options[select.selectedIndex];
    return (opcao && opcao.textContent ? opcao.textContent : padrao).trim();
  };
  return [
    ['Categoria', texto('titulacao-categoria-filter', 'Docentes')],
    ['Vínculo', texto('titulacao-vinculo-filter', 'Todos os Vínculos')]
  ];
}

function abasTitulacao(data, filtrosGlobais, filtrosLocais, coletadoEm) {
  const { n, pct } = resumoTitulacao(data);
  // O período não vale aqui: a capa só leva o campus da barra global.
  const campus = (filtrosGlobais || []).filter(([rotulo]) => rotulo === 'Campus');
  const capa = abaDeCapa('Filtros', 'Qualificação dos servidores — Relatório do painel PRPGI', [
    ['Exportado em', formatDateTimePtBr(new Date().toISOString())],
    ['Cadastro do SUAP em', coletadoEm ? coletadoEm.split('-').reverse().join('/') : 'não disponível'],
    [null],
    ['FILTROS APLICADOS', ''],
    ...campus,
    ...(filtrosLocais || []),
    [null],
    ['Servidores no recorte', n.servidores],
    [null],
    ['Conteúdo do arquivo', 'Resumo, Titulação (por vínculo) e Por Campus.'],
    ['Como ler', 'A titulação é a do cadastro do SIAPE mostrado no SUAP. O RSC muda a retribuição, ' +
      'não o título: Mestre+RSC-III conta como mestrado. Pós-doutorado conta como doutorado. ' +
      'Aperfeiçoamento e especialização de nível médio contam como ensino médio ou técnico.'],
    ['Proteção de dados', 'O arquivo só tem contagens: nenhum nome nem matrícula.'],
    ['Fonte', 'SUAP — cadastro de servidores e titulação do SIAPE (IFBA). Painel PRPGI.']
  ]);

  const resumo = abaDeObjetos('Resumo', [
    { titulo: 'Indicador', valor: k => k.rotulo },
    { titulo: 'Servidores', valor: k => n[k.chave] },
    { titulo: '%', valor: k => (k.pct ? pct[k.chave] : '') },
    { titulo: 'Definição', valor: k => k.ajuda }
  ], TITULACAO_KPIS);

  const q = quadroTitulacaoPorVinculo(data);
  const porVinculo = { nome: 'Titulacao', aoa: [
    ['Titulação', ...q.vinculos.flatMap(v => [v, `% ${v.toLowerCase()}`]), 'Total', '% total'],
    ...q.linhas.map(l => [
      l.nivel,
      ...q.vinculos.flatMap(v => [l.porVinculo[v], percentual(l.porVinculo[v], q.totais[v])]),
      l.total, percentual(l.total, q.totalGeral)
    ]),
    ['Total', ...q.vinculos.flatMap(v => [q.totais[v], 100]), q.totalGeral, 100]
  ] };

  const c = quadroTitulacaoPorCampus(data);
  const linhaCampus = (l, rotulo) => [rotulo, ...c.niveis.map(nv => l.contagem[nv] || 0), l.total,
    l.pctDoutores, l.pctMestresOuDoutores, l.pctComPos];
  const porCampus = { nome: 'Por Campus', aoa: [
    ['Campus', ...c.niveis, 'Total', '% doutores', '% mestres ou doutores', '% com pós-graduação'],
    ...c.linhas.map(l => linhaCampus(l, rotuloCampusTitulacao(l.campus))),
    linhaCampus(c.total, 'IFBA')
  ] };

  return [capa, resumo, porVinculo, porCampus];
}

function exportarTitulacao() {
  const data = (STATE.filtered && STATE.filtered.titulacao) || [];
  if (somaServidores(data) === 0) {
    showToast('Nenhum servidor no recorte atual. Ajuste os filtros e exporte de novo.');
    return;
  }
  baixarPastaExcel('Qualificacao_IFBA', abasTitulacao(
    data,
    resumoDosFiltrosGlobais(),
    filtrosLocaisTitulacao(),
    STATE.meta && STATE.meta.titulacaoColetadaEm
  ));
}
