# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Static, single-page dashboard (vanilla JS, Chart.js, Leaflet) for IFBA's PRPGI (Pró-Reitoria de Pesquisa, Pós-Graduação e Inovação), visualizing research, innovation, and postgraduate indicators. No backend — a Node ETL script (`build.js`) pre-processes raw Excel/CSV exports into static `data.json`/`data-groups.json` files consumed directly by the frontend. Deployed via GitHub Pages on push to `main`.

## ⚠️ Critical: IFBA ≠ IFBaiano

Two completely different federal institutions:
- **IFBA** = Instituto Federal de Educação, Ciência e Tecnologia **da Bahia** (Salvador HQ, ~25 campuses). **This dashboard covers only IFBA.**
- **IFBaiano** = Instituto Federal **Baiano** — separate institution (Guanambi, Catu, Itapetinga, etc.)

Any new data source integration **must** verify the `Instituição` field contains `"IFBA"` before processing. The DGP CSV pipeline in `build.js` already enforces this guard.

## Commands

- `npm run build` — process `.xlsx`/`.csv` files from `dados/` into `data.json` and `data-groups.json`
- `node scripts/refresh-inovacao.js <inpi.csv>` — **required after every build**: fills the `inovacao` array from the INPI CSV. The build leaves it empty on purpose (see below)
- `node scripts/inventores-inpi.js <inpi.csv>` — local spreadsheet (`dados/inpi/inventores-<data>.xlsx`) with every INPI inventor/author and their own campus, matched by name against Lattes (`scraper-SUAPCNPQ/` + `old/`), DGP (`data-groups.json`), SUAP Pós, IC and the SUAP name search cache. Carries names: it stays in `dados/`, never in `data.json`
- `node scripts/buscar-inventores-suap.js <inventores.xlsx>` — searches the SUAP (via the `suap` command) by full name for the inventors the local bases missed, servidores then alunos; writes `dados/inpi/suap-busca.json`. Rerun `inventores-inpi.js` afterwards
- `node scripts/coletar-titulacao.js [--cache <dir>]` — collects every active docente and técnico administrativo with their titulação from the SUAP (API + admin list filtered by titulação code, via the `suap` command); writes `dados/scraper-SUAPTitulacao/servidores_titulacao_<date>.json` (matrícula, no name). ~250 requests; refuses to write below 90% of the published total
- `npm run validate` — check the committed `data.json` (structure, campus codes, absence of personal data)
- `scripts/atualizar-suap.sh` — collects Pós-Graduação and Lattes from the SUAP through the sibling scrapers, plus Titulação through `coletar-titulacao.js`, rebuilds, tests and publishes. Run daily by `systemd/coleta-suap.timer`; each source is due after 30 days. `MAX_IDADE_DIAS=0` forces, `FONTES=pos|lattes|titulacao` narrows, `PUBLICAR=0` skips commit/push
- `npm start` — dev server on port 8080 (`live-server`)
- `npm test` — run Jest unit tests
- `npm test -- <pattern>` — run focused tests (e.g. `npm test -- parseCSV`)

Always run `npm run build`, `npm run validate` and `npm test` after touching the ETL pipeline or any campus/source mapping. CI (`.github/workflows/ci.yml`) runs the last two on every push.

## Data pipeline (`build.js`)

`build.js` recursively scans `dados/` (gitignored raw source, organized by scraper subdirectory) and produces two committed outputs:

- **`dados/scraper-SUAPCNPQ/`** — per-campus Lattes export, `{CAMPUS_CODE}.xlsx`, 5 fixed sheets mapped via `SHEET_MAP` (bibliográfica, técnica, inovação, orientações concluídas/andamento). Campus code = filename stem.
- **`dados/scraper-DGP/`** — research groups CSV. Build auto-selects the newest file whose name starts with `coletor` and doesn't end in `_old.csv` (`selectDgpGroupsCsvFiles`); other coletor files are ignored.
- **`dados/scraper-SUAPPos/`** — postgraduate students CSV, timestamped filename (`alunos_pos_*.csv`).
- **`dados/scraper-SUAPTitulacao/`** — one JSON per collection from `scripts/coletar-titulacao.js` (dated filename, newest wins). The build aggregates it into `titulacao` — counts only, by categoria × vínculo × titulação × campus — via `scripts/titulacao-suap.js` (code → level table and counting rules: RSC counts by the title, pós-doc is doutorado). Reitoria stays `REI`; unknown codes drop `campus`. With no collection in `dados/`, `preservarTitulacao()` keeps the published array. See `docs/proveniencia-dados.md` §2.7.
- **`dados/ic/`** — IC/ICT projects Excel (PNP/SETEC-MEC), one sheet per cycle (`Ciclo YYYY-YYYY`), processed separately from per-campus files (fixed column indices, not headers).
- **INPI (`scraper-INPI`)** — the `inovacao` array does **not** come from `dados/` at all. It comes from a CSV produced by the sibling `scraper-INPI` repo, applied by `scripts/refresh-inovacao.js`. `SHEET_MAP` deliberately omits `'registros e patentes'`, so `npm run build` emits `inovacao: []`.
- **`dados/nit/`** — `preenchimento_NIT.xlsx`, filled in by the PRPGI sector responsible for intellectual property (received 30/09/2026). The only source that gives each INPI asset its campus (`estrutura`). `node scripts/extrair-nit.js` keeps just number → tipo/situação/estrutura/campus in the committed `nit-estrutura.json`; the other sheets carry CPF, names and matrículas and never leave `dados/`. It is level 0 of the Inovação campus cascade — see `docs/proveniencia-dados.md` §2.6.
- **Only `scraper-SUAPCNPQ/` and `old/` spreadsheets are read as Lattes** (`isLattesXls`). Any other `.xlsx` under `dados/` used to become a fake campus named after the file, and `validate()` aborted the build.
- **`data.json`** (~32 MB, tracked in git — required for GitHub Pages) — lightweight arrays consumed by the dashboard: `bibliografica`, `tecnica`, `inovacao`, `concluidas`, `andamento`, `grupos`, `posgraduacao`, `ic`, `titulacao`, plus `meta` (campuses, year range, source file dates). **Public — must never contain personal data** (see below).
- **`data-groups.json`** (~64 MB, **gitignored**) — detailed re-processing with resolved servidor names/IDs and group memberships, used only by the separate `relatorio-grupos-pesquisa` project, not the main dashboard. Contains names and contacts, so it is regenerated locally with `npm run build` rather than committed.

### LGPD — `data.json` is published

`data.json` is served publicly by GitHub Pages, so `build.js` strips or pseudonymizes every personal field:

- `posgraduacao`: `nome`, `matricula`, `email_academico`, `email_pessoal` are **not emitted**; `dedupKey` is a pseudonymized matrícula.
- `ic`: `orientador` and `bolsista` are pseudonyms — the dashboard only uses them for distinct counts (`renderKPIsIC`).
- `titulacao`: counts only (`servidores`, `comLattes` per categoria × vínculo × titulação × campus). The collection in `dados/` has matrículas; `tests/titulacao.test.js` pins the six published fields.
- Lattes datasets and `inovacao`: `Servidor` is a 16-hex code from `codigoServidor()`, never the SIAPE nor a name. The same goes for `inpi-campus.json`. Scripts that cross it with local sources must hash their side first (`usarSaltExistente()` + `codigoServidor()`). The local, gitignored `data-groups.json` keeps the real SIAPE because `relatorio-grupos-pesquisa` needs it.
- `inpi-alunos.json`: salted pseudonyms only; `pseudonymize()` throws without a salt.
- `npm run codigos` re-applies the codes to an older `data.json` that comes back through a pull or merge (idempotent; never merge that file textually).
- `scripts/validate-data.js` keeps a closed list of publishable fields (`CAMPOS`). With the local `data-groups.json` present it also looks for known names and SIAPEs in every versioned text.

`pseudonymize()` (top of `scripts/build.js`) hashes with a salt kept in two unversioned places: `.build-salt` at the repo root (what the build reads) and `~/.config/dashboard-prpgi/build-salt` (backup, outside the tree). Both `0600` — it is a secret; with it, the pseudonyms are brute-forceable.

`loadOrCreateSalt()` handles three cases: local salt present (backs it up if the copy is missing), local missing but backup present (**restores**, keeping pseudonyms stable), neither present (generates both and warns). The backup exists because a reclone or a new machine would otherwise silently mint a new salt and rewrite every pseudonym — a 21 MB diff with no real data change.

Before adding any field to `data.json`, check it against this rule — `npm run validate` and `tests/build.test.js` will fail the build/CI if a name/matrícula/e-mail field reappears.

Key mechanics to know before touching the pipeline:
- **Servidor extraction**: the `Servidor` field is a stringified queryset (`<Vinculo: Nome (ID) (Servidor)>`); IDs (7+ digit regex) and names are extracted to support multi-author expansion (one record per author) and cross-source name resolution (Lattes ↔ DGP).
- **Dedup key**: title normalized (NFD, lowercase, strip accents/non-alphanumeric, 150 chars), then hashed to 16 hex by `shortHash()` — the frontend only compares these for equality, and the full strings were 15.8 MB of a 32 MB file. **`inovacao` keeps the long key**: `scripts/comparar_pi.js` parses the INPI number out of it (`numerodoregistro…dataderegistro`).
- **`shortHash` vs `pseudonymize`**: `shortHash` has no salt (public titles, must be reproducible by anyone running the build); `pseudonymize` is salted (personal data, must not be brute-forceable).
- **Grupos survive a local build**: `refresh-grupos.yml` updates `grupos` straight in `data.json`, so the DGP CSV in `dados/` falls behind. `preservarGrupos()` keeps the published `grupos` (and their meta) whenever the local CSV is older — without it, every `npm run build` rolled the tab back weeks.
- **Validation is blocking**: `main()` runs `validate()` from `scripts/validate-data.js` on the result and exits non-zero *before* writing, so a broken `data.json` never reaches GitHub Pages.
- **Only CSVs from known sources are processed** — a `.csv` under `dados/` that is neither DGP nor pós-graduação is skipped and listed. Previously anything unrecognized fell through into the research-groups path.
- **Campus normalization** — see below.
- Never commit raw `dados/` contents (gitignored); after adding files there, regenerate with `npm run build` and check the printed size/campus list/record counts.

Full pipeline documentation (data provenance, column mappings, business rules, glossary) lives in `docs/proveniencia-dados.md` — consult it before adding a new data source.

## Inovação comes from the INPI, not from Lattes (ago/2026)

The tab used to count what each researcher declared in their own Lattes CV: 988
records, against the ~160 the INPI knows under the institution's CNPJ. Most were
someone else's intellectual property. The source is now the INPI itself.

- **Robot**: sibling repo `scraper-INPI` — four bases (patents, software,
  industrial designs, trademarks), two CNPJs (IFBA `10764307000112` and CEFET-BA
  `13941232000196`, the former name).
- **Applied by**: `scripts/refresh-inovacao.js <inpi.csv>`, which mirrors
  `scripts/refresh-grupos.js` (validate before write, skip write when unchanged).
- **Automated by**: `.github/workflows/refresh-inovacao.yml`, monthly.
- **`npm run build` leaves `inovacao` empty.** Always follow it with
  `refresh-inovacao.js`, or the tab ships blank.
- **Campus cascade**: the INPI never gives a campus. Level 0 takes the
  `estrutura` the PRPGI intellectual-property sector registered
  (`nit-estrutura.json`) and puts every record of the asset there — levels 1–2
  then only supply each author's servidor code. Level 1 matches the INPI
  number against the Lattes record; level 2 resolves the author's name to a
  servidor code; level 3 omits `campus` entirely (never invent an `NA` code —
  `CODIGOS_VALIDOS` in `scripts/validate-data.js` would reject it).
- **Ativos vs. inativos**: the tab's only KPI is "Total de Registros Ativos
  (PI)". It skips records with `Inativo: true`, which `refresh-inovacao.js`
  writes from the NIT `situacao` (`lerInativosNit`). The INPI gives a situação
  only for trademarks. Charts, map and table still show inactive assets.
- **Alunos Inventores** (second KPI): distinct salted pseudonyms in each
  record's `Alunos`, copied by `refresh-inovacao.js` from the committed
  `inpi-alunos.json`, which `inventores-inpi.js` writes locally (it needs
  `dados/` and the SUAP search cache, which CI lacks).
- **`inpi-campus.json`** (committed) carries the cascade's result so CI can
  attribute campus without `dados/`. Level 1 erases itself after the first run —
  it queries the very Lattes records the run replaces — so the map is not an
  optimization, it is the only thing that survives.

Full endpoint details, pePI quirks, and the two bases the INPI does not let
anyone query live in `docs/proveniencia-dados.md` §2.5.

## Program-name registry — `scripts/programas-pos.js` (set/2026)

SUAP has no single course registry: each campus types the program name its own
way. In set/2026 the same 27 programs arrived as **60 distinct strings** —
`"Ciência e Dez!"`, `“Ciência é Dez!”`, `Ciência é 10`, `Séries Finais`,
`Ensino em Ciências: Ciências é Dez` were all one national program, and
`Docência **na**` vs `Docência **para a** EPT` split one course into eighteen.
Stripping accents and punctuation does **not** fix this — the whole wording
differs.

`scripts/programas-pos.js` is therefore a *registry*, not a normalizer. Each
entry declares `nome` (the canonical form written to `data.json`), `termos`
(groups of alternatives; every group must match, any term inside a group
suffices) and optional `exceto`. **Order matters — first match wins**, so
specific programs come before broad ones (`Ensino de Ciências Naturais e
Matemática` must precede the `Ciência é Dez!` family, which contains the same
words).

- `build.js` calls `canonizarCurso()` in the pós branch. `curso` becomes the
  canonical name; `curso_original` keeps the raw SUAP string as evidence.
- An unmatched name does **not** break the build — the student stays in the
  dashboard — but the build prints a loud `ATENÇÃO` block listing the names, and
  `tests/programas-pos.test.js` fails until the entry exists. Without that
  guard, the next SUAP collection silently re-splits a program.
- Merge decisions taken with the Pró-Reitoria (04/09/2026): all 11 `Ciência é
  Dez!` spellings are one program; all 17 `Docência na EPT` are one, including
  the seven Ubaitaba entries whose name carried `_Polo Camaçari` — the `polo`
  field already holds that, so it leaves the name. On 14/09/2026 Eunápolis'
  `Formação de Professor da EPT` (22 students) left the Docência entry: the
  PRPGI page lists `Formação de Professores da EPT` as a separate course.
- The canonical spelling follows the PRPGI course pages (`/prpgi/cursos/
  {mestrados,doutorados,especializacoes}/`, read 14/09/2026), with the level
  prefixed. `tests/programas-pos.test.js` pins each page string and fails if
  the registry holds a name that is neither on the page nor in the closed list.
  One deliberate deviation: the page writes `Educação à Distância`; the registry
  keeps `a Distância`, without crase. Four closed specializations (list from the
  Pró-Reitoria, not on the page, no student in SUAP) are registered too, as are
  the page courses with no student yet.
- **The portal serves an incomplete certificate chain** (leaf only, missing
  `GlobalSign RSA OV SSL CA 2018`), so `curl` and WebFetch both refuse it. Do
  not reach for `-k`. Fetch the intermediate from the leaf's AIA URI, append it
  to the system bundle, and pass `--cacert` — verification then succeeds
  (`ssl_verify_result=0`).

## Campus code mapping — `src/shared.js` is the single source

| Mapping | Name |
|---|---|
| Campus code → city | `CAMPUS_TO_CITY` |
| City → coordinates | `IFBA_COORDS` (keys are accent-free uppercase) |
| DGP `Unidade` → campus code | `mapUnidadeToCampus` |
| City → coordinates lookup | `lookupCoords` |
| Accent/case normalization | `normalizeText` |

`src/shared.js` is loaded as a plain global script **before** `script.js` in `index.html`, and via `require()` from Node (build scripts and tests) through a UMD footer. Adding or renaming a campus is a one-file change.

The only mapping still living elsewhere is `campusMap` in `scripts/build.js` (city → code for the IC and Pós sheets), which maps Title-Case city names from those spreadsheets. IC campus overrides: `REI`→`SSA` (Reitoria), `PAF`→`PA` (Paulo Afonso typo).

**Do not reintroduce local copies of these mappings.** `tests/campus-filter.test.js` used to keep its own `mapUnidadeToCampus` without accent normalization; it passed while the real implementation failed, which is what hid the "grupos sem campus" bug (ago/2026). Tests import from `src/shared.js`, and `tests/helpers/browserEnv.js` loads it into the VM context exactly like the browser does.

Campus codes cover 25 IFBA campuses (BAR, BRU, CAM, CFO, EC, EUN, FS, ILH, IRE, JAC, JAG, JEQ, JUA, LF, PA, PIS, PS, SAJ, SAM, SEA, SF, SSA, UBA, VAL, VC) — see the full city table in `docs/proveniencia-dados.md` §5.

## Frontend architecture

- No build step for frontend — `index.html` loads plain global scripts in a fixed order, plus Chart.js/Leaflet/SheetJS via CDN. **The order matters**: each file defines globals the later ones consume.

| File | Responsibility |
|---|---|
| `src/shared.js` | campus mappings (see above) — first, everything depends on it |
| `src/core.js` | `STATE`, `$`, date/format helpers, servidor counts, tab switching, modals, toast |
| `src/filters.js` | `processData()` — the single filtering entry point |
| `src/charts.js` | `createChart` + every `renderKPIs*` / `renderCharts*` |
| `src/maps.js` | `renderGenericMap` + the expanded-map modal |
| `src/tables.js` | `generateCampusYearTable`, `renderTable*`, `exportTableToExcel` |
| `src/export.js` | Excel engine: `baixarPastaExcel` + the pure `aba*` sheet builders |
| `src/pesquisadores.js`, `src/posgraduacao.js`, `src/titulacao.js` | per-tab logic |
| `src/cache.js` | `initDashboard` + Cache API load — last, uses all renderers |

`tests/helpers/browserEnv.js` exposes `loadDashboard(ctx)`, which loads this same list into the VM context in the same order. Use it instead of pointing at a single module.
- Data flow: `data.json` fetched with a stale-while-revalidate Cache API pattern → `STATE.raw.*` (the 9 arrays) → `processData()` (re-run on every filter change: period, campus, dedup toggle, relative-metrics toggle) → `STATE.filtered.*` → per-tab `renderKPIs*()` / `renderCharts*()` (Chart.js) / `renderGenericMap()` (Leaflet) / table generators.
- **Qualificação tab (dez/2026; internal name `titulacao`) launches in 2027, date not set.** The 23/12/2026 launch was postponed, and the visible name changed from Titulação to Qualificação (charts keep "Titulação", the attribute they count). Its button, panel and the two methodology blocks carry `data-lancamento="titulacao" hidden` in `index.html`; `liberarAbaTitulacao()` in `src/titulacao.js` removes `hidden` once `TITULACAO_LANCAMENTO` has passed, or always on `localhost`. While `TITULACAO_LANCAMENTO` is `null` the tab stays hidden on the site. `tests/titulacao.test.js` pins the gate, the four hidden elements and the button name. After the launch, the gate can go. The tab has no period (the collection is a snapshot dated by `meta.titulacaoColetadaEm`), so `updateFilterVisibility` hides the period select there; records are counts, so every sum adds `servidores`, never rows.
- Tabs map to data sources roughly 1:1 (Produção Científica → `bibliografica`, Produção Técnica → `tecnica`, Inovação → `inovacao`, Grupos de Pesquisa/Pesquisadores → `grupos` + productions, Orientações → `concluidas`+`andamento`, Pós-Graduação → `posgraduacao`, IC → `ic`, Qualificação → `titulacao`).
- "p/ Servidor" (relative metrics) toggle divides KPIs/charts/map values by the count of distinct active `Servidor` IDs in the current period/campus selection.
- Small categories (<2%) in evolution/pie charts get aggregated into "Outras" (bibliográfica types, técnica types, inovação types, IC areas).
- Pós-Graduação (redesigned set/2026) shows general indicators only, in this order: courses per campus, situação, students per program, students per campus, intake per year, map. **One record = one student** (no duplicate matrículas), so counting rows counts students. It uses the *global* period and campus filters like every other tab, plus three tab-local selects (curso, categoria, situação). The 15 SUAP situações collapse into five buckets via `POSGRAD_SITUACAO_BUCKET` in `src/posgraduacao.js`; `Aperfeiçoado` is its own bucket on purpose (credits done, no specialist title — it is neither a concluinte nor an evadido). `Outros` holds exactly five trânsito situações (`Matrícula Vínculo Institucional` left in out/2026, when its only student changed status); `tests/posgraduacao.test.js` pins that list against the committed `data.json`, because the methodology modal enumerates them and drifted once (it listed a seventh, `Aguardando Colação de Grau`, that the SUAP never sent). The tab itself carries no help text — the reading rules, the filters and the export live in the "Sobre os Dados e Metodologia" modal. The old PNP cycle methodology is frozen in `src/pos-validacao.js`, not deleted.

"Alunos por Programa" (`renderPosGraduacaoAlunosPorPrograma`, canvas
`chart-posgraduacao-programas`, wrapper class `.extra-alta`) is the one chart where
the label matters more than the bar, so the y axis takes ~45% of the width
(`larguraDoEixoPrograma`) and the wrap width is derived from it
(`caracteresDoRotuloPrograma`) — set them independently and the label overflows the
axis on a phone. The modalidade appears twice on purpose: as the bar colour (stacked
via `seriesPorCategoria`, so the legend comes free) and as the label's last line, in
parentheses — colour alone fails in greyscale and for colour-blind readers.

### Excel export (`src/export.js`, set/2026)

A sheet is a plain `{ nome, aoa }` object. Pure builders produce the `aoa`; only
`baixarPastaExcel` touches `XLSX` and the browser, so `tests/export.test.js` covers
the content without SheetJS or a DOM. It also sanitizes sheet names (Excel rejects
over 31 chars, `: \ / ? * [ ]`, and duplicates), sizes columns, and stamps the
filename with the date and time so two exports of different recortes do not
overwrite each other.

Pós-Graduação is the first tab to use the full form: `exportarPosGraduacao()` builds
nine sheets — Filtros (cover with the active filters), Resumo (the six KPIs),
Alunos por Campus, Cursos por Campus, Situacao (bucket *and* raw SUAP situação, so
the grouping rule is auditable), Programas (all of them, not the chart's top 15),
Ingressos por Ano, Campus x Ano, and Dados (one row per student). Every indicator
sheet reuses the aggregator the screen uses (`resumoPosGraduacao`, `matrizCampusAno`,
`seriesPorCategoria`, `cursosPorCampus`), so the workbook cannot disagree with the
tab. **`dedupKey` is never exported** — it is a salted pseudonym and one record is
already one student.

Inovação uses `exportarInovacao()` (set up for independent validation, nov/2026):
Filtros (cover with the two KPIs and the steps to check each record in the INPI
pePI), Registros (one row per INPI number — digits as text, tipo, pePI base, ano,
campus, ativo, nº of student inventors) and the on-screen Campus x Ano table. No
SIAPE and no student pseudonym leaves in the file.

The other six tabs still call `exportTableToExcel(containerId, filename)`, which
now routes through the same engine (one `Dados` sheet scraped from the rendered
table). Do not add `src/export.js` to `pos-validacao-f85b5515.html`:
`tests/acessibilidade.test.js` asserts that page loads no SheetJS.

## Second page: Pós-Graduação Validação (frozen, set/2026)

`pos-validacao-f85b5515.html` is a standalone, unlisted page holding the PNP cycle methodology (ciclo encerrado, CCiclo, EvCiclo, RCiclo, IEA) that used to be the Pós-Graduação tab. It was frozen on 02/09/2026 so the main tab could be redesigned around simpler indicators without discarding the work.

| File | Role |
|---|---|
| `pos-validacao-f85b5515.html` | the page. Random filename suffix + `robots: noindex, nofollow` |
| `src/pos-validacao.js` | **frozen** copy of the old `src/posgraduacao.js`. Do not edit |
| `src/pos-validacao-init.js` | replaces `cache.js`+`filters.js` for this page only |
| `src/pos-validacao-porta.js` | client-side password gate; holds only a SHA-256 hash |
| `tests/pos-validacao.test.js` | the frozen unit suite (mirrors `tests/posgraduacao.test.js`) |
| `e2e/pos-validacao.spec.js` | skips unless `POS_VALIDACAO_SENHA` is set |

Load order there is `shared.js → core.js → charts.js → pos-validacao.js → pos-validacao-init.js → pos-validacao-porta.js`. No Leaflet, no SheetJS — the frozen renderer uses neither. `src/core.js` runs `getElementById('year')` unguarded, so the page must keep a `#year` element.

**The password is not access control.** GitHub Pages is static hosting with no authentication, and `data.json` is public. The gate discourages casual access and labels the page as unofficial. It relies on `crypto.subtle`, which needs a secure context (HTTPS or localhost).

Undo path back to the old tab: `git revert` the single redesign commit (sha recorded in `TODO.md`), or `git checkout pos-pnp-congelado-2026-09-02 -- <files>`.

## Testing

- `tests/build.test.js` covers `scripts/build.js` pure functions (`findFiles`, `parseCSV`, `getSourceKey`, `registerSourceFile`, DGP CSV selection, `pseudonymize`, `SHEET_MAP`, `SOURCE_LABELS`) plus the LGPD guard asserting `data.json` carries no personal fields.
- `tests/script.utils.test.js` / `tests/posgraduacao.test.js` cover frontend utilities using a custom VM-based browser stub (`tests/helpers/browserEnv.js`) — no real browser or jsdom.
- `tests/campus-filter.test.js` runs the real `mapUnidadeToCampus` from `src/shared.js` against the committed `data.json`. To check the guard still bites, break accent normalization in `src/shared.js` and confirm the suite fails.
- `tests/comparar-pi.test.js` covers the DINOV × dashboard matching functions. Its end-to-end block **self-disables** when `dados/validacao/…CONCEDIDOS.csv` is absent (the CI case). Note `describe.skip` does not work for this — Jest still executes the block body — hence the plain `if`.
- `tests/acessibilidade.test.js` asserts the ARIA tab pattern, canvas labels, dialog semantics, table `caption`/`scope`, and computes WCAG contrast ratios from `src/style.css`. A new chart without an `aria-label` fails the suite.
- No render function is covered by unit tests. For real verification, drive Chrome over the DevTools Protocol (`--headless=new --remote-debugging-port=9222`) and assert on the live DOM. Plain `--dump-dom`/`--virtual-time-budget` does **not** work here: it snapshots before `data.json` finishes loading, so the page looks stuck on "Carregando dados…" even when nothing is wrong.

## Checklist for adding a new data source

(from `docs/proveniencia-dados.md` §9.2)

1. New subdirectory under `dados/` named after the scraper
2. Add entry to `SOURCE_LABELS` in `scripts/build.js`
3. Implement processing in `scripts/build.js` `main()`
4. Add array to `result` in `scripts/build.js` and to `STATE.raw` in `src/script.js`
5. Verify the IFBA (not IFBaiano) filter is applied
6. Add a tab in `index.html` (button + content section)
7. Add render functions (KPIs, charts, map, table)
8. Verify campus mapping goes through `src/shared.js` (no new local copies)
9. Verify no personal data reaches `data.json` — strip or `pseudonymize()` names, matrículas and e-mails
10. Update `docs/proveniencia-dados.md`
11. Run `npm run build`, `npm run validate` and `npm test`

## Repository layout

This is a **standalone repository** (`prof-davifr/dashboard-prpgi`), not a subtree of a monorepo — `git push origin main` is the whole story. Sibling projects (`scraper-DGP`, `scraper-SUAPPos`, `scraper-SUAPCNPQ`, `scraper-INPI`, `relatorio-grupos-pesquisa`) are independent repos alongside this one in `/home/davi/projetos/repos-independentes/`; files move between them through the filesystem (`dados/`, `data-groups.json`, the INPI CSV), not through git.

## TODO.md

This project maintains a `TODO.md` at the root for task planning/tracking — keep it updated. The root `TODO.md` at `/home/davi/projetos/` consolidates TODOs from all subprojects automatically; run `python3 /home/davi/projetos/_gen_sumula.py` to regenerate the consolidated summary after editing this project's `TODO.md`.
