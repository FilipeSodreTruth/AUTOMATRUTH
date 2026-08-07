# Categoria Rica e Concorrentes via Extensão no Simulador ML Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No simulador de produto de teste do Mercado Livre, mostrar o caminho completo da categoria (não só nome+ID) e permitir capturar concorrentes reais via extensão Chrome pra ver se o preço simulado está abaixo, dentro ou acima do mercado — sem persistir nada no banco.

**Architecture:** Melhoria visual isolada em `MlSimulateProductModal.tsx` pra categoria; pra concorrentes, um token de escopo novo (mesmo mecanismo HMAC sem tabela), um cache em memória do processo Node (`globalThis`, mesmo padrão do singleton do Prisma) como ponte entre a aba da extensão e a aba do simulador, e duas rotas novas (captura + poll) — a extensão em si não muda nenhuma linha.

**Tech Stack:** Next.js App Router, React client components, TypeScript, Vitest.

## Global Constraints

- Nada persiste no banco — o cache de concorrentes é só em memória, expira sozinho.
- Captura via extensão NÃO depende de catálogo do ML (fato técnico confirmado, não decisão de design) — não adicionar nenhuma checagem de `catalog_product_id`.
- `tools/ml-pricing-extension/` não muda em nenhum arquivo.
- Poll automático client-side (não botão manual de "verificar").
- Trocar qualquer campo do formulário depois de já ter concorrentes capturados limpa esse estado.
- pt-BR em tudo: mensagens de erro, rótulos de UI.
- Estilo visual: cores só via CSS custom properties (`var(--...)`) com `style={{}}` inline, nunca Tailwind hardcoded.
- Sem teste de componente `.tsx` (sem infraestrutura de teste de componente no repo) — cobertura via `tsc --noEmit` + checagem manual. Rotas novas e o módulo de cache ganham teste de vitest normal.

---

## Task 1: Trilha de categoria (breadcrumb rico)

**Files:**
- Modify: `components/MlSimulateProductModal.tsx`

**Interfaces:**
- Consumes: nada de fora — só o `categoryPath: Array<{id, name}>` que `MlCategorySuggestion` (tipo já existe no arquivo, linha 14-18) já carrega mas hoje é descartado ao confirmar.
- Produces: nenhuma interface nova pra outras tasks consumirem (Task 1 é isolada).

- [ ] **Step 1: Adicionar import de `ChevronRight` e o novo estado `categoryPath`**

Em `components/MlSimulateProductModal.tsx`, troque a linha 4:

```ts
import { Loader2, Search, X } from "lucide-react";
```

por:

```ts
import { ChevronRight, Loader2, Search, X } from "lucide-react";
```

E adicione o novo estado logo após a linha 78 (`const [categoryName, setCategoryName] = useState("");`):

```ts
  const [categoryPath, setCategoryPath] = useState<Array<{ id: string; name: string }>>([]);
```

- [ ] **Step 2: Adicionar o componente `CategoryTrail`**

Adicione, logo após a função `categoryBreadcrumb` (linhas 48-52) — pode manter `categoryBreadcrumb` mesmo sem uso restante, ou remover; remova, já que este componente a substitui inteiramente e um import/função morta não deve ficar pra trás:

```tsx
function CategoryTrail({
  path,
  leafName
}: {
  path: Array<{ id: string; name: string }>;
  leafName: string;
}) {
  if (path.length === 0) {
    return <span style={{ color: "var(--ink)" }}>{leafName || "Categoria sem nome"}</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {path.map((entry, index) => {
        const isLast = index === path.length - 1;
        return (
          <span key={entry.id} className="inline-flex items-center gap-1">
            {index > 0 && <ChevronRight size={12} style={{ color: "var(--muted)" }} />}
            <span style={{ color: isLast ? "var(--ink)" : "var(--muted)", fontWeight: isLast ? 500 : 400 }}>
              {entry.name}
            </span>
          </span>
        );
      })}
    </span>
  );
}
```

Ou seja, delete o bloco:

```ts
function categoryBreadcrumb(suggestion: MlCategorySuggestion) {
  return suggestion.categoryPath.length > 0
    ? suggestion.categoryPath.map((entry) => entry.name).join(" > ")
    : suggestion.categoryName || "Categoria sem nome";
}
```

e substitua pelo `CategoryTrail` acima.

- [ ] **Step 3: Preencher `categoryPath` ao selecionar/trocar categoria**

Troque a função `selectCategory` (linhas 147-150):

```ts
  function selectCategory(suggestion: MlCategorySuggestion) {
    setCategoryId(suggestion.categoryId);
    setCategoryName(suggestion.categoryName);
  }
```

por:

```ts
  function selectCategory(suggestion: MlCategorySuggestion) {
    setCategoryId(suggestion.categoryId);
    setCategoryName(suggestion.categoryName);
    setCategoryPath(suggestion.categoryPath);
  }
```

E no botão "Trocar" (linha 264), que hoje só limpa `categoryId`/`categoryName`:

```tsx
                <Button variant="secondary" className="h-8 px-3" onClick={() => { setCategoryId(""); setCategoryName(""); }}>
```

troque para também limpar `categoryPath`:

```tsx
                <Button variant="secondary" className="h-8 px-3" onClick={() => { setCategoryId(""); setCategoryName(""); setCategoryPath([]); }}>
```

- [ ] **Step 4: Usar `CategoryTrail` nos dois lugares**

Troque a linha 263 (categoria confirmada):

```tsx
                <span style={{ color: "var(--ink)" }}>{categoryName} · {categoryId}</span>
```

por:

```tsx
                <span className="inline-flex items-center gap-1">
                  <CategoryTrail path={categoryPath} leafName={categoryName} />
                  <span style={{ color: "var(--muted)" }}>· {categoryId}</span>
                </span>
```

Troque a linha 298 (lista de sugestões):

```tsx
                        <span className="font-medium" style={{ color: "var(--ink)" }}>{categoryBreadcrumb(suggestion)}</span>
```

por:

```tsx
                        <CategoryTrail path={suggestion.categoryPath} leafName={suggestion.categoryName} />
```

- [ ] **Step 5: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 6: Commit**

```bash
git add components/MlSimulateProductModal.tsx
git commit -m "feat(pricing): trilha completa de categoria no simulador ML"
```

---

## Task 2: Escopo de token novo + rota de emissão

**Files:**
- Modify: `lib/auth-token.ts`
- Modify: `lib/auth.ts`
- Create: `app/api/ml/simulate-competitors-token/route.ts`
- Test: `tests/simulate-competitors-token-route.test.ts`

**Interfaces:**
- Consumes: `signToken(payload: TokenPayload): Promise<string>` de `lib/auth-token.ts` (já existe, não mexer na assinatura). `getSessionUser()`/`isCliente(user)` de `lib/session.ts`.
- Produces: `TokenPayload["scope"]` ganha o literal `"extension_pricing_simulation"`. `EXTENSION_SIMULATION_TOKEN_MAX_AGE_SECONDS` exportado de `lib/auth.ts`. Rota `GET /api/ml/simulate-competitors-token` — resposta de sucesso `{ ok: true, token: string }`. Usada pelo Task 6 (modal).

- [ ] **Step 1: Adicionar o escopo novo ao union type**

Em `lib/auth-token.ts`, troque a linha 5:

```ts
  scope: "session" | "extension" | "extension_pricing_competitors" | "extension_opportunity_research" | "robot" | "oauth_state";
```

por:

```ts
  scope: "session" | "extension" | "extension_pricing_competitors" | "extension_opportunity_research" | "extension_pricing_simulation" | "robot" | "oauth_state";
```

- [ ] **Step 2: Adicionar a constante de TTL**

Em `lib/auth.ts`, adicione logo após a linha 19 (`export const EXTENSION_TOKEN_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 dias`):

```ts
export const EXTENSION_SIMULATION_TOKEN_MAX_AGE_SECONDS = 15 * 60; // 15min
```

- [ ] **Step 3: Escrever o teste da rota (falha esperada — rota ainda não existe)**

Crie `tests/simulate-competitors-token-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));

import { GET } from "@/app/api/ml/simulate-competitors-token/route";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
});

describe("GET /api/ml/simulate-competitors-token", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(401);
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await GET();

    expect(response.status).toBe(403);
  });

  it("emite um token com o escopo extension_pricing_simulation", async () => {
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(typeof body.token).toBe("string");
    const [payloadPart] = body.token.split(".");
    const payload = JSON.parse(Buffer.from(
      payloadPart.replace(/-/g, "+").replace(/_/g, "/"),
      "base64"
    ).toString());
    expect(payload.scope).toBe("extension_pricing_simulation");
    expect(typeof payload.exp).toBe("number");
  });
});
```

- [ ] **Step 4: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/simulate-competitors-token-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/ml/simulate-competitors-token/route'`

- [ ] **Step 5: Implementar a rota**

Crie `app/api/ml/simulate-competitors-token/route.ts`:

```ts
import { NextResponse } from "next/server";
import { EXTENSION_SIMULATION_TOKEN_MAX_AGE_SECONDS } from "@/lib/auth";
import { signToken } from "@/lib/auth-token";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

// Token de curta duracao pro callback da extensao Chrome no fluxo de
// concorrentes do simulador (nao tem productReviewId/projectId - o
// simulador roda fora de um produto real).
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const token = await signToken({
    scope: "extension_pricing_simulation",
    exp: Math.floor(Date.now() / 1000) + EXTENSION_SIMULATION_TOKEN_MAX_AGE_SECONDS
  });
  return NextResponse.json({ ok: true, token });
}
```

- [ ] **Step 6: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/simulate-competitors-token-route.test.ts`
Expected: PASS (3 testes)

- [ ] **Step 7: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 8: Commit**

```bash
git add lib/auth-token.ts lib/auth.ts app/api/ml/simulate-competitors-token/route.ts tests/simulate-competitors-token-route.test.ts
git commit -m "feat(pricing): token de extensao para captura de concorrentes no simulador ML"
```

---

## Task 3: Cache de concorrentes em memória

**Files:**
- Create: `lib/ml-simulation-competitor-cache.ts`
- Test: `tests/ml-simulation-competitor-cache.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces: `type RawCompetitorCard = Record<string, unknown>`. `setCapturedCompetitors(flowId: string, competitors: RawCompetitorCard[]): void`. `getCapturedCompetitors(flowId: string): RawCompetitorCard[] | null`. Usados pelas Tasks 4 e 5.

- [ ] **Step 1: Escrever o teste (falha esperada — módulo ainda não existe)**

Crie `tests/ml-simulation-competitor-cache.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("cache de concorrentes do simulador (em memória)", () => {
  beforeEach(() => {
    delete (globalThis as typeof globalThis & { mlSimulationCompetitorCache?: unknown }).mlSimulationCompetitorCache;
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    delete (globalThis as typeof globalThis & { mlSimulationCompetitorCache?: unknown }).mlSimulationCompetitorCache;
    vi.useRealTimers();
  });

  it("retorna null pra um flowId nunca gravado", async () => {
    const { getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");

    expect(getCapturedCompetitors("flow-inexistente")).toBeNull();
  });

  it("grava e le de volta os mesmos competitors", async () => {
    const { setCapturedCompetitors, getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");
    const competitors = [{ id: "MLB1", price: 99.9 }];

    setCapturedCompetitors("flow-1", competitors);

    expect(getCapturedCompetitors("flow-1")).toEqual(competitors);
  });

  it("expira depois do TTL (15min)", async () => {
    const { setCapturedCompetitors, getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");
    setCapturedCompetitors("flow-2", [{ id: "MLB2", price: 50 }]);

    vi.advanceTimersByTime(15 * 60 * 1000 + 1);

    expect(getCapturedCompetitors("flow-2")).toBeNull();
  });

  it("nao expira um pouco antes do TTL", async () => {
    const { setCapturedCompetitors, getCapturedCompetitors } = await import("@/lib/ml-simulation-competitor-cache");
    setCapturedCompetitors("flow-3", [{ id: "MLB3", price: 10 }]);

    vi.advanceTimersByTime(15 * 60 * 1000 - 1000);

    expect(getCapturedCompetitors("flow-3")).not.toBeNull();
  });

  it("reutiliza o mesmo Map entre bundles carregados (padrao singleton via globalThis)", async () => {
    const first = await import("@/lib/ml-simulation-competitor-cache");
    first.setCapturedCompetitors("flow-4", [{ id: "MLB4", price: 1 }]);

    vi.resetModules();
    const second = await import("@/lib/ml-simulation-competitor-cache");

    expect(second.getCapturedCompetitors("flow-4")).toEqual([{ id: "MLB4", price: 1 }]);
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/ml-simulation-competitor-cache.test.ts`
Expected: FAIL — `Cannot find module '@/lib/ml-simulation-competitor-cache'`

- [ ] **Step 3: Implementar o módulo**

Crie `lib/ml-simulation-competitor-cache.ts`:

```ts
// Ponte em memoria entre a aba da extensao (que captura concorrentes numa
// busca do Mercado Livre) e a aba do simulador (modal React efemero, sem
// pagina server-rendered pra dar poll via reload). Nunca toca o banco - o
// simulador promete "nada persiste", e o site roda como processo Node
// persistente (Docker/EasyPanel, nao serverless), entao um Map em memoria
// sobrevive entre requests do mesmo processo. Mesmo padrao de singleton via
// globalThis que lib/prisma.ts usa pra sobreviver a hot-reload em dev.

export type RawCompetitorCard = Record<string, unknown>;

type CacheEntry = { competitors: RawCompetitorCard[]; capturedAt: number };

const CACHE_TTL_MS = 15 * 60 * 1000; // mesmo TTL do token extension_pricing_simulation

const globalForCache = globalThis as unknown as {
  mlSimulationCompetitorCache?: Map<string, CacheEntry>;
};
const cache = globalForCache.mlSimulationCompetitorCache ?? new Map<string, CacheEntry>();
globalForCache.mlSimulationCompetitorCache = cache;

export function setCapturedCompetitors(flowId: string, competitors: RawCompetitorCard[]): void {
  cache.set(flowId, { competitors, capturedAt: Date.now() });
}

export function getCapturedCompetitors(flowId: string): RawCompetitorCard[] | null {
  const entry = cache.get(flowId);
  if (!entry) return null;
  if (Date.now() - entry.capturedAt > CACHE_TTL_MS) {
    cache.delete(flowId);
    return null;
  }
  return entry.competitors;
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/ml-simulation-competitor-cache.test.ts`
Expected: PASS (5 testes)

- [ ] **Step 5: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 6: Commit**

```bash
git add lib/ml-simulation-competitor-cache.ts tests/ml-simulation-competitor-cache.test.ts
git commit -m "feat(pricing): cache em memoria de concorrentes capturados no simulador ML"
```

---

## Task 4: Rota de captura (callback da extensão) + proteção no middleware

**Files:**
- Create: `app/api/pricing/simulate-competitors/capture/route.ts`
- Modify: `middleware.ts`
- Test: `tests/simulate-competitors-capture-route.test.ts`

**Interfaces:**
- Consumes: `setCapturedCompetitors(flowId, competitors)` de `lib/ml-simulation-competitor-cache.ts` (Task 3).
- Produces: `POST /api/pricing/simulate-competitors/capture?token=...` — body `{ productResultId: string, competitors: unknown[] }` (formato FIXO que a extensão já manda, `tools/ml-pricing-extension/background.js:35-37` — não mudar), resposta `{ ok: true }`. Protegida pelo middleware via `scope: "extension_pricing_simulation"`.

- [ ] **Step 1: Proteger a rota no middleware**

Em `middleware.ts`, a função `extensionRequirementForPath` (linhas 75-87) resolve o escopo exigido por path. Adicione um branch novo, logo após o branch de `/api/opportunities/items/.../browser-capture` (linha 82-84) e antes do `if (EXTENSION_PATHS.has(pathname))` (linha 85):

```ts
  if (pathname === "/api/pricing/simulate-competitors/capture") {
    return { scope: "extension_pricing_simulation" as const };
  }
```

Não precisa adicionar a `EXTENSION_PATHS` Set (linha 19-22) — aquele Set é só pro escopo genérico `"extension"`; este path tem escopo próprio, mesmo padrão dos outros branches com regex/path exato dentro de `extensionRequirementForPath`.

- [ ] **Step 2: Escrever o teste da rota (falha esperada — rota ainda não existe)**

Crie `tests/simulate-competitors-capture-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { setCapturedCompetitors } = vi.hoisted(() => ({
  setCapturedCompetitors: vi.fn()
}));
vi.mock("@/lib/ml-simulation-competitor-cache", () => ({ setCapturedCompetitors }));

import { POST } from "@/app/api/pricing/simulate-competitors/capture/route";

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/pricing/simulate-competitors/capture?token=abc", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  setCapturedCompetitors.mockReset();
});

describe("POST /api/pricing/simulate-competitors/capture", () => {
  it("retorna 400 quando productResultId (flowId) está vazio", async () => {
    const response = await POST(request({ productResultId: "", competitors: [] }));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(setCapturedCompetitors).not.toHaveBeenCalled();
  });

  it("trata productResultId como o flowId e grava os competitors no cache", async () => {
    const competitors = [{ id: "MLB1", title: "Produto", price: 99.9 }];

    const response = await POST(request({ productResultId: "flow-abc", competitors }));
    const body = await response.json();

    expect(setCapturedCompetitors).toHaveBeenCalledWith("flow-abc", competitors);
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
  });

  it("trata competitors ausente/inválido como lista vazia", async () => {
    await POST(request({ productResultId: "flow-xyz", competitors: "nao-e-array" }));

    expect(setCapturedCompetitors).toHaveBeenCalledWith("flow-xyz", []);
  });
});
```

- [ ] **Step 3: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/simulate-competitors-capture-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/pricing/simulate-competitors/capture/route'`

- [ ] **Step 4: Implementar a rota**

Crie `app/api/pricing/simulate-competitors/capture/route.ts`:

```ts
import { NextResponse } from "next/server";
import { setCapturedCompetitors } from "@/lib/ml-simulation-competitor-cache";

// Callback chamado pela extensao Chrome (protegido pelo middleware via
// scope "extension_pricing_simulation", ver middleware.ts). O payload
// {productResultId, competitors} tem esse nome de campo porque e o mesmo
// formato FIXO que a extensao ja manda pro fluxo real de precificacao
// (tools/ml-pricing-extension/background.js) - aqui productResultId nao e
// um PricingProductResult de verdade, e o flowId opaco gerado no cliente
// pelo simulador. Nao mudamos a extensao, so reinterpretamos o campo.
export async function POST(request: Request) {
  const payload = await request.json().catch(() => ({}));
  const flowId = String(payload.productResultId || "");
  const competitors = Array.isArray(payload.competitors) ? payload.competitors : [];

  if (!flowId) {
    return NextResponse.json({ ok: false, error: "productResultId obrigatorio." }, { status: 400 });
  }

  setCapturedCompetitors(flowId, competitors);
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 5: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/simulate-competitors-capture-route.test.ts`
Expected: PASS (3 testes)

- [ ] **Step 6: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 7: Commit**

```bash
git add app/api/pricing/simulate-competitors/capture/route.ts middleware.ts tests/simulate-competitors-capture-route.test.ts
git commit -m "feat(pricing): rota de captura de concorrentes (callback da extensao) no simulador ML"
```

---

## Task 5: Rota de poll

**Files:**
- Create: `app/api/pricing/simulate-competitors/[flowId]/route.ts`
- Test: `tests/simulate-competitors-poll-route.test.ts`

**Interfaces:**
- Consumes: `getCapturedCompetitors(flowId)` de `lib/ml-simulation-competitor-cache.ts` (Task 3). `getSessionUser`/`isCliente` de `lib/session.ts`.
- Produces: `GET /api/pricing/simulate-competitors/[flowId]` — resposta `{ ok: true, ready: false }` (ainda não chegou) ou `{ ok: true, ready: true, competitors: RawCompetitorCard[] }`. Usada pelo Task 6 (poll do modal).

- [ ] **Step 1: Escrever o teste (falha esperada — rota ainda não existe)**

Crie `tests/simulate-competitors-poll-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn() }));

const { getCapturedCompetitors } = vi.hoisted(() => ({
  getCapturedCompetitors: vi.fn()
}));
vi.mock("@/lib/ml-simulation-competitor-cache", () => ({ getCapturedCompetitors }));

import { GET } from "@/app/api/pricing/simulate-competitors/[flowId]/route";
import { getSessionUser, isCliente } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const context = { params: Promise.resolve({ flowId: "flow-1" }) };

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(isCliente).mockReset();
  getCapturedCompetitors.mockReset();
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(isCliente).mockReturnValue(false);
});

describe("GET /api/pricing/simulate-competitors/[flowId]", () => {
  it("retorna 401 sem autenticação", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await GET(new Request("http://localhost"), context);

    expect(response.status).toBe(401);
    expect(getCapturedCompetitors).not.toHaveBeenCalled();
  });

  it("retorna 403 para conta cliente", async () => {
    vi.mocked(isCliente).mockReturnValue(true);

    const response = await GET(new Request("http://localhost"), context);

    expect(response.status).toBe(403);
  });

  it("retorna ready:false quando nada foi capturado ainda", async () => {
    getCapturedCompetitors.mockReturnValue(null);

    const response = await GET(new Request("http://localhost"), context);
    const body = await response.json();

    expect(getCapturedCompetitors).toHaveBeenCalledWith("flow-1");
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true, ready: false });
  });

  it("retorna ready:true com os competitors quando ja chegou", async () => {
    const competitors = [{ id: "MLB1", price: 42 }];
    getCapturedCompetitors.mockReturnValue(competitors);

    const response = await GET(new Request("http://localhost"), context);
    const body = await response.json();

    expect(body).toEqual({ ok: true, ready: true, competitors });
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/simulate-competitors-poll-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/pricing/simulate-competitors/[flowId]/route'`

- [ ] **Step 3: Implementar a rota**

Crie `app/api/pricing/simulate-competitors/[flowId]/route.ts`:

```ts
import { NextResponse } from "next/server";
import { getCapturedCompetitors } from "@/lib/ml-simulation-competitor-cache";
import { getSessionUser, isCliente } from "@/lib/session";

export async function GET(
  request: Request,
  context: { params: Promise<{ flowId: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { flowId } = await context.params;
  const competitors = getCapturedCompetitors(flowId);

  if (competitors === null) {
    return NextResponse.json({ ok: true, ready: false });
  }
  return NextResponse.json({ ok: true, ready: true, competitors });
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/simulate-competitors-poll-route.test.ts`
Expected: PASS (4 testes)

- [ ] **Step 5: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 6: Commit**

```bash
git add app/api/pricing/simulate-competitors/\[flowId\]/route.ts tests/simulate-competitors-poll-route.test.ts
git commit -m "feat(pricing): rota de poll de concorrentes capturados no simulador ML"
```

---

## Task 6: UI do modal — captura de concorrentes e posição de mercado

**Files:**
- Modify: `components/MlSimulateProductModal.tsx`

**Interfaces:**
- Consumes: `GET /api/ml/simulate-competitors-token` (Task 2), `POST /api/pricing/simulate-competitors/capture` (Task 4, chamada pela extensão — não pelo modal diretamente), `GET /api/pricing/simulate-competitors/[flowId]` (Task 5). `Chip` de `@/components/hud` (`Tone = "ok" | "warn" | "info" | "danger" | "muted"`, `export function Chip({ tone, children })`).
- Produces: nenhuma interface nova pra outras tasks (última task de código antes da verificação final).

Este componente já tem, do Task 1, o import de `ChevronRight` e o estado/lógica de `categoryPath`/`CategoryTrail` — as mudanças abaixo partem de cima dessas.

- [ ] **Step 1: Adicionar o import de `Chip` e o tipo `RawCompetitorCard`**

No topo do arquivo, adicione ao lado dos outros imports de componentes (logo após a linha do import de `@/components/PricingDecisionTable`):

```ts
import { Chip } from "@/components/hud";
```

E adicione, junto dos outros `type`s no topo do arquivo (logo após `SimulatedScenario`):

```ts
type RawCompetitorCard = Record<string, unknown>;
```

- [ ] **Step 2: Adicionar os novos estados**

Logo após `const [scenario, setScenario] = useState<SimulatedScenario | null>(null);`, adicione:

```ts
  const [competitorFlowId, setCompetitorFlowId] = useState<string | null>(null);
  const [rawCompetitors, setRawCompetitors] = useState<RawCompetitorCard[] | null>(null);
  const [capturingCompetitors, setCapturingCompetitors] = useState(false);
  const [competitorError, setCompetitorError] = useState("");
  const [competitorExpired, setCompetitorExpired] = useState(false);
```

- [ ] **Step 3: Adicionar as funções auxiliares de cálculo de mercado**

Logo após a função `profitTone` (que já existe no arquivo), adicione:

```ts
function competitorPrice(item: RawCompetitorCard): number | null {
  const value = item.price;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

// Mesma logica/limiar de classifyCompetitiveness em lib/pricing-engine.ts -
// duplicada aqui de proposito (nao exportada de la), mesma convencao ja
// usada nos outros modais espelhados pra formatacao local.
function classifyMarketPosition(differencePercent: number | null, competitorCount: number): string {
  if (!competitorCount) return "Sem concorrente confiável";
  if (differencePercent === null) return "Sem preço para comparar";
  if (differencePercent > 5) return "Acima do mercado";
  if (differencePercent < -5) return "Abaixo do mercado";
  return "Dentro da média";
}

function marketPositionTone(status: string): "ok" | "warn" | "info" | "muted" {
  if (status === "Abaixo do mercado") return "ok";
  if (status === "Acima do mercado") return "warn";
  if (status === "Dentro da média") return "info";
  return "muted";
}
```

Estas são funções de módulo (fora do componente), junto de `percent`/`profitTone`.

- [ ] **Step 4: Adicionar `openMercadoLivreSearch`**

Logo após a função `simulate` (antes do `useEffect` de auto-recálculo), adicione:

```ts
  async function openMercadoLivreSearch() {
    if (!productName.trim()) {
      setCompetitorError("Preencha o nome do produto para buscar concorrentes.");
      return;
    }
    setCompetitorError("");
    setCompetitorExpired(false);
    setRawCompetitors(null);
    setCapturingCompetitors(true);
    try {
      const tokenResponse = await fetch("/api/ml/simulate-competitors-token");
      const tokenData = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !tokenData.token) {
        throw new Error(tokenData.error || "Falha ao gerar o token da extensão.");
      }
      const flowId = crypto.randomUUID();
      const baseUrl = `https://lista.mercadolivre.com.br/${encodeURIComponent(productName).replaceAll("%20", "-")}`;
      const callbackUrl = `${window.location.origin}/api/pricing/simulate-competitors/capture?token=${encodeURIComponent(tokenData.token)}`;
      const hash = new URLSearchParams({
        tmPricingResultId: flowId,
        tmPricingCallback: callbackUrl
      });
      window.open(`${baseUrl}#${hash.toString()}`, "_blank", "noopener,noreferrer");
      setCompetitorFlowId(flowId);
    } catch (caught) {
      setCapturingCompetitors(false);
      setCompetitorError(caught instanceof Error ? caught.message : "Falha ao abrir a busca no Mercado Livre.");
    }
  }
```

- [ ] **Step 5: Adicionar o `useEffect` de poll**

Logo após o `useEffect` de auto-recálculo (`}, [listingTypeId, buyerFreeShipping]);`), adicione:

```ts
  useEffect(() => {
    if (!competitorFlowId) return;
    const startedAt = Date.now();
    const POLL_INTERVAL_MS = 3000;
    const POLL_TIMEOUT_MS = 15 * 60 * 1000;
    const interval = setInterval(async () => {
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        clearInterval(interval);
        setCapturingCompetitors(false);
        setCompetitorExpired(true);
        return;
      }
      try {
        const response = await fetch(`/api/pricing/simulate-competitors/${competitorFlowId}`);
        const data = await response.json().catch(() => null);
        if (data?.ok && data.ready) {
          clearInterval(interval);
          setRawCompetitors(data.competitors);
          setCapturingCompetitors(false);
        }
      } catch {
        // silencioso - tenta de novo no proximo tick
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [competitorFlowId]);
```

- [ ] **Step 6: Adicionar o `useEffect` que limpa a captura ao mudar qualquer campo do formulário**

Logo após o `useEffect` de poll, adicione:

```ts
  useEffect(() => {
    if (rawCompetitors == null && !competitorFlowId) return;
    setRawCompetitors(null);
    setCompetitorFlowId(null);
    setCapturingCompetitors(false);
    setCompetitorError("");
    setCompetitorExpired(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cost, weightG, heightCm, widthCm, lengthCm,
    categoryId, listingTypeId, buyerFreeShipping, sellerReputation,
    marginPercent, taxPercent, extraPercent, extraFixedFee
  ]);
```

- [ ] **Step 7: Renderizar a seção de concorrentes**

Logo após o bloco `{scenario && metadata && (...)}` (o painel de resultado, que termina antes do fechamento de `<div className="p-5">`), adicione:

```tsx
          {scenario && (
            <div className="mt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={() => void openMercadoLivreSearch()} disabled={capturingCompetitors}>
                  {capturingCompetitors ? <Loader2 size={15} className="animate-spin" /> : null}
                  {capturingCompetitors ? "Aguardando captura..." : "Abrir ML"}
                </Button>
                {rawCompetitors && (
                  <span className="text-xs" style={{ color: "var(--muted)" }}>
                    {rawCompetitors.length} concorrente(s) encontrado(s)
                  </span>
                )}
              </div>
              {competitorError && (
                <p className="mt-2 text-sm" style={{ color: "var(--danger)" }} role="alert">{competitorError}</p>
              )}
              {competitorExpired && (
                <p className="mt-2 text-sm" style={{ color: "var(--warn)" }}>
                  Tempo esgotado esperando a captura. Clique em "Abrir ML" de novo.
                </p>
              )}
              {rawCompetitors && rawCompetitors.length > 0 && (() => {
                const validPrices = rawCompetitors
                  .map(competitorPrice)
                  .filter((price): price is number => price !== null);
                const competitorAverage = validPrices.length
                  ? validPrices.reduce((sum, price) => sum + price, 0) / validPrices.length
                  : null;
                const differenceAmount = scenario.suggestedPrice != null && competitorAverage != null
                  ? scenario.suggestedPrice - competitorAverage
                  : null;
                const differencePercent = differenceAmount != null && competitorAverage
                  ? (differenceAmount / competitorAverage) * 100
                  : null;
                const marketStatus = classifyMarketPosition(differencePercent, validPrices.length);
                return (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Chip tone={marketPositionTone(marketStatus)}>{marketStatus}</Chip>
                    <span className="text-xs" style={{ color: "var(--muted)" }}>
                      Preço médio dos concorrentes: {money(competitorAverage)}
                    </span>
                  </div>
                );
              })()}
            </div>
          )}
```

- [ ] **Step 8: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 9: Rodar a suíte completa**

Run: `npx vitest run`
Expected: todos os arquivos passando, incluindo os 4 arquivos de teste novos das Tasks 2, 3, 4, 5

- [ ] **Step 10: Checagem manual no navegador**

Run: `npm run dev`. Abrir um projeto ML em `/precificacao`, "Simular produto", preencher o formulário incluindo "Nome do produto", clicar "Simular". Depois de ver o resultado, clicar "Abrir ML" — confirmar que abre uma aba nova na busca do Mercado Livre. Se a extensão estiver instalada e logada, usar o botão "Enviar resultados para precificação" que ela injeta na página do ML, voltar pra aba do simulador e confirmar que em poucos segundos aparece a quantidade de concorrentes, o preço médio e o selo de posição de mercado. Testar também: trocar um campo do formulário depois de já ter concorrentes capturados e confirmar que a seção de concorrentes some (limpa) até simular de novo.

- [ ] **Step 11: Commit**

```bash
git add components/MlSimulateProductModal.tsx
git commit -m "feat(pricing): captura de concorrentes via extensao e posicao de mercado no simulador ML"
```

---

## Task 7: Verificação final

**Files:** nenhum (task de verificação, sem mudança de código).

**Interfaces:** nenhuma.

- [ ] **Step 1: Rodar a suíte completa**

Run: `npx vitest run`
Expected: todos os arquivos passando, incluindo os 4 arquivos de teste novos desta feature (`simulate-competitors-token-route`, `ml-simulation-competitor-cache`, `simulate-competitors-capture-route`, `simulate-competitors-poll-route`)

- [ ] **Step 2: Rodar o typecheck completo**

Run: `npx tsc --noEmit`
Expected: sem erros

- [ ] **Step 3: Citar a contagem final no changelog (`HANDOFF.md`)**

Anote no `HANDOFF.md`, numa entrada nova de sessão: contagem de arquivos/testes da suíte completa, confirmação de `tsc --noEmit` limpo, e a confirmação de que `tools/ml-pricing-extension/` não foi tocado (convenção do repo, CLAUDE.md seção "Como rodar").
