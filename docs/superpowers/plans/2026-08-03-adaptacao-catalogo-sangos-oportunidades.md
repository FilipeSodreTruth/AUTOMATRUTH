# Sangos Opportunity Catalog Adaptation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate and validate a 235-product Sangos CSV that the existing 30-item Mercado Livre opportunity pilot can import with the 44-page source PDF.

**Architecture:** Add one deterministic TypeScript transformer for the supplied Sangos export. It maps source headings to the existing opportunity contract, normalizes list fields, derives readable color labels only from measured HEX values, writes a new CSV, and leaves every source file untouched. Tests cover transformation semantics; the final gate uses the production parser and sampler.

**Tech Stack:** TypeScript, Node.js, `tsx`, Vitest, existing opportunity parser and sampler.

## Global Constraints

- Use only `assets/products/CATÁLOGO VERÃO 2027 (3).pdf` as the visual source.
- Preserve all 235 source rows and 235 unique product codes.
- Do not modify the source CSV or any PDF.
- Do not invent composition, fabric, audience, price, demand, sales, or marketplace suitability.
- Color names may only be derived from measured HEX values and must be identified as derived in `observacoes`.
- Output UTF-8 comma-delimited `Triagem_Sangos_Verao27-oportunidades.csv`.
- The production parser must read 235 rows and the production sampler must return 30 unique codes.

---

### Task 1: Deterministic transformer and validated output

**Files:**
- Create: `scripts/adapt-sangos-opportunity-csv.ts`
- Create: `tests/adapt-sangos-opportunity-csv.test.ts`
- Create: `Triagem_Sangos_Verao27-oportunidades.csv`
- Read only: `Planilha sem título - Triagem_Sangos_Verao27 (1) (1).csv`
- Read only: `assets/products/CATÁLOGO VERÃO 2027 (3).pdf`

**Interfaces:**
- Consumes: the supplied CSV headings including `Código`, `Nome`, `Tamanhos`, `Arquivo da foto`, `Cores (HEX medido)`, `Tipo`, `Tecido / Linha`, `Marca`, `Segmento`, `Página do PDF`, and `Observações`.
- Produces: `adaptSangosCsv(source: string): string` and a CSV with `codigo,nome,marca,segmento,tipo,tecido,tamanhos,cores,referenciafoto,paginapdf,observacoes`.
- Reuses: `parseOpportunityCatalogCsv(text)` and `selectStratifiedSample(products, 30, seed)`.

- [ ] **Step 1: Write the failing transformation test**

Create `tests/adapt-sangos-opportunity-csv.test.ts` with a quoted-comma fixture. Assert that code, name, brand, segment, type, fabric, photo and page are preserved; sizes become `P|M|G|GG`; the measured palette `#020202 #7A7A7A #181988 #FDFDFD #F569A0 #5C3234` becomes `Preto|Cinza|Azul-marinho|Branco|Rosa|Marrom`; and the original observation is preserved with `Cores derivadas dos HEX medidos.` appended.

- [ ] **Step 2: Run the focused test and verify RED**

Run: `npx vitest run tests/adapt-sangos-opportunity-csv.test.ts`

Expected: FAIL because `scripts/adapt-sangos-opportunity-csv.ts` does not exist.

- [ ] **Step 3: Implement the minimal transformer**

Create `scripts/adapt-sangos-opportunity-csv.ts` exporting:

```ts
export function adaptSangosCsv(source: string): string;
```

Implement RFC 4180-style quoted comma parsing; accent-insensitive heading lookup; exact output heading order; unique `|`-separated sizes; existing named colors when present; otherwise nearest-color RGB squared-distance mapping against the fixed palette `Preto`, `Cinza`, `Azul-marinho`, `Branco`, `Rosa`, `Marrom`, `Vermelho`, `Verde`, `Amarelo`, `Laranja`, `Roxo`, `Bege`; provenance note only for derived colors; correct CSV escaping; and descriptive errors for missing required headings, empty code/name, invalid page, or duplicate code.

Add a CLI accepting `input.csv output.csv`, reading/writing UTF-8 and refusing to overwrite the input path.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run: `npx vitest run tests/adapt-sangos-opportunity-csv.test.ts`

Expected: PASS.

- [ ] **Step 5: Generate the real output**

Run:

```bash
npx tsx scripts/adapt-sangos-opportunity-csv.ts "Planilha sem título - Triagem_Sangos_Verao27 (1) (1).csv" "Triagem_Sangos_Verao27-oportunidades.csv"
```

Expected: `235 produtos adaptados`; only the output CSV is created.

- [ ] **Step 6: Validate with production code**

Run a read-only `tsx` check using seed `sangos-verao27-piloto-1`. Assert 235 parsed rows, 235 unique non-empty codes, every name non-empty, every page between 1 and 44, a 30-row sample, and 30 unique sampled codes. Print the 30 selected codes for operator inspection.

- [ ] **Step 7: Verify source immutability and focused health**

Run:

```bash
shasum -a 256 "Planilha sem título - Triagem_Sangos_Verao27 (1) (1).csv" assets/products/*.pdf
npx vitest run tests/adapt-sangos-opportunity-csv.test.ts tests/opportunity-catalog.test.ts tests/opportunity-sampler.test.ts
git diff --check
```

Expected: source hashes unchanged, all focused tests PASS, and no whitespace errors.

- [ ] **Step 8: Commit the reproducible result**

```bash
git add scripts/adapt-sangos-opportunity-csv.ts tests/adapt-sangos-opportunity-csv.test.ts Triagem_Sangos_Verao27-oportunidades.csv
git commit -m "feat(opportunities): adapt Sangos pilot catalog"
```
