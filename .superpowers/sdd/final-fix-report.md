# Final Fix Report — Cards 2/3 cena-only (openai): remoção de copy e modelo JSON

**Branch:** `feat/cards-texto-deterministico`  
**Arquivo principal:** `scripts/image-prompt.mjs`  
**Arquivo de teste:** `tests/scene-only-prompt.test.mjs`, `tests/image-prompt.test.mjs`

---

## Problemas corrigidos

Duas rotas injetavam texto de copy na cena do OpenAI para cards 2/3, contrariando o objetivo de "cena sem texto":

### 1. `renderArtDirection` — vazamento do bloco COPY DESTA IMAGEM

**Antes:**
```js
function renderArtDirection(ad, img) {
  ...
  if (img.key === "2-especificacoes" && ad.img2_specs) {
    lines.push("", "COPY DESTA IMAGEM (use ESTES textos em PT-BR...):");
    // headline, subheadline, itens, beneficios_rodape
  } else if (img.key === "3-avaliacoes" && ad.img3_avaliacoes) {
    lines.push("", "COPY DESTA IMAGEM (use ESTES textos...):");
    // headline, subheadline, cards, beneficios_rodape
  }
```

**Depois:**
```js
function renderArtDirection(ad, img, { sceneOnly = false } = {}) {
  ...
  if (!sceneOnly && img.key === "2-especificacoes" && ad.img2_specs) {
    // copy block — só emitido quando sceneOnly=false
  } else if (!sceneOnly && img.key === "3-avaliacoes" && ad.img3_avaliacoes) {
    // copy block — só emitido quando sceneOnly=false
  }
```

A identidade visual (paleta, tema_mundo, tipografia, tom) permanece inalterada — a cena precisa dessas informações para consistência.

**Call site** (em `buildPrompt`):
```js
renderArtDirection(artDirection, img, { sceneOnly: target === "openai" && isTextCard }),
```

### 2. `modelBlock` — bloco "ESPECIFICACAO EXATA DESTA IMAGEM"

**Antes (ambos os caminhos hasBrief e sem-brief):**
```js
...modelBlock,
```

**Depois (ambos os caminhos):**
```js
// modelBlock omitido na cena-only (openai 2/3): nao incluir instrucoes de texto
...(!(target === "openai" && isTextCard) ? modelBlock : []),
```

O modelBlock continha: `"ESPECIFICACAO EXATA DESTA IMAGEM ... ESCREVA o texto real em PT-BR..."` — instruindo o modelo a escrever texto, contradizendo `PROIBIDO qualquer TEXTO`.

---

## Testes atualizados

### `tests/scene-only-prompt.test.mjs` — correções e novos testes

- **Assertions de negação tornadas case-insensitive:** `expect(p.toLowerCase()).not.toContain(...)` — evita falsa segurança quando os textos têm capitalização diferente ("Headline" vs "headline").
- **Novo: brief path card-2 (openai)** — verifica que `"copy desta imagem"`, `"corta melhor"` e `"especificacao exata"` NÃO aparecem.
- **Novo: brief path card-3 (openai)** — mesma verificação para avaliacoes.
- **Novo: regressão codex hasBrief** — prova que `"copy desta imagem"` e o headline SÃO emitidos para `target:"codex"`.

### `tests/image-prompt.test.mjs` — teste atualizado

O teste `"injeta a copy travada do diretor de arte quando ha brief"` asseria o comportamento antigo (bugado). Foi substituído por:
- `"openai card-2 hasBrief: paleta presente, copy da headline NAO injetada (cena-only)"` — afirma que `#0055FF` está presente mas `"economize energia"` e `"copy desta imagem"` NÃO estão.
- `"codex card-2 hasBrief: copy da headline injetada normalmente (sem regressao)"` — afirma que o codex ainda recebe a copy.

---

## Resultado dos testes

```
npx vitest run tests/scene-only-prompt.test.mjs tests/image-prompt.test.mjs
  ✓ tests/image-prompt.test.mjs (5 tests)
  ✓ tests/scene-only-prompt.test.mjs (6 tests)

npm test (suite completa)
  18 test files | 83 tests passed

npm run build
  ✓ Compiled successfully
  26 static pages generated
```

---

## Garantias pós-fix

| Caminho | renderArtDirection copy | modelBlock |
|---------|------------------------|------------|
| `target=openai`, card 2 ou 3 | **OMITIDO** | **OMITIDO** |
| `target=openai`, card 1 ou 4 | N/A (não é img2/img3) | incluído |
| `target=codex`, qualquer card | incluído (sem mudança) | incluído (sem mudança) |
