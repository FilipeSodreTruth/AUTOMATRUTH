# Fotos de referência via pasta do Google Drive - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ao colar o link de uma pasta pública do Google Drive (fotos nomeadas pelo SKU do produto), casar cada foto com o produto do projeto e gravar como referência de IA (`aiReferenceImages`), sem gastar crédito de API de IA nesse passo.

**Architecture:** Duas camadas puras de utilitário Drive (listagem de pasta pública sem OAuth, download/normalização segura de foto) portadas de uma branch separada ainda não mergeada, mais um módulo novo que casa SKU-por-nome-de-arquivo e aplica a mesma guarda de não-sobrescrita já usada no import do Bling. Uma rota de API e um campo+botão independente na tela `/import` expõem isso ao usuário.

**Tech Stack:** Next.js App Router (Route Handlers), Prisma, TypeScript, `sharp` (já é dependência do projeto), Vitest.

## Global Constraints

- Pasta do Drive precisa ser PÚBLICA ("qualquer pessoa com o link") - sem OAuth, sem chave de API do Google.
- Nome do arquivo (sem extensão) COMEÇA com o SKU real do projeto; se sobrar caractere depois do SKU, ele tem que ser um separador não-alfanumérico (espaço, `_`, `-`, `(`, `.`) ou não haver caractere nenhum. SKUs testados do mais longo pro mais curto (evita `"130"` casar com arquivo do SKU `"1300"`).
- Múltiplas fotos do mesmo SKU: TODAS entram no array `aiReferenceImages` (não escolhe "a melhor").
- Guarda de sobrescrita: só grava se o produto tiver `aiReferenceImages` vazio E não tiver decisão `confirmed` com `candidateId` — mesma regra de `lib/bling-import.ts`.
- Ao gravar: sempre `aiReferenceSource: "own"` + reseta `imageArtDirection`/`imageArtDirectionAt` para `null` — mesmo padrão dos outros pontos de escrita desses campos.
- Falha ao baixar/subir a foto de UM SKU não pode derrubar o restante da sincronização.
- Sem chamada de IA (Claude/OpenAI) nesta feature — só casamento de texto + download/rehost.
- UI: campo "Link da pasta do Drive" + botão "Sincronizar fotos do Drive" na tela `/import` (`components/SpreadsheetImportForm.tsx`), funcionando INDEPENDENTE do botão de importar planilha.

---

### Task 1: `lib/google-drive-public-folder.ts` (portado)

**Files:**
- Create: `lib/google-drive-public-folder.ts`
- Test: `tests/google-drive-public-folder.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `export type DriveEntry = { id: string; name: string; mimeType: string; parentFolderId: string; parentFolderName: string }`
  - `export type DriveInventory = { rootFolderId: string; folders: Array<{ id: string; name: string }>; files: DriveEntry[] }`
  - `export function extractDriveFolderId(link: string): string | null`
  - `export function extractPublicDriveEntries(html: string): DriveEntry[]`
  - `export function listPublicDriveTree(rootFolderId: string, fetcher?: typeof fetch): Promise<DriveInventory>`

- [ ] **Step 1: Escrever o teste (falhando)**

Criar `tests/google-drive-public-folder.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { extractDriveFolderId } from "@/lib/google-drive-public-folder";

describe("extractDriveFolderId", () => {
  it("extrai o ID de um link completo de pasta", () => {
    expect(extractDriveFolderId("https://drive.google.com/drive/folders/1TtXDTGPm8P-q1ZJiXGg4Uo4UlVgAvJQo")).toBe(
      "1TtXDTGPm8P-q1ZJiXGg4Uo4UlVgAvJQo"
    );
  });

  it("extrai o ID de um link com parametros extras", () => {
    expect(
      extractDriveFolderId("https://drive.google.com/drive/folders/1TtXDTGPm8P-q1ZJiXGg4Uo4UlVgAvJQo?usp=sharing")
    ).toBe("1TtXDTGPm8P-q1ZJiXGg4Uo4UlVgAvJQo");
  });

  it("aceita o ID colado puro, sem link", () => {
    expect(extractDriveFolderId("1TtXDTGPm8P-q1ZJiXGg4Uo4UlVgAvJQo")).toBe("1TtXDTGPm8P-q1ZJiXGg4Uo4UlVgAvJQo");
  });

  it("devolve null pra texto que nao e link nem ID valido", () => {
    expect(extractDriveFolderId("nao e um link")).toBeNull();
    expect(extractDriveFolderId("")).toBeNull();
    expect(extractDriveFolderId("   ")).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/google-drive-public-folder.test.ts`
Expected: FAIL — `Cannot find module '@/lib/google-drive-public-folder'` (o arquivo ainda não existe).

- [ ] **Step 3: Criar `lib/google-drive-public-folder.ts`**

Conteúdo completo (portado de uma implementação já validada ao vivo contra uma pasta pública real do Drive, numa branch separada não mergeada — `extractDriveFolderId` é a única função nova, o resto é cópia fiel):

```ts
export type DriveEntry = {
  id: string;
  name: string;
  mimeType: string;
  parentFolderId: string;
  parentFolderName: string;
};

export type DriveInventory = {
  rootFolderId: string;
  folders: Array<{ id: string; name: string }>;
  files: DriveEntry[];
};

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;

// Aceita o link completo da pasta (com ou sem parametros extras) ou o ID
// colado direto - tolera o que o usuario colar no campo. null se nao
// reconhecer nenhum dos dois formatos.
export function extractDriveFolderId(link: string): string | null {
  const trimmed = link.trim();
  if (!trimmed) return null;
  const fromUrl = trimmed.match(/drive\.google\.com\/drive\/folders\/([A-Za-z0-9_-]{10,100})/);
  if (fromUrl) return fromUrl[1];
  if (DRIVE_ID.test(trimmed)) return trimmed;
  return null;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function attribute(markup: string, name: string): string | undefined {
  const match = markup.match(new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`, "i"));
  return match ? decodeHtml(match[1] ?? match[2] ?? "") : undefined;
}

function validEntry(entry: DriveEntry): entry is DriveEntry {
  return DRIVE_ID.test(entry.id) && Boolean(entry.name.trim());
}

function uniqueEntries(entries: DriveEntry[]): DriveEntry[] {
  const ids = new Set<string>();
  return entries.filter((entry) => {
    if (!validEntry(entry) || ids.has(entry.id)) return false;
    ids.add(entry.id);
    return true;
  });
}

function parseDataAttributeEntries(html: string): DriveEntry[] {
  const entries: DriveEntry[] = [];
  for (const tag of html.match(/<[^>]+\bdata-id=(?:"[^"]*"|'[^']*')[^>]*>/gi) ?? []) {
    const id = attribute(tag, "data-id");
    const name = attribute(tag, "data-name") ?? attribute(tag, "data-tooltip");
    if (!id || !name) continue;
    entries.push({
      id,
      name,
      mimeType: attribute(tag, "data-mime-type") ?? "application/octet-stream",
      parentFolderId: attribute(tag, "data-parent-folder-id") ?? "",
      parentFolderName: attribute(tag, "data-parent-folder-name") ?? ""
    });
  }
  return entries;
}

function parseDriveViewerEntries(html: string): DriveEntry[] {
  const entries: DriveEntry[] = [];
  const viewerEntry = /<div class="JxSEve"[^>]*aria-label="([^"]+)"[\s\S]{0,1400}?\bdata-id="([A-Za-z0-9_-]{10,100})"/g;
  for (const match of html.matchAll(viewerEntry)) {
    const label = decodeHtml(match[1]);
    const id = match[2];
    const folder = /\sShared folder$/i.test(label);
    const name = label.replace(/\s(?:Image )?Shared(?: folder)?$/i, "").trim();
    entries.push({
      id,
      name,
      mimeType: folder ? FOLDER_MIME_TYPE : "image/jpeg",
      parentFolderId: "",
      parentFolderName: ""
    });
  }
  return entries;
}

/** Extracts the entries rendered by an anonymously accessible Drive folder page. */
export function extractPublicDriveEntries(html: string): DriveEntry[] {
  const entries = uniqueEntries([...parseDriveViewerEntries(html), ...parseDataAttributeEntries(html)]);
  if (entries.length === 0) {
    throw new Error("public Drive page does not contain a recognized inventory");
  }
  return entries;
}

async function fetchFolder(folderId: string, fetcher: typeof fetch): Promise<DriveEntry[]> {
  if (!DRIVE_ID.test(folderId)) throw new Error(`invalid public Drive folder ID: ${folderId}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetcher(`https://drive.google.com/drive/folders/${folderId}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`public Drive folder ${folderId} returned HTTP ${response.status}`);
    return extractPublicDriveEntries(await response.text());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`unable to read public Drive folder ${folderId}: ${message}`);
  } finally {
    clearTimeout(timer);
  }
}

async function mapWithConcurrency<T, R>(values: T[], maximum: number, task: (value: T) => Promise<R>): Promise<R[]> {
  const output: R[] = new Array(values.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(maximum, values.length) }, async () => {
      while (cursor < values.length) {
        const index = cursor++;
        output[index] = await task(values[index]);
      }
    })
  );
  return output;
}

/** Lists the root and one level of child folders, without requiring Drive credentials. */
export async function listPublicDriveTree(rootFolderId: string, fetcher: typeof fetch = fetch): Promise<DriveInventory> {
  const rootEntries = await fetchFolder(rootFolderId, fetcher);
  const folders = uniqueEntries(rootEntries.filter((entry) => entry.mimeType === FOLDER_MIME_TYPE)).map((entry) => ({
    id: entry.id,
    name: entry.name
  }));
  const rootFiles = rootEntries
    .filter((entry) => entry.mimeType !== FOLDER_MIME_TYPE)
    .map((entry) => ({ ...entry, parentFolderId: rootFolderId, parentFolderName: entry.parentFolderName || "Raiz" }));
  const children = await mapWithConcurrency(folders, 3, async (folder) =>
    (await fetchFolder(folder.id, fetcher))
      .filter((entry) => entry.mimeType !== FOLDER_MIME_TYPE)
      .map((entry) => ({ ...entry, parentFolderId: folder.id, parentFolderName: folder.name }))
  );

  return {
    rootFolderId,
    folders,
    files: uniqueEntries([...rootFiles, ...children.flat()])
  };
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/google-drive-public-folder.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 5: `tsc` e commit**

Run: `npx tsc --noEmit` — deve ficar limpo.

```bash
git add lib/google-drive-public-folder.ts tests/google-drive-public-folder.test.ts
git commit -m "feat(drive-photos): lista pasta publica do Google Drive sem OAuth"
```

---

### Task 2: `lib/google-drive-photo.ts` (portado)

**Files:**
- Create: `lib/google-drive-photo.ts`

**Interfaces:**
- Consumes: nada (não depende das Tasks anteriores).
- Produces:
  - `export type PreparedDrivePhoto = { bytes: Uint8Array; contentHash: string; width: number; height: number; contentType: "image/png" }`
  - `export function driveDownloadUrl(fileId: string): URL`
  - `export function preparePublicDrivePhoto(fileId: string, fetcher?: typeof fetch): Promise<PreparedDrivePhoto>`

- [ ] **Step 1: Criar `lib/google-drive-photo.ts`**

Sem teste dedicado nesta task (a lógica de download/validação já foi validada ao vivo contra o Drive real numa sessão anterior, numa branch separada — replicar esse teste ao vivo aqui exigiria rede real, que não roda em CI; a Task 4 adiante testa o fluxo completo com esta função mockada). Conteúdo completo (portado; a única mudança em relação ao original é `isDriveOpaqueId` reimplementado localmente como uma função de uma linha, em vez de importar de um módulo de outra feature):

```ts
import { createHash } from "node:crypto";
import sharp from "sharp";

const DRIVE_DOWNLOAD_ORIGIN = "https://drive.usercontent.google.com";
const PHOTO_MAX_BYTES = 12_582_912;
const PHOTO_MAX_PIXELS = 40_000_000;
const MAX_REDIRECTS = 5;
const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = new Uint8Array([0xff, 0xd8, 0xff]);
const DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;

function isDriveOpaqueId(value: string): boolean {
  return DRIVE_ID.test(value);
}

export type PreparedDrivePhoto = {
  bytes: Uint8Array;
  contentHash: string;
  width: number;
  height: number;
  contentType: "image/png";
};

function hasMagic(bytes: Uint8Array, magic: Uint8Array): boolean {
  return magic.every((value, index) => bytes[index] === value);
}

function hasWebpMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP";
}

function isAllowedGoogleRedirect(url: URL): boolean {
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  return url.hostname === "drive.google.com" ||
    url.hostname === "drive.usercontent.google.com" ||
    url.hostname.endsWith(".googleusercontent.com");
}

function isRedirect(response: Response): boolean {
  return [301, 302, 303, 307, 308].includes(response.status);
}

function declaredLength(response: Response): number | null {
  const raw = response.headers.get("content-length");
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

async function fetchDriveResponse(url: URL, fetcher: typeof fetch, signal: AbortSignal): Promise<Response> {
  let current = url;
  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    let response: Response;
    try {
      response = await fetcher(current, { redirect: "manual", signal });
    } catch (error) {
      if (signal.aborted || (error instanceof DOMException && error.name === "TimeoutError")) {
        throw new Error("Download da foto do Drive excedeu 30 segundos.");
      }
      throw new Error("Falha ao baixar foto publica do Drive.");
    }

    if (!isRedirect(response)) return response;
    if (redirectCount === MAX_REDIRECTS) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("Foto do Drive excedeu o limite de redirects.");
    }
    const location = response.headers.get("location");
    if (!location) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("Redirect do Drive sem destino.");
    }
    const redirected = new URL(location, current);
    if (!isAllowedGoogleRedirect(redirected)) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("Redirect do Drive para host nao permitido.");
    }
    await response.body?.cancel().catch(() => undefined);
    current = redirected;
  }
  throw new Error("Foto do Drive excedeu o limite de redirects.");
}

async function readLimitedBody(response: Response): Promise<Uint8Array> {
  if (!response.body) throw new Error("Foto do Drive sem corpo.");
  const length = declaredLength(response);
  if (length !== null && length > PHOTO_MAX_BYTES) {
    await response.body.cancel();
    throw new Error("Foto do Drive excede o limite de 12 MiB.");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > PHOTO_MAX_BYTES) {
        await reader.cancel();
        throw new Error("Foto do Drive excede o limite de 12 MiB.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function contentTypeMatchesMagic(contentType: string, bytes: Uint8Array): boolean {
  if (contentType === "image/jpeg" || contentType === "image/jpg") return hasMagic(bytes, JPEG_MAGIC);
  if (contentType === "image/png") return hasMagic(bytes, PNG_MAGIC);
  if (contentType === "image/webp") return hasWebpMagic(bytes);
  return false;
}

export function driveDownloadUrl(fileId: string): URL {
  if (!isDriveOpaqueId(fileId)) throw new Error("ID de arquivo do Drive invalido.");
  const url = new URL("/download", DRIVE_DOWNLOAD_ORIGIN);
  url.searchParams.set("id", fileId);
  url.searchParams.set("export", "download");
  return url;
}

export async function preparePublicDrivePhoto(
  fileId: string,
  fetcher: typeof fetch = fetch
): Promise<PreparedDrivePhoto> {
  const url = driveDownloadUrl(fileId);
  const response = await fetchDriveResponse(url, fetcher, AbortSignal.timeout(30_000));
  if (!response.ok) throw new Error(`Download da foto do Drive falhou (${response.status}).`);

  const bytes = await readLimitedBody(response);
  const contentType = (response.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
  if (!contentTypeMatchesMagic(contentType, bytes)) {
    throw new Error("Conteudo da foto do Drive nao corresponde ao tipo informado.");
  }

  let normalized: { data: Buffer; info: { width: number; height: number } };
  try {
    normalized = await sharp(bytes, {
      failOn: "warning",
      limitInputPixels: PHOTO_MAX_PIXELS
    })
      .rotate()
      .resize({ width: 2_048, height: 2_048, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new Error("Foto do Drive invalida ou com pixels excessivos.");
  }

  const normalizedBytes = new Uint8Array(normalized.data);
  if (normalizedBytes.byteLength > PHOTO_MAX_BYTES) {
    throw new Error("Foto do Drive normalizada excede o limite de 12 MiB.");
  }
  return {
    bytes: normalizedBytes,
    contentHash: createHash("sha256").update(normalizedBytes).digest("hex"),
    width: normalized.info.width,
    height: normalized.info.height,
    contentType: "image/png"
  };
}
```

- [ ] **Step 2: Verificar compilação**

Run: `npx tsc --noEmit` — deve ficar limpo.

- [ ] **Step 3: Commit**

```bash
git add lib/google-drive-photo.ts
git commit -m "feat(drive-photos): download e normalizacao segura de foto publica do Drive"
```

---

### Task 3: `lib/drive-reference-photos.ts` — casamento SKU x arquivo (função pura)

**Files:**
- Create: `lib/drive-reference-photos.ts`
- Test: `tests/drive-reference-photos.test.ts`

**Interfaces:**
- Consumes: nada nesta task (função pura, sem I/O; Task 4 adiciona a parte de I/O no mesmo arquivo).
- Produces:
  - `export type DrivePhotoFile = { id: string; name: string; mimeType: string }`
  - `export type DrivePhotoMatchResult = { bySku: Map<string, string[]>; unmatchedFiles: string[]; skusWithoutPhoto: string[] }`
  - `export function matchDrivePhotosToSkus(files: DrivePhotoFile[], skus: string[]): DrivePhotoMatchResult`

- [ ] **Step 1: Escrever os testes (falhando)**

Criar `tests/drive-reference-photos.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { matchDrivePhotosToSkus } from "@/lib/drive-reference-photos";

describe("matchDrivePhotosToSkus", () => {
  it("casa arquivo cujo nome (sem extensao) e exatamente o SKU", () => {
    const result = matchDrivePhotosToSkus(
      [{ id: "f1", name: "1300.jpg", mimeType: "image/jpeg" }],
      ["1300"]
    );
    expect(result.bySku.get("1300")).toEqual(["f1"]);
    expect(result.unmatchedFiles).toEqual([]);
    expect(result.skusWithoutPhoto).toEqual([]);
  });

  it("casa multiplas fotos do mesmo SKU com sufixo de desambiguacao", () => {
    const result = matchDrivePhotosToSkus(
      [
        { id: "f1", name: "1300.jpg", mimeType: "image/jpeg" },
        { id: "f2", name: "1300 (2).jpg", mimeType: "image/jpeg" },
        { id: "f3", name: "1300_foto3.png", mimeType: "image/png" }
      ],
      ["1300"]
    );
    expect(result.bySku.get("1300")).toEqual(["f1", "f2", "f3"]);
  });

  it("SKU curto nao casa com arquivo de SKU mais longo (130 vs 1300.jpg)", () => {
    const result = matchDrivePhotosToSkus(
      [{ id: "f1", name: "1300.jpg", mimeType: "image/jpeg" }],
      ["130", "1300"]
    );
    expect(result.bySku.get("1300")).toEqual(["f1"]);
    expect(result.bySku.has("130")).toBe(false);
    expect(result.skusWithoutPhoto).toEqual(["130"]);
  });

  it("arquivo sem SKU correspondente vira unmatchedFiles", () => {
    const result = matchDrivePhotosToSkus(
      [{ id: "f1", name: "foto-aleatoria.jpg", mimeType: "image/jpeg" }],
      ["1300"]
    );
    expect(result.unmatchedFiles).toEqual(["foto-aleatoria.jpg"]);
    expect(result.skusWithoutPhoto).toEqual(["1300"]);
  });

  it("SKU sem nenhuma foto na pasta vira skusWithoutPhoto", () => {
    const result = matchDrivePhotosToSkus([], ["1300", "1400"]);
    expect(result.skusWithoutPhoto).toEqual(["1300", "1400"]);
  });

  it("ignora entradas que sao pasta (mimeType de pasta)", () => {
    const result = matchDrivePhotosToSkus(
      [{ id: "f1", name: "1300", mimeType: "application/vnd.google-apps.folder" }],
      ["1300"]
    );
    expect(result.bySku.has("1300")).toBe(false);
    expect(result.unmatchedFiles).toEqual([]);
    expect(result.skusWithoutPhoto).toEqual(["1300"]);
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/drive-reference-photos.test.ts`
Expected: FAIL — `Cannot find module '@/lib/drive-reference-photos'`.

- [ ] **Step 3: Implementar `lib/drive-reference-photos.ts`**

```ts
export type DrivePhotoFile = { id: string; name: string; mimeType: string };

export type DrivePhotoMatchResult = {
  bySku: Map<string, string[]>;
  unmatchedFiles: string[];
  skusWithoutPhoto: string[];
};

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
// Separador aceito logo apos o SKU no nome do arquivo (sem extensao) - ou
// nao ha caractere nenhum (nome do arquivo E exatamente o SKU).
const BOUNDARY_CHARS = new Set([" ", "_", "-", "(", "."]);

function stripExtension(filename: string): string {
  return filename.replace(/\.[a-zA-Z0-9]{1,6}$/, "");
}

// Casa cada arquivo (que nao seja pasta) com o SKU do projeto tal que o nome
// do arquivo (sem extensao) COMECE com esse SKU e, se sobrar caractere
// depois, ele seja um separador (nunca outro digito/letra - evita "130"
// casar com um arquivo do SKU "1300"). Testa os SKUs do mais longo pro mais
// curto pra sempre preferir o match mais especifico.
export function matchDrivePhotosToSkus(
  files: DrivePhotoFile[],
  skus: string[]
): DrivePhotoMatchResult {
  const normalizedSkus = [...new Set(skus.map((s) => s.trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length
  );

  const bySku = new Map<string, string[]>();
  const unmatchedFiles: string[] = [];

  for (const file of files) {
    if (file.mimeType === FOLDER_MIME_TYPE) continue;
    const base = stripExtension(file.name).trim();
    const baseLower = base.toLowerCase();
    const matchedSku = normalizedSkus.find((sku) => {
      const skuLower = sku.toLowerCase();
      if (!baseLower.startsWith(skuLower)) return false;
      const nextChar = base[sku.length];
      return nextChar === undefined || BOUNDARY_CHARS.has(nextChar);
    });
    if (!matchedSku) {
      unmatchedFiles.push(file.name);
      continue;
    }
    const arr = bySku.get(matchedSku) ?? [];
    arr.push(file.id);
    bySku.set(matchedSku, arr);
  }

  const skusWithoutPhoto = normalizedSkus.filter((sku) => !bySku.has(sku));
  return { bySku, unmatchedFiles, skusWithoutPhoto };
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/drive-reference-photos.test.ts`
Expected: PASS (6 testes).

- [ ] **Step 5: `tsc` e commit**

Run: `npx tsc --noEmit` — deve ficar limpo.

```bash
git add lib/drive-reference-photos.ts tests/drive-reference-photos.test.ts
git commit -m "feat(drive-photos): casamento de SKU por nome de arquivo do Drive"
```

---

### Task 4: `syncDriveReferencePhotos` — orquestrador (I/O)

**Files:**
- Modify: `lib/drive-reference-photos.ts`
- Modify: `tests/drive-reference-photos.test.ts`

**Interfaces:**
- Consumes: `extractDriveFolderId`, `listPublicDriveTree` (Task 1, `@/lib/google-drive-public-folder`); `preparePublicDrivePhoto` (Task 2, `@/lib/google-drive-photo`); `matchDrivePhotosToSkus` (Task 3, mesmo arquivo); `uploadImage` de `@/lib/supabase-storage` (já existe — `uploadImage(path: string, bytes: Uint8Array, contentType?: string): Promise<{ path: string; publicUrl: string }>`); `fromJsonString`/`toJsonString` de `@/lib/json` (já existem).
- Produces: `export type SyncDriveReferencePhotosResult = { matched: number; alreadyHadPhoto: number; skusWithoutPhoto: string[]; unmatchedFiles: string[]; errors: Array<{ sku: string; error: string }> }` e `export async function syncDriveReferencePhotos(projectId: string, driveFolderLink: string): Promise<SyncDriveReferencePhotosResult>` — usado pela Task 5.

Nota: o spec original previa "sem teste dedicado" pra esta função, mas o padrão já estabelecido no projeto pra orquestradores desse tipo (`lib/bling-import.ts`) tem teste leve com Prisma/rede mockados — esta task segue esse padrão mais rigoroso em vez do texto do spec, que era ambíguo nesse ponto.

- [ ] **Step 1: Escrever os testes (falhando)**

Adicionar ao final de `tests/drive-reference-photos.test.ts` (mock de Prisma e dos módulos Drive, mesmo padrão de `tests/bling-import.test.ts`):

```ts
const { findMany, update } = vi.hoisted(() => ({ findMany: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findMany, update } } }));

const { listPublicDriveTree } = vi.hoisted(() => ({ listPublicDriveTree: vi.fn() }));
vi.mock("@/lib/google-drive-public-folder", () => ({
  listPublicDriveTree,
  extractDriveFolderId: (link: string) => (link.includes("folders/") ? link.split("folders/")[1] : link || null)
}));

const { preparePublicDrivePhoto } = vi.hoisted(() => ({ preparePublicDrivePhoto: vi.fn() }));
vi.mock("@/lib/google-drive-photo", () => ({ preparePublicDrivePhoto }));

const { uploadImage } = vi.hoisted(() => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage }));

const { syncDriveReferencePhotos } = await import("@/lib/drive-reference-photos");

describe("syncDriveReferencePhotos", () => {
  beforeEach(() => {
    findMany.mockReset();
    update.mockReset();
    listPublicDriveTree.mockReset();
    preparePublicDrivePhoto.mockReset();
    uploadImage.mockReset();
  });

  it("preenche aiReferenceImages de produto sem referencia e sem candidato confirmado", async () => {
    listPublicDriveTree.mockResolvedValue({
      rootFolderId: "abc",
      folders: [],
      files: [{ id: "f1", name: "1300.jpg", mimeType: "image/jpeg", parentFolderId: "abc", parentFolderName: "Raiz" }]
    });
    findMany.mockResolvedValue([
      { id: "p1", sku: "1300", aiReferenceImages: null, decisions: [] }
    ]);
    preparePublicDrivePhoto.mockResolvedValue({
      bytes: new Uint8Array([1]),
      contentHash: "abcdef123456",
      width: 100,
      height: 100,
      contentType: "image/png"
    });
    uploadImage.mockResolvedValue({ path: "proj1/p1/drive-abcdef123456.png", publicUrl: "https://storage/foto.png" });

    const result = await syncDriveReferencePhotos("proj1", "https://drive.google.com/drive/folders/abc");

    expect(result.matched).toBe(1);
    expect(result.alreadyHadPhoto).toBe(0);
    expect(update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: {
        aiReferenceImages: JSON.stringify(["https://storage/foto.png"]),
        aiReferenceSource: "own",
        imageArtDirection: null,
        imageArtDirectionAt: null
      }
    });
  });

  it("pula produto que ja tem aiReferenceImages (guarda)", async () => {
    listPublicDriveTree.mockResolvedValue({
      rootFolderId: "abc",
      folders: [],
      files: [{ id: "f1", name: "1300.jpg", mimeType: "image/jpeg", parentFolderId: "abc", parentFolderName: "Raiz" }]
    });
    findMany.mockResolvedValue([
      { id: "p1", sku: "1300", aiReferenceImages: JSON.stringify(["https://ja-tem/foto.jpg"]), decisions: [] }
    ]);

    const result = await syncDriveReferencePhotos("proj1", "https://drive.google.com/drive/folders/abc");

    expect(result.matched).toBe(0);
    expect(result.alreadyHadPhoto).toBe(1);
    expect(update).not.toHaveBeenCalled();
    expect(preparePublicDrivePhoto).not.toHaveBeenCalled();
  });

  it("pula produto com candidato ML confirmado vinculado (guarda)", async () => {
    listPublicDriveTree.mockResolvedValue({
      rootFolderId: "abc",
      folders: [],
      files: [{ id: "f1", name: "1300.jpg", mimeType: "image/jpeg", parentFolderId: "abc", parentFolderName: "Raiz" }]
    });
    findMany.mockResolvedValue([
      { id: "p1", sku: "1300", aiReferenceImages: null, decisions: [{ id: "d1" }] }
    ]);

    const result = await syncDriveReferencePhotos("proj1", "https://drive.google.com/drive/folders/abc");

    expect(result.matched).toBe(0);
    expect(result.alreadyHadPhoto).toBe(1);
    expect(update).not.toHaveBeenCalled();
  });

  it("falha em UM sku nao impede os demais de serem processados", async () => {
    listPublicDriveTree.mockResolvedValue({
      rootFolderId: "abc",
      folders: [],
      files: [
        { id: "f1", name: "1300.jpg", mimeType: "image/jpeg", parentFolderId: "abc", parentFolderName: "Raiz" },
        { id: "f2", name: "1400.jpg", mimeType: "image/jpeg", parentFolderId: "abc", parentFolderName: "Raiz" }
      ]
    });
    findMany.mockResolvedValue([
      { id: "p1", sku: "1300", aiReferenceImages: null, decisions: [] },
      { id: "p2", sku: "1400", aiReferenceImages: null, decisions: [] }
    ]);
    preparePublicDrivePhoto
      .mockRejectedValueOnce(new Error("download falhou"))
      .mockResolvedValueOnce({ bytes: new Uint8Array([1]), contentHash: "xyz", width: 10, height: 10, contentType: "image/png" });
    uploadImage.mockResolvedValue({ path: "proj1/p2/drive-xyz.png", publicUrl: "https://storage/foto2.png" });

    const result = await syncDriveReferencePhotos("proj1", "https://drive.google.com/drive/folders/abc");

    expect(result.matched).toBe(1);
    expect(result.errors).toEqual([{ sku: "1300", error: "download falhou" }]);
  });

  it("link do Drive invalido lanca erro claro", async () => {
    await expect(syncDriveReferencePhotos("proj1", "")).rejects.toThrow("Link da pasta do Drive invalido.");
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/drive-reference-photos.test.ts`
Expected: FAIL — `syncDriveReferencePhotos` não exportado ainda.

- [ ] **Step 3: Implementar `syncDriveReferencePhotos`**

Adicionar `import { prisma } from "@/lib/prisma";`, `import { fromJsonString, toJsonString } from "@/lib/json";`, `import { listPublicDriveTree, extractDriveFolderId } from "@/lib/google-drive-public-folder";`, `import { preparePublicDrivePhoto } from "@/lib/google-drive-photo";` e `import { uploadImage } from "@/lib/supabase-storage";` no TOPO de `lib/drive-reference-photos.ts`. Depois, ao FINAL do arquivo:

```ts
export type SyncDriveReferencePhotosResult = {
  matched: number;
  alreadyHadPhoto: number;
  skusWithoutPhoto: string[];
  unmatchedFiles: string[];
  errors: Array<{ sku: string; error: string }>;
};

// Mesmo criterio de lib/bling-import.ts (nao exportado de la - copia local
// proposital, mesmo padrao ja usado noutros pontos deste projeto).
function hasAiReferenceImages(raw: string | null | undefined): boolean {
  return fromJsonString<string[]>(raw ?? null, []).some((u) => typeof u === "string" && u.trim());
}

// Sincroniza a foto de referencia de IA de cada produto do projeto com uma
// pasta PUBLICA do Google Drive, casando pelo SKU (ver matchDrivePhotosToSkus
// acima). So preenche produto que ainda NAO tem aiReferenceImages E nao tem
// candidato ML confirmado vinculado - mesma guarda de lib/bling-import.ts.
// Falha ao baixar/subir a foto de UM SKU especifico nao derruba os demais.
export async function syncDriveReferencePhotos(
  projectId: string,
  driveFolderLink: string
): Promise<SyncDriveReferencePhotosResult> {
  const folderId = extractDriveFolderId(driveFolderLink);
  if (!folderId) throw new Error("Link da pasta do Drive invalido.");

  const inventory = await listPublicDriveTree(folderId);

  const products = await prisma.productReview.findMany({
    where: { projectId, sku: { not: null } },
    select: {
      id: true,
      sku: true,
      aiReferenceImages: true,
      decisions: {
        where: { decision: "confirmed", candidateId: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true }
      }
    }
  });
  const skus = products.map((p) => p.sku!).filter(Boolean);

  const match = matchDrivePhotosToSkus(inventory.files, skus);

  let matched = 0;
  let alreadyHadPhoto = 0;
  const errors: Array<{ sku: string; error: string }> = [];

  for (const product of products) {
    const sku = product.sku!;
    const fileIds = match.bySku.get(sku);
    if (!fileIds?.length) continue;

    if (hasAiReferenceImages(product.aiReferenceImages) || product.decisions.length > 0) {
      alreadyHadPhoto++;
      continue;
    }

    try {
      const urls: string[] = [];
      for (const fileId of fileIds) {
        const prepared = await preparePublicDrivePhoto(fileId);
        const path = `${projectId}/${product.id}/drive-${prepared.contentHash.slice(0, 12)}.png`;
        const uploaded = await uploadImage(path, prepared.bytes, prepared.contentType);
        urls.push(uploaded.publicUrl);
      }
      await prisma.productReview.update({
        where: { id: product.id },
        data: {
          aiReferenceImages: toJsonString(urls),
          aiReferenceSource: "own",
          imageArtDirection: null,
          imageArtDirectionAt: null
        }
      });
      matched++;
    } catch (error) {
      errors.push({ sku, error: error instanceof Error ? error.message : "Falha desconhecida." });
    }
  }

  return {
    matched,
    alreadyHadPhoto,
    skusWithoutPhoto: match.skusWithoutPhoto,
    unmatchedFiles: match.unmatchedFiles,
    errors
  };
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/drive-reference-photos.test.ts`
Expected: PASS (11 testes no total — 6 da Task 3 + 5 novos).

- [ ] **Step 5: `tsc` e commit**

Run: `npx tsc --noEmit` — deve ficar limpo.

```bash
git add lib/drive-reference-photos.ts tests/drive-reference-photos.test.ts
git commit -m "feat(drive-photos): orquestrador que baixa e grava as fotos casadas"
```

---

### Task 5: `app/api/products/drive-photos-sync/route.ts`

**Files:**
- Create: `app/api/products/drive-photos-sync/route.ts`

**Interfaces:**
- Consumes: `syncDriveReferencePhotos` (Task 4, `@/lib/drive-reference-photos`); `getSessionUser` de `@/lib/session`; `getCurrentProject` de `@/lib/project-context`; `gateProjectMutation` de `@/lib/client-gate` (todos já existem, mesmo padrão de `app/api/import/bling/route.ts`).
- Produces: endpoint HTTP `POST /api/products/drive-photos-sync` — usado pela Task 6.

- [ ] **Step 1: Criar a rota**

```ts
import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { syncDriveReferencePhotos } from "@/lib/drive-reference-photos";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Casa fotos de uma pasta PUBLICA do Google Drive com os SKUs do projeto
// atual e grava como referencia de IA (ver lib/drive-reference-photos.ts).
// So preenche produto que ainda nao tem referencia - nunca sobrescreve.
export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const gate = await gateProjectMutation(project.id);
  if (gate) return gate;

  const body = await request.json().catch(() => ({})) as { driveFolderLink?: unknown };
  const driveFolderLink = typeof body.driveFolderLink === "string" ? body.driveFolderLink.trim() : "";
  if (!driveFolderLink) {
    return NextResponse.json({ ok: false, error: "Informe o link da pasta do Drive." }, { status: 400 });
  }

  try {
    const summary = await syncDriveReferencePhotos(project.id, driveFolderLink);
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Falha ao sincronizar fotos do Drive." },
      { status: 500 }
    );
  }
}
```

Sem teste dedicado nesta task — rota fina que só delega pro orquestrador já testado na Task 4 (mesmo padrão de outras rotas de mutação simples deste projeto, ex. `app/api/products/generate-all/route.ts`, sem teste próprio).

- [ ] **Step 2: Verificar compilação**

Run: `npx tsc --noEmit` — deve ficar limpo.

- [ ] **Step 3: Commit**

```bash
git add "app/api/products/drive-photos-sync/route.ts"
git commit -m "feat(drive-photos): rota de sincronizacao de fotos do Drive"
```

---

### Task 6: Campo + botão em `components/SpreadsheetImportForm.tsx`

**Files:**
- Modify: `components/SpreadsheetImportForm.tsx`

**Interfaces:**
- Consumes: rota `POST /api/products/drive-photos-sync` (Task 5) — chamada via `fetch`, sem import direto.
- Produces: nenhuma interface nova (componente de UI, consumido só pela página `/import`).

- [ ] **Step 1: Adicionar `RefreshCw` ao import de ícones**

Trocar:

```ts
import { AlertCircle, CheckCircle2, FileSpreadsheet, Link as LinkIcon, Loader2, Send, Upload } from "lucide-react";
```

por:

```ts
import { AlertCircle, CheckCircle2, FileSpreadsheet, Link as LinkIcon, Loader2, RefreshCw, Send, Upload } from "lucide-react";
```

- [ ] **Step 2: Adicionar o tipo `DriveSyncResult`**

Trocar:

```ts
type ImportResult = {
  ok: boolean;
  total?: number;
  imported?: number;
  failed?: number;
  results?: Array<Record<string, any>>;
  error?: string;
};
```

por:

```ts
type ImportResult = {
  ok: boolean;
  total?: number;
  imported?: number;
  failed?: number;
  results?: Array<Record<string, any>>;
  error?: string;
};

type DriveSyncResult = {
  ok: boolean;
  matched?: number;
  alreadyHadPhoto?: number;
  skusWithoutPhoto?: string[];
  unmatchedFiles?: string[];
  errors?: Array<{ sku: string; error: string }>;
  error?: string;
};
```

- [ ] **Step 3: Adicionar o estado novo**

Trocar:

```ts
  const [dragActive, setDragActive] = useState(false);
  const [importSource, setImportSource] = useState("grid");
```

por:

```ts
  const [dragActive, setDragActive] = useState(false);
  const [importSource, setImportSource] = useState("grid");
  const [driveFolderLink, setDriveFolderLink] = useState("");
  const [driveSyncing, setDriveSyncing] = useState(false);
  const [driveResult, setDriveResult] = useState<DriveSyncResult | null>(null);
```

- [ ] **Step 4: Adicionar a função `syncDrivePhotos`**

Trocar:

```ts
    // Fecha o registro de importacao com o resultado.
    if (batchId) {
      fetch(`/api/import-batches/${batchId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          imported: okCount,
          failed: failedCount,
          prohibited: results.filter((item) => item.prohibited).length,
          detail: results
        })
      }).catch(() => {});
    }
  }

  function onDrop(event: React.DragEvent) {
```

por:

```ts
    // Fecha o registro de importacao com o resultado.
    if (batchId) {
      fetch(`/api/import-batches/${batchId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          imported: okCount,
          failed: failedCount,
          prohibited: results.filter((item) => item.prohibited).length,
          detail: results
        })
      }).catch(() => {});
    }
  }

  // Casa fotos de uma pasta PUBLICA do Google Drive com os SKUs do projeto -
  // acao INDEPENDENTE do envio da planilha (pode rodar antes, depois, ou
  // varias vezes). Ver app/api/products/drive-photos-sync/route.ts.
  async function syncDrivePhotos() {
    setDriveSyncing(true);
    setDriveResult(null);
    try {
      const response = await fetch("/api/products/drive-photos-sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ driveFolderLink })
      });
      const data = await response.json().catch(() => ({}));
      setDriveResult(data);
      if (response.ok && data.ok) router.refresh();
    } catch (error) {
      setDriveResult({ ok: false, error: error instanceof Error ? error.message : "Falha ao sincronizar fotos do Drive." });
    } finally {
      setDriveSyncing(false);
    }
  }

  function onDrop(event: React.DragEvent) {
```

- [ ] **Step 5: Adicionar o painel novo na JSX**

Trocar:

```tsx
        {result?.error && (
          <div
            className="mt-4 rounded-card p-3 text-sm font-medium"
            style={{ background: "color-mix(in srgb, var(--danger) 14%, transparent)", color: "var(--danger)" }}
          >
            {result.error}
          </div>
        )}
      </Panel>

      {progress.total > 0 && (
```

por:

```tsx
        {result?.error && (
          <div
            className="mt-4 rounded-card p-3 text-sm font-medium"
            style={{ background: "color-mix(in srgb, var(--danger) 14%, transparent)", color: "var(--danger)" }}
          >
            {result.error}
          </div>
        )}
      </Panel>

      <Panel variant="flat" className="p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Fotos do Google Drive</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Cole o link de uma pasta PÚBLICA do Google Drive com as fotos nomeadas pelo SKU do produto (ex.: <code className="rounded px-1" style={{ background: "var(--line)", color: "var(--ink)" }}>1300.jpg</code>). Só preenche produtos que ainda não têm foto de referência — não sobrescreve. Ação independente do envio da planilha: pode rodar antes, depois, ou de novo quando a pasta ganhar fotos novas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={driveFolderLink}
            onChange={(event) => setDriveFolderLink(event.target.value)}
            placeholder="https://drive.google.com/drive/folders/..."
            className="h-10 min-w-[320px] flex-1 rounded-control border px-3 text-sm"
            style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
          />
          <Button onClick={syncDrivePhotos} disabled={!driveFolderLink.trim() || driveSyncing}>
            {driveSyncing ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            {driveSyncing ? "Sincronizando..." : "Sincronizar fotos do Drive"}
          </Button>
        </div>
        {driveResult && (
          <div className="mt-4 text-sm" style={{ color: "var(--ink)" }}>
            {driveResult.ok ? (
              <>
                <p>
                  <span className="font-semibold" style={{ color: "var(--ok)" }}>{driveResult.matched ?? 0} produto(s)</span> ganharam foto de referência
                  {typeof driveResult.alreadyHadPhoto === "number" && driveResult.alreadyHadPhoto > 0 && ` (${driveResult.alreadyHadPhoto} já tinham referência e foram ignorados)`}.
                </p>
                {(driveResult.skusWithoutPhoto?.length ?? 0) > 0 && (
                  <p className="mt-1" style={{ color: "var(--muted)" }}>SKU(s) sem foto na pasta: {formatTruncatedList(driveResult.skusWithoutPhoto!)}</p>
                )}
                {(driveResult.unmatchedFiles?.length ?? 0) > 0 && (
                  <p className="mt-1" style={{ color: "var(--muted)" }}>Arquivo(s) sem SKU reconhecido: {formatTruncatedList(driveResult.unmatchedFiles!)}</p>
                )}
                {(driveResult.errors?.length ?? 0) > 0 && (
                  <p className="mt-1" style={{ color: "var(--danger)" }}>
                    Falha ao processar {driveResult.errors!.length} SKU(s): {formatTruncatedList(driveResult.errors!.map((e) => `${e.sku} (${e.error})`))}
                  </p>
                )}
              </>
            ) : (
              <p style={{ color: "var(--danger)" }}>{driveResult.error || "Falha ao sincronizar."}</p>
            )}
          </div>
        )}
      </Panel>

      {progress.total > 0 && (
```

- [ ] **Step 6: Adicionar o helper `formatTruncatedList`**

Trocar (no final do arquivo, logo após `formatLinkInfo`):

```ts
function formatLinkInfo(linkParse: any) {
  if (!linkParse || typeof linkParse !== "object") return "";
  const productId = linkParse.extracted_product_id || linkParse.extracted_universal_product_id;
  const itemId = linkParse.extracted_item_id;
  return [productId, itemId].filter(Boolean).join(" / ");
}
```

por:

```ts
function formatLinkInfo(linkParse: any) {
  if (!linkParse || typeof linkParse !== "object") return "";
  const productId = linkParse.extracted_product_id || linkParse.extracted_universal_product_id;
  const itemId = linkParse.extracted_item_id;
  return [productId, itemId].filter(Boolean).join(" / ");
}

function formatTruncatedList(items: string[], max = 10): string {
  if (items.length <= max) return items.join(", ");
  return `${items.slice(0, max).join(", ")} e mais ${items.length - max}`;
}
```

- [ ] **Step 7: Verificar compilação**

Run: `npx tsc --noEmit` — deve ficar limpo.

- [ ] **Step 8: Rodar a suíte completa (regressão)**

Run: `npx vitest run`
Expected: tudo passando, nenhum teste existente quebrado por esta mudança de UI.

- [ ] **Step 9: Rodar o dev server e confirmar que a página carrega sem erro**

Run: `npm run dev` (background) e `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/import`.
Expected: responde (302/307 redirect pra `/login` sem sessão é o esperado nesse ambiente, não um 500). Deixar anotado no relatório que a confirmação visual completa (colar um link real de pasta do Drive e ver o resultado) é um follow-up do Filipe após o deploy, já que testar contra uma pasta real do Drive exige rede e um projeto/sessão reais.

- [ ] **Step 10: Commit**

```bash
git add components/SpreadsheetImportForm.tsx
git commit -m "feat(drive-photos): campo e botao de sincronizar fotos do Drive em /import"
```
