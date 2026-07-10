# Projetos por ERP (Bling vs Olist) + teto de imagem por ERP — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Execução com Opus 4.8** (pedido do usuário).

**Goal:** Cada projeto passa a pertencer a um ERP (`bling` ou `olist`), escolhido na criação; esse campo define em qual aba o projeto aparece, qual conexão/botão de export mostra, e qual teto de peso as imagens respeitam (Bling 2,9 MB; Olist 1,9 MB).

**Architecture:** Um campo `Project.erp` (string, default `"bling"`) vira fonte única de verdade. Dois módulos novos e leves — `lib/erp.ts` (conceito de ERP) e `lib/image-budget.ts` (tetos + finalização de imagem) — centralizam a lógica. O teto flui do `erp` do projeto até os dois pontos onde a imagem é finalizada: o worker de cards (slots 2/3) e a rota de upload do robô (slots 1/4). A UI ganha abas e um seletor de ERP; as rotas de export ganham guarda por ERP.

**Tech Stack:** Next.js 15 (App Router), Prisma/Postgres, TypeScript, Vitest, sharp, satori/resvg.

## Global Constraints

- Spec de referência: `docs/superpowers/specs/2026-07-10-projetos-por-erp-imagem-design.md`.
- Tetos exatos: `bling = 2_900_000` bytes; `olist = 1_900_000` bytes. Fallback sempre `bling`.
- Slots 1/4 (fotos do robô) passam a ser normalizados para **1200×1200** no upload, além de comprimidos ao teto do ERP.
- `erp` é escolhido na criação e **imutável** — nenhum endpoint de troca.
- Um projeto nunca usa os dois ERPs. Exclusividade garantida por UI + guarda 409 (não por constraint de banco).
- Zero regressão no Bling: default `"bling"` + fallback do budget = comportamento atual idêntico.
- Não recomprimir imagens já existentes.
- Convenção do repo: "enums" são `String` no Prisma (ver `ExportStatus.target`, `role`, `source`).
- Testes em `tests/*.test.ts`, rodados com Vitest.

---

## File Structure

**Novos:**
- `lib/erp.ts` — tipo `Erp`, lista `ERPS`, `normalizeErp(value)`. Conceito de ERP, sem dependências.
- `lib/image-budget.ts` — `IMAGE_MAX_BYTES`, `imageBudget(erp)`, tipo `EncodedImage`, `encodeWithinBudget`, `normalizeUploadedImage`, `imageFormatMeta`. Depende só de `sharp` e `lib/erp`.
- `tests/erp.test.ts`, `tests/image-budget.test.ts`.

**Modificados:**
- `prisma/schema.prisma` — campo `Project.erp`.
- `lib/card-compositor.ts` — remove `MAX_BYTES`/`encodeWithinBudget` locais; importa de `image-budget`; `maxBytes` em `renderInfoCard`/`finalizeAiCard`.
- `scripts/text-image-worker.ts` — traz `erp` na query; passa `maxBytes`.
- `lib/supabase-storage.ts` — nova `deleteImage(path)`.
- `app/api/images/upload/route.ts` — normaliza slots 1/4.
- `app/api/projects/route.ts` — aceita/grava `erp`.
- `app/projects/page.tsx` + `components/ProjectsBoard.tsx` — abas + seletor de ERP + painel Olist.
- `app/products/page.tsx` + `components/products/ProductsWorklist.tsx` — botão de export único por ERP.
- `app/api/export/bling-api/route.ts` + `app/api/export/olist-api/route.ts` — guarda 409.
- `components/SettingsForm.tsx` — remove `defaultExportTarget`.
- `app/api/n8n/products/[id]/export/route.ts` — usa `product.project.erp`.

---

## Task 0: Setup — atualizar checkout e abrir branch

**Files:** nenhum (operação de git).

O checkout local está na branch `feat/relatorio-imagens-pagas`, ~40 commits atrás de `origin/main` (onde a Olist já vive). Toda a implementação parte de `origin/main` atualizado.

- [ ] **Step 1: Preservar a spec e este plano (foram escritos na branch antiga, ainda untracked)**

Copiar para fora do repo antes de trocar de branch, senão o `stash -u` os leva junto:

```bash
cd /c/Users/makfo/AUTOMATRUTH
SCRATCH="/c/Users/makfo/AppData/Local/Temp/claude/erp-docs"
mkdir -p "$SCRATCH"
cp docs/superpowers/specs/2026-07-10-projetos-por-erp-imagem-design.md "$SCRATCH/"
cp docs/superpowers/plans/2026-07-10-projetos-por-erp-imagem.md "$SCRATCH/"
```

- [ ] **Step 2: Salvar mudanças pendentes**

Há mudanças não commitadas em `HANDOFF.md` e `.superpowers/`. Confirme com o usuário se descarta ou faz stash. Assumindo stash:

```bash
git stash push -u -m "wip antes de projetos-por-erp"
```

- [ ] **Step 3: Atualizar main e criar branch**

```bash
git fetch origin
git checkout main
git pull --ff-only origin main
git checkout -b feat/projetos-por-erp
```

- [ ] **Step 4: Restaurar a spec e o plano na branch nova e commitar**

```bash
SCRATCH="/c/Users/makfo/AppData/Local/Temp/claude/erp-docs"
mkdir -p docs/superpowers/specs docs/superpowers/plans
cp "$SCRATCH/2026-07-10-projetos-por-erp-imagem-design.md" docs/superpowers/specs/
cp "$SCRATCH/2026-07-10-projetos-por-erp-imagem.md" docs/superpowers/plans/
git add docs/superpowers/specs/2026-07-10-projetos-por-erp-imagem-design.md docs/superpowers/plans/2026-07-10-projetos-por-erp-imagem.md
git commit -m "docs: spec + plano de projetos por ERP (Bling/Olist) + teto de imagem"
```

- [ ] **Step 5: Instalar deps e confirmar baseline verde**

```bash
npm ci
npm test
npx tsc --noEmit
```

Expected: suíte atual passa (baseline ~191 testes), tsc limpo. Anote o número exato de testes para comparar depois.

- [ ] **Step 6: Confirmar que a Olist está presente no tree agora**

```bash
test -f app/api/olist/oauth/callback/route.ts && grep -c "ProjectOlistApp" prisma/schema.prisma
```

Expected: arquivo existe e `1`. Se não, a atualização falhou — pare e investigue.

---

## Task 1: `lib/erp.ts` — conceito de ERP

**Files:**
- Create: `lib/erp.ts`
- Test: `tests/erp.test.ts`

**Interfaces:**
- Produces: `type Erp = "bling" | "olist"`; `const ERPS: readonly Erp[]`; `function normalizeErp(value: string | null | undefined): Erp` (fallback `"bling"`).

- [ ] **Step 1: Escrever o teste que falha**

```ts
// tests/erp.test.ts
import { describe, it, expect } from "vitest";
import { ERPS, normalizeErp } from "../lib/erp";

describe("normalizeErp", () => {
  it("aceita os ERPs validos", () => {
    expect(normalizeErp("bling")).toBe("bling");
    expect(normalizeErp("olist")).toBe("olist");
  });
  it("normaliza caixa/espacos", () => {
    expect(normalizeErp(" OLIST ")).toBe("olist");
  });
  it("faz fallback para bling em valor invalido/vazio/nulo", () => {
    expect(normalizeErp("xpto")).toBe("bling");
    expect(normalizeErp("")).toBe("bling");
    expect(normalizeErp(null)).toBe("bling");
    expect(normalizeErp(undefined)).toBe("bling");
  });
  it("ERPS lista os dois", () => {
    expect(ERPS).toEqual(["bling", "olist"]);
  });
});
```

- [ ] **Step 2: Rodar o teste e ver falhar**

Run: `npx vitest run tests/erp.test.ts`
Expected: FAIL (`Cannot find module '../lib/erp'`).

- [ ] **Step 3: Implementar**

```ts
// lib/erp.ts
// Conceito de ERP de destino de um projeto. Fonte unica de verdade para o valor
// de Project.erp, usada pela criacao de projeto, guarda de export e teto de imagem.
export type Erp = "bling" | "olist";

export const ERPS: readonly Erp[] = ["bling", "olist"];

// Normaliza qualquer entrada para um Erp valido; default "bling" (garante zero
// regressao: qualquer caminho sem erp se comporta como Bling, o padrao de hoje).
export function normalizeErp(value: string | null | undefined): Erp {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "olist" ? "olist" : "bling";
}
```

- [ ] **Step 4: Rodar o teste e ver passar**

Run: `npx vitest run tests/erp.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/erp.ts tests/erp.test.ts
git commit -m "feat(erp): conceito de ERP do projeto (normalizeErp + ERPS)"
```

---

## Task 2: `lib/image-budget.ts` — tetos e finalização de imagem

**Files:**
- Create: `lib/image-budget.ts`
- Test: `tests/image-budget.test.ts`

**Interfaces:**
- Consumes: `Erp`, `normalizeErp` de `lib/erp`.
- Produces:
  - `const IMAGE_MAX_BYTES: Record<Erp, number>` = `{ bling: 2_900_000, olist: 1_900_000 }`
  - `function imageBudget(erp: string | null | undefined): number`
  - `type EncodedImage = { bytes: Uint8Array; format: "png" | "jpeg" }`
  - `function encodeWithinBudget(png: Buffer, maxBytes: number): Promise<EncodedImage>`
  - `function normalizeUploadedImage(bytes: Uint8Array, maxBytes: number): Promise<EncodedImage>` (resize 1200×1200 cover + encodeWithinBudget)
  - `function imageFormatMeta(format: "png" | "jpeg"): { ext: "png" | "jpg"; contentType: string }`

- [ ] **Step 1: Escrever os testes que falham**

```ts
// tests/image-budget.test.ts
import { describe, it, expect } from "vitest";
import sharp from "sharp";
import {
  IMAGE_MAX_BYTES,
  imageBudget,
  encodeWithinBudget,
  normalizeUploadedImage,
  imageFormatMeta,
} from "../lib/image-budget";

// PNG solido NxN (pequeno em bytes: cor chapada comprime muito).
async function solidPng(size: number): Promise<Buffer> {
  return sharp({ create: { width: size, height: size, channels: 3, background: { r: 10, g: 120, b: 60 } } })
    .png()
    .toBuffer();
}

describe("imageBudget", () => {
  it("mapeia os ERPs para os tetos exatos", () => {
    expect(IMAGE_MAX_BYTES).toEqual({ bling: 2_900_000, olist: 1_900_000 });
    expect(imageBudget("bling")).toBe(2_900_000);
    expect(imageBudget("olist")).toBe(1_900_000);
  });
  it("faz fallback para o teto do bling", () => {
    expect(imageBudget(null)).toBe(2_900_000);
    expect(imageBudget("xpto")).toBe(2_900_000);
  });
});

describe("encodeWithinBudget", () => {
  it("mantem PNG quando cabe no teto", async () => {
    const png = await solidPng(1200);
    const out = await encodeWithinBudget(png, 2_900_000);
    expect(out.format).toBe("png");
    expect(out.bytes.byteLength).toBeLessThanOrEqual(2_900_000);
  });
  it("cai para JPEG quando o PNG estoura o teto", async () => {
    const png = await solidPng(1200);
    // teto minusculo forca o caminho JPEG.
    const out = await encodeWithinBudget(png, 100);
    expect(out.format).toBe("jpeg");
  });
});

describe("normalizeUploadedImage", () => {
  it("redimensiona para 1200x1200 e respeita o teto", async () => {
    const big = await solidPng(2000);
    const out = await normalizeUploadedImage(new Uint8Array(big), 1_900_000);
    const meta = await sharp(Buffer.from(out.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
    expect(out.bytes.byteLength).toBeLessThanOrEqual(1_900_000);
  });
});

describe("imageFormatMeta", () => {
  it("mapeia format -> ext/contentType", () => {
    expect(imageFormatMeta("png")).toEqual({ ext: "png", contentType: "image/png" });
    expect(imageFormatMeta("jpeg")).toEqual({ ext: "jpg", contentType: "image/jpeg" });
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/image-budget.test.ts`
Expected: FAIL (`Cannot find module '../lib/image-budget'`).

- [ ] **Step 3: Implementar**

```ts
// lib/image-budget.ts
// Teto de peso das imagens por ERP + finalizacao (encode/normalize). Modulo LEVE:
// depende so de sharp (nao arrasta satori/resvg/fontes como o card-compositor),
// para poder ser usado tanto no worker de cards quanto na rota de upload do robo.
import sharp from "sharp";
import { normalizeErp, type Erp } from "@/lib/erp";

const SIZE = 1200;

// Bling aceita ate 3 MB; Olist ate 2 MB. Usamos margem sob cada limite.
export const IMAGE_MAX_BYTES: Record<Erp, number> = {
  bling: 2_900_000,
  olist: 1_900_000,
};

export function imageBudget(erp: string | null | undefined): number {
  return IMAGE_MAX_BYTES[normalizeErp(erp)];
}

export type EncodedImage = { bytes: Uint8Array; format: "png" | "jpeg" };

export function imageFormatMeta(format: "png" | "jpeg"): { ext: "png" | "jpg"; contentType: string } {
  return format === "jpeg"
    ? { ext: "jpg", contentType: "image/jpeg" }
    : { ext: "png", contentType: "image/png" };
}

// Encoda dentro do teto: PNG por padrao; JPEG em degraus de qualidade se estourar.
// (Movida de lib/card-compositor.ts; maxBytes agora e parametro.)
export async function encodeWithinBudget(png: Buffer, maxBytes: number): Promise<EncodedImage> {
  if (png.byteLength <= maxBytes) {
    return { bytes: new Uint8Array(png), format: "png" };
  }
  for (const quality of [92, 85, 80, 72, 65, 55]) {
    const jpg = await sharp(png).jpeg({ quality }).toBuffer();
    if (jpg.byteLength <= maxBytes || quality === 55) {
      return { bytes: new Uint8Array(jpg), format: "jpeg" };
    }
  }
  return { bytes: new Uint8Array(png), format: "png" };
}

// Normaliza uma imagem crua (slots 1/4 do robo) para 1200x1200 e aplica o teto.
export async function normalizeUploadedImage(bytes: Uint8Array, maxBytes: number): Promise<EncodedImage> {
  const png = await sharp(Buffer.from(bytes)).resize(SIZE, SIZE, { fit: "cover" }).png({ compressionLevel: 9 }).toBuffer();
  return encodeWithinBudget(png, maxBytes);
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/image-budget.test.ts`
Expected: PASS (4 blocos).

- [ ] **Step 5: Commit**

```bash
git add lib/image-budget.ts tests/image-budget.test.ts
git commit -m "feat(image): teto de imagem por ERP + encode/normalize (image-budget)"
```

---

## Task 3: Schema — `Project.erp` + migração

**Files:**
- Modify: `prisma/schema.prisma` (model `Project`, após `blingTag`)

**Interfaces:**
- Produces: coluna `Project.erp` (default `"bling"`), disponível no Prisma Client.

- [ ] **Step 1: Adicionar o campo**

No model `Project` (`prisma/schema.prisma`), logo após a linha `blingTag String?`, inserir:

```prisma
  // ERP de destino do projeto (escolhido na criacao, imutavel). "bling" | "olist".
  // Define aba, painel de conexao, botao de export e teto de peso das imagens.
  erp           String        @default("bling")
```

- [ ] **Step 2: Gerar a migração**

```bash
npx prisma migrate dev --name add_project_erp
```

Expected: cria `prisma/migrations/<timestamp>_add_project_erp/migration.sql` com `ALTER TABLE "Project" ADD COLUMN "erp" TEXT NOT NULL DEFAULT 'bling';` e regenera o client. Todos os projetos existentes ficam `"bling"` sem backfill.

- [ ] **Step 3: Verificar tipos**

```bash
npx tsc --noEmit
```

Expected: limpo (o campo aparece no tipo `Project`).

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): Project.erp (bling|olist), default bling, migracao aditiva"
```

---

## Task 4: `card-compositor.ts` usa `image-budget` + `maxBytes`

**Files:**
- Modify: `lib/card-compositor.ts`

**Interfaces:**
- Consumes: `encodeWithinBudget`, `EncodedImage` de `lib/image-budget`.
- Produces (assinaturas novas): `renderInfoCard(opts: { scene; artDirection; slot; maxBytes: number }): Promise<CardImage | null>`; `finalizeAiCard(imageBytes: Uint8Array, maxBytes: number): Promise<CardImage>`. `CardImage = EncodedImage & { width: 1200; height: 1200 }`.

- [ ] **Step 1: Trocar imports e constante**

No topo de `lib/card-compositor.ts`, adicionar o import e remover a constante `MAX_BYTES` (linha 11):

```ts
import { encodeWithinBudget, type EncodedImage } from "@/lib/image-budget";
```

Remover a linha:
```ts
const MAX_BYTES = 2_900_000;
```
(Manter `const SIZE = 1200;`.)

- [ ] **Step 2: Remover a `encodeWithinBudget` local e ajustar o tipo `CardImage`**

Apagar a função local `async function encodeWithinBudget(png: Buffer): Promise<CardImage> { ... }` inteira. Trocar a declaração de `CardImage` por:

```ts
type CardImage = EncodedImage & { width: 1200; height: 1200 };
```

- [ ] **Step 3: `renderInfoCard` recebe e usa `maxBytes`**

Trocar a assinatura e o `return` final de `renderInfoCard`:

```ts
export async function renderInfoCard(opts: {
  scene: Uint8Array; artDirection: ArtDirection; slot: "2-especificacoes" | "3-avaliacoes"; maxBytes: number;
}): Promise<CardImage | null> {
  const model = buildCardModel(opts.artDirection, opts.slot);
  if (!model) return null;

  const overlay = await renderOverlayPng(model);
  const composited = sharp(Buffer.from(opts.scene))
    .resize(SIZE, SIZE, { fit: "cover" })
    .composite([{ input: overlay, top: 0, left: 0 }]);

  const enc = await encodeWithinBudget(await composited.png({ compressionLevel: 9 }).toBuffer(), opts.maxBytes);
  return { ...enc, width: SIZE, height: SIZE };
}
```

- [ ] **Step 4: `finalizeAiCard` recebe e usa `maxBytes`**

```ts
export async function finalizeAiCard(imageBytes: Uint8Array, maxBytes: number): Promise<CardImage> {
  const png = await sharp(Buffer.from(imageBytes)).resize(SIZE, SIZE, { fit: "cover" }).png({ compressionLevel: 9 }).toBuffer();
  const enc = await encodeWithinBudget(png, maxBytes);
  return { ...enc, width: SIZE, height: SIZE };
}
```

- [ ] **Step 5: Verificar tipos (o worker vai quebrar — esperado, corrigido na Task 5)**

```bash
npx tsc --noEmit
```

Expected: os ÚNICOS erros devem ser em `scripts/text-image-worker.ts` (chamadas sem `maxBytes`). `card-compositor.ts` em si compila. Se houver erro em outro arquivo, investigue.

- [ ] **Step 6: Commit**

```bash
git add lib/card-compositor.ts
git commit -m "refactor(card): maxBytes parametrizado + encodeWithinBudget vindo de image-budget"
```

---

## Task 5: Worker passa `maxBytes` derivado do ERP

**Files:**
- Modify: `scripts/text-image-worker.ts`

**Interfaces:**
- Consumes: `imageBudget` de `lib/image-budget`; `renderInfoCard`/`finalizeAiCard` (Task 4).

- [ ] **Step 1: Importar `imageBudget`**

Adicionar ao bloco de imports (junto de `renderInfoCard, finalizeAiCard`):

```ts
import { imageBudget } from "../lib/image-budget";
```

- [ ] **Step 2: Trazer `erp` na query do produto**

No `prisma.productReview.findMany` de `runCycle`, no `include`, trocar o select de `project` para incluir `erp`:

```ts
      project: { select: { name: true, ownerId: true, erp: true, owner: { select: { email: true, teamId: true } } } },
```

- [ ] **Step 3: Calcular `maxBytes` e passar aos finalizadores**

No `for (const slot of slots)`, logo após o `const correction = ...` (antes de montar o prompt), calcular:

```ts
      const maxBytes = imageBudget(product.project?.erp);
```

Trocar o bloco que gera o `card`:

```ts
        const card = sceneOnly
          ? await renderInfoCard({ scene: result.pngBytes, artDirection: artDirection as import("@/lib/image-art-direction").ArtDirection, slot: slot as "2-especificacoes" | "3-avaliacoes", maxBytes })
          : await finalizeAiCard(result.pngBytes, maxBytes);
```

(O restante — `ext`/`contentType`/`storagePath`/upload — permanece igual, pois `card.format` continua existindo.)

- [ ] **Step 4: Verificar tipos**

```bash
npx tsc --noEmit
```

Expected: limpo (os erros da Task 4 somem).

- [ ] **Step 5: Commit**

```bash
git add scripts/text-image-worker.ts
git commit -m "feat(worker): teto de imagem dos cards 2/3 segue o erp do projeto"
```

---

## Task 6: Normalizar slots 1/4 no upload do robô

**Files:**
- Modify: `lib/supabase-storage.ts` (nova `deleteImage`)
- Modify: `app/api/images/upload/route.ts`

**Interfaces:**
- Consumes: `imageBudget`, `normalizeUploadedImage`, `imageFormatMeta` de `lib/image-budget`.
- Produces: `deleteImage(path: string): Promise<void>` (best-effort) em `lib/supabase-storage`.

- [ ] **Step 1: Adicionar `deleteImage` ao storage**

Em `lib/supabase-storage.ts`, após `uploadImage`, adicionar:

```ts
// Remove um arquivo do bucket. Best-effort: nunca lanca (usado para limpar o
// arquivo da extensao antiga quando um re-upload troca png<->jpg).
export async function deleteImage(path: string): Promise<void> {
  try {
    const { url, key } = config();
    await fetch(`${url}/storage/v1/object/${STORAGE_BUCKET}/${encodeURI(path)}`, {
      method: "DELETE",
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
  } catch {
    // silencioso de proposito
  }
}
```

- [ ] **Step 2: Imports e busca do `erp` na rota de upload**

Em `app/api/images/upload/route.ts`, trocar o import de storage e adicionar image-budget:

```ts
import { uploadImage, deleteImage } from "@/lib/supabase-storage";
import { imageBudget, normalizeUploadedImage, imageFormatMeta } from "@/lib/image-budget";
```

Incluir `erp` do projeto na query do produto (hoje `select: { id: true, projectId: true }`):

```ts
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true, project: { select: { erp: true } } },
  });
```

- [ ] **Step 3: Normalizar antes de subir + limpar órfão de extensão**

Trocar o bloco que hoje monta `storagePath` fixo `.png` e chama `uploadImage(..., "image/png")` por:

```ts
  // Normaliza (1200x1200) e comprime ao teto do ERP do projeto antes de subir.
  const enc = await normalizeUploadedImage(bytes, imageBudget(product.project?.erp));
  const { ext, contentType } = imageFormatMeta(enc.format);
  const storagePath = `${payload.projectId}/${productId}/${slot}.${ext}`;
  let publicUrl: string;
  try {
    ({ publicUrl } = await uploadImage(storagePath, enc.bytes, contentType));
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Falha no upload." }, { status: 502 });
  }
  // Se este slot antes foi salvo com a outra extensao, remove o arquivo orfao.
  const otherExt = ext === "png" ? "jpg" : "png";
  await deleteImage(`${payload.projectId}/${productId}/${slot}.${otherExt}`);
```

(O objeto `data` do upsert e o resto seguem iguais, usando `storagePath`/`publicUrl`.)

- [ ] **Step 4: Verificar tipos e build**

```bash
npx tsc --noEmit
```

Expected: limpo.

- [ ] **Step 5: Verificação funcional manual (documentar no PR)**

Sem teste automatizado (rota depende de Storage+token+prisma). A lógica de teto/resize já é coberta por `tests/image-budget.test.ts`. Na verificação ao vivo: gerar uma foto 1/4 num projeto Olist e confirmar no Storage que o arquivo tem ≤ 1,9 MB e 1200×1200.

- [ ] **Step 6: Commit**

```bash
git add lib/supabase-storage.ts app/api/images/upload/route.ts
git commit -m "feat(upload): normaliza fotos 1/4 (1200 + teto do erp) e limpa orfao de extensao"
```

---

## Task 7: API de criação de projeto aceita `erp`

**Files:**
- Modify: `app/api/projects/route.ts`

**Interfaces:**
- Consumes: `normalizeErp` de `lib/erp`.

- [ ] **Step 1: Importar e gravar o `erp`**

Adicionar import:

```ts
import { normalizeErp } from "@/lib/erp";
```

No `POST`, após ler `description`, ler e normalizar o `erp`, e incluir no `create`:

```ts
  const erp = normalizeErp(payload.erp);
  // ...
  const project = await prisma.project.create({
    data: { name, description: description || null, ownerId: user.id, erp }
  });
```

- [ ] **Step 2: Verificar tipos**

```bash
npx tsc --noEmit
```

Expected: limpo.

- [ ] **Step 3: Commit**

```bash
git add app/api/projects/route.ts
git commit -m "feat(projects): criacao grava o erp (normalizeErp, default bling)"
```

---

## Task 8: UI — abas Bling/Olist + seletor de ERP + painel Olist

**Files:**
- Modify: `app/projects/page.tsx` (expor `erp` no card)
- Modify: `components/ProjectsBoard.tsx` (abas, seletor, painel condicional)

**Interfaces:**
- Consumes: `ERPS`, `Erp` de `lib/erp`; `OlistProjectPanel` de `@/components/OlistProjectPanel`.

- [ ] **Step 1: Expor `erp` no card (page.tsx)**

Em `app/projects/page.tsx`, no `toCard`, adicionar `erp` ao objeto retornado (o `project` já traz `erp`, pois o `findMany` usa `include` sem `select`):

```ts
    return {
      id: project.id,
      erp: project.erp as "bling" | "olist",
      name: project.name,
      // ...resto igual
```

- [ ] **Step 2: Tipo do card em ProjectsBoard**

Em `components/ProjectsBoard.tsx`, adicionar `erp` ao type `ProjectCard`:

```ts
type ProjectCard = {
  id: string;
  erp: "bling" | "olist";
  name: string;
  // ...resto igual
};
```

- [ ] **Step 3: Import do painel Olist e estados de aba/erp**

Adicionar import:

```ts
import { OlistProjectPanel } from "@/components/OlistProjectPanel";
```

Dentro do componente, adicionar estado da aba ativa e do ERP escolhido no form (default = aba ativa):

```ts
  const [activeErp, setActiveErp] = useState<"bling" | "olist">("bling");
  const [newErp, setNewErp] = useState<"bling" | "olist">("bling");
```

- [ ] **Step 4: Criar projeto com o `erp` escolhido**

No `createProject`, enviar `erp: newErp` no body do fetch:

```ts
        body: JSON.stringify({ name, description, erp: newErp })
```

- [ ] **Step 5: Seletor de ERP no form "NOVO PROJETO"**

No bloco do form (Panel "NOVO PROJETO"), acima ou ao lado dos inputs, adicionar um segmented de dois botões (usando o `Button` já importado). Inserir antes da grid dos inputs:

```tsx
        <div className="mb-3 flex gap-2">
          <Button
            variant={newErp === "bling" ? "primary" : "ghost"}
            className="px-3"
            onClick={() => setNewErp("bling")}
          >
            Bling
          </Button>
          <Button
            variant={newErp === "olist" ? "primary" : "ghost"}
            className="px-3"
            onClick={() => setNewErp("olist")}
          >
            Olist
          </Button>
        </div>
```

(Se `variant="primary"` não existir no `Button`, usar o variant default omitindo a prop para o ativo e `variant="ghost"` para o inativo — verificar `components/ui`.)

- [ ] **Step 6: Abas de listagem + filtro dos cards**

Acima da grid de cards (`<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">`), adicionar o segmented de abas e filtrar `cards` por `activeErp`. Trocar o `.map` da grid para usar a lista filtrada:

```tsx
      <div className="flex gap-2">
        <Button variant={activeErp === "bling" ? "primary" : "ghost"} className="px-3" onClick={() => setActiveErp("bling")}>
          Projetos Bling
        </Button>
        <Button variant={activeErp === "olist" ? "primary" : "ghost"} className="px-3" onClick={() => setActiveErp("olist")}>
          Projetos Olist
        </Button>
      </div>
```

E onde hoje itera `cards.map((card) => ...)`, trocar por `cards.filter((c) => c.erp === activeErp).map((card) => ...)`. Ajustar o empty-state (`cards.length === 0`) para `cards.filter((c) => c.erp === activeErp).length === 0` com texto "Nenhum projeto <ERP> ainda.".

- [ ] **Step 7: Botão de conexão e modal condicionais ao ERP do card**

No card, o botão hoje é sempre "Bling" abrindo `BlingProjectPanel`. Trocar o rótulo/ação pelo ERP do card. No `onClick` do botão de conexão manter `setBlingCardId(card.id)` mas guardar também o erp — simplifique guardando o card inteiro. Trocar `blingCardId` por um estado `connCard: ProjectCard | null`:

```ts
  const [connCard, setConnCard] = useState<ProjectCard | null>(null);
```

Botão no card:

```tsx
              <Button variant="ghost" className="px-3" onClick={() => setConnCard(card)} title={`Configurar o ${card.erp === "olist" ? "Olist" : "Bling"} deste projeto`}>
                <Plug size={15} /> {card.erp === "olist" ? "Olist" : "Bling"}
              </Button>
```

Modal (trocar o bloco `{blingCardId && ...}` por):

```tsx
      {connCard && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-8" style={{ background: "rgba(0,0,0,.55)" }} onClick={() => setConnCard(null)}>
          <div className="w-full max-w-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button type="button" onClick={() => setConnCard(null)} className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md border shadow" style={{ background: "var(--panel)", borderColor: "var(--line)", color: "var(--muted)" }} aria-label="Fechar">
                <X size={18} />
              </button>
            </div>
            {connCard.erp === "olist"
              ? <OlistProjectPanel projectId={connCard.id} />
              : <BlingProjectPanel projectId={connCard.id} />}
          </div>
        </div>
      )}
```

Remover o estado `blingCardId` antigo.

- [ ] **Step 8: Verificar tipos e build**

```bash
npx tsc --noEmit && npm run build
```

Expected: build limpo (26+ rotas).

- [ ] **Step 9: Commit**

```bash
git add app/projects/page.tsx components/ProjectsBoard.tsx
git commit -m "feat(ui): abas Bling/Olist + seletor de erp na criacao + painel Olist por projeto"
```

---

## Task 9: Worklist — botão de export único por ERP

**Files:**
- Modify: `app/products/page.tsx` (passar `projectErp`)
- Modify: `components/products/ProductsWorklist.tsx`

**Interfaces:**
- Consumes: `project.erp` (via `getCurrentProject`, que retorna o `Project` inteiro).

- [ ] **Step 1: Passar `projectErp` da página**

Em `app/products/page.tsx`, onde renderiza `<ProductsWorklist ...>` (linha ~70), adicionar a prop `projectErp={project.erp as "bling" | "olist"}` (a página já tem o `project` do contexto atual).

- [ ] **Step 2: Aceitar a prop na worklist**

Em `components/products/ProductsWorklist.tsx`, adicionar `projectErp` ao bloco de props e ao type (após `blingTag`):

```ts
export function ProductsWorklist({
  products,
  isAdmin,
  initialFilter,
  initialImgFilter,
  projectId,
  blingTag,
  projectErp,
}: {
  products: QueueProduct[];
  isAdmin: boolean;
  initialFilter: string;
  initialImgFilter: string;
  projectId: string;
  blingTag: string;
  projectErp: "bling" | "olist";
}) {
```

- [ ] **Step 3: Renderizar só o export do ERP do projeto**

Na barra de ações (linhas ~245-252), condicionar pelos `projectErp`. Trocar o bloco dos botões "Baixar planilha" / "Enviar pro Bling" / "Enviar pro Olist" por:

```tsx
            {projectErp === "bling" && (
              <>
                <Button variant="secondary" onClick={() => void bling.downloadSheet([...selectedIds])} disabled={bling.downloadingSheet || bling.exporting}>
                  {/* ...conteudo original do botao Baixar planilha... */}
                </Button>
                <Button onClick={onSend} disabled={bling.exporting || bling.downloadingSheet}>
                  {bling.exporting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Enviar pro Bling ({selectedIds.size})
                </Button>
              </>
            )}
            {projectErp === "olist" && (
              <Button onClick={onSendOlist} disabled={olist.exporting}>
                {olist.exporting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Enviar pro Olist ({selectedIds.size})
              </Button>
            )}
```

- [ ] **Step 4: Esconder a faixa de progresso do ERP inativo**

Envolver a faixa/progresso do Bling (blocos `{bling.exportProgress && ...}` ~280-303) em `{projectErp === "bling" && ( ... )}` e as faixas do Olist (`{olist.exportProgress && ...}` e o feedback Olist ~305-345) em `{projectErp === "olist" && ( ... )}`. Os hooks `useBlingExport`/`useOlistExport` continuam montados (regra dos hooks), mas só a UI do ERP ativo aparece.

- [ ] **Step 5: Verificar tipos e build**

```bash
npx tsc --noEmit && npm run build
```

Expected: limpo. Se o TS reclamar de `bling`/`olist` "declarado e não usado", ignore — os hooks seguem chamados.

- [ ] **Step 6: Commit**

```bash
git add app/products/page.tsx components/products/ProductsWorklist.tsx
git commit -m "feat(worklist): mostra apenas o export do erp do projeto"
```

---

## Task 10: Guarda 409 nas rotas de export

**Files:**
- Modify: `app/api/export/olist-api/route.ts`
- Modify: `app/api/export/bling-api/route.ts`

**Interfaces:**
- Consumes: `normalizeErp` de `lib/erp`; `project.erp`.

- [ ] **Step 1: Guarda na rota Olist**

Em `app/api/export/olist-api/route.ts`, adicionar import `import { normalizeErp } from "@/lib/erp";`. No `POST`, logo após resolver `project` e checar `if (!project) ...`, adicionar:

```ts
  if (normalizeErp(project.erp) !== "olist") {
    return NextResponse.json({ ok: false, error: "Este projeto nao e um projeto Olist." }, { status: 409 });
  }
```

- [ ] **Step 2: Guarda na rota Bling**

Em `app/api/export/bling-api/route.ts`, mesmo import. No `POST`, após `if (!project) ...`:

```ts
  if (normalizeErp(project.erp) !== "bling") {
    return NextResponse.json({ ok: false, error: "Este projeto nao e um projeto Bling." }, { status: 409 });
  }
```

- [ ] **Step 3: Verificar tipos**

```bash
npx tsc --noEmit
```

Expected: limpo.

- [ ] **Step 4: Commit**

```bash
git add app/api/export/olist-api/route.ts app/api/export/bling-api/route.ts
git commit -m "feat(export): guarda 409 quando o erp do projeto nao bate com o destino"
```

---

## Task 11: Settings sem `defaultExportTarget` + n8n usa `project.erp`

**Files:**
- Modify: `components/SettingsForm.tsx`
- Modify: `app/api/n8n/products/[id]/export/route.ts`

- [ ] **Step 1: Remover o campo do form**

Em `components/SettingsForm.tsx`: remover a linha `defaultExportTarget: setting.defaultExportTarget` do `useState`, e a entrada `["defaultExportTarget", "Destino padrão de exportação"]` do array de campos.

- [ ] **Step 2: n8n export usa o `erp` do projeto**

Em `app/api/n8n/products/[id]/export/route.ts`: garantir que a busca do produto inclui o projeto (`include: { project: { select: { erp: true } }, ... }` — ajustar à query existente) e trocar:

```ts
  const target = payload.target || setting.defaultExportTarget || "bling";
```

por:

```ts
  const target = payload.target || product.project?.erp || "bling";
```

(Se `product` não carregava `project`, adicionar o `include`/`select` correspondente na query que busca o produto nessa rota.)

- [ ] **Step 3: Verificar tipos e build**

```bash
npx tsc --noEmit && npm run build
```

Expected: limpo.

- [ ] **Step 4: Commit**

```bash
git add components/SettingsForm.tsx "app/api/n8n/products/[id]/export/route.ts"
git commit -m "chore(settings): remove destino padrao do form; n8n export usa project.erp"
```

---

## Task 12: Verificação final da branch

- [ ] **Step 1: Suíte completa + tipos + build**

```bash
npm test && npx tsc --noEmit && npm run build
```

Expected: baseline + testes novos (erp + image-budget) verdes; tsc limpo; build de todas as rotas.

- [ ] **Step 2: Revisão de fumaça manual (documentar)**

- Criar um projeto na aba "Olist" → confirmar que ele aparece só nessa aba e que o botão de conexão abre o `OlistProjectPanel`.
- Criar um projeto Bling → aparece só na aba Bling; painel Bling.
- Na worklist de um projeto Olist → só aparece "Enviar pro Olist"; nada de Bling/planilha.
- Chamar `/api/export/bling-api` (POST) com um projeto Olist selecionado → 409.

- [ ] **Step 3: Deploy (nota para o operador — fora do plano de código)**

- Aplicar a migração no Neon/Supabase de produção (`npx prisma migrate deploy`).
- Redeploy do app **e** do worker no EasyPanel (o worker precisa do código novo de teto).
- Nenhuma env nova.

---

## Notas de execução

- **Zero regressão Bling** é garantida em cada task pelo default `"bling"` e pelo fallback do `imageBudget`.
- Slots 1/4 passam a ser normalizados também para Bling (1200×1200 + ≤2,9 MB) — desejável (alivia Storage), sem impacto de qualidade relevante.
- O `Setting.defaultExportTarget` **não** é removido do schema aqui (só do form) — limpeza posterior, fora de escopo.
