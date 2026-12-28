# Documento de Proveniência de Dados — Dashboard PRPGI

| Versão | Data | Autor |
|--------|------|-------|
| 1.0 | 2026-07-06 | PRPGI/IFBA |

---

## 1. Visão Geral do Projeto

| Atributo | Valor |
|---|---|
| **Nome** | Dashboard PRPGI |
| **Instituição** | IFBA — Instituto Federal de Educação, Ciência e Tecnologia da Bahia |
| **Pró-Reitoria** | PRPGI — Pró-Reitoria de Pesquisa, Pós-Graduação e Inovação |
| **Repositório** | https://github.com/prof-davifr/dashboard-prpgi |
| **URL de produção** | https://prof-davifr.github.io/dashboard-prpgi/ |
| **Linguagem** | JavaScript (Node.js v18+ para build; frontend estático vanilla) |
| **Dependências de build** | `xlsx` (SheetJS) ^0.18.5 |
| **Dependências de frontend** | Chart.js 4.4.0, Leaflet 1.9.4, SheetJS (via CDN) |
| **Deploy** | GitHub Pages (push na branch `main`) |
| **Propósito** | Consolidar indicadores institucionais de pesquisa, inovação e pós-graduação do IFBA para apoio à gestão acadêmica |

### 1.1 Estrutura do Repositório

```
/
├── index.html           # Dashboard (única página)
├── scripts/
│   └── build.js         # Pipeline de ETL (Node.js)
├── data.json            # Saída do build (~31 MB, commitado)
├── data-groups.json     # Saída detalhada (~63 MB, commitado)
├── dados/               # Fontes brutas (gitignored)
│   ├── scraper-SUAPCNPQ/   # Lattes por campus (25 .xlsx)
│   ├── scraper-DGP/        # Grupos de pesquisa (.csv)
│   ├── scraper-SUAPPos/    # Pós-graduação (.csv)
│   ├── nit/                # Planilha do setor de PI da PRPGI (.xlsx, §2.6)
│   ├── scraper-SUAPTitulacao/ # Titulação dos servidores (.json, §2.7)
│   └── ic/                 # Iniciação Científica (.xlsx)
├── src/
│   ├── script.js         # Lógica principal do dashboard
│   ├── style.css         # Estilos
│   ├── posgraduacao.js   # Lógica específica de pós-graduação
│   └── pesquisadores.js  # Lógica específica de pesquisadores
├── tests/                # Testes Jest
└── docs/                 # Documentação técnica
```

---

## 2. Fontes de Dados Primárias

O dashboard consolida quatro fontes de dados primárias, cada uma com origem, formato e pipeline de extração distintos.

---

### 2.1 SUAP CNPq (Lattes) — Produção Acadêmica dos Servidores

#### Identificador
`scraper-SUAPCNPQ`

#### Descrição
Produção acadêmica (bibliográfica, técnica, inovação e orientações) dos servidores ativos do IFBA, extraída da integração entre o SUAP (Sistema Unificado de Administração Pública) e a Plataforma Lattes CNPq.

#### Origem
- **Sistema de origem**: SUAP/IFBA, módulo de integração com CNPq
- **Forma de extração**: Coleta automática por campus (`scraper-SUAPCNPQ`, modo CLI), disparada por `scripts/atualizar-suap.sh` — ver §2.1.1
- **Responsável**: PRPGI/IFBA

#### Formato e estrutura
- **Formato**: `.xlsx` (Excel), um arquivo por campus
- **Arquivos**: 25 arquivos nomeados como `{CÓDIGO_CAMPUS}.xlsx` (ex: `SSA.xlsx`, `BAR.xlsx`)
- **5 abas (sheets)** padronizadas em cada arquivo:

| Sheet | Chave interna | Conteúdo | Colunas principais |
|---|---|---|---|
| Produções Bibliográficas | `bibliografica` | Artigos, livros, capítulos, anais | `Ano`, `Tipo`, `Servidor`, `Estrato`, `Publicação`, `Periódico/Revista`, `ISSN` |
| Produções Técnicas | `tecnica` | Cursos, apresentações, produtos técnicos | `Ano`, `Tipo`, `Servidor`, `Publicação` |
| Registros e Patentes | `inovacao` | Patentes, softwares, marcas, desenhos industriais | `Ano`, `Tipo`, `Servidor`, `Publicação` |
| Orientações Concluídas | `concluidas` | Orientações finalizadas (IC, mestrado, doutorado) | `Ano`, `Tipo`, `Servidor`, `Publicação` |
| Orientações em Andamento | `andamento` | Orientações em curso | `Ano`, `Tipo`, `Servidor`, `Publicação` |

#### Campo Servidor
O campo `Servidor` contém uma string com dados dos vínculos:
```
<VinculoQueryset [<Vinculo: Nome do Servidor (ID) (Servidor)>]>
```
O pipeline extrai o **ID numérico** (SIAPE, 5 a 7 dígitos) e o **nome completo**.
Nenhum dos dois é publicado: no `data.json`, `Servidor` é um código
(`codigoServidor()` em `scripts/build.js`). Os dois servem para:
- Contagem distinta de servidores
- Resolução de nomes entre fontes (Lattes ↔ DGP)
- Suporte a multiautoria (mesma produção com múltiplos servidores)

#### Período e volume
| Aba | Registros totais | Período |
|---|---|---|
| Bibliográfica | ~47.000 | 2000–2026 |
| Técnica | ~75.200 | 2000–2026 |
| Inovação | ~850 | 2000–2026 |
| Orientações Concluídas | ~24.900 | 2000–2026 |
| Orientações em Andamento | ~2.200 | 2000–2026 |

#### Frequência de atualização
Mensal e automática, desde 19/10/2026 — ver §2.1.1.

#### 2.1.1 Coleta automática do SUAP (Lattes, Pós-Graduação e Titulação)

O SUAP exige login institucional e o runner público do GitHub não o alcança. Por
isso a coleta roda na máquina do assessor, como a do INPI (§2.5) e a da lista de
grupos do DGP:

- **Script**: `scripts/atualizar-suap.sh`. Chama os dois coletores irmãos
  (`scraper-SUAPPos` e `scraper-SUAPCNPQ`) e o coletor da titulação, que vive
  neste repositório (`scripts/coletar-titulacao.js`, §2.7), roda `npm run build`, `npm test` e
  `npm run validate` e, se o `data.json` mudou, faz commit e push.
- **Agendamento**: `systemd/coleta-suap.timer` verifica todo dia às 08:00. Cada
  fonte é coletada quando o arquivo mais novo dela em `dados/` tem 30 dias ou
  mais. Uma coleta que falha não avança essa data e é repetida no dia seguinte.
- **Lattes**: incremental, ano anterior e ano corrente
  (`coletar-suap.py --anos A-1 A --sincronizar`). O coletor mescla com a base
  acumulada e deduplica.
- **Pós-graduação**: snapshot completo das três modalidades. O CSV só entra em
  `dados/` se tiver pelo menos 90% dos alunos já publicados.
- **Titulação**: fotografia completa do cadastro. O JSON só entra em `dados/`
  se tiver pelo menos 90% dos servidores já publicados (o coletor confere).
- **Guardas**: sai sem erro com o SUAP fora de alcance; para se o `data.json`
  tiver alteração local ou se houver commit local fora do remoto.
- **Grupos**: o build preserva os grupos do `data.json` quando o CSV do DGP em
  `dados/` é mais antigo que eles (`preservarGrupos()`), porque o
  `refresh-grupos.yml` os atualiza direto no `data.json`.

Instalação do timer:

```bash
cp systemd/coleta-suap.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now coleta-suap.timer
```

---

### 2.2 DGP/CNPq — Grupos de Pesquisa

#### Identificador
`scraper-DGP`

#### Descrição
Grupos de pesquisa certificados do IFBA no Diretório de Grupos de Pesquisa do CNPq (DGP), com informações sobre líderes, área de atuação, número de pesquisadores e estudantes.

#### Origem
- **Sistema de origem**: Diretório de Grupos de Pesquisa — CNPq (https://dgp.cnpq.br)
- **Forma de extração**: Scraper automatizado (projeto `prof-davifr/scraper-DGP`)
- **Responsável**: PRPGI/IFBA

#### Formato e estrutura
- **Formato**: `.csv` (UTF-8)
- **Arquivo principal**: `coletor_dgp_ifba.csv`
- **Arquivo histórico**: `coletor_dgp_ifba_old.csv` (ignorado pelo build; mantido como backup)
- **Seleção**: O build seleciona o arquivo `coletor` mais recente (por data de modificação) entre os disponíveis

#### Colunas do CSV

| Coluna original | Chave normalizada | Tipo | Descrição |
|---|---|---|---|
| `Situação` | `Situacao` | string | Certificado, Excluído, Em preenchimento, Não-atualizado, Aguardando certificação |
| `Ano Formação` | `AnoFormacao` | string numérica | Ano de formação do grupo |
| `Pesquisadores` | `Pesquisadores` | string numérica | Nº de pesquisadores |
| `Estudantes` | `Estudantes` | string numérica | Nº de estudantes |
| `Área` | `Area` | string | Grande área do conhecimento |
| `Último Envio` | `UltimoEnvio` | string | Data do último envio ao CNPq |
| `Unidade` | `Unidade` | string | Campus/unidade IFBA (ex: "IFBA - Salvador") |
| `Nome Base` | `NomeBase` | string | Nome do grupo |
| `Líder` | `Lder` / `Lider` | string | Nome do líder |
| `Vice-Líder` | `Vice-Lder` / `ViceLider` | string | Nome do vice-líder |
| `Contato` | `Contato` | string | E-mail de contato |
| `Técnicos` | `Tcnicos` / `Tecnicos` | string numérica | Nº de técnicos |
| `Pesquisadores (Nomes)` | `PesquisadoresNomes` | string | Nomes separados por `;` |
| `Linhas de Pesquisa` | `LinhasdePesquisa` | string | Linhas de pesquisa |
| `Instituições Parceiras` | `InstituicoesParceiras` | string | Instituições parceiras |
| `Estudantes (Nomes)` | `EstudantesNomes` | string | Nomes dos estudantes atuais, separados por `;` (desde out/2026) |
| `Técnicos (Nomes)` | `TecnicosNomes` | string | Nomes dos técnicos atuais, separados por `;` (desde out/2026) |

As colunas de nomes vão só para `data-groups.json`, que não é publicado. O
`data.json` não leva nome nenhum: `validate()` recusa qualquer chave com
`nome`. O coletor lê os nomes da tabela de membros atuais de cada categoria;
os egressos e os indicadores por formação, que repetem o mesmo título na
página do DGP, ficam de fora. CSVs coletados antes de out/2026 não têm as duas
colunas, e o build grava `EstudantesNomes`/`TecnicosNomes` vazios.

#### Período e volume
- **Registros**: ~197 grupos (incluindo ativos, excluídos e em preenchimento)
- **Período**: Grupos formados desde a década de 1990 até o presente
- **Filtro IFBA**: O scraper externo coleta apenas grupos do IFBA. O build não re-filtra.

#### Frequência de atualização
Sob demanda, após execução do scraper DGP.

---

### 2.3 SUAP — Pós-Graduação

#### Identificador
`scraper-SUAPPos`

#### Descrição
Registros de alunos de pós-graduação (stricto e lato sensu) do IFBA, extraídos do SUAP, incluindo informações de matrícula, curso, campus, situação acadêmica e período letivo.

#### Origem
- **Sistema de origem**: SUAP/IFBA, módulo acadêmico
- **Forma de extração**: Coleta automática (`scraper-SUAPPos`), disparada por `scripts/atualizar-suap.sh` — ver §2.1.1
- **Responsável**: PRPGI/IFBA — Coordenação de Pós-Graduação

#### Formato e estrutura
- **Formato**: `.csv` (UTF-8 com BOM), nome com timestamp (`alunos_pos_YYYYMMDD_HHMMSS.csv`)
- **Linha de cabeçalho** normalizada pelo build (remoção de acentos, trim, lowercase)

#### Colunas do CSV

| Coluna | Tipo | Descrição | Tratamento |
|---|---|---|---|
| `nome` | string | Nome do aluno | Preservado |
| `matricula` | string | Matrícula | Chave de desduplicação (`dedupKey`) |
| `curso` | string | Nome do programa | Simplificado (remove prefixo numérico, campus entre parênteses) |
| `campus` | string | Nome ou código do campus | Normalizado via mapa `campusMap` com ~20 entradas |
| `polo` | string | Polo (se houver) | Preservado |
| `situacao` | string | Situação acadêmica | Normalizada (remove sufixos malformados) |
| `e-mail_academico` | string | E-mail institucional | Preservado |
| `e-mail_pessoal` | string | E-mail pessoal | Preservado |
| `ano/periodo_letivo` | string | Período no formato `YYYY.S` | Extraído `ano` e `semestre` |
| `modalidade` | string | Presencial, EaD, etc. | Usado para inferir `categoria` |

#### Categorias inferidas
A `categoria` (Mestrado/Doutorado/Especialização/Outro) é determinada por:
1. Campo `modalidade` (normalizado para UTF-8: `Especialização`)
2. Fallback: análise do nome do `curso` (normalizado NFD — ignora acentos)
3. Se indefinido: `Outro`

#### Seleção de snapshot (importante)
As exportações do SUAP são **snapshots cumulativos**: cada novo CSV contém TODOS os
alunos (o de jul/2026 contém os de abr/2026). O build usa **apenas o arquivo mais
recente** (`selectPosGraduacaoCsvFiles`, timestamp do nome `alunos_pos_YYYYMMDD_HHMMSS.csv`;
fallback para mtime). Concatenar vários snapshots sem deduplicar por matrícula
inflaria os totais em ~3x (bug corrigido em ago/2026: 7.477 → 2.521 registros).

#### Período e volume
- **Registros**: ~2.5 mil (snapshot mais recente)
- **Período**: Conforme `ano/periodo_letivo` (2016.1–2026.1 no snapshot atual)

#### Frequência de atualização
Mensal e automática, desde 19/10/2026 — ver §2.1.1.

---

### 2.4 Planilha Compartilhada PRPGI — Iniciação Científica e Tecnológica

#### Identificador
`ic`

#### Descrição
Projetos de Iniciação Científica e Tecnológica (ICT) do IFBA submetidos no âmbito do Programa de Monitoramento de Indicadores da PRPGI — Plataforma Nilo Peçanha (PNP/SETEC/MEC). Contém dados projeto-a-projeto por ciclo anual.

#### Origem
- **Sistema de origem**: Google Sheets (planilha compartilhada mantida pela Coordenação de IC)
- **Forma de extração**: Download manual no formato `.xlsx` pela Coordenação de IC/PRPGI
- **Responsável**: PRPGI/IFBA — Coordenação de Iniciação Científica

#### Formato e estrutura
- **Formato**: `.xlsx` (Excel)
- **Arquivo**: `Projetos de Iniciação Científica _ Tecnológica - PNP-SETEC_MEC.xlsx`
- **9 sheets** no total:

| Sheet | Conteúdo |
|---|---|
| `DadosGlerais-ICT-IFBA` | Sumário geral: total de projetos por ano e por modalidade |
| `Ciclo 2025-2026` | Projetos do ciclo 2025-2026 |
| `Ciclo 2024-2025` | Projetos do ciclo 2024-2025 |
| `Ciclo 2023-2024` | Projetos do ciclo 2023-2024 |
| `Ciclo 2022-2023` | Projetos do ciclo 2022-2023 |
| `Ciclo 2021-2022` | Projetos do ciclo 2021-2022 |
| `Ciclo 2020-2021` | Projetos do ciclo 2020-2021 |
| `Ciclo 2019-2020` | Projetos do ciclo 2019-2020 |

#### Estrutura das sheets `Ciclo`

| Índice | Coluna | Descrição | Exemplo |
|---|---|---|---|
| 0 | Nº | Número sequencial | `1` |
| 1 | Orientador | Nome do orientador | `Fulano de Exemplo` |
| 2 | Bolsista | Nome do bolsista | `Beltrana de Amostra` |
| 3 | Curso do bolsista | Curso do bolsista | `Engenharia de Alimentos` |
| 4 | Campus | Código ou nome do campus | `SSA`, `Salvador` |
| 5 | Título | Título do projeto | `Título do projeto` |
| 6 | Área do conhecimento | Grande área CNPq | `Engenharias` |
| 7 | Modalidade | Programa de IC | `PIBIC`, `PIBITI`, `PIBIC-EM` |
| 8 | Titulação do orientador | Doutorado, Mestrado | `Doutorado` |
| 9 | Progresso | Status do projeto | `Em andamento`, `Concluído` |
| 10 | Fomento | Agência/Programa de fomento | `FAPESB`, `CNPq` |

#### Modalidades
- `PIBIC` — Programa Institucional de Bolsas de Iniciação Científica
- `PIBIC-Af` — PIBIC Ações Afirmativas
- `PIBIC-EM` — PIBIC Ensino Médio
- `PIBITI` — Programa Institucional de Bolsas de Iniciação em Desenvolvimento Tecnológico e Inovação
- `PIBITI-EM` — PIBITI Ensino Médio
- `PIBIC-EM-AF` — PIBIC Ensino Médio Ações Afirmativas

#### Período e volume
- **Registros**: ~1.333 projetos individuais
- **Período**: Ciclos 2019–2020 a 2025–2026
- **Distribuição**: ~200 a ~900 projetos por ciclo (crescente ao longo dos anos)

#### Frequência de atualização
Anual, conforme preenchimento dos ciclos na planilha compartilhada.

---

### 2.5 INPI (pePI) — Propriedade Intelectual

#### Origem

Robô `scraper-INPI` (repositório irmão), que consulta a Busca de Propriedade
Intelectual do INPI em `busca.inpi.gov.br/pePI`. A sessão é anônima: o pePI não
pede credencial para consultar.

**Esta fonte substituiu o Lattes na aba Inovação em agosto de 2026.** Antes, o
array `inovacao` vinha da planilha `Registros e Patentes` do SUAP, ou seja, do
que cada pesquisador declarava no próprio currículo. Eram 988 registros contra
os ~160 que o INPI conhece no CNPJ da instituição: a maioria era propriedade
intelectual de outra titularidade — do próprio pesquisador, de um vínculo
anterior, ou de depósito que não se formalizou.

A busca roda com dois CNPJs, porque as patentes antigas continuam registradas no
nome anterior da instituição:

| CNPJ | Instituição |
|---|---|
| 10.764.307/0001-12 | IFBA |
| 13.941.232/0001-96 | CEFET-BA (nome anterior) |

#### As quatro bases

| Base | Servlet e parâmetros | Volume (ago/2026) |
|---|---|---|
| Patentes | `PatenteServletController`, `Action=SearchAvancado`, `CpfCnpjDepositante` | 20 IFBA + 1 CEFET-BA |
| Programas de computador | `ProgramaServletController`, `Action=SearchBasico`, `Coluna=CpfCnpjTitularPrograma`, `FormaPesquisa=expExata` | 130 IFBA |
| Desenhos industriais | `DesenhoServletController`, `Action=SearchAvancado`, `CpfCnpjDepositante` **e** `Action=SearchBasico`, `Coluna=NomeDepositante` | 5 (união das duas buscas) |
| Marcas | `MarcasServletController`, fluxo de duas etapas (abaixo) | 1 IFBA + 3 CEFET-BA |

#### Particularidades do pePI

Cada uma custou uma sessão de depuração; todas estão tratadas em
`scraper-INPI/src/`.

- **Codificação ISO-8859-1.** Decodificar como UTF-8 quebra os acentos dos
  nomes, e é por nome que o campus do autor é resolvido.
- **Erro com HTTP 200.** O pePI devolve `Erro: java.lang.NullPointerException` e
  `Erro: java.sql.SQLException` no corpo, com status 200. `src/sessao.js` lê o
  corpo, não o status.
- **Formulário completo obrigatório.** As buscas avançadas de patente e de
  desenho lançam `NullPointerException` se qualquer campo faltar. Os 17 campos
  da patente e os 13 do desenho vão juntos, vazios inclusive.
- **Uma sessão por base.** O pePI guarda a busca corrente na sessão, e o estado
  vaza: a segunda etapa da busca de marcas devolve 403 numa sessão que já serviu
  outra base, e uma sequência longa de páginas de detalhe fez a busca seguinte
  devolver zero. Zero é indistinguível de "não há registro", então a coleta saía
  pela metade sem erro. Daí também os pisos de `MINIMO_ESPERADO`.
- **Marcas: busca por titular fora do menu.** `Pesquisa_titular.jsp` só aparece
  no menu de dentro da página de detalhe de uma marca. A etapa 1
  (`Action=searchNome`, `tipoPesquisa=BY_CNPJ_NOME`) devolve a lista de
  *titulares*; a etapa 2 (`Action=searchMarca&pos=N`) devolve as marcas daquele
  titular.
- **Desenhos: duas buscas.** O formulário avançado aceita CNPJ, mas o INPI
  deixou esse campo vazio nos registros antigos — por CNPJ vem 1, por nome vêm
  5. As duas buscas se unem pelo número do pedido, e a busca por nome exige a
  guarda IFBA ≠ IFBaiano sobre o titular da página de detalhe (§6.2).
- **Código INID nos rótulos.** A ficha de patente escreve `(73) Nome do
  Titular:` e a de programa escreve `Nome do Titular:`. `src/parse.js` remove o
  número, senão nenhum autor de patente é encontrado.
- **Página de detalhe é a única fonte dos autores.** A lista de resultados traz
  só número, data e título. São ~160 páginas de detalhe por coleta, uma a cada
  1,5 s.

#### Bases que o INPI não permite consultar

| Base | Motivo |
|---|---|
| Topografia de circuitos integrados | O próprio INPI responde: "no momento não há Consulta para a base de Topografia de Circuitos Integrados" |
| Contratos de transferência de tecnologia | `ContratoSearchBasico.jsp` exige login com usuário e senha; não tem acesso anônimo |

Nenhuma das duas tinha registro no dashboard, então nada se perdeu.

#### Atribuição de campus

O INPI dá o titular (a instituição) e os autores (pessoas), **nunca o campus**.
`scripts/refresh-inovacao.js` resolve numa cascata de quatro níveis:

| Nível | Como | Resultado |
|---|---|---|
| 0 | O número INPI está no `nit-estrutura.json` (§2.6) | Todos os registros do ativo recebem a estrutura do NIT; os níveis 1 e 2 dão só o `Servidor` |
| 1 | O número INPI casa com o registro declarado no Lattes | Herda `campus` e `Servidor` |
| 2 | O nome do autor casa com a base do SUAP | Resolve o SIAPE e o campus |
| 3 | Nenhum dos dois | O campo `campus` não é emitido |

No nível 3 o registro some do mapa e da tabela por campus, mas continua nos
gráficos de evolução e no KPI. **Não invente um código como `NA`**:
`CODIGOS_VALIDOS` em `scripts/validate-data.js` o recusaria.

O único KPI da aba é "Total de Registros Ativos (PI)" (nov/2026). Ele exclui os
registros com `Inativo: true`, que `refresh-inovacao.js` grava nos ativos que o
NIT marcou como `Inativo` (§2.6). O INPI só informa a situação das marcas, por
isso a situação de patentes, programas e desenhos vem da planilha do NIT. Um
ativo fora da planilha conta como ativo. Os gráficos, o mapa e a tabela mostram
também os inativos.

Um registro com vários autores vira **um registro por autor**, o mesmo fan-out
de coautoria de `build.js`. É o que mantém o KPI "p/ Servidor" correto.

Sem o nível 0, cada registro levava o campus do seu autor, e um ativo com
autores de campi diferentes contava em todos eles: os 161 ativos somavam 190 no
mapa. Com o nível 0, cada ativo fica numa estrutura só. O `inpi-campus.json`
continua com o campus dos autores, para a cascata valer sozinha se o NIT sair.

#### `inpi-campus.json` — por que existe

Os níveis 1 e 2 dependem de `dados/scraper-SUAPCNPQ/`, que é gitignored e não
existe no runner do GitHub Actions. Pior: **o nível 1 se apaga sozinho**, porque
a primeira execução substitui exatamente os registros do Lattes que ele
consultava.

Por isso o resultado da cascata é gravado em `inpi-campus.json`, versionado.
Quando `dados/` está por perto, `refresh-inovacao.js` resolve a cascata e
atualiza o mapa; quando não está, ele lê o mapa. O CI cai sempre no segundo
caso. O arquivo guarda apenas número INPI → código do servidor → campus, que o
`data.json` já publica.

#### LGPD

O CSV que o robô produz traz `titular` e `autores` por extenso. **Ele não é
versionado**, e os nomes servem só para resolver o SIAPE dentro do
`refresh-inovacao.js`. `conferirLGPD()` recusa qualquer valor com espaço ou
letra acentuada nos campos de `inovacao` — a assinatura de um nome próprio.

#### Inventores com o campus de cada pessoa

`scripts/inventores-inpi.js <inpi.csv>` gera uma planilha local,
`dados/inpi/inventores-<data>.xlsx`, com uma linha por inventor ou autor de cada
registro. O campus é o da pessoa, não o do ativo. O nome do INPI é comparado com
o Lattes do SUAP (`scraper-SUAPCNPQ/` e `old/`), os membros dos grupos do DGP
(`data-groups.json`), os alunos de pós-graduação e os orientadores e bolsistas
de IC. A comparação aceita o nome inteiro ou, quando o INPI abrevia um
sobrenome, o prenome e o último sobrenome de uma pessoa só. Uma pessoa aparece
em planilhas Lattes de vários campi porque a planilha de um campus lista os
coautores de outros; vale o campus mais frequente, e a coluna `Conferir` marca
os casos em que ele tem menos de 60% das ocorrências.

Quem não casa com as bases locais é buscado pelo nome completo no SUAP, com
`scripts/buscar-inventores-suap.js <inventores.xlsx>` (comando `suap`, só de
leitura; busca autorizada pelo usuário em 16/11/2026). A lista de servidores dá
o campus pela lotação; a de alunos, pelo campus do curso. Só conta o resultado
cujo nome normalizado é igual ao do INPI. O resultado fica em
`dados/inpi/suap-busca.json`, e `inventores-inpi.js` o lê como mais uma fonte.

Primeira coleta (16/11/2026): 184 registros e 375 pessoas distintas. As bases
locais acharam 194; a busca no SUAP achou mais 116 (6 servidores e 110 alunos,
a maioria já formada ou com curso concluído). Ficaram 65 sem campus, em geral
coautores de fora do IFBA. Todos os 160 registros com autor têm pelo menos uma
pessoa com campus. As marcas não têm inventor, e 19 programas antigos
(2011–2018) vêm do INPI sem autor.

A planilha e o cache do SUAP têm nomes, SIAPE e matrículas e ficam em `dados/`,
fora do git.

#### Card "Alunos Inventores"

`inventores-inpi.js` grava também `inpi-alunos.json` (versionado): número INPI
→ pseudônimos dos alunos entre os inventores. Aluno é a pessoa achada com
vínculo de aluno, estudante ou bolsista e sem SIAPE; quem tem SIAPE conta como
servidor. O pseudônimo vem de `pseudonymize()` sobre o nome normalizado, o
mesmo tratamento dos bolsistas de IC, e serve só para contar alunos distintos.
O script exige o salt e para se não o encontrar.

`refresh-inovacao.js` copia a lista para o campo `Alunos` de cada registro do
ativo, e o card conta os pseudônimos distintos nos registros do filtro. O
arquivo versionado existe pelo mesmo motivo do `inpi-campus.json`: o CI não tem
`dados/` nem acesso ao SUAP. Para atualizar, rode `inventores-inpi.js` (e, se
houver nomes novos, `buscar-inventores-suap.js`) e depois `refresh-inovacao.js`.

#### Exportação para validação

O botão "Exportar para Excel" da aba chama `exportarInovacao()` (`src/export.js`).
A aba `Registros` tem uma linha por número INPI do filtro, com tipo, base do
pePI, ano de depósito, campus, ativo e número de alunos inventores. A capa
repete os dois cards e diz como pesquisar cada número no pePI. Assim, um
pesquisador de fora confere cada registro na fonte. O arquivo não traz SIAPE nem
pseudônimo.

#### Frequência de atualização

Mensal, pelo workflow `.github/workflows/refresh-inovacao.yml` (dia 1, 07:00
UTC), ou à mão por `workflow_dispatch`. O robô roda igual na máquina local, e o
CSV vale o mesmo nos dois caminhos.

**O workflow depende do segredo `SCRAPER_INPI_TOKEN`.** O `scraper-INPI` é um
repositório privado e este é público, então o `GITHUB_TOKEN` padrão não alcança
o checkout. É preciso um Personal Access Token com leitura em
`prof-davifr/scraper-INPI`, guardado nos segredos deste repositório. Sem ele o
passo de checkout falha com "Repository not found" — e é só isso que quebra: a
coleta local continua valendo.

---

### 2.6 Planilha do NIT — Estrutura dos Ativos de Propriedade Intelectual

#### Origem

Planilha `preenchimento_NIT.xlsx`, preenchida pelo setor da PRPGI responsável
pela propriedade intelectual e recebida em 30/09/2026. Fica em
`dados/nit/` (gitignored).

**É a única fonte que diz a que campus pertence cada ativo.** O INPI nunca
informa campus, e a cascata de `refresh-inovacao.js` (§2.5) só o deduz pelo
Lattes ou pelo nome do autor.

#### O que entra no repositório

Só a aba `ativos_pesquisa`, e só três colunas dela, mais o número. `scripts/extrair-nit.js`
gera `nit-estrutura.json` (versionado), com uma entrada por número INPI:

| Campo | Coluna da planilha | Observação |
|---|---|---|
| chave | `num_inpi_ativo_pesq` | só os dígitos, igual ao `dedupKey` de `inovacao` |
| `tipo` | `tipo_ativo_pesq` | |
| `situacao` | `sit_registro_ativo_pesq` | Ativo, Inativo, Pedido em análise |
| `estrutura` | `estrutura` | valor bruto, como o setor escreveu |
| `campus` | `estrutura` | código do painel; ausente quando a célula não traz campus |

O campo `situacao` decide o KPI de ativos: `Inativo` grava `Inativo: true` nos
registros do ativo em `data.json` (§2.5). Em nov/2026 eram quatro: as três marcas
do CEFET-BA e o modelo de utilidade 90027523 (SSA, 2010).

Conversões: `FSA`→`FS` e `VDC`→`VC` (via `normalizeCampusCode`), `Seabra`→`SEA`.
`REI` (Reitoria) fica como está, porque já é código válido no painel. Três marcas
trazem `INDEFERIDA` ou `ARQUIVADO` na coluna de estrutura e ficam sem `campus`.

Para atualizar, depois de receber uma planilha nova:

```bash
node scripts/extrair-nit.js dados/nit/<planilha>.xlsx
```

#### O que fica fora

As outras abas não entram no repositório nem no painel:

| Aba | Conteúdo | Motivo |
|---|---|---|
| `producao_intelectual` | 4.117 produções de 2025 | CPF e matrícula; repete o Lattes |
| `projetos_pesquisa` | 913 projetos | nome do orientador |
| `pessoas_envolvidas_projeto_76e8` | 1.773 participantes | CPF, nome, matrícula |
| `_listas` | listas de valores do formulário | sem dado |

#### Volume e conferência (out/2026)

- 161 ativos: 131 programas de computador, 19 patentes de invenção, 2 modelos de
  utilidade, 5 desenhos industriais, 4 marcas.
- Os 161 números coincidem com os 161 do INPI no `data.json`.
- Campus: 119 coincidiam com a cascata por autor, 35 divergiam, 4 o painel não
  atribuía e 3 a planilha não atribui.

**Desde out/2026 a planilha é o nível 0 da cascata de campus** (§2.5). Nos
casos de divergência, prevalece a estrutura do NIT. Ativos distintos por
estrutura, antes e depois:

| Estrutura | Antes | Depois |
|---|---:|---:|
| SSA | 65 | 78 |
| VAL | 16 | 16 |
| LF | 28 | 14 |
| SF | 9 | 10 |
| FS | 16 | 7 |
| REI | 1 | 7 |
| CAM | 11 | 6 |
| SAM | 1 | 5 |
| ILH | 3 | 4 |
| VC | 2 | 4 |
| EUN | 5 | 3 |
| SEA | 2 | 2 |
| IRE | 3 | 1 |
| EC | 1 | 1 |
| JAC | 10 | 0 |
| BAR | 6 | 0 |
| BRU | 3 | 0 |
| JAG | 1 | 0 |
| sem campus | 7 | 3 |
| **soma** | **190** | **161** |

### 2.7 SUAP — Titulação dos Servidores

#### Origem

Pedido da PRPGI de 10/12/2026: a qualificação do corpo docente e dos técnicos
administrativos (quantos doutores, mestres, especialistas). O levantamento
começou como projeto à parte (`servicos-tecnologicos/PRPGI/docentes-titulacao`,
lista nominal com link do Lattes para a PRPGI) e a mesma lógica de coleta passou
para este repositório, para a aba **Qualificação** (nome interno `titulacao`).

#### Coleta — `scripts/coletar-titulacao.js`

Duas fontes, as duas só de leitura, pelo comando `suap`:

1. **API `v2/rh/servidores/`** — servidores com vínculo: categoria, cargo,
   campus, link do Lattes. Não traz a titulação.
2. **Lista de servidores do admin** (`admin/rh/servidor/`), filtrada por
   categoria (`docente`, `tecnico_administrativo`) e por titulação
   (`?titulacao__id__exact=<código>`). A tela não mostra esse filtro, mas o
   endereço aceita. Os 38 códigos vêm do select da tela
   `cnpq/busca_por_titulacao/` e estão em `scripts/titulacao-suap.js`.

O cruzamento é pela matrícula SIAPE. Entram os servidores das duas categorias
sem data de fim de serviço; aposentados ficam de fora. Cerca de 250 requisições
(o SUAP limita a 1000 por dia). As respostas ficam em
`dados/scraper-SUAPTitulacao/cache/<data>/`; uma segunda rodada no mesmo dia
não repete requisições.

Saída: `dados/scraper-SUAPTitulacao/servidores_titulacao_<AAAA-MM-DD>.json`,
uma linha por servidor com matrícula, categoria, campus, cargo, código da
titulação e se há link do Lattes. Sem nome e sem e-mail. Fica em `dados/`.

#### Regras de contagem (`scripts/titulacao-suap.js`)

- A titulação é a do cadastro do SIAPE mostrado no SUAP.
- O RSC muda a retribuição, não o título: Mestre+RSC-III → Mestrado,
  Pós-graduação+RSC-II → Especialização, Graduação+RSC-I → Graduação.
- Pós-doutorado → Doutorado.
- Aperfeiçoamento e especialização de nível médio → Ensino médio ou técnico.
- **Outra**: registro do SIAPE que não é nível de escolaridade (cursos de
  qualificação de 180 h e outros). **Sem registro no SUAP**: servidor ativo sem
  titulação — 47,7% dos substitutos em 10/12/2026.
- Vínculo pelo cargo: `SUBSTITUTO` → Substituto, `VISITANTE` → Visitante, o
  resto → Efetivo.
- Campus: `normalizeCampusCode` (FSA→FS, PAF→PA, PSG→PS, VDC→VC). A Reitoria
  fica como `REI`, unidade própria — somá-la a Salvador poria 206 técnicos
  administrativos da Reitoria no campus. Código fora de `CODIGOS_VALIDOS` sai
  sem `campus` e entra só no total do IFBA.

#### Build e `data.json`

`npm run build` lê o JSON mais novo da pasta (`selecionarTitulacaoJson`) e
grava em `titulacao` só contagens:

```json
{ "categoria": "Docente", "vinculo": "Efetivo", "titulacao": "Doutorado",
  "campus": "SSA", "servidores": 206, "comLattes": 204 }
```

A data da coleta vai para `meta.titulacaoColetadaEm`. Sem coleta em `dados/`
(máquina nova), o build preserva o array publicado (`preservarTitulacao`).

#### Volume e conferência (10/12/2026)

2.396 docentes (1.811 efetivos, 585 substitutos) e 1.166 técnicos
administrativos, em 311 grupos. Os números da aba coincidem com o Quadro 1
enviado à PRPGI: 673 doutores (28,1%), 971 mestres (40,5%).

#### Frequência de atualização

Mensal, pela coleta automática (§2.1.1, fonte `titulacao`). Manual:

```bash
node scripts/coletar-titulacao.js && npm run build
```

#### Lançamento

A aba entra no site em 2027, numa data ainda não marcada: o lançamento de
23/12/2026 foi adiado, e a aba mudou de nome, de Titulação para Qualificação.
Até a data, o botão, o painel e os trechos da metodologia têm `hidden` no
`index.html`, e `liberarAbaTitulacao()` (`src/titulacao.js`) os mostra só depois
dela. Com `TITULACAO_LANCAMENTO = null`, a aba fica oculta no site. Em
`localhost` a aba aparece sempre. O `data.json` já traz o array antes da data,
mas são só contagens.

---

## 3. Pipeline de Build (`scripts/build.js`)

### 3.1 Fluxo Geral

```
                    ┌─────────────────────────┐
                    │     dados/              │
                    │  (arquivos brutos)       │
                    └──────┬──────────────────┘
                           │
               ┌───────────┼───────────┐
               v           v           v
        ┌──────────┐ ┌──────────┐ ┌──────────┐
        │ .xlsx    │ │ .csv     │ │ .xlsx IC │
        │(Lattes)  │ │(DGP+Pos)│ │ (ic/)    │
        └────┬─────┘ └────┬─────┘ └────┬─────┘
             │            │            │
             v            v            v
        ┌─────────────────────────────────────┐
        │       scripts/build.js              │
        │  parseCSV / XLSX.readFile           │
        │  SHEET_MAP / campusMap              │
        │  desduplicação / normalização       │
        └────────────────┬────────────────────┘
                         │
                         v
              ┌─────────────────────┐
              │     data.json       │
              │  (dashboard leve)   │
              │  ~31 MB             │
              └─────────────────────┘
                         │
                         v
              ┌─────────────────────┐
              │  data-groups.json   │
              │  (relatório DGP)    │
              │  ~63 MB             │
              └─────────────────────┘
```

### 3.2 Etapas Detalhadas

#### Etapa 1: Escaneamento de Arquivos
- Função `findFiles(dir, extension)` — recursão em subdiretórios
- Ignora arquivos de lock (prefixo `.~lock`)
- Separa XLSX e CSV
- Só lê como Lattes as planilhas de `scraper-SUAPCNPQ/` e `old/` (`isLattesXls`). As outras são listadas e ignoradas — antes, `dados/preenchimento_NIT.xlsx` virava o campus `PREENCHIMENTO_NIT` e o build abortava

#### Etapa 2: Seleção do CSV DGP
- Função `selectDgpGroupsCsvFiles`
- Critérios: nome começa com `coletor`, não contém `_old`
- Entre múltiplos válidos: seleciona o mais recente (por `mtime`)
- Demais CSVs DGP são ignorados no processamento

#### Etapa 3: Processamento XLSX (Lattes)
- Leitura com `XLSX.readFile(filePath)`
- Mapeamento de sheets via `SHEET_MAP` (suporta lowercase e Title Case)
- Para cada linha:
  - Extração de `Ano` para determinar `minYear`/`maxYear`
  - Extração de ID(s) de servidor via regex `/\((\d{7,})\)/g` (multiautoria)
  - Geração de `dedupKey`: título normalizado (NFD + lowercase + sem não-alfanuméricos, 150 chars)
  - Expansão: um registro por servidor (multiautoria)
  - Campos preservados: `Ano`, `Tipo`, `campus`, `dedupKey`, `Servidor`, `Estrato`

#### Etapa 4: Processamento CSV (DGP + Pós)
- Parse com `parseCSV`: trata campos quoted, vírgulas internas, aspas escapadas
- Normalização de cabeçalhos: NFD + lowercase + sem acentos
- **Pós-graduação**: extração de ano/semestre, inferência de categoria, simplificação de curso, normalização de campus, filtro de registros inválidos
- **Grupos DGP**: mapeamento de 11 campos, normalização de `Unidade`

#### Etapa 5: Processamento XLSX (IC)
- Leitura separada do arquivo em `dados/ic/`
- Para cada sheet `Ciclo YYYY-YYYY`:
  - Extração do ano do nome da sheet
  - Leitura `header: 1` (array de arrays), dados da linha 3 em diante
  - Colunas: 0=Nº, 1=Orientador, 2=Bolsista, 3=Curso, 4=Campus, 5=Título, 6=Área, 7=Modalidade, 8=Titulação, 9=Progresso, 10=Fomento
  - Normalização de campus:
    1. Tenta código direto (2-3 letras, ex: `SSA`)
    2. Override de códigos não-padrão (`REI`→`SSA`, `PAF`→`PA`)
    3. Mapeia nome de cidade via `campusMap` (~40 entradas)

#### Etapa 6: Geração de data.json
- Estrutura final com metadados + 8 arrays de dados
- Nulos removidos via `JSON.stringify` com `replacer`

#### Etapa 7: Geração de data-groups.json (separado)
- Re-processamento dos XLSX com extração detalhada de nomes de servidores
- Construção de índices `servidorIdToName` / `servidorNameToId`
- Resolução de nomes de pesquisadores DGP via fuzzy match (NFD + lowercase)
- Vinculação membro do grupo → ID Lattes

### 3.3 Tratamento de Erros

| Situação | Comportamento |
|---|---|
| Arquivo XLSX corrompido | `console.warn` e continua com os demais |
| CSV sem cabeçalho esperado | Linhas mapeadas com campos vazios |
| Sheet sem mapeamento no SHEET_MAP | Ignorada silenciosamente |
| Registro sem `matricula` ou `Ano` | Filtrado (não entra no resultado) |
| Campus não reconhecido (IC) | Registro descartado |
| `fs.statSync` falha | `createdAt`/`modifiedAt` como `null` |

---

## 4. Fluxo de Dados: Fonte → Frontend

### 4.1 Arquitetura de Apresentação

```
data.json (estático, servido pelo GitHub Pages)
       │
       ▼
fetch('data.json') ← Cache API (stale-while-revalidate)
       │
       ▼
STATE.raw.* (8 arrays: bibliografica, tecnica, inovacao,
             concluidas, andamento, grupos, posgraduacao, ic)
       │
       ▼
processData()  ← acionado por mudanças nos filtros
       │
       ▼
STATE.filtered.*
       │
       ├── renderKPIs*()       → HTML em .kpi-grid
       ├── renderCharts*()     → Chart.js em <canvas>
       ├── renderGenericMap()  → Leaflet em .map-container
       └── generateTable*()    → HTML table em .table-container
```

### 4.2 Cache Stale-While-Revalidate
1. Abre Cache API (`caches.open('dashboard-prpgi-v1')`)
2. Se cache hit: exibe dados, dispara fetch assíncrono para validar
3. Se cache miss: fetch normal, armazena no cache
4. Se Cache API indisponível: fallback para fetch direto

### 4.3 Renderização por Aba

| Aba | Dados | KPIs | Gráficos | Mapa |
|---|---|---|---|---|
| Produção Científica | `bibliografica` | Total, artigos, livros | Evolução, Qualis | Geográfico |
| Produção Técnica | `tecnica` | Total, apresentações, cursos | Evolução, tipos | Geográfico |
| Inovação | `inovacao` | Total de registros | Evolução (2), tipos | Geográfico |
| Grupos de Pesquisa | `grupos` | Status, médias | Evolução combinada, áreas | Geográfico |
| Pesquisadores | `grupos` + `bibliografica` + `tecnica` + orientações | Totais, densidade | Evolução, campus, área | Geográfico |
| Orientações | `concluidas` + `andamento` | Total, concluídas, andamento | Evolução (2), nível | Geográfico |
| Pós-Graduação | `posgraduacao` | Por categoria/status | Coortes, risco, campus | — |
| Iniciação Científica | `ic` | Total, modalidades | Evolução, modalidade, área | Geográfico |

---

## 5. Mapeamento de Campus

### 5.1 Tabela de Correspondência

| Código | Cidade | Coordenadas (lat, lon) |
|---|---|---|
| BAR | Barreiras | -12.1528, -44.9900 |
| BRU | Brumado | -14.2045, -41.6663 |
| CAM | Camaçari | -12.6975, -38.3241 |
| CFO | Campo Formoso | -10.5100, -40.3200 |
| EC | Euclides da Cunha | -10.5085, -39.0150 |
| EUN | Eunápolis | -16.3720, -39.5815 |
| FS | Feira de Santana | -12.2666, -38.9666 |
| ILH | Ilhéus | -14.7889, -39.0494 |
| IRE | Irecê | -11.3040, -41.8557 |
| JAC | Jacobina | -11.1818, -40.5181 |
| JAG | Jaguaquara | -13.5283, -39.9713 |
| JEQ | Jequié | -13.8580, -40.0830 |
| JUA | Juazeiro | -9.4124, -40.5055 |
| LF | Lauro de Freitas | -12.8967, -38.3286 |
| PA | Paulo Afonso | -9.4005, -38.2163 |
| PIS | Polo de Inovação Salvador | -12.9714, -38.5014 |
| PS | Porto Seguro | -16.4442, -39.0644 |
| SAJ | Santo Antônio de Jesus | -12.9680, -39.2618 |
| SAM | Santo Amaro | -12.5445, -38.7135 |
| SEA | Seabra | -12.4187, -41.7702 |
| SF | Simões Filho | -12.7844, -38.4025 |
| SSA | Salvador | -12.9714, -38.5014 |
| UBA | Ubaitaba | -14.2255, -39.3245 |
| VAL | Valença | -13.3700, -39.0730 |
| VC | Vitória da Conquista | -14.8661, -40.8394 |

### 5.2 Mapas de Normalização por Fonte

#### Para IC (nomes de cidade → código)
Fonte `scripts/build.js` — usado nas sheets de ciclo do IC e na pós-graduação. Suporta variantes com e sem acentos, ortografia alternativa.

#### Para DGP (Unidade → código)
Fonte `script.js` — função `filterGroupsCampus`: a string `Unidade` (ex: `"IFBA - Salvador"`) é comparada via `includes()` com os nomes de cidade mapeados em `CAMPUS_TO_CITY`.

#### Overrides de Códigos IC
| Código bruto | Mapeado para | Motivo |
|---|---|---|
| `REI` | `SSA` | Reitoria (em Salvador) |
| `PAF` | `PA` | Variação de Paulo Afonso |

### 5.3 Discrepância Conhecida
O arquivo `tests/helpers/browserEnv.js` mapeia `UBA` para `"UBATÃ"` enquanto `src/script.js` usa `"UBAITABA"`. A divergência deve ser reconciliada.

---

## 6. Regras de Negócio

### 6.1 Desduplicação

| Fonte | Chave | Método |
|---|---|---|
| Lattes (todas as abas) | `dedupKey` | Título normalizado: NFD + lowercase + remove acentos + remove não-alfanuméricos + substring(0,150) |
| Pós-graduação | `matricula` | Matrícula do aluno |
| Grupos DGP | — | Sem desduplicação (cada grupo é único) |
| IC | — | Sem desduplicação (cada projeto é único) |

**Comportamento**: toggle "Desduplicar" (ativo por padrão) no frontend. Quando ativo, registros com mesma `dedupKey` são contados apenas uma vez.

**Impacto da multiautoria**: Uma produção com 3 autores gera 3 registros com o mesmo `dedupKey`. Com desduplicação ativa, conta como 1 produção.

### 6.2 Filtro IFBA vs IFBaiano

IMPORTANTE: IFBA e IFBaiano são instituições distintas. O dashboard cobre exclusivamente o **IFBA** (Instituto Federal da Bahia). Qualquer integração de nova fonte DEVE verificar se o campo `Instituição` contém `"IFBA"`.

### 6.3 Métricas Relativas (p/ Servidor)

Toggle "p/ Servidor" que divide as métricas pelo número de pesquisadores ativos únicos:
- **Divisor**: total de IDs distintos de `Servidor` (Lattes) no período/campus selecionado
- **Aplicado em**: KPIs, tabelas, valores dos mapas
- **Fórmula**: `valor / totalPesquisadoresAtivos`
- **No mapa**: divisão por campus (pesquisadores ativos *daquele campus*)

### 6.4 Coortes Maduras (Pós-Graduação)

> **Onde estas regras valem (set/2026).** As seções 6.4 e 6.5 descrevem a
> metodologia de ciclos da PNP, que saiu do painel principal em 02/09/2026 e
> passou a viver na página **Pós-Graduação Validação**
> (`pos-validacao-f85b5515.html`, não listada, com senha). O código congelado
> está em `src/pos-validacao.js`.
>
> A aba Pós-Graduação do painel principal **não usa mais estas regras**. Ela
> mostra indicadores gerais: alunos e cursos por campus, programas com mais
> alunos, ingressos por ano e situação. As dezesseis situações do SUAP entram em
> cinco grupos (Matriculado, Concluinte, Aperfeiçoado, Evadido, Outros) por
> `POSGRAD_SITUACAO_BUCKET`, em `src/posgraduacao.js`. Ver `CLAUDE.md`, seção
> "Second page: Pós-Graduação Validação".

Regra que define se uma coorte (período de ingresso) já atingiu maturidade para avaliação de desfecho.
A referência "hoje" é o **período (ano+semestre) mais recente presente nos dados** (ex.: 2026.1).
A comparação é feita em **meses**, com granularidade de semestre (`ano*12 + (semestre-1)*6`):

| Categoria | Prazo esperado | Coorte madura se |
|---|---|---|
| Mestrado | 24 meses | `referência − ingresso >= 24 meses` |
| Doutorado | 48 meses | `referência − ingresso >= 48 meses` |
| Especialização | **18 meses** (Resolução CNE/CES nº 1/2018 — prazo padrão lato sensu) | `referência − ingresso >= 18 meses` |
| Outros | 24 meses | `referência − ingresso >= 24 meses` |

Observações:
- Antes de ago/2026 a maturidade era calculada por ano inteiro (`ano_atual - ano`),
  o que não distinguia 18 meses de 24 meses.
- Registro sem `semestre` assume semestre 1.

Ativo por padrão. Quando desativado, todas as coortes são exibidas.

### 6.5 Classificação de Situação (Pós-Graduação)

| Situação original | Bucket normalizado |
|---|---|
| Matriculado (coorte madura) | Pendência Ativa |
| Matriculado (coorte não madura) | Em Fluxo Regular |
| Concluído | Concluído |
| Cancelado, Desligado, Evasão, Abandono, Falecido | Evasão/Desligamento |
| Demais | Outros |

### 6.6 Agregação de Categorias Pequenas

Nos gráficos de evolução e pizza, categorias com <2% do total são agregadas em "Outras" (ou fundidas com categoria "Outras" já existente). Aplicado a:
- Produção Científica (tipos bibliográficos)
- Produção Técnica (tipos)
- Inovação (tipos)
- IC (áreas do conhecimento)

### 6.7 Definição de Pesquisador Ativo

Servidor do IFBA com ao menos um registro em qualquer das bases Lattes (bibliográfica, técnica, orientações concluídas ou em andamento) dentro do período/campus selecionado. Identificado pelo código do servidor, um pseudônimo de 16 caracteres que preserva a contagem de pessoas distintas e não revela o SIAPE.

---

### 6.8 Nome Canônico de Programa (Pós-Graduação)

O SUAP não tem cadastro único de curso. Cada campus digita o nome do programa do
seu jeito, e o mesmo curso chega em muitas grafias. Em setembro de 2026 eram
**60 nomes distintos para 27 programas**. Exemplos reais do mesmo programa
nacional de Ensino de Ciências:

```
C10 - Especialização em Ensino de Ciências - Anos Finais ... - "Ciência e Dez!"
Curso de Pós-Graduação Lato Sensu em Ensino de Ciências: Ciência é 10
Especialização em Ensino em Ciências: Ciências é Dez
Curso de Especialização em Ensino de Ciências: Séries Finais do Ensino Fundamental
```

Tirar acento e pontuação não resolve: o que muda é a redação inteira. Por isso
`scripts/programas-pos.js` é um **registro**, não um normalizador. Cada entrada
declara:

| Campo | O que é |
|---|---|
| `nome` | a forma canônica, que vai para `curso` no `data.json` |
| `termos` | grupos de alternativas. Todos os grupos casam; dentro do grupo, basta um |
| `exceto` | se qualquer um aparecer, a entrada não serve |

**A ordem das entradas importa: vale a primeira que casa.** Programas
específicos vêm antes dos de termos largos — `Ensino de Ciências Naturais e
Matemática` precisa vir antes da família `Ciência é Dez!`, que contém as mesmas
palavras.

`build.js` chama `canonizarCurso()` no ramo da pós. O campo `curso` recebe o
nome canônico; `curso_original` guarda a string bruta do SUAP como prova. Um
nome fora do registro **não** derruba o build — o aluno continua no painel —,
mas o build imprime um bloco `ATENÇÃO` com os nomes, e
`tests/programas-pos.test.js` falha até a entrada existir. Sem esse guarda, a
coleta seguinte volta a partir o programa em dois, em silêncio.

A grafia canônica segue as páginas de cursos da PRPGI, consultadas em
14/09/2026:

- `https://portal.ifba.edu.br/prpgi/cursos/mestrados/`
- `https://portal.ifba.edu.br/prpgi/cursos/doutorados/`
- `https://portal.ifba.edu.br/prpgi/cursos/especializacoes/`

A PRPGI lista 5 mestrados, 1 doutorado e 31 especializações (23 presenciais e 8
a distância; duas se repetem nas listas). Nove delas ainda não têm aluno na base
e estão registradas assim mesmo, para casarem na primeira coleta que as trouxer.
O nível fica no nome canônico, embora a página o omita, e
`tests/programas-pos.test.js` prende cada grafia oficial.

Uma grafia da página não foi seguida: `Educação à Distância na Educação
Profissional e Tecnológica`. O registro escreve `a Distância`, sem crase, como
pede a norma.

A Pró-Reitoria informou quatro especializações encerradas que não estão na
página. Nenhuma tem aluno na base; entram no registro com a grafia da lista:

- Gestão de Instituições Públicas de Ensino (Salvador)
- Gestão de Tecnologias em Saúde com ênfases em: Engenharia Clínica e em Gestão
  de Equipamentos Médico-Hospitalares (Salvador)
- Técnica em Segurança, Meio Ambiente e Saúde (Salvador)
- Educação Profissional Integrada à Educação Básica na Modalidade EJA
  (Salvador/Barreiras e Eunápolis)

**O portal serve a cadeia de certificados incompleta** — só a folha, sem o
intermediário `GlobalSign RSA OV SSL CA 2018`. O `curl` e os buscadores recusam.
Não use `-k`: baixe o intermediário pela URI de AIA do próprio certificado,
junte-o ao pacote do sistema e passe em `--cacert`. A verificação passa
(`ssl_verify_result=0`).

```
openssl s_client -connect portal.ifba.edu.br:443 -servername portal.ifba.edu.br \
  </dev/null 2>/dev/null | openssl x509 -noout -text | grep 'CA Issuers'
curl -sS -o gs.crt http://secure.globalsign.com/cacert/gsrsaovsslca2018.crt
openssl x509 -inform DER -in gs.crt -out gs.pem
cat /etc/ssl/certs/ca-certificates.crt gs.pem > ca-ifba.pem
curl --cacert ca-ifba.pem https://portal.ifba.edu.br/...
```

Decisões de fusão tomadas em 04/09/2026:

- As 11 grafias do `Ciência é Dez!` são um programa só, inclusive
  `Séries Finais do Ensino Fundamental` (Seabra) e `Ciência é 10` (Brumado) —
  os dois nomes de Brumado são as turmas de 2020 e de 2025.
- As 17 grafias da `Docência na EPT` são um programa só, inclusive as sete de
  Ubaitaba que traziam `_Polo Camaçari` no nome. O campo `polo` já guarda o
  polo.
- Em 14/09/2026 a `Formação de Professor da EPT` de Eunápolis (22 alunos) saiu
  da Docência na EPT e virou `Especialização em Formação de Professores da
  Educação Profissional e Tecnológica`. A página da PRPGI lista os dois cursos
  em separado: este presencial, a Docência a distância.

## 7. Estrutura dos Arquivos de Saída

### 7.1 `data.json` (~31 MB)

```json
{
  "meta": {
    "files": ["BAR.xlsx", "BRU.xlsx", ...],
    "sourceFiles": {
      "scraper-SUAPCNPQ": ["BAR.xlsx", ...],
      "scraper-DGP": ["coletor_dgp_ifba.csv"],
      "scraper-SUAPPos": ["alunos_pos_20260415_165049.csv"],
      "ic": ["Projetos de Iniciação Científica _ Tecnológica - PNP-SETEC_MEC.xlsx"]
    },
    "sourceDates": {
      "scraper-SUAPCNPQ": { "label": "SUAP CNPq (Lattes)", "fileCount": 25, "createdAt": "...", "modifiedAt": "..." },
      ...
    },
    "campuses": ["BAR", "BRU", ..., "VC"],
    "minYear": 2000,
    "maxYear": 2026,
    "generatedAt": "2026-07-06T12:55:56.303Z"
  },
  "bibliografica": [{ "Ano": "...", "Tipo": "...", "campus": "...", "Servidor": "...", "dedupKey": "...", "Estrato": "..." }],
  "tecnica": [...],
  "inovacao": [...],
  "concluidas": [...],
  "andamento": [...],
  "grupos": [{ "Situacao": "...", "AnoFormacao": "...", "Pesquisadores": "...", "Estudantes": "...", "Tecnicos": "...", "Area": "...", "Unidade": "..." }],
  "posgraduacao": [{ "nome": "...", "matricula": "...", "curso": "...", "campus": "...", "ano": N, "semestre": N, "situacao": "...", "categoria": "..." }],
  "ic": [{ "ano": N, "campus": "...", "orientador": "...", "bolsista": "...", "modalidade": "...", "area_conhecimento": "...", "progresso": "...", "fomento": "..." }]
}
```

### 7.2 `data-groups.json` (~63 MB)

```json
{
  "grupos": [{ /* dados completos do grupo + membros resolvidos */ }],
  "producoes": {
    "bibliografica": [{ /* dados completos com nome do servidor */ }],
    "tecnica": [...],
    "inovacao": [...],
    "concluidas": [...],
    "andamento": [...]
  },
  "meta": { "generatedAt": "...", "sourceDates": {...} }
}
```

Destinado ao relatório de grupos de pesquisa (não ao dashboard principal).

---

## 8. Glossário

| Termo | Definição |
|---|---|
| **Coorte** | Conjunto de estudantes de um mesmo ano de ingresso em um programa de pós-graduação |
| **Coorte Madura** | Coorte cujo prazo esperado de conclusão já foi transcorrido conforme a modalidade |
| **Pesquisador Ativo** | Servidor com ao menos uma produção registrada no período/campus analisado |
| **Em Fluxo Regular** | Estudante matriculado dentro do prazo esperado da coorte |
| **Pendência Ativa** | Estudante matriculado além do prazo esperado da coorte |
| **Evasão/Desligamento** | Consolida: Cancelado, Desligado, Evasão, Abandono, Falecido |
| **Desduplicação** | Técnica que evita que uma mesma produção seja contada múltiplas vezes (por coautoria) |
| **DedupKey** | Chave normalizada (NFD + lowercase + sem não-alfanuméricos, 150 chars) usada para identificar produções duplicadas |
| **Multiautoria** | Uma produção acadêmica com múltiplos autores (servidores IFBA) |
| **SUAP** | Sistema Unificado de Administração Pública do IFBA |
| **DGP** | Diretório de Grupos de Pesquisa do CNPq |
| **PNP** | Plataforma Nilo Peçanha (MEC/SETEC) |
| **PIBIC** | Programa Institucional de Bolsas de Iniciação Científica |
| **PIBITI** | Programa Institucional de Bolsas de Iniciação em Desenvolvimento Tecnológico e Inovação |
| **Qualis** | Sistema CAPES de classificação de periódicos científicos (A1, A2, B1, ..., C) |

---

## 9. Manutenção e Governança

### 9.1 Onde Vivem os Mapeamentos

| Mapeamento | Arquivo | Função/Variável |
|---|---|---|
| Código de campus → Cidade | `src/shared.js` | `CAMPUS_TO_CITY` |
| Cidade → Coordenadas | `src/shared.js` | `IFBA_COORDS` |
| Cidade → Código (IC) | `scripts/build.js` | `campusMap` |
| Nome de curso da pós → Programa canônico | `scripts/programas-pos.js` | `PROGRAMAS_POS` |
| Nome de sheet → Chave interna | `scripts/build.js` | `SHEET_MAP` |
| Rótulo de fonte → Nome legível | `scripts/build.js` | `SOURCE_LABELS` |

### 9.2 Checklist para Adicionar Nova Fonte

1. Criar subdiretório em `dados/` com o nome do scraper
2. Adicionar entrada em `SOURCE_LABELS` no `scripts/build.js`
3. Implementar processamento no `main()` do `scripts/build.js`
4. Adicionar array no `result` e em `STATE.raw` no frontend
5. Verificar filtro IFBA (não IFBaiano)
6. Adicionar aba no `index.html` (botão + seção de conteúdo)
7. Adicionar funções de renderização (KPIs, charts, mapa, tabela)
8. Verificar mapeamento de campus
9. Atualizar este documento (proveniência)
10. Executar `node scripts/build.js` e `npm test`
11. Atualizar `AGENTS.md`

### 9.3 Testes Associados

| Arquivo | O que cobre |
|---|---|
| `tests/build.test.js` | `findFiles`, `parseCSV`, `getSourceKey`, `registerSourceFile`, `SHEET_MAP`, `SOURCE_LABELS`, seleção DGP |
| `tests/script.utils.test.js` | Utilitários do frontend |
| `tests/posgraduacao.test.js` | Lógica de pós-graduação |

Execute `npm test` antes de qualquer commit que altere o pipeline ou o frontend.

### 9.4 Arquivos Legacy

O diretório `dados/old/` contém 25 arquivos `.xls` (formato Excel legado, não `.xlsx`) nomeados `{CÓDIGO}-2000-2026.xls`. Foram substituídos pelos `.xlsx` em `scraper-SUAPCNPQ/` e **não são processados** pelo build atual.

---

## 10. Referências

| Recurso | Link/Observação |
|---|---|
| Repositório do projeto | https://github.com/prof-davifr/dashboard-prpgi |
| Dashboard em produção | https://prof-davifr.github.io/dashboard-prpgi/ |
| Scraper DGP (monorepo) | `PRPGI/scraper-DGP/` |
| Scraper SUAP CNPq | `PRPGI/scraper-SUAPCNPQ/` |
| Diretório de Grupos CNPq | https://dgp.cnpq.br |
| Plataforma Nilo Peçanha | https://plataformanilopecanha.mec.gov.br |
| Documentação técnica | `AGENTS.md` na raiz do projeto |
| Guia de desenvolvimento | `docs/` |
