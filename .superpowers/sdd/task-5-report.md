# Task 5 Report: Prompt "cena-only" para os cards 2/3 (openai)

## Status
✅ COMPLETE

## Commit Hash
`ea04185` — feat(cards): prompt cena-only (sem texto) para cards 2/3 no caminho openai

## Test Summary
2 tests pass: openai path emits "sem texto" without "headline" or "5 a 7 itens"; codex path maintains legacy behavior.

## Implementation Details

### Constant Added
Added `SCENE_ONLY_OBJECTIVE` at line 116-123 in `scripts/image-prompt.mjs`:
- Replaces text-heavy objective with scene-only instructions for openai + cards 2/3
- No "headline", no "5 a 7 itens" from COPY_HINT_SPECS
- Contains "sem texto" (case-insensitive) as required by test

### Before/After Substitution

**Before:**
```js
// img.objective used directly (contains COPY_HINT for cards 2/3)
return [
  ...
  `Objetivo desta imagem (${img.label}):`,
  img.objective,  // ← COPY_HINT_SPECS with "headline", "5 a 7 itens", etc.
  ...
];
```

**After:**
```js
// Conditional objective based on target and card type
const isTextCard = img.key === "2-especificacoes" || img.key === "3-avaliacoes";
const objective = (target === "openai" && isTextCard) ? SCENE_ONLY_OBJECTIVE : img.objective;

// objective used in place of img.objective (2 locations: hasBrief + old mode)
return [
  ...
  `Objetivo desta imagem (${img.label}):`,
  objective,  // ← Conditionally SCENE_ONLY_OBJECTIVE or img.objective
  ...
];
```

### Path-Specific Changes
- **openai + cards 2/3**: Uses SCENE_ONLY_OBJECTIVE (no text); skips base knowledge + BRAND_STYLE
- **codex + cards 2/3**: Uses original img.objective (with COPY_HINT); keeps base knowledge + BRAND_STYLE
- **All slots 1/4**: No change (objective selection unchanged)

## Test Files
- `tests/scene-only-prompt.test.mjs` — 2 new tests (created + passing)
- All 78 existing tests pass (verified)

## Concerns
None. Implementation follows the brief exactly: conditional objective substitution + targeted header/style pruning for openai text cards.

## Fix pass

**Reviewer finding:** `hasBrief` path header on `isGraphics` cards used "infografico nivel agencia" framing even when `target === "openai" && isTextCard`, risking the model adding infographic/text elements. Also `COMMON_RULES_BASE` line 2 contained "infografico de e-commerce" which leaked into openai prompts.

### Change 1 — Header ternary in `hasBrief` path (`scripts/image-prompt.mjs`)

**Before:**
```js
const header = isGraphics
  ? "Voce e um designer profissional de criativos para marketplace. A direcao de arte JA foi decidida (abaixo) e e a MESMA das outras 3 imagens do conjunto. NAO redecida cor, tema nem estilo: APLIQUE o brief fielmente nesta imagem, com layout de infografico nivel agencia. Use o proprio logo/marca do produto da embalagem; nao inventar marcas de terceiros."
  : "Voce e um fotografo de produto profissional ...";
```

**After:**
```js
const header = isGraphics
  ? (target === "openai" && isTextCard
    ? "Voce e um fotografo de produto profissional para marketplace. Gere uma cena fotorrealista do produto (o texto sera adicionado por fora) seguindo a direcao de arte ja decidida (abaixo) - a mesma das outras imagens do conjunto. NAO inclua tipografia, icone, card de texto, headline, badge nem nenhum elemento grafico."
    : "Voce e um designer profissional de criativos para marketplace. A direcao de arte JA foi decidida (abaixo) e e a MESMA das outras 3 imagens do conjunto. NAO redecida cor, tema nem estilo: APLIQUE o brief fielmente nesta imagem, com layout de infografico nivel agencia. Use o proprio logo/marca do produto da embalagem; nao inventar marcas de terceiros.")
  : "Voce e um fotografo de produto profissional ...";
```

Codex framing (`isGraphics && !(openai && isTextCard)`) kept exactly as-is.

### Change 2 — `SCENE_ONLY_OBJECTIVE` wording

`"a paleta do brief"` → `"a paleta do brief/produto"` (reads correctly with or without a brief).

### Change 3 — `commonRules` sceneOnly filter

Added optional `{ sceneOnly }` parameter; when `true`, replaces the "infografico de e-commerce" mention in `COMMON_RULES_BASE` with the photo-quality-only version. Called with `sceneOnly: target === "openai" && isTextCard` in both prompt paths (hasBrief + old mode).

### New test assertion

```js
it("openai hasBrief card-2: cabecalho nao contem 'infografico'", () => {
  const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "openai", artDirection: { cor_destaque: { nome: "azul", hex: "#00f" } } });
  expect(p.toLowerCase()).not.toContain("infografico");
});
```

### Test run

```
npx vitest run tests/scene-only-prompt.test.mjs tests/image-prompt.test.mjs
```

Result: **7 passed** (3 scene-only + 4 image-prompt) — no regressions to codex/slots 1/4.

### Commit

`9bd879a` — fix(cards): cabecalho cena (sem 'infografico') no caminho openai dos cards 2/3
