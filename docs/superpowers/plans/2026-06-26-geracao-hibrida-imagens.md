# Geração Híbrida de Imagens — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gerar as 4 imagens de cada produto por rotas diferentes segundo o papel — `1/4` (fotográficas) no Codex grátis e `2/3` (cards de texto) na OpenAI API paga (gpt-image-1-mini) — para cortar o consumo de janela do Codex e manter o custo em ~R$22/100 produtos.

**Architecture:** Dois workers compartilham a fila existente (`pending`/`claim`/`upload` + a trava `@@unique([productReviewId, slot])`). O **robô local** (Codex) gera só `1/4`, por um caminho leve (`image_gen.py edit` em vez de `codex exec`). Um **worker de servidor** (`scripts/text-image-worker.ts`, rodado via `tsx`) gera só `2/3` via OpenAI API, com a chave paga só no env do servidor e exatamente **1 referência** por card para travar custo.

**Tech Stack:** Next.js 15 (App Router) · Prisma 5 / Postgres (Supabase) · Node 20 ESM · scripts `.mjs`/`.ts` via `tsx` · **Vitest** (novo) para testes · OpenAI Images API (`/v1/images/edits`).

## Global Constraints

- **Mapeamento por papel (fixo):** `1-fundo-branco` e `4-ambientada` = `photographic` (Codex, R$0); `2-especificacoes` e `3-avaliacoes` = `text` (OpenAI paga).
- **Lado pago (`2/3`) envia EXATAMENTE 1 referência** (a foto principal, primeira de `resolveAiReferenceUrls`). Lado Codex (`1/4`) mantém até 3 (`CODEX_REFS`).
- **Chave paga só no servidor:** `OPENAI_BILLING_KEY` nunca vai para PCs de operadores. Sem ela + slots `text` pendentes → erro claro (sem fallback silencioso na fase 1).
- **Modelos default:** `text` = `gpt-image-1-mini` quality `medium`; `photographic` (caminho leve) = `gpt-image-2` quality `medium`. Tamanho `1024x1024`.
- **Custo é estimativa** (preços públicos jun/2026): mini → low `0.005`, medium `0.011`, high `0.036` USD (output 1024); referência ≈ `0.012` USD/img. Câmbio default `BRL_PER_USD=5.5`. `IMAGE_COST_CAP_BRL` **avisa**, não aborta.
- **`render_local` (fallback dos cards) é FORA DE ESCOPO (fase 2).** A revisão humana (Aprovar/Rejeitar) é a rede de segurança da fase 1.
- **Caminho leve `1/4` é validado antes de virar default:** o robô mantém `--engine codex-exec` (atual) disponível; `--engine image-gen` é o novo, aprovado só após comparação de qualidade.
- **Padrões do repo:** scripts `.ts` rodam via `tsx` com imports **relativos** (`../lib/...`), como `scripts/seed.ts`. `tsconfig` tem `allowJs:false` → import de `.mjs` em `.ts` exige um `.d.ts`. Sem dependências novas de runtime além de `vitest` (devDep).

---

## Estrutura de arquivos

**Novos (libs TS, server-side):**
- `lib/image-roles.ts` — mapa slot↔papel + helper de filtro de slots por papel.
- `lib/openai-image.ts` — cliente da OpenAI Images API (`edits`, 1 referência) → bytes PNG + usage.
- `lib/image-cost.ts` — estimador de custo (tabela de preços, USD→BRL).
- `lib/text-image-eligibility.ts` — funções puras: quais slots `text` faltam + escolher a 1 referência.
- `lib/image-claim.ts` — claim/release server-side direto no Prisma (mesma semântica da rota `claim`).

**Novos (scripts):**
- `scripts/text-image-worker.ts` — worker de servidor (`tsx`): varre `text` pendentes, gera via OpenAI, sobe pro Supabase.
- `scripts/image-prompt.mjs` — extraído de `codex-image-lib.mjs` (IMAGE_SET, buildPrompt, blocos de prompt, readKnowledge). **Sem** `node:child_process`.
- `scripts/image-prompt.d.ts` — declarações de tipo para o `.ts` importar `buildPrompt`/`IMAGE_SET`.

**Novos (infra/teste):**
- `vitest.config.ts`
- `tests/*.test.ts` (um por lib testável)

**Modificados:**
- `scripts/codex-image-lib.mjs` — passa a re-exportar de `image-prompt.mjs`; ganha `runImageGenLocal` (caminho leve).
- `scripts/codex-image-robot.mjs` — flags `--roles` e `--engine`.
- `app/api/images/pending/route.ts` — filtro `?roles=`.
- `package.json` — devDep `vitest`, scripts `test` e `image-worker`.
- `.env.example` — novas envs.

---

## Task 1: Infra de testes (Vitest)

**Files:**
- Modify: `package.json` (scripts + devDependencies)
- Create: `vitest.config.ts`
- Create: `tests/smoke.test.ts`

**Interfaces:**
- Produces: comando `npm test` (Vitest) com alias `@/*` resolvido e ambiente `node`.

- [ ] **Step 1: Instalar o Vitest como devDependency**

Run: `npm install -D vitest@^2.1.8`
Expected: `package.json` ganha `"vitest"` em `devDependencies`; `npm` instala sem erros.

- [ ] **Step 2: Criar a config do Vitest**

Create `vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.mjs"],
  },
});
```

- [ ] **Step 3: Adicionar o script `test` no package.json**

Em `package.json`, no bloco `"scripts"`, adicione a linha:

```json
    "test": "vitest run",
```

- [ ] **Step 4: Escrever o smoke test**

Create `tests/smoke.test.ts`:

```ts
import { describe, it, expect } from "vitest";

describe("infra de testes", () => {
  it("roda e soma", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 5: Rodar e verificar que passa**

Run: `npm test`
Expected: PASS — 1 arquivo, 1 teste verde.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json vitest.config.ts tests/smoke.test.ts
git commit -m "test: infra de testes com Vitest (alias @, ambiente node)"
```

---

## Task 2: `lib/image-roles.ts` — mapa slot↔papel

**Files:**
- Create: `lib/image-roles.ts`
- Test: `tests/image-roles.test.ts`

**Interfaces:**
- Produces:
  - `type ImageRole = "photographic" | "text"`
  - `IMAGE_ROLES: Record<string, ImageRole>` (4 slots)
  - `ROLE_DEFAULTS: Record<ImageRole, { model: string; quality: string }>`
  - `PHOTOGRAPHIC_SLOTS: string[]`, `TEXT_SLOTS: string[]`
  - `slotRole(slot: string): ImageRole | null`
  - `requestedSlots(rolesParam?: string | null, slotsParam?: string | null): string[]` — resolve o filtro do `pending`: por papéis (`"photographic"`/`"text"`/`"photographic,text"`) ou por slots explícitos; vazio/ausente = os 4.

- [ ] **Step 1: Escrever os testes**

Create `tests/image-roles.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { slotRole, requestedSlots, TEXT_SLOTS, PHOTOGRAPHIC_SLOTS } from "@/lib/image-roles";

describe("image-roles", () => {
  it("mapeia cada slot ao papel certo", () => {
    expect(slotRole("1-fundo-branco")).toBe("photographic");
    expect(slotRole("4-ambientada")).toBe("photographic");
    expect(slotRole("2-especificacoes")).toBe("text");
    expect(slotRole("3-avaliacoes")).toBe("text");
    expect(slotRole("inexistente")).toBeNull();
  });

  it("agrupa os slots por papel", () => {
    expect(PHOTOGRAPHIC_SLOTS).toEqual(["1-fundo-branco", "4-ambientada"]);
    expect(TEXT_SLOTS).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("requestedSlots resolve por papel", () => {
    expect(requestedSlots("photographic")).toEqual(["1-fundo-branco", "4-ambientada"]);
    expect(requestedSlots("text")).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("requestedSlots sem filtro devolve os 4 na ordem canonica", () => {
    expect(requestedSlots()).toEqual(["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]);
  });

  it("requestedSlots aceita slots explicitos e ignora invalidos", () => {
    expect(requestedSlots(null, "2-especificacoes,xxx")).toEqual(["2-especificacoes"]);
  });
});
```

- [ ] **Step 2: Rodar e verificar que falha**

Run: `npx vitest run tests/image-roles.test.ts`
Expected: FAIL — `Cannot find module '@/lib/image-roles'`.

- [ ] **Step 3: Implementar a lib**

Create `lib/image-roles.ts`:

```ts
export type ImageRole = "photographic" | "text";

// Ordem canonica dos 4 slots (mesma do robo / codex-image-lib).
export const ALL_SLOTS = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"] as const;

export const IMAGE_ROLES: Record<string, ImageRole> = {
  "1-fundo-branco": "photographic",
  "4-ambientada": "photographic",
  "2-especificacoes": "text",
  "3-avaliacoes": "text",
};

export const ROLE_DEFAULTS: Record<ImageRole, { model: string; quality: string }> = {
  photographic: { model: "gpt-image-2", quality: "medium" },
  text: { model: "gpt-image-1-mini", quality: "medium" },
};

export const PHOTOGRAPHIC_SLOTS = ALL_SLOTS.filter((s) => IMAGE_ROLES[s] === "photographic");
export const TEXT_SLOTS = ALL_SLOTS.filter((s) => IMAGE_ROLES[s] === "text");

export function slotRole(slot: string): ImageRole | null {
  return IMAGE_ROLES[slot] ?? null;
}

// Resolve o filtro de slots do /pending. Sem filtro = os 4 (compat). Por papeis
// (csv de "photographic"/"text") ou por slots explicitos (csv). Sempre devolve na
// ordem canonica e sem invalidos.
export function requestedSlots(rolesParam?: string | null, slotsParam?: string | null): string[] {
  const explicit = String(slotsParam || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (explicit.length) return ALL_SLOTS.filter((s) => explicit.includes(s));

  const roles = String(rolesParam || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!roles.length) return [...ALL_SLOTS];
  return ALL_SLOTS.filter((s) => roles.includes(IMAGE_ROLES[s]));
}
```

- [ ] **Step 4: Rodar e verificar que passa**

Run: `npx vitest run tests/image-roles.test.ts`
Expected: PASS — 5 testes verdes.

- [ ] **Step 5: Commit**

```bash
git add lib/image-roles.ts tests/image-roles.test.ts
git commit -m "feat(imagens): mapa slot->papel e filtro requestedSlots"
```

---

## Task 3: Extrair prompts para `image-prompt.mjs` + opção `target`

Separa a CONSTRUÇÃO de prompt (compartilhada pelos dois workers) da EXECUÇÃO no Codex. O `buildPrompt` ganha `target: "codex" | "openai"`: para `openai` omite a regra específica do agente Codex (`$imagegen`/shell), que é ruído para a Images API.

**Files:**
- Create: `scripts/image-prompt.mjs` (movido de `codex-image-lib.mjs`)
- Create: `scripts/image-prompt.d.ts`
- Modify: `scripts/codex-image-lib.mjs` (re-export + remove o que foi movido)
- Test: `tests/image-prompt.test.mjs`

**Interfaces:**
- Consumes: nada novo.
- Produces (em `image-prompt.mjs`, re-exportados por `codex-image-lib.mjs`):
  - `IMAGE_SET: Array<{ key: string; label: string; objective: string; withGraphics?: boolean }>`
  - `buildPrompt(img, { title, desc, imageCount, artDirection, correction, target }): string`
  - blocos `FIDELITY`, `FORBIDDEN_COPY`, `COMMON_RULES`, `BRAND_STYLE`, `CATEGORY_AMBIANCE`

- [ ] **Step 1: Escrever o teste de caracterização + `target`**

Create `tests/image-prompt.test.mjs`:

```js
import { describe, it, expect } from "vitest";
import { IMAGE_SET, buildPrompt } from "../scripts/image-prompt.mjs";

const img2 = IMAGE_SET.find((i) => i.key === "2-especificacoes");

describe("buildPrompt", () => {
  it("mantem o conjunto de 4 slots", () => {
    expect(IMAGE_SET.map((i) => i.key)).toEqual([
      "1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada",
    ]);
  });

  it("target codex (default) inclui a regra do $imagegen", () => {
    const p = buildPrompt(img2, { title: "X", desc: "y" });
    expect(p).toContain("$imagegen");
  });

  it("target openai omite a regra do $imagegen", () => {
    const p = buildPrompt(img2, { title: "X", desc: "y", target: "openai" });
    expect(p).not.toContain("$imagegen");
    expect(p).not.toContain("NAO rode comandos de shell");
  });

  it("injeta a copy travada do diretor de arte quando ha brief", () => {
    const p = buildPrompt(img2, {
      title: "X", desc: "y", target: "openai",
      artDirection: { cor_destaque: { nome: "Azul", hex: "#0055FF" }, img2_specs: { headline: "Economize energia" } },
    });
    expect(p).toContain("Economize energia");
    expect(p).toContain("#0055FF");
  });
});
```

- [ ] **Step 2: Rodar e verificar que falha**

Run: `npx vitest run tests/image-prompt.test.mjs`
Expected: FAIL — `Cannot find module '../scripts/image-prompt.mjs'`.

- [ ] **Step 3: Criar `image-prompt.mjs` movendo o bloco de prompts**

Crie `scripts/image-prompt.mjs` com TODO o conteúdo de prompt hoje em `scripts/codex-image-lib.mjs` linhas **1–322** (do cabeçalho de imports `readKnowledge`/`loadJsonModels` até o fim de `buildPrompt`), com estas mudanças:

1. Remova os imports não usados aqui (`spawnSync`, `mkdtempSync`, `homedir`, `tmpdir`, `resolve`). Mantenha:
```js
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
```
2. Em `COMMON_RULES`, separe a regra específica do Codex numa constante própria e monte `COMMON_RULES` por `target`:

Substitua a constante atual `COMMON_RULES` por:

```js
// Regra que SO faz sentido no Codex (agente que chama a tool $imagegen). Para a
// OpenAI Images API isso e ruido e deve ser omitido.
const CODEX_ONLY_RULE =
  "- Gere a imagem chamando o $imagegen UMA vez e PARE. NAO rode comandos de shell, NAO copie/mova/valide/liste arquivos, NAO explore o projeto, NAO escreva codigo - sua unica tarefa e gerar a imagem. O PNG ja fica salvo automaticamente.";

const COMMON_RULES_BASE = [
  "Regras gerais:",
  "- UMA unica imagem em formato 1:1 (quadrada). NUNCA juntar varias imagens: sem montagem, colagem, grade, carrossel, painel ou quatro quadrantes.",
  "- O PRODUTO e sempre uma fotografia fotorrealista (high detail, sharp focus, lente 50mm, sem distorcao). Os graficos/textos ao redor sao DESIGN profissional (infografico de e-commerce), nao pintura nem ilustracao.",
  "- Produto e o protagonista absoluto; hierarquia visual produto -> contexto -> texto.",
  "- Sem pessoas, rostos ou partes do corpo (exceto maos em contexto funcional, sem rosto). Sem logos de outras marcas nem produtos concorrentes.",
];

export function commonRules(target = "codex") {
  return [...COMMON_RULES_BASE, ...(target === "openai" ? [] : [CODEX_ONLY_RULE])].join("\n");
}
```

3. Na assinatura de `buildPrompt`, adicione `target = "codex"` às opções e troque, nos dois `return` (modo com brief e modo legado), o uso de `COMMON_RULES` por `commonRules(target)`:

```js
export function buildPrompt(img, { title = "Produto", desc = "", imageCount = 1, artDirection = null, correction = "", target = "codex" } = {}) {
```

E onde hoje há `COMMON_RULES,` nas listas de retorno, use:

```js
    commonRules(target),
```

4. Mantenha `IMAGE_SET`, `FIDELITY`, `FORBIDDEN_COPY`, `BRAND_STYLE`, `CATEGORY_AMBIANCE`, `renderArtDirection`, `loadJsonModels`, `readKnowledge`, `fmtColor` exatamente como estão (apenas movidos). Garanta que `IMAGE_SET`, `FIDELITY`, `FORBIDDEN_COPY`, `BRAND_STYLE`, `CATEGORY_AMBIANCE`, `commonRules` e `buildPrompt` estão `export`.

- [ ] **Step 4: Criar o `.d.ts` para o `.mjs`**

Create `scripts/image-prompt.d.ts`:

```ts
export type ImageSetItem = { key: string; label: string; objective: string; withGraphics?: boolean };
export const IMAGE_SET: ImageSetItem[];
export function buildPrompt(
  img: ImageSetItem,
  opts?: {
    title?: string;
    desc?: string;
    imageCount?: number;
    artDirection?: unknown;
    correction?: string;
    target?: "codex" | "openai";
  }
): string;
export function commonRules(target?: "codex" | "openai"): string;
export const FIDELITY: string;
export const FORBIDDEN_COPY: string;
export const BRAND_STYLE: string;
export const CATEGORY_AMBIANCE: string;
```

- [ ] **Step 5: Encolher `codex-image-lib.mjs` para re-exportar os prompts**

Em `scripts/codex-image-lib.mjs`, **remova** as linhas 1–322 (tudo que foi movido: imports de prompt, `readKnowledge`, `loadJsonModels`, `JSON_MODELS`, `FIDELITY`, `FORBIDDEN_COPY`, `COMMON_RULES`, `BRAND_STYLE`, `CATEGORY_AMBIANCE`, `COPY_HINT_*`, `IMAGE_SET`, `fmtColor`, `renderArtDirection`, `buildPrompt`) e **substitua** por, no topo do arquivo (antes de `generatedImageDirs`):

```js
// Execucao no Codex (image_gen). Os PROMPTS moram em image-prompt.mjs (fonte unica,
// usada tambem pelo worker de servidor). Re-exportados aqui para compatibilidade.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
export { IMAGE_SET, buildPrompt, commonRules, FIDELITY, FORBIDDEN_COPY, BRAND_STYLE, CATEGORY_AMBIANCE } from "./image-prompt.mjs";
```

Mantenha intactas as funções `generatedImageDirs`, `listPngs`, `latestSessionUsage` e `runCodexImage` (hoje linhas 324–447).

- [ ] **Step 6: Rodar os testes (caracterização + target)**

Run: `npx vitest run tests/image-prompt.test.mjs`
Expected: PASS — 4 testes verdes.

- [ ] **Step 7: Sanidade do robô (import ainda resolve)**

Run: `node -e "import('./scripts/codex-image-lib.mjs').then(m => console.log(typeof m.buildPrompt, typeof m.runCodexImage, m.IMAGE_SET.length))"`
Expected: imprime `function function 4`.

- [ ] **Step 8: Commit**

```bash
git add scripts/image-prompt.mjs scripts/image-prompt.d.ts scripts/codex-image-lib.mjs tests/image-prompt.test.mjs
git commit -m "refactor(imagens): extrai prompts p/ image-prompt.mjs + target codex|openai"
```

---

## Task 4: `lib/image-cost.ts` — estimador de custo

**Files:**
- Create: `lib/image-cost.ts`
- Test: `tests/image-cost.test.ts`

**Interfaces:**
- Produces:
  - `IMAGE_OUTPUT_USD: Record<string, Record<string, number>>`
  - `REFERENCE_INPUT_USD = 0.012`
  - `estimateImageUsd(model: string, quality: string, withReference: boolean): number`
  - `usdToBrl(usd: number, rate?: number): number`

- [ ] **Step 1: Escrever os testes**

Create `tests/image-cost.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { estimateImageUsd, usdToBrl } from "@/lib/image-cost";

describe("image-cost", () => {
  it("mini medium + referencia = output + input", () => {
    expect(estimateImageUsd("gpt-image-1-mini", "medium", true)).toBeCloseTo(0.011 + 0.012, 6);
  });

  it("mini medium sem referencia = so output", () => {
    expect(estimateImageUsd("gpt-image-1-mini", "medium", false)).toBeCloseTo(0.011, 6);
  });

  it("modelo/quality desconhecido = 0 de output (+ referencia se houver)", () => {
    expect(estimateImageUsd("zzz", "ultra", true)).toBeCloseTo(0.012, 6);
  });

  it("converte USD->BRL com a taxa", () => {
    expect(usdToBrl(4.6, 5.5)).toBeCloseTo(25.3, 6);
  });

  it("100 produtos (200 cards mini medium + 1 ref) <= ~R$26", () => {
    const perCard = estimateImageUsd("gpt-image-1-mini", "medium", true);
    expect(usdToBrl(perCard * 200, 5.5)).toBeLessThanOrEqual(26);
  });
});
```

- [ ] **Step 2: Rodar e verificar que falha**

Run: `npx vitest run tests/image-cost.test.ts`
Expected: FAIL — módulo inexistente.

- [ ] **Step 3: Implementar a lib**

Create `lib/image-cost.ts`:

```ts
// Precos PUBLICOS de output (1024x1024), jun/2026 — confirmar com a usage real.
export const IMAGE_OUTPUT_USD: Record<string, Record<string, number>> = {
  "gpt-image-1-mini": { low: 0.005, medium: 0.011, high: 0.036 },
  "gpt-image-1.5": { low: 0.009, medium: 0.034, high: 0.133 },
  "gpt-image-2": { low: 0.006, medium: 0.053, high: 0.211 },
};

// Custo de input de UMA imagem de referencia (~$8/M tokens => ~$0.012/img 1024).
export const REFERENCE_INPUT_USD = 0.012;

export function estimateImageUsd(model: string, quality: string, withReference: boolean): number {
  const output = IMAGE_OUTPUT_USD[model]?.[quality] ?? 0;
  return output + (withReference ? REFERENCE_INPUT_USD : 0);
}

export function usdToBrl(usd: number, rate = 5.5): number {
  return usd * rate;
}
```

- [ ] **Step 4: Rodar e verificar que passa**

Run: `npx vitest run tests/image-cost.test.ts`
Expected: PASS — 5 testes verdes.

- [ ] **Step 5: Commit**

```bash
git add lib/image-cost.ts tests/image-cost.test.ts
git commit -m "feat(imagens): estimador de custo (tabela de precos + USD->BRL)"
```

---

## Task 5: `lib/openai-image.ts` — cliente da OpenAI Images API

Gera UMA imagem via `POST /v1/images/edits` (multipart) com **exatamente 1 referência**. `fetch` é injetável para teste.

**Files:**
- Create: `lib/openai-image.ts`
- Test: `tests/openai-image.test.ts`

**Interfaces:**
- Produces:
  - `type OpenAiImageUsage = { total: number | null; input: number | null; output: number | null }`
  - `type OpenAiImageResult = { pngBytes: Uint8Array; usage: OpenAiImageUsage }`
  - `generateOpenAiImage(opts: { apiKey: string; baseUrl?: string; model?: string; quality?: string; size?: string; prompt: string; referenceUrl: string; fetchImpl?: typeof fetch }): Promise<OpenAiImageResult>`
  - lança `Error` com `.status`/`.code` em erro de API (incl. recusa de política, status 400).

- [ ] **Step 1: Escrever os testes (fetch mockado)**

Create `tests/openai-image.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { generateOpenAiImage } from "@/lib/openai-image";

const PNG_B64 = Buffer.from("fake-png-bytes").toString("base64");

function makeFetch() {
  // 1a chamada = baixar referencia; 2a = images/edits
  return vi.fn(async (url: string) => {
    if (String(url).includes("/images/edits")) {
      return new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }], usage: { total_tokens: 500, input_tokens: 300, output_tokens: 200 } }), { status: 200 });
    }
    return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/jpeg" } });
  });
}

describe("generateOpenAiImage", () => {
  it("envia EXATAMENTE 1 referencia e devolve bytes + usage", async () => {
    const fetchImpl = makeFetch();
    const res = await generateOpenAiImage({
      apiKey: "sk-test", prompt: "card", referenceUrl: "https://x/ref.jpg",
      model: "gpt-image-1-mini", quality: "medium", fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(Buffer.from(res.pngBytes).toString()).toBe("fake-png-bytes");
    expect(res.usage.total).toBe(500);

    const editsCall = fetchImpl.mock.calls.find((c) => String(c[0]).includes("/images/edits"));
    const form = (editsCall![1] as RequestInit).body as FormData;
    expect(form.getAll("image")).toHaveLength(1);
    expect(form.get("model")).toBe("gpt-image-1-mini");
    expect(form.get("quality")).toBe("medium");
  });

  it("propaga erro de politica (status 400) com .status", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes("/images/edits")) {
        return new Response(JSON.stringify({ error: { message: "blocked by safety system", code: "moderation_blocked" } }), { status: 400 });
      }
      return new Response(new Uint8Array([1]), { status: 200, headers: { "content-type": "image/png" } });
    });
    await expect(generateOpenAiImage({
      apiKey: "sk", prompt: "p", referenceUrl: "https://x/r.png", fetchImpl: fetchImpl as unknown as typeof fetch,
    })).rejects.toMatchObject({ status: 400, code: "moderation_blocked" });
  });
});
```

- [ ] **Step 2: Rodar e verificar que falha**

Run: `npx vitest run tests/openai-image.test.ts`
Expected: FAIL — módulo inexistente.

- [ ] **Step 3: (Doc-check) Confirmar a forma da Images API**

Antes de implementar, confirme nos docs atuais da OpenAI que `POST /v1/images/edits` aceita `model` da família `gpt-image-*`, multipart com `image`, `prompt`, `size`, `quality` (`low|medium|high`) e devolve `data[].b64_json` + `usage`. Ajuste nomes de campos se os docs divergirem (mantendo os testes verdes).

- [ ] **Step 4: Implementar a lib**

Create `lib/openai-image.ts`:

```ts
export type OpenAiImageUsage = { total: number | null; input: number | null; output: number | null };
export type OpenAiImageResult = { pngBytes: Uint8Array; usage: OpenAiImageUsage };

const BROWSER_HEADERS: Record<string, string> = {
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
};

async function fetchReference(url: string, doFetch: typeof fetch): Promise<Blob> {
  let referer = "";
  try { referer = new URL(url).origin + "/"; } catch { /* url invalida */ }
  const res = await doFetch(url, { headers: { ...BROWSER_HEADERS, ...(referer ? { referer } : {}) } });
  if (!res.ok) throw new Error(`Falha ao baixar a referencia (${res.status}).`);
  const buf = await res.arrayBuffer();
  const type = res.headers.get("content-type") || "image/jpeg";
  return new Blob([buf], { type });
}

// Gera UMA imagem com a Images API. Envia SO 1 referencia (controle de custo).
export async function generateOpenAiImage(opts: {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  quality?: string;
  size?: string;
  prompt: string;
  referenceUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<OpenAiImageResult> {
  const doFetch = opts.fetchImpl || fetch;
  const baseUrl = (opts.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = opts.model || "gpt-image-1-mini";
  const quality = opts.quality || "medium";
  const size = opts.size || "1024x1024";

  const refBlob = await fetchReference(opts.referenceUrl, doFetch);
  const form = new FormData();
  form.append("model", model);
  form.append("prompt", opts.prompt);
  form.append("size", size);
  form.append("quality", quality);
  form.append("n", "1");
  form.append("image", refBlob, "reference.png"); // EXATAMENTE 1

  const res = await doFetch(`${baseUrl}/images/edits`, {
    method: "POST",
    headers: { Authorization: `Bearer ${opts.apiKey}` },
    body: form,
  });

  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(json?.error?.message || `Erro OpenAI ${res.status}`);
    err.status = res.status;
    err.code = json?.error?.code || json?.error?.type || null;
    throw err;
  }
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new Error("Resposta da OpenAI sem b64_json.");
  const pngBytes = new Uint8Array(Buffer.from(b64, "base64"));
  const u = json?.usage || {};
  return {
    pngBytes,
    usage: {
      total: Number.isFinite(u.total_tokens) ? u.total_tokens : null,
      input: Number.isFinite(u.input_tokens) ? u.input_tokens : null,
      output: Number.isFinite(u.output_tokens) ? u.output_tokens : null,
    },
  };
}
```

- [ ] **Step 5: Rodar e verificar que passa**

Run: `npx vitest run tests/openai-image.test.ts`
Expected: PASS — 2 testes verdes.

- [ ] **Step 6: Commit**

```bash
git add lib/openai-image.ts tests/openai-image.test.ts
git commit -m "feat(imagens): cliente OpenAI Images API (edits, 1 referencia)"
```

---

## Task 6: `lib/text-image-eligibility.ts` — slots de texto pendentes + 1 referência

Funções puras que espelham a elegibilidade do `pending`, mas só para os slots `text`, e escolhem a referência única do lado pago.

**Files:**
- Create: `lib/text-image-eligibility.ts`
- Test: `tests/text-image-eligibility.test.ts`

**Interfaces:**
- Consumes: `TEXT_SLOTS` (Task 2), `resolveAiReferenceUrls` (`lib/candidate-media.ts`).
- Produces:
  - `type ImageRow = { slot: string; status: string; updatedAt: Date; rejectionReason?: string | null }`
  - `pendingTextSlots(images: ImageRow[], now: number, staleMs?: number): string[]` — quais slots `text` faltam (rejeitado/stale-generating contam como faltando; approved/pending_review/fresh-generating bloqueiam).
  - `pickPaidReference(opts): string | null` — primeira URL de `resolveAiReferenceUrls` (a principal). `opts` = os mesmos campos que o `pending` passa + `candidate`.

- [ ] **Step 1: Escrever os testes**

Create `tests/text-image-eligibility.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { pendingTextSlots, pickPaidReference } from "@/lib/text-image-eligibility";

const now = 1_000_000_000_000;
const STALE = 10 * 60 * 1000;

describe("pendingTextSlots", () => {
  it("sem imagens, os 2 slots de texto faltam", () => {
    expect(pendingTextSlots([], now)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("approved/pending_review/fresh-generating bloqueiam", () => {
    const images = [
      { slot: "2-especificacoes", status: "approved", updatedAt: new Date(now) },
      { slot: "3-avaliacoes", status: "generating", updatedAt: new Date(now - 1000) },
    ];
    expect(pendingTextSlots(images, now, STALE)).toEqual([]);
  });

  it("rejected e generating abandonado voltam a faltar", () => {
    const images = [
      { slot: "2-especificacoes", status: "rejected", updatedAt: new Date(now - 1000) },
      { slot: "3-avaliacoes", status: "generating", updatedAt: new Date(now - STALE - 1) },
    ];
    expect(pendingTextSlots(images, now, STALE)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("ignora slots fotograficos", () => {
    const images = [{ slot: "1-fundo-branco", status: "approved", updatedAt: new Date(now) }];
    expect(pendingTextSlots(images, now)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });
});

describe("pickPaidReference", () => {
  it("escolhe a foto manual quando nao ha candidato", () => {
    const url = pickPaidReference({ manualPhotoUrl: "https://x/capa.jpg", candidate: null });
    expect(url).toBe("https://x/capa.jpg");
  });

  it("sem nenhuma referencia => null", () => {
    expect(pickPaidReference({ candidate: null })).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar e verificar que falha**

Run: `npx vitest run tests/text-image-eligibility.test.ts`
Expected: FAIL — módulo inexistente.

- [ ] **Step 3: Implementar a lib**

Create `lib/text-image-eligibility.ts`:

```ts
import { MercadoLivreCandidate } from "@prisma/client";
import { TEXT_SLOTS } from "@/lib/image-roles";
import { resolveAiReferenceUrls } from "@/lib/candidate-media";

const DEFAULT_STALE_MS = 10 * 60 * 1000;

export type ImageRow = { slot: string; status: string; updatedAt: Date; rejectionReason?: string | null };

// Quais slots de TEXTO ainda faltam. Mesma regra do /pending: aprovado /
// pending_review / generating recente bloqueiam; rejeitado e generating
// abandonado (stale) voltam a faltar.
export function pendingTextSlots(images: ImageRow[], now: number, staleMs = DEFAULT_STALE_MS): string[] {
  const blocked = new Set(
    images
      .filter((i) => {
        if (i.status === "rejected") return false;
        if (i.status === "generating") return now - i.updatedAt.getTime() < staleMs;
        return true;
      })
      .map((i) => i.slot)
  );
  return TEXT_SLOTS.filter((s) => !blocked.has(s));
}

// A 1 referencia do lado pago: a foto principal (primeira por prioridade).
export function pickPaidReference(opts: {
  aiReferenceSource?: string | null;
  aiReferenceImages?: string | null;
  referencePhotoUrls?: string | null;
  manualPhotoUrl?: string | null;
  candidate?: MercadoLivreCandidate | null;
}): string | null {
  return resolveAiReferenceUrls(opts)[0] || null;
}
```

- [ ] **Step 4: Rodar e verificar que passa**

Run: `npx vitest run tests/text-image-eligibility.test.ts`
Expected: PASS — 6 testes verdes.

- [ ] **Step 5: Commit**

```bash
git add lib/text-image-eligibility.ts tests/text-image-eligibility.test.ts
git commit -m "feat(imagens): elegibilidade dos slots de texto + escolha de 1 referencia"
```

---

## Task 7: Filtro `?roles=` na rota `pending`

O robô passa a pedir só `photographic`; o worker de servidor nem usa esta rota, mas o filtro deixa a fila explícita por papel.

**Files:**
- Modify: `app/api/images/pending/route.ts`
- Test: `tests/pending-filter.test.ts`

**Interfaces:**
- Consumes: `requestedSlots` (Task 2).
- Produces: `GET /api/images/pending?token=...&roles=photographic` retorna, em cada produto, `slots` ⊆ slots pedidos.

- [ ] **Step 1: Teste do filtro (via `requestedSlots`, que é a unidade testável)**

Create `tests/pending-filter.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { requestedSlots } from "@/lib/image-roles";

// A rota intersecta os slots faltantes com requestedSlots(roles, slots).
function applyFilter(missing: string[], roles?: string | null): string[] {
  const allowed = new Set(requestedSlots(roles, null));
  return missing.filter((s) => allowed.has(s));
}

describe("pending roles filter", () => {
  it("roles=photographic mantem so 1/4", () => {
    expect(applyFilter(["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"], "photographic"))
      .toEqual(["1-fundo-branco", "4-ambientada"]);
  });
  it("sem roles mantem tudo (compat)", () => {
    expect(applyFilter(["2-especificacoes", "4-ambientada"], null)).toEqual(["2-especificacoes", "4-ambientada"]);
  });
});
```

- [ ] **Step 2: Rodar e verificar que passa** (a unidade `requestedSlots` já existe)

Run: `npx vitest run tests/pending-filter.test.ts`
Expected: PASS — confirma a semântica do filtro que a rota vai aplicar.

- [ ] **Step 3: Aplicar o filtro na rota**

Em `app/api/images/pending/route.ts`:

1. Adicione o import no topo:
```ts
import { requestedSlots } from "@/lib/image-roles";
```
2. Logo após resolver o `payload` (depois da checagem de token, ~linha 30), leia o filtro:
```ts
  const allowedSlots = new Set(requestedSlots(request.nextUrl.searchParams.get("roles"), request.nextUrl.searchParams.get("slots")));
```
3. Onde hoje calcula `missingSlots` (linha 66), intersecte com o filtro:
```ts
    const missingSlots = ALL_SLOTS.filter((s) => !blocked.has(s) && allowedSlots.has(s));
```

- [ ] **Step 4: Verificar typecheck/lint**

Run: `npm run lint`
Expected: sem erros novos.

- [ ] **Step 5: Commit**

```bash
git add app/api/images/pending/route.ts tests/pending-filter.test.ts
git commit -m "feat(imagens): filtro ?roles= no /pending (robo pega so fotograficas)"
```

---

## Task 8: Caminho leve `1/4` — `runImageGenLocal` + robô `--engine`

Troca `codex exec` (pesado) por `image_gen.py edit` (leve) nas fotográficas, herdando o ambiente Codex (R$0). Interface confirmada no `marketplace-creative-agent` (`batch_marketplace_images.py:643-701`).

**Files:**
- Modify: `scripts/codex-image-lib.mjs` (nova função `runImageGenLocal`)
- Modify: `scripts/codex-image-robot.mjs` (flag `--engine`, default `codex-exec`)
- Test: `tests/run-imagegen-local.test.mjs`

**Interfaces:**
- Produces (em `codex-image-lib.mjs`):
  - `buildImageGenEditCommand({ images, prompt, model, quality, size, outPath, script, dryRun }): { bin: string; args: string[] }` — monta o comando (puro, testável).
  - `runImageGenLocal({ images, prompt, model, quality, outPath, python, script }): { ok: boolean; path?: string; error?: string; blocked?: boolean }` — executa e lê o PNG.

- [ ] **Step 1: Testar o builder do comando (puro)**

Create `tests/run-imagegen-local.test.mjs`:

```js
import { describe, it, expect } from "vitest";
import { buildImageGenEditCommand } from "../scripts/codex-image-lib.mjs";

describe("buildImageGenEditCommand", () => {
  it("monta o subcomando edit com 1 imagem, modelo, quality e out", () => {
    const { args } = buildImageGenEditCommand({
      images: ["/tmp/ref.jpg"], prompt: "uma foto", model: "gpt-image-2",
      quality: "medium", size: "1024x1024", outPath: "/tmp/out.png", script: "/h/image_gen.py",
    });
    expect(args.slice(0, 2)).toEqual(["/h/image_gen.py", "edit"]);
    expect(args).toContain("--model"); expect(args).toContain("gpt-image-2");
    expect(args).toContain("--quality"); expect(args).toContain("medium");
    expect(args).toContain("--image"); expect(args).toContain("/tmp/ref.jpg");
    expect(args).toContain("--prompt"); expect(args).toContain("uma foto");
    expect(args).toContain("--out"); expect(args).toContain("/tmp/out.png");
    // exatamente 1 referencia
    expect(args.filter((a) => a === "--image")).toHaveLength(1);
  });

  it("envia varias referencias quando passadas (lado Codex pode ate 3)", () => {
    const { args } = buildImageGenEditCommand({
      images: ["/a.jpg", "/b.jpg", "/c.jpg"], prompt: "p", model: "gpt-image-2",
      quality: "medium", size: "1024x1024", outPath: "/o.png", script: "/s.py",
    });
    expect(args.filter((a) => a === "--image")).toHaveLength(3);
  });
});
```

- [ ] **Step 2: Rodar e verificar que falha**

Run: `npx vitest run tests/run-imagegen-local.test.mjs`
Expected: FAIL — `buildImageGenEditCommand` não exportado.

- [ ] **Step 3: Implementar no `codex-image-lib.mjs`**

Adicione em `scripts/codex-image-lib.mjs` (após `runCodexImage`), e garanta os imports `existsSync`, `readFileSync`, `homedir`, `join` já presentes (estão):

```js
import { spawnSync as _spawnSync } from "node:child_process"; // ja importado como spawnSync no topo

// Caminho padrao do image_gen.py do Codex (mesmo do marketplace-creative-agent).
export function defaultImageGenScript() {
  return join(process.env.CODEX_HOME || join(homedir(), ".codex"), "skills", ".system", "imagegen", "scripts", "image_gen.py");
}

// Monta o comando `image_gen.py edit` (puro, testavel).
export function buildImageGenEditCommand({ images, prompt, model = "gpt-image-2", quality = "medium", size = "1024x1024", outPath, script, dryRun = false }) {
  const args = [
    script, "edit",
    "--model", model,
    "--size", size,
    "--quality", quality,
    "--background", "opaque",
    "--output-format", "png",
  ];
  if (dryRun) args.push("--dry-run");
  for (const img of images) args.push("--image", img);
  args.push("--prompt", prompt, "--out", outPath);
  return { bin: process.env.IMAGEGEN_PYTHON || "python", args };
}

// Executa o image_gen.py edit HERDANDO o ambiente (rota Codex, custo R$0).
// Diferente de runCodexImage, NAO ha sessao Codex => sem snapshot de rate-limit.
export function runImageGenLocal({ images, prompt, model = "gpt-image-2", quality = "medium", size = "1024x1024", outPath, script = defaultImageGenScript() }) {
  if (!existsSync(script)) {
    return { ok: false, error: `image_gen.py nao encontrado em ${script} (defina IMAGEGEN_SCRIPT/CODEX_HOME).` };
  }
  const { bin, args } = buildImageGenEditCommand({ images, prompt, model, quality, size, outPath, script });
  const res = spawnSync(bin, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  if (res.error) return { ok: false, error: res.error.message };
  if (res.status !== 0 || !existsSync(outPath)) {
    const out = `${res.stderr || ""}\n${res.stdout || ""}`;
    const blocked = /(rejeitad[ao]|bloquead[ao]).{0,40}seguran|safety|content[\s_-]?policy|pol[íi]tica de conte[úu]do/i.test(out);
    return { ok: false, blocked, error: (res.stderr || res.stdout || "Falha no image_gen edit.").trim().slice(0, 400) };
  }
  return { ok: true, path: outPath };
}
```

> Nota: o `script` recebe o caminho do `image_gen.py`; o builder o coloca como 1º arg do Python. Em `buildImageGenEditCommand` o `script` é passado explicitamente nos testes; em `runImageGenLocal` cai no `defaultImageGenScript()`.

- [ ] **Step 4: Rodar e verificar que passa**

Run: `npx vitest run tests/run-imagegen-local.test.mjs`
Expected: PASS — 2 testes verdes.

- [ ] **Step 5: Ligar o `--engine` no robô**

Em `scripts/codex-image-robot.mjs`:

1. Importe a nova função:
```js
import { IMAGE_SET, buildPrompt, runCodexImage, runImageGenLocal } from "./codex-image-lib.mjs";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs"; // ja tem mkdtemp/writeFile/readFile
```
2. Após o parse de args, leia o engine:
```js
const engine = String(args.engine || "codex-exec"); // codex-exec (atual) | image-gen (leve)
```
3. Na geração (hoje `const gen = runCodexImage({ images: refPaths, prompt });`, linha 196), troque por:
```js
    let gen;
    if (engine === "image-gen") {
      const outPath = join(tmp, `${product.id}-${img.key}.png`);
      gen = runImageGenLocal({ images: refPaths, prompt, model: process.env.IMAGEGEN_MODEL || "gpt-image-2", quality: process.env.IMAGEGEN_QUALITY || "medium", outPath });
    } else {
      gen = runCodexImage({ images: refPaths, prompt });
    }
```
4. Documente a flag no cabeçalho (bloco de comentário de opções):
```js
//   --engine     codex-exec (padrao) | image-gen (leve, usa image_gen.py edit)
```

- [ ] **Step 6: Sanidade do robô (parse + import)**

Run: `node -e "import('./scripts/codex-image-robot.mjs').catch(e => { if (/--base-url e --token/.test(e.message)) process.exit(0); throw e })"`
Expected: sai 0 (o script só reclama de faltar base-url/token, provando que importou tudo).

- [ ] **Step 7: Commit**

```bash
git add scripts/codex-image-lib.mjs scripts/codex-image-robot.mjs tests/run-imagegen-local.test.mjs
git commit -m "feat(imagens): caminho leve 1/4 via image_gen.py edit (--engine image-gen)"
```

---

## Task 9: Robô `--roles` (pega só fotográficas)

**Files:**
- Modify: `scripts/codex-image-robot.mjs`

**Interfaces:**
- Consumes: filtro `?roles=` (Task 7).
- Produces: robô chama `pending?...&roles=<valor>` quando `--roles` é passado.

- [ ] **Step 1: Ler a flag e mandar no pending**

Em `scripts/codex-image-robot.mjs`:

1. Após o parse de args:
```js
const roles = String(args.roles || ""); // ex.: "photographic" (recomendado para o robo local)
```
2. Na `runCycle`, na chamada do pending (linha 256), inclua o roles na query:
```js
  const rolesQ = roles ? `&roles=${encodeURIComponent(roles)}` : "";
  const pendRes = await fetch(`${baseUrl}/api/images/pending?${q}${rolesQ}`);
```
3. Documente no cabeçalho:
```js
//   --roles      filtra por papel: photographic (so 1/4) | text | vazio (os 4)
```

- [ ] **Step 2: Sanidade**

Run: `node -e "import('./scripts/codex-image-robot.mjs').catch(e => { if (/--base-url e --token/.test(e.message)) process.exit(0); throw e })"`
Expected: sai 0.

- [ ] **Step 3: Commit**

```bash
git add scripts/codex-image-robot.mjs
git commit -m "feat(imagens): robo aceita --roles (recomendado photographic)"
```

---

## Task 10: Worker de servidor `scripts/text-image-worker.ts` (cards `2/3` via OpenAI)

Varre os produtos com slots `text` pendentes, gera via OpenAI (1 referência), sobe pro Supabase. Roda via `tsx` no servidor (chave paga só aqui). One-shot, `--watch`, `--dry`.

**Files:**
- Create: `lib/image-claim.ts` (claim/release server-side direto no Prisma)
- Create: `scripts/text-image-worker.ts`
- Test: `tests/image-claim.test.ts`

**Interfaces:**
- Consumes: `pendingTextSlots`, `pickPaidReference` (Task 6); `buildPrompt` (Task 3, `target:"openai"`); `generateOpenAiImage` (Task 5); `estimateImageUsd`/`usdToBrl` (Task 4); `uploadImage` (`lib/supabase-storage`); `generateArtDirection` (`lib/image-art-direction`); `prisma`.
- Produces:
  - `lib/image-claim.ts`: `claimSlotDirect(productId: string, slot: string, staleMs?: number): Promise<{ claimed: boolean; reason?: string }>` e `releaseSlotDirect(productId: string, slot: string): Promise<void>` (mesma semântica da rota `claim`).
  - `scripts/text-image-worker.ts`: executável `tsx scripts/text-image-worker.ts [--watch] [--interval N] [--limit N] [--project ID] [--dry] [--cost-cap-brl N] [--brl-per-usd N]`.

- [ ] **Step 1: Teste do claim direto (mockando prisma)**

Create `tests/image-claim.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const findUnique = vi.fn();
const create = vi.fn();
const update = vi.fn();
const del = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: { productImage: { findUnique, create, update, delete: del } },
}));

import { claimSlotDirect, releaseSlotDirect } from "@/lib/image-claim";

beforeEach(() => { findUnique.mockReset(); create.mockReset(); update.mockReset(); del.mockReset(); });

describe("claimSlotDirect", () => {
  it("sem linha: cria generating e reivindica", async () => {
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: "x" });
    expect(await claimSlotDirect("p", "2-especificacoes")).toEqual({ claimed: true });
  });

  it("ja gerada (pending_review): nao reivindica", async () => {
    findUnique.mockResolvedValue({ id: "x", status: "pending_review", updatedAt: new Date() });
    expect(await claimSlotDirect("p", "2-especificacoes")).toMatchObject({ claimed: false });
  });

  it("perde a corrida (P2002): nao reivindica", async () => {
    findUnique.mockResolvedValue(null);
    create.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    expect(await claimSlotDirect("p", "2-especificacoes")).toMatchObject({ claimed: false });
  });
});

describe("releaseSlotDirect", () => {
  it("apaga so se ainda generating", async () => {
    findUnique.mockResolvedValue({ id: "x", status: "generating" });
    await releaseSlotDirect("p", "2-especificacoes");
    expect(del).toHaveBeenCalledWith({ where: { id: "x" } });
  });
});
```

- [ ] **Step 2: Rodar e verificar que falha**

Run: `npx vitest run tests/image-claim.test.ts`
Expected: FAIL — `@/lib/image-claim` inexistente.

- [ ] **Step 3: Implementar `lib/image-claim.ts`**

Create `lib/image-claim.ts`:

```ts
import { prisma } from "@/lib/prisma";

const STALE_MS = 10 * 60 * 1000;

// Claim server-side (mesma semantica da rota /api/images/claim, sem HTTP).
export async function claimSlotDirect(productId: string, slot: string, staleMs = STALE_MS): Promise<{ claimed: boolean; reason?: string }> {
  const existing = await prisma.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: productId, slot } } });
  if (existing) {
    const fresh = Date.now() - existing.updatedAt.getTime() < staleMs;
    if (existing.status === "approved" || existing.status === "pending_review") return { claimed: false, reason: "ja gerada" };
    if (existing.status === "generating" && fresh) return { claimed: false, reason: "em andamento" };
    await prisma.productImage.update({ where: { id: existing.id }, data: { status: "generating" } });
    return { claimed: true };
  }
  try {
    await prisma.productImage.create({ data: { productReviewId: productId, slot, status: "generating" } });
    return { claimed: true };
  } catch (error: any) {
    if (error?.code === "P2002") return { claimed: false, reason: "reivindicado por outro" };
    throw error;
  }
}

export async function releaseSlotDirect(productId: string, slot: string): Promise<void> {
  const existing = await prisma.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: productId, slot } } });
  if (existing && existing.status === "generating") {
    await prisma.productImage.delete({ where: { id: existing.id } });
  }
}
```

- [ ] **Step 4: Rodar e verificar que passa**

Run: `npx vitest run tests/image-claim.test.ts`
Expected: PASS — 4 testes verdes.

- [ ] **Step 5: Implementar o worker**

Create `scripts/text-image-worker.ts`:

```ts
#!/usr/bin/env tsx
// Worker de SERVIDOR: gera os cards de texto (2/3) via OpenAI API (chave paga,
// SO no env do servidor). Varre produtos aprovados com slots de texto pendentes,
// reivindica, gera (1 referencia) e sobe pro Supabase. Roda via: tsx scripts/text-image-worker.ts
//
// Envs: OPENAI_BILLING_KEY (obrigatoria), OPENAI_BILLING_BASE_URL,
//       OPENAI_IMAGE_MODEL_TEXT (gpt-image-1-mini), OPENAI_IMAGE_QUALITY_TEXT (medium),
//       BRL_PER_USD (5.5), IMAGE_COST_CAP_BRL (aviso), AI_API_KEY (diretor de arte).

import { prisma } from "../lib/prisma";
import { uploadImage } from "../lib/supabase-storage";
import { resolveAiReferenceUrls } from "../lib/candidate-media";
import { pendingTextSlots, pickPaidReference } from "../lib/text-image-eligibility";
import { estimateImageUsd, usdToBrl } from "../lib/image-cost";
import { generateOpenAiImage } from "../lib/openai-image";
import { generateArtDirection } from "../lib/image-art-direction";
import { fromJsonString } from "../lib/json";
// @ts-expect-error — .mjs sem tipos no escopo do tsc, resolvido em runtime pelo tsx + .d.ts
import { buildPrompt, IMAGE_SET } from "./image-prompt.mjs";

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const watch = Boolean(args.watch);
const interval = Math.max(15, Number(args.interval || 60));
const limit = Number(args.limit || 0);
const projectFilter = args.project ? String(args.project) : null;
const dry = Boolean(args.dry);
const brlPerUsd = Number(args["brl-per-usd"] || process.env.BRL_PER_USD || 5.5);
const costCapBrl = Number(args["cost-cap-brl"] || process.env.IMAGE_COST_CAP_BRL || 0);

const billingKey = process.env.OPENAI_BILLING_KEY || "";
const billingBaseUrl = process.env.OPENAI_BILLING_BASE_URL || "https://api.openai.com/v1";
const model = process.env.OPENAI_IMAGE_MODEL_TEXT || "gpt-image-1-mini";
const quality = process.env.OPENAI_IMAGE_QUALITY_TEXT || "medium";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleTimeString();
const stripHtml = (h?: string | null) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const { claimSlotDirect, releaseSlotDirect } = await import("../lib/image-claim");

async function runCycle(): Promise<number> {
  const now = Date.now();
  const products = await prisma.productReview.findMany({
    where: {
      relationType: { not: "variation" },
      imageGenApproved: true,
      useOwnImages: false,
      ...(projectFilter ? { projectId: projectFilter } : {}),
    },
    include: {
      candidates: true,
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
      images: { select: { slot: true, status: true, updatedAt: true, rejectionReason: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  let processed = 0;
  let totalUsd = 0;
  for (const product of products) {
    if (limit > 0 && processed >= limit) break;
    if (fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim()).length) continue;

    const slots = pendingTextSlots(product.images, now);
    if (!slots.length) continue;

    const ai = product.aiGenerations[0];
    const hasDescription = Boolean((ai?.descriptionHtml || ai?.titleSeo || "").trim());
    if (!hasDescription) continue;

    const latestDecision = product.decisions[0];
    const linked = latestDecision?.candidateId ? product.candidates.find((c) => c.id === latestDecision.candidateId) ?? null : null;
    const referenceUrl = pickPaidReference({
      aiReferenceSource: product.aiReferenceSource,
      aiReferenceImages: product.aiReferenceImages,
      referencePhotoUrls: product.referencePhotoUrls,
      manualPhotoUrl: product.manualPhotoUrl,
      candidate: linked,
    });
    if (!referenceUrl) continue;

    const title = (ai?.titleSeo || product.originalName || "Produto").trim();
    const desc = (stripHtml(ai?.descriptionHtml) || [product.brand, product.sku].filter(Boolean).join(" ")).slice(0, 800);

    // Direcao de arte: usa o cache se houver, senao gera (mesmo modelo do app).
    let artDirection: any = fromJsonString<any>(product.imageArtDirection, null);
    if (!artDirection) {
      try {
        const allRefs = resolveAiReferenceUrls({
          aiReferenceSource: product.aiReferenceSource, aiReferenceImages: product.aiReferenceImages,
          referencePhotoUrls: product.referencePhotoUrls, manualPhotoUrl: product.manualPhotoUrl, candidate: linked,
        }).slice(0, 5);
        const gen = await generateArtDirection({ title, desc, photoUrls: allRefs });
        artDirection = gen.artDirection;
        await prisma.productReview.update({ where: { id: product.id }, data: { imageArtDirection: JSON.stringify(artDirection), imageArtDirectionAt: new Date() } });
      } catch (e: any) {
        console.error(`[${stamp()}] ${product.id}: sem direcao de arte (${e.message}) - gerando sem brief.`);
        artDirection = null;
      }
    }

    console.log(`\n[${stamp()}] ${title} (${product.id}) - cards: ${slots.join(", ")}`);
    for (const slot of slots) {
      const img = IMAGE_SET.find((i: any) => i.key === slot);
      if (!img) continue;

      if (dry) { console.log(`  - ${slot}: (dry) geraria com ${model}/${quality}, 1 ref`); processed++; continue; }
      if (!billingKey) { console.error(`  - ${slot}: SEM OPENAI_BILLING_KEY - erro claro, pulando.`); continue; }

      const claim = await claimSlotDirect(product.id, slot);
      if (!claim.claimed) { console.log(`  - ${slot}: pulado (${claim.reason})`); continue; }

      const correction = product.images.find((i) => i.slot === slot && i.status === "rejected")?.rejectionReason || "";
      const prompt = buildPrompt(img, { title, desc, imageCount: 1, artDirection, correction, target: "openai" });
      try {
        const t0 = Date.now();
        const result = await generateOpenAiImage({ apiKey: billingKey, baseUrl: billingBaseUrl, model, quality, prompt, referenceUrl });
        const storagePath = `${product.projectId}/${product.id}/${slot}.png`;
        const { publicUrl } = await uploadImage(storagePath, result.pngBytes, "image/png");
        const usd = estimateImageUsd(model, quality, true);
        totalUsd += usd;
        await prisma.productImage.upsert({
          where: { productReviewId_slot: { productReviewId: product.id, slot } },
          create: { productReviewId: product.id, slot, label: img.label, status: "pending_review", storagePath, publicUrl, refImageUrl: referenceUrl, promptUsed: prompt.slice(0, 2000), tokensTotal: result.usage.total, tokensInput: result.usage.input, tokensOutput: result.usage.output, rejectionReason: null, error: null },
          update: { label: img.label, status: "pending_review", storagePath, publicUrl, refImageUrl: referenceUrl, promptUsed: prompt.slice(0, 2000), tokensTotal: result.usage.total, tokensInput: result.usage.input, tokensOutput: result.usage.output, rejectionReason: null, error: null },
        });
        console.log(`    ✔ ${slot} em ${Math.round((Date.now() - t0) / 1000)}s (~$${usd.toFixed(3)}): ${publicUrl}`);
      } catch (e: any) {
        await releaseSlotDirect(product.id, slot);
        const blocked = e?.status === 400 && /safety|moderation|content[\s_-]?policy|pol[íi]tica/i.test(String(e.message));
        if (blocked) {
          console.error(`    ⛔ ${slot}: recusado pela politica da OpenAI - pausando o produto.`);
          await prisma.productReview.update({ where: { id: product.id }, data: { imageGenApproved: false, imageGenError: String(e.message).slice(0, 300) } });
          break; // proximo produto
        }
        console.error(`    ✗ ${slot}: ${e.message}`);
      }
    }
    processed++;
  }

  const brl = usdToBrl(totalUsd, brlPerUsd);
  if (totalUsd > 0) {
    console.log(`[${stamp()}] ciclo: ~$${totalUsd.toFixed(3)} (~R$${brl.toFixed(2)}) em cards pagos.`);
    if (costCapBrl > 0 && brl > costCapBrl) console.warn(`[${stamp()}] AVISO: custo do ciclo (R$${brl.toFixed(2)}) passou do teto R$${costCapBrl}.`);
  }
  return products.length;
}

if (watch) {
  console.log(`Worker de texto ligado: a cada ${interval}s. Modelo ${model}/${quality}. Ctrl+C para parar.`);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try { await runCycle(); } catch (e: any) { console.error(`[${stamp()}] ${e.message}`); }
    await sleep(interval * 1000);
  }
} else {
  try { await runCycle(); await prisma.$disconnect(); process.exit(0); }
  catch (e: any) { console.error(e.message); await prisma.$disconnect(); process.exit(2); }
}
```

- [ ] **Step 6: Typecheck do worker (sem rodar)**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: sem erros (o `// @ts-expect-error` cobre o import do `.mjs`; o `.d.ts` da Task 3 também o tipa).

- [ ] **Step 7: Smoke `--dry` (sem chave, sem gerar)**

Run: `OPENAI_BILLING_KEY= npx tsx scripts/text-image-worker.ts --dry --limit 1`
Expected: conecta no banco, lista no máximo 1 produto e imprime `(dry) geraria com gpt-image-1-mini/medium, 1 ref` para os slots de texto pendentes (ou nada, se não houver). Não chama a OpenAI nem o Storage.

- [ ] **Step 8: Commit**

```bash
git add lib/image-claim.ts scripts/text-image-worker.ts tests/image-claim.test.ts
git commit -m "feat(imagens): worker de servidor gera cards 2/3 via OpenAI (1 ref, custo)"
```

---

## Task 11: Config, scripts e documentação

**Files:**
- Modify: `.env.example`
- Modify: `package.json` (script `image-worker`)
- Modify: `ROBO-IMAGENS.md` (seção da arquitetura híbrida)

**Interfaces:**
- Produces: `npm run image-worker` roda o worker; `.env.example` documenta todas as envs novas.

- [ ] **Step 1: Adicionar envs no `.env.example`**

Acrescente ao fim de `.env.example`:

```bash
# --- Geracao hibrida de imagens (cards 2/3 via OpenAI API paga) ---
# Chave PAGA, SO no servidor (nunca nos PCs dos operadores).
OPENAI_BILLING_KEY=
OPENAI_BILLING_BASE_URL=https://api.openai.com/v1
OPENAI_IMAGE_MODEL_TEXT=gpt-image-1-mini
OPENAI_IMAGE_QUALITY_TEXT=medium
BRL_PER_USD=5.5
IMAGE_COST_CAP_BRL=0
# --- Caminho leve das fotograficas 1/4 (robo local, image_gen.py edit) ---
# IMAGEGEN_PYTHON=python
# IMAGEGEN_SCRIPT=  (default ~/.codex/skills/.system/imagegen/scripts/image_gen.py)
# IMAGEGEN_MODEL=gpt-image-2
# IMAGEGEN_QUALITY=medium
```

- [ ] **Step 2: Adicionar o script no `package.json`**

No bloco `"scripts"`:

```json
    "image-worker": "tsx scripts/text-image-worker.ts",
```

- [ ] **Step 3: Documentar a arquitetura híbrida no `ROBO-IMAGENS.md`**

Adicione uma seção nova no topo do `ROBO-IMAGENS.md` (logo após o título), explicando os dois workers:

```markdown
## Arquitetura híbrida (a partir de 2026-06)

As 4 imagens saem por **duas rotas**, conforme o papel:

| Slot | Rota | Onde roda | Custo |
|---|---|---|---|
| 1-fundo-branco, 4-ambientada | Codex (`image_gen.py`) | robô **no seu PC** | R$0 |
| 2-especificacoes, 3-avaliacoes | OpenAI API paga | **no servidor** | ~R$22/100 |

- **Robô local** (este guia): rode com `--roles photographic` para pegar só 1/4, e
  `--engine image-gen` para o caminho leve.
  `node scripts/codex-image-robot.mjs --base-url <URL> --token <T> --roles photographic --engine image-gen --watch`
- **Worker de servidor** (cards 2/3): roda no servidor com a chave paga no env.
  `npm run image-worker -- --watch` (precisa de `OPENAI_BILLING_KEY`).
```

- [ ] **Step 4: Verificar o build**

Run: `npm run build`
Expected: `prisma generate && next build` sem erros de tipo (inclui `scripts/*.ts`).

- [ ] **Step 5: Commit**

```bash
git add .env.example package.json ROBO-IMAGENS.md
git commit -m "docs(imagens): envs, script image-worker e guia da arquitetura hibrida"
```

---

## Task 12: Validação de rollout (gates manuais, antes do merge)

Sem código novo — é o checklist de validação das premissas antes de mergear para `main`. Documente os resultados como comentário no PR.

- [ ] **Step 1: Suíte completa verde**

Run: `npm test`
Expected: todos os testes (Tasks 1–10) verdes.

- [ ] **Step 2: Build limpo**

Run: `npm run build`
Expected: sem erros.

- [ ] **Step 3: Gate de qualidade do caminho leve `1/4`**

Em alguns produtos reais, gere `1/4` com `--engine image-gen` e compare com `--engine codex-exec`. Critério: fidelidade do produto equivalente. Só então recomende `image-gen` como default para os operadores. Registre o veredito no PR.

- [ ] **Step 4: Gate de custo do lado pago `2/3`**

Rode `npm run image-worker -- --limit 2` num projeto real e confira: (a) os 2 cards aparecem em `pending_review` na galeria; (b) cada card usou **1 referência**; (c) a `usage` real da OpenAI bate com a estimativa (~$0,023/card). Extrapole para R$/100 e confirme ≤ ~R$25.

- [ ] **Step 5: Premissa custo-zero do Codex**

Confirme (no painel/limites do Codex) que `1/4` via `image_gen.py` consome janela mas **não** gera cobrança incremental em dinheiro.

- [ ] **Step 6: Anti-duplicação entre os dois workers**

Com o robô (`--roles photographic`) e o worker de servidor rodando ao mesmo tempo num produto novo: confirme que `1/4` saem pelo robô e `2/3` pelo worker, sem nenhum slot duplicado nem gerado duas vezes (a trava de claim cobre isso).

- [ ] **Step 7: Finalizar a branch**

Use a skill `superpowers:finishing-a-development-branch` para mergear `feat/geracao-hibrida-imagens` em `main` após todos os gates verdes.

---

## Self-Review (cobertura da spec)

- **Mapeamento por papel** → Tasks 2 (roles), 7 (robô só 1/4), 10 (worker só 2/3). ✓
- **Dois workers, mesma fila** → Task 7 (filtro pending) + Task 10 (claim direto reusa a trava). ✓
- **Caminho leve 1/4 (`image_gen.py`) com gate** → Task 8 (engine) + Task 12 (gate de qualidade). ✓
- **1 referência no lado pago** → Task 5 (cliente envia 1) + Task 6 (`pickPaidReference`) + teste de contagem. ✓
- **Chave paga só no servidor** → Task 10 (worker lê `OPENAI_BILLING_KEY`, erro claro sem ela) + Task 11 (.env.example). ✓
- **Estimador + cost-cap (só 2/3)** → Task 4 + Task 10 (acumula custo, avisa no teto). ✓
- **`render_local` fora de escopo** → não há task; revisão humana é a rede (documentado). ✓
- **Custo ~R$22/100 confirmado por usage real** → Task 12 step 4. ✓
- **Sem placeholders / código completo** → cada task traz código real e comandos com saída esperada. ✓
