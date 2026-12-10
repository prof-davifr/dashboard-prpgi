// titulacao-suap.js — tabelas e regras da titulação dos servidores (SUAP/SIAPE).
//
// Usado pelo coletor (scripts/coletar-titulacao.js), que precisa da lista de
// códigos para consultar o SUAP, e pelo build (scripts/build.js), que agrega a
// coleta no array `titulacao` do data.json.
//
// A titulação é a do cadastro do SIAPE mostrado no SUAP. O SUAP tem 38 códigos,
// que viram oito níveis. Regras de contagem (pedido da PRPGI, 10/12/2026):
//   - o RSC (Reconhecimento de Saberes e Competências) muda a retribuição, não
//     o título: Mestre+RSC-III é mestre, Pós-graduação+RSC-II é especialista,
//     Graduação+RSC-I é graduado;
//   - pós-doutorado não é título: quem tem pós-doutorado é doutor;
//   - aperfeiçoamento e especialização de nível médio são cursos de nível
//     médio, não pós-graduação.

// Códigos da titulação no SUAP (select da tela cnpq/busca_por_titulacao/).
const TITULACOES_SUAP = {
  1: 'APERFEICOAMENTO - NA',
  2: 'ESPECIALIAZACA - NA',
  3: 'APERFEICOAMENTO - NA',
  4: 'ESPECIALIZACAO - NA',
  5: 'APERFEICOAMENTO - NA',
  6: 'ESPECIALIZACAO - NA',
  7: 'CURSOS EQUIPARADOS - GQ - 360 HORAS',
  8: 'NIVEL MÉDIO',
  9: 'ENSINO FUNDAMENTAL',
  10: 'SOLOS E NUTRICAO DE PLANTAS',
  11: 'TECNICO (NIVEL MEDIO COMPLETO)',
  12: 'APERFEICOAMENTO NIVEL MEDIO',
  13: 'ESPECIALIZACAO NIVEL MEDIO',
  14: 'GRADUACAO (NIVEL SUPERIOR COMPLETO)',
  15: 'APERFEICOAMENTO NIVEL SUPERIOR',
  16: 'ESPECIALIZACAO NIVEL SUPERIOR',
  17: 'MESTRADO',
  18: 'DOUTORADO',
  19: 'POS-DOUTORADO',
  20: 'APERFEICOAMENTO (RMI)',
  21: 'ESPECIALIZACAO (RMI)',
  22: 'FORMACAO (RMI)',
  23: 'ALTOS ESTUDOS (RMI)',
  24: 'AUXILIAR DE ENFERMAGEM',
  25: 'LICENCIATURA PLENA',
  26: 'LICENCIATURA',
  27: 'POS-GRADUACAO',
  28: 'BACHAREL',
  29: 'APERFEICOAMENTO PROFISSIONAL DE NS',
  30: 'GRADUAÇÃO+RSC-I (LEI 12772/12 ART. 18)',
  31: 'POS-GRADUAÇÃO+RSC-II LEI 12772/12 ART 18',
  32: 'MESTRE+RSC-III (LEI 12772/12 ART 18)',
  33: 'CURSO QUALIFICACAO PROFISSIONAL MIN 180H',
  34: 'CURSO QUALIFICACAO PROFISSIONAL MIN 250H',
  35: 'CURSO QUALIFICACAO PROFISSIONAL MIN 360H',
  36: 'CURSO CAPACIT/QUALIFIC PROFISSI MIN 180H',
  37: 'PROFISSIONAL EM MAT EM REDE NACIONAL',
  38: 'APERFEICOAMENTO (LEI 12772/12 ART 18)'
};

const NIVEL_POR_CODIGO = {
  18: 'Doutorado', 19: 'Doutorado',
  17: 'Mestrado', 32: 'Mestrado', 37: 'Mestrado',
  2: 'Especialização', 4: 'Especialização', 6: 'Especialização',
  16: 'Especialização', 21: 'Especialização', 27: 'Especialização', 31: 'Especialização',
  1: 'Aperfeiçoamento', 3: 'Aperfeiçoamento', 5: 'Aperfeiçoamento',
  15: 'Aperfeiçoamento', 20: 'Aperfeiçoamento', 29: 'Aperfeiçoamento', 38: 'Aperfeiçoamento',
  14: 'Graduação', 25: 'Graduação', 26: 'Graduação', 28: 'Graduação', 30: 'Graduação',
  8: 'Ensino médio ou técnico', 11: 'Ensino médio ou técnico', 12: 'Ensino médio ou técnico',
  13: 'Ensino médio ou técnico', 24: 'Ensino médio ou técnico',
  9: 'Ensino fundamental'
};

// Do mais alto ao mais baixo. "Outra" junta os registros do SIAPE que não são
// nível de escolaridade (cursos de qualificação de 180 h, "Solos e Nutrição de
// Plantas"...). "Sem registro no SUAP" é o servidor ativo sem titulação.
const ORDEM_NIVEL = [
  'Doutorado', 'Mestrado', 'Especialização', 'Aperfeiçoamento', 'Graduação',
  'Ensino médio ou técnico', 'Ensino fundamental', 'Outra', 'Sem registro no SUAP'
];

// Categoria do SUAP → rótulo do painel. Só estas duas entram.
const CATEGORIAS = {
  docente: 'Docente',
  tecnico_administrativo: 'Técnico administrativo'
};

function nivelDaTitulacao(codigo) {
  if (codigo === null || codigo === undefined || codigo === '') return 'Sem registro no SUAP';
  return NIVEL_POR_CODIGO[Number(codigo)] || 'Outra';
}

// O SUAP não tem campo de vínculo; o cargo diz. Professor substituto e
// professor visitante são contratos temporários; o resto é efetivo (inclusive
// em exercício provisório, cedido ou em colaboração).
function vinculoDoCargo(cargo) {
  const c = (cargo || '').toUpperCase();
  if (c.includes('SUBSTITUTO')) return 'Substituto';
  if (c.includes('VISITANTE')) return 'Visitante';
  return 'Efetivo';
}

/**
 * Agrega a coleta em contagens, sem nenhum identificador de pessoa.
 *
 * @param {Array<{categoria, campus, cargo, codigo_titulacao, tem_lattes}>} servidores
 * @param {(raw: string) => string} normalizarCampus  ex.: FSA → FS
 * @param {Set<string>} codigosValidos  campus fora daqui sai sem `campus`
 * @returns {Array<{categoria, vinculo, titulacao, campus?, servidores, comLattes}>}
 */
function agregarTitulacao(servidores, normalizarCampus, codigosValidos) {
  const grupos = new Map();
  for (const s of servidores) {
    const categoria = CATEGORIAS[s.categoria];
    if (!categoria) continue;
    const campusBruto = normalizarCampus(s.campus || '');
    const campus = codigosValidos.has(campusBruto) ? campusBruto : '';
    const vinculo = vinculoDoCargo(s.cargo);
    const titulacao = nivelDaTitulacao(s.codigo_titulacao);
    const chave = [categoria, vinculo, titulacao, campus].join('|');
    if (!grupos.has(chave)) {
      const reg = { categoria, vinculo, titulacao };
      if (campus) reg.campus = campus;
      reg.servidores = 0;
      reg.comLattes = 0;
      grupos.set(chave, reg);
    }
    const reg = grupos.get(chave);
    reg.servidores += 1;
    if (s.tem_lattes) reg.comLattes += 1;
  }

  const ordemCat = Object.values(CATEGORIAS);
  const ordemVinc = ['Efetivo', 'Substituto', 'Visitante'];
  return [...grupos.values()].sort((a, b) =>
    ordemCat.indexOf(a.categoria) - ordemCat.indexOf(b.categoria) ||
    ordemVinc.indexOf(a.vinculo) - ordemVinc.indexOf(b.vinculo) ||
    (a.campus || '~').localeCompare(b.campus || '~') ||
    ORDEM_NIVEL.indexOf(a.titulacao) - ORDEM_NIVEL.indexOf(b.titulacao));
}

module.exports = {
  TITULACOES_SUAP,
  NIVEL_POR_CODIGO,
  ORDEM_NIVEL,
  CATEGORIAS,
  nivelDaTitulacao,
  vinculoDoCargo,
  agregarTitulacao
};
