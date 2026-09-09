# Validação de URLs de imagem Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Impedir que páginas, proxies aninhados e URLs temporárias sejam persistidos ou enviados ao otimizador de imagens do Next.js.

**Architecture:** A validação de escrita continuará na fronteira HTTP, usando `fetchImageBytes()` como prova de que o recurso é uma imagem pública antes de normalizar e re-hospedar no Supabase Storage. A leitura terá uma segunda barreira pura em `lib/image-thumb.ts`: somente URLs persistentes do Storage serão otimizadas; fontes externas válidas serão exibidas diretamente e fontes reconhecidamente inválidas serão omitidas. Um diagnóstico somente leitura localizará dados legados para limpeza manual posterior.

**Tech Stack:** Next.js 15 App Router, TypeScript, Prisma, Vitest, Supabase Storage.

## Global Constraints

- Mensagens de API e comentários permanecem em português.
- Nenhum registro existente será apagado ou alterado automaticamente.
- Uploads de arquivo permanecem inalterados.
- Não aumentar timeouts nem alterar novamente o healthcheck.
- Não usar transformação paga do Supabase.
- Aplicar TDD estrito: teste falhando observado antes de cada mudança de produção.
- Preservar todas as mudanças não relacionadas já existentes no worktree.

---

### Task 1: Tornar o re-host obrigatório nas fotos manuais

**Files:**
- Modify: `lib/image-rehost.ts:41-64`
- Modify: `app/api/products/[id]/reference-photo/route.ts:47-56`
- Modify: `app/api/products/[id]/manual-reference-photo/route.ts:74-87`
- Modify: `tests/product-manual-reference-photo-route.test.ts:65-83`
- Create: `tests/product-reference-photo-route.test.ts`

**Interfaces:**
- Consumes: `fetchImageBytes(url): Promise<{ bytes; contentType; ext } | null>` and `uploadImage(path, bytes, contentType)`.
- Produces: `rehostImageUrl(url: string, path: string): Promise<string | null>`; `null` means that the server could not validate the source as a public image.

- [ ] **Step 1: Write failing route tests for rejected sources**

Replace the old fallback-success test in `tests/product-manual-reference-photo-route.test.ts` with:

```ts
it("link que nao da para validar como imagem: responde 400 sem persistir", async () => {
  vi.mocked(rehostImageUrl).mockResolvedValue(null);
  const res = await POST(urlRequest(2, "https://www.mercadolivre.com.br/produto/up/MLBU1"), params);
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ ok: false });
  expect(productUpdate).not.toHaveBeenCalled();
  expect(upsertReferenceSlot).not.toHaveBeenCalled();
});
```

Create `tests/product-reference-photo-route.test.ts` following the same auth/Prisma mocks as the manual-slot test, and cover the standard route:

```ts
it("nao grava a foto de referencia quando o re-host nao valida a origem", async () => {
  vi.mocked(rehostImageUrl).mockResolvedValue(null);
  const res = await POST(urlRequest("https://produto.mercadolivre.com.br/MLB-1"), params);
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ ok: false });
  expect(productUpdate).not.toHaveBeenCalled();
});

it("grava somente a URL permanente devolvida pelo Storage", async () => {
  vi.mocked(rehostImageUrl).mockResolvedValue("https://project.supabase.co/storage/v1/object/public/product-images/ref.jpg?v=1");
  const res = await POST(urlRequest("https://cdn.example.com/ref.jpg"), params);
  expect(res.status).toBe(200);
  expect(productUpdate).toHaveBeenCalledWith(expect.objectContaining({
    data: { manualPhotoUrl: "https://project.supabase.co/storage/v1/object/public/product-images/ref.jpg?v=1" }
  }));
});
```

- [ ] **Step 2: Run the focused tests and verify RED**

Run `npx vitest run tests/product-manual-reference-photo-route.test.ts tests/product-reference-photo-route.test.ts`.

Expected: the invalid-source cases fail because the current routes persist the original URL or pass `null` onward instead of returning `400`.

- [ ] **Step 3: Change the re-host contract and reject `null` in both routes**

In `lib/image-rehost.ts`, replace the raw-URL fallback:

```ts
export async function rehostImageUrl(url: string, path: string): Promise<string | null> {
  const fetched = await fetchImageBytes(url);
  if (!fetched) return null;
  const [{ normalizeForUpload }, { uploadImage }] = await Promise.all([
    import("./image-normalize"),
    import("./supabase-storage")
  ]);
  const img = await normalizeForUpload(fetched.bytes, fetched.contentType, fetched.ext);
  const up = await uploadImage(path.replace(/\.[a-z0-9]+$/i, "." + img.ext), img.bytes, img.contentType);
  return up.publicUrl;
}
```

Immediately after each `rehostImageUrl()` call in the two routes, add:

```ts
if (!photoUrl) {
  return NextResponse.json(
    { ok: false, error: "Nao consegui baixar esse endereco como imagem publica. Use o link direto da foto ou envie o arquivo." },
    { status: 400 }
  );
}
```

Update the helper comments so they no longer promise a raw-link fallback.

- [ ] **Step 4: Run the focused tests and verify GREEN**

Run `npx vitest run tests/product-manual-reference-photo-route.test.ts tests/product-reference-photo-route.test.ts`.

Expected: both files pass; valid re-hosting still persists only the Storage URL.

- [ ] **Step 5: Commit Task 1**

```bash
git add lib/image-rehost.ts app/api/products/[id]/reference-photo/route.ts app/api/products/[id]/manual-reference-photo/route.ts tests/product-manual-reference-photo-route.test.ts tests/product-reference-photo-route.test.ts
git commit -m "fix(imagens): exige re-host de fotos manuais"
```

---

### Task 2: Rejeitar fallback cru em fotos próprias e referências da IA

**Files:**
- Modify: `app/api/products/[id]/own-images/route.ts:60-79`
- Modify: `app/api/products/[id]/ai-reference-images/route.ts:64-88`
- Modify: `tests/product-own-images-route.test.ts:45-80`
- Create: `tests/product-ai-reference-images-route.test.ts`

**Interfaces:**
- Consumes: `fetchImageBytes()`; `normalizeForUpload()`; `uploadImage()`.
- Produces: HTTP `400` with `{ ok: false, error: string }` and no Prisma write when the URL cannot be validated; HTTP `200` with a persisted Storage URL after successful validation.

- [ ] **Step 1: Write failing tests for both raw-link fallbacks**

Add to `tests/product-own-images-route.test.ts`:

```ts
it("link que nao baixa: responde 400 sem salvar URL crua nem consumir credito", async () => {
  vi.mocked(fetchImageBytes).mockResolvedValue(null);
  const res = await ownImagesPOST(jsonRequest("https://orgbling.s3.amazonaws.com/foto-temporaria"), params);
  expect(res.status).toBe(400);
  expect(productUpdate).not.toHaveBeenCalled();
  expect(maybeConsumeCredit).not.toHaveBeenCalled();
});
```

Adjust the existing success test to mock valid bytes and assert that `productUpdate`
contains `https://cdn/rehosted.png`, never the submitted URL.

Create `tests/product-ai-reference-images-route.test.ts` with the route's real response
and Prisma effects as assertions:

```ts
it("link que nao baixa: responde 400 sem alterar as referencias", async () => {
  vi.mocked(fetchImageBytes).mockResolvedValue(null);
  const res = await POST(jsonRequest("https://www.mercadolivre.com.br/item/up/MLBU1"), params);
  expect(res.status).toBe(400);
  expect(productUpdate).not.toHaveBeenCalled();
});

it("imagem valida: normaliza, re-hospeda e persiste somente a URL do Storage", async () => {
  vi.mocked(fetchImageBytes).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
  const res = await POST(jsonRequest("https://cdn.example.com/foto.jpg"), params);
  expect(res.status).toBe(200);
  expect(productUpdate).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ aiReferenceImages: JSON.stringify(["https://cdn/rehosted.png"]) })
  }));
});
```

- [ ] **Step 2: Run focused tests and verify RED**

Run `npx vitest run tests/product-own-images-route.test.ts tests/product-ai-reference-images-route.test.ts`.

Expected: invalid URLs currently return `200` and are serialized into the database.

- [ ] **Step 3: Return `400` before mutation when download validation fails**

In both routes, replace the `else { images.push(url); }` fallback with:

```ts
if (!fetched) {
  return NextResponse.json(
    { ok: false, error: "Nao consegui baixar esse endereco como imagem publica. Use o link direto da foto ou envie o arquivo." },
    { status: 400 }
  );
}
const img = await normalizeForUpload(fetched.bytes, fetched.contentType, fetched.ext);
// Preserve each route's existing Storage path.
const up = await uploadImage(path, img.bytes, img.contentType);
images.push(up.publicUrl);
```

Keep the source-switch-only branch of `ai-reference-images` unchanged.

- [ ] **Step 4: Run focused tests and verify GREEN**

Run `npx vitest run tests/product-own-images-route.test.ts tests/product-ai-reference-images-route.test.ts`.

Expected: both test files pass and no invalid-source branch mutates Prisma.

- [ ] **Step 5: Commit Task 2**

```bash
git add app/api/products/[id]/own-images/route.ts app/api/products/[id]/ai-reference-images/route.ts tests/product-own-images-route.test.ts tests/product-ai-reference-images-route.test.ts
git commit -m "fix(imagens): recusa links que nao sao fotos publicas"
```

---

### Task 3: Blindar o otimizador contra dados legados

**Files:**
- Modify: `lib/image-thumb.ts`
- Create: `tests/image-thumb.test.ts`
- Modify: `components/products/ProductsWorklist.tsx:548-585`

**Interfaces:**
- Produces: `imageThumb(url, largura, qualidade?): string | undefined`.
- Rules: Storage público do Supabase vira `/_next/image`; URL HTTP(S) externa válida permanece direta; página do Mercado Livre, host temporário do Bling e qualquer `/_next/image` já existente viram `undefined`.

- [ ] **Step 1: Write a table-driven failing unit test**

Create `tests/image-thumb.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { imageThumb } from "@/lib/image-thumb";

describe("imageThumb", () => {
  it.each([
    ["pagina /up/ do ML", "https://www.mercadolivre.com.br/produto/up/MLBU1"],
    ["pagina de anuncio do ML", "https://produto.mercadolivre.com.br/MLB-123-produto-_JM"],
    ["URL temporaria do Bling", "https://orgbling.s3.amazonaws.com/x?AWSAccessKeyId=a&Expires=1&Signature=b"],
    ["proxy Next relativo", "/_next/image?url=https%3A%2F%2Fexample.com%2Fx.jpg&w=384&q=75"],
    ["proxy Next absoluto", "https://automatruth.example/_next/image?url=https%3A%2F%2Fexample.com%2Fx.jpg&w=384&q=75"]
  ])("omite %s", (_label, url) => {
    expect(imageThumb(url, 384)).toBeUndefined();
  });

  it("otimiza imagem persistente do Supabase Storage", () => {
    expect(imageThumb("https://project.supabase.co/storage/v1/object/public/product-images/x.png?v=1", 96)).toBe(
      "/_next/image?url=https%3A%2F%2Fproject.supabase.co%2Fstorage%2Fv1%2Fobject%2Fpublic%2Fproduct-images%2Fx.png%3Fv%3D1&w=96&q=75"
    );
  });

  it("deixa CDN externo fora do otimizador do servidor", () => {
    expect(imageThumb("https://http2.mlstatic.com/D_123.jpg", 96)).toBe("https://http2.mlstatic.com/D_123.jpg");
  });
});
```

- [ ] **Step 2: Run the helper test and verify RED**

Run `npx vitest run tests/image-thumb.test.ts`.

Expected: the current helper wraps every HTTP(S) URL, so all invalid/external cases fail.

- [ ] **Step 3: Implement pure URL classification**

Add private helpers and update `imageThumb()`:

```ts
function parsedHttpUrl(value: string): URL | null {
  try {
    const parsed = new URL(value, "http://local.invalid");
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

function isRejectedImageSource(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  if (parsed.pathname === "/_next/image") return true;
  if (host === "orgbling.s3.amazonaws.com") return true;
  return host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br") ||
    host === "mercadolibre.com" || host.endsWith(".mercadolibre.com");
}

export function imageThumb(url: string | null | undefined, largura: LarguraThumb, qualidade = 75) {
  const value = String(url ?? "").trim();
  if (!value) return undefined;
  const parsed = parsedHttpUrl(value);
  if (!parsed) return value;
  if (isRejectedImageSource(parsed)) return undefined;
  if (!parsed.pathname.includes("/storage/v1/object/public/")) return value;
  return `/_next/image?url=${encodeURIComponent(value)}&w=${largura}&q=${qualidade}`;
}
```

The Mercado Livre rule applies to its page domains; the image CDN `mlstatic.com` remains
allowed as a direct source. In `ProductsWorklist`, compute
`const frameThumb = imageThumb(framePhoto, 96)` and render the existing `<ImageOff>` state
unless `frameThumb` is defined. Use `frameThumb` as the `<img src>` so no empty source is
rendered.

- [ ] **Step 4: Run focused regression tests and verify GREEN**

Run `npx vitest run tests/image-thumb.test.ts tests/product-queue.test.ts`.

Expected: helper cases pass and the worklist regression suite remains green.

- [ ] **Step 5: Commit Task 3**

```bash
git add lib/image-thumb.ts components/products/ProductsWorklist.tsx tests/image-thumb.test.ts
git commit -m "fix(imagens): blinda otimizador contra URLs invalidas"
```

---

### Task 4: Entregar diagnóstico somente leitura para dados legados

**Files:**
- Create: `lib/invalid-image-url.ts`
- Create: `tests/invalid-image-url.test.ts`
- Create: `scripts/diag-invalid-image-urls.ts`
- Modify: `HANDOFF.md`

**Interfaces:**
- Produces: `isSuspiciousPersistedImageUrl(value: unknown): value is string` and `extractStoredImageUrls(raw: unknown): string[]` in a pure module shared by the script and its tests.
- Script behavior: reads image-bearing fields from `ProductReview` and `MercadoLivreCandidate`, emits count plus product/candidate identifiers, field and URL; performs no create/update/delete/upsert.

- [ ] **Step 1: Write failing pure tests for legacy detection**

Create `tests/invalid-image-url.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { extractStoredImageUrls, isSuspiciousPersistedImageUrl } from "@/lib/invalid-image-url";

describe("diagnostico de URLs legadas", () => {
  it.each([
    "https://www.mercadolivre.com.br/produto/up/MLBU1",
    "https://produto.mercadolivre.com.br/MLB-123-produto-_JM",
    "https://orgbling.s3.amazonaws.com/x?Expires=1",
    "https://app.example/_next/image?url=x&w=96&q=75"
  ])("marca fonte suspeita: %s", (url) => {
    expect(isSuspiciousPersistedImageUrl(url)).toBe(true);
  });

  it("extrai strings e objetos de pictures sem inventar valores", () => {
    expect(extractStoredImageUrls(JSON.stringify([
      "https://cdn.example.com/a.jpg",
      { secure_url: "https://cdn.example.com/b.jpg" },
      { url: "https://cdn.example.com/c.jpg" }
    ]))).toEqual([
      "https://cdn.example.com/a.jpg",
      "https://cdn.example.com/b.jpg",
      "https://cdn.example.com/c.jpg"
    ]);
  });
});
```

- [ ] **Step 2: Run the diagnostic test and verify RED**

Run `npx vitest run tests/invalid-image-url.test.ts`.

Expected: import fails because the pure diagnostic module does not exist yet.

- [ ] **Step 3: Implement the pure detector and wire the read-only script**

Implement `lib/invalid-image-url.ts`:

```ts
export function isSuspiciousPersistedImageUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value, "http://local.invalid");
    const host = url.hostname.toLowerCase();
    return url.pathname === "/_next/image" ||
      host === "orgbling.s3.amazonaws.com" ||
      host === "mercadolivre.com.br" || host.endsWith(".mercadolivre.com.br") ||
      host === "mercadolibre.com" || host.endsWith(".mercadolibre.com");
  } catch {
    return false;
  }
}

export function extractStoredImageUrls(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [raw];
    return parsed
      .map((item) => typeof item === "string" ? item : item?.secure_url || item?.url)
      .filter((item): item is string => typeof item === "string" && Boolean(item.trim()));
  } catch {
    return [raw];
  }
}
```

Update `scripts/diag-invalid-image-urls.ts` to import these helpers instead of carrying
duplicate local logic. Keep only Prisma `findMany` calls and `$disconnect`; do not add any
mutation. Append a concise 2026-09-08 entry to `HANDOFF.md` describing root cause, guards,
test evidence, and the explicit production command `npx tsx scripts/diag-invalid-image-urls.ts`.

- [ ] **Step 4: Run focused tests and a local read-only diagnostic**

Run:

```bash
npx vitest run tests/invalid-image-url.test.ts
npx tsx scripts/diag-invalid-image-urls.ts
```

Expected: tests pass; diagnostic exits `0`, reports JSON, and performs no writes.

- [ ] **Step 5: Commit Task 4**

```bash
git add lib/invalid-image-url.ts tests/invalid-image-url.test.ts scripts/diag-invalid-image-urls.ts HANDOFF.md
git commit -m "chore(imagens): diagnostica URLs legadas invalidas"
```

---

### Task 5: Verificação final

**Files:**
- Verify only; modify files only if a failure is caused by this work.

**Interfaces:**
- Consumes: all behavior produced by Tasks 1-4.
- Produces: evidence that targeted tests, full suite, TypeScript and build are clean.

- [ ] **Step 1: Run all image URL regression tests**

Run `npx vitest run tests/image-thumb.test.ts tests/invalid-image-url.test.ts tests/product-reference-photo-route.test.ts tests/product-manual-reference-photo-route.test.ts tests/product-own-images-route.test.ts tests/product-ai-reference-images-route.test.ts`.

Expected: all targeted tests pass with no unhandled error.

- [ ] **Step 2: Run TypeScript**

Run `npx tsc --noEmit`.

Expected: exit `0`, no diagnostics.

- [ ] **Step 3: Run the complete test suite**

Run `npm test`.

Expected: exit `0`, all test files and tests pass.

- [ ] **Step 4: Run the production build**

Run `npm run build`.

Expected: exit `0`; Next.js production build completes.

- [ ] **Step 5: Inspect the final diff and commits**

Run:

```bash
git status --short
git diff --check HEAD~4..HEAD
git log -5 --oneline
```

Expected: no whitespace errors; unrelated pre-existing untracked files remain untouched;
the four implementation commits are isolated and reviewable.
