# Bling App Único da Empresa (OAuth multi-tenant, híbrido) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer a conexão Bling usar UM app único da empresa (via env) por padrão, mantendo os apps próprios já cadastrados funcionando (híbrido), sem quebra.

**Architecture:** Uma função `getBlingCredentials(projectId)` resolve as credenciais (app próprio se cadastrado, senão o app da empresa do env). Todas as funções de token passam a usá-la. Os tokens continuam por projeto no `ProjectBlingApp` (agora com `clientId/clientSecret` opcionais + `accountName`). O `saveTokens` vira `upsert` (conexão nova via app da empresa cria a linha). A UI ganha 2 modos (empresa/próprio) e mostra o nome da conta conectada.

**Tech Stack:** Next.js 15 (App Router, rotas em `app/api`), Prisma 5 + Postgres (Supabase), TypeScript, Vitest. Bling API v3 OAuth 2.0.

## Global Constraints

- **Resolução de credencial:** app próprio quando `clientId` E `clientSecret` do `ProjectBlingApp` estão preenchidos; senão `process.env.BLING_CLIENT_ID` / `process.env.BLING_CLIENT_SECRET`; se nenhum → erro claro.
- **Tokens por projeto** no `ProjectBlingApp`; persistência via `upsert` (nunca `update` que exija linha pré-existente).
- **State do OAuth = `projectId` cru** (sem HMAC — decisão do design; quem conecta é colaborador interno).
- **`accountName` é best-effort:** falha ao buscar o nome da conta NÃO bloqueia a conexão (token válido = conectado).
- **Não** remover o modelo legado `BlingCredential` nem renomear `ProjectBlingApp`.
- **Testes:** Vitest. Mock do Prisma no padrão do projeto: `vi.hoisted()` + `vi.mock("@/lib/prisma", () => ({ prisma: { projectBlingApp: { ... } } }))`.
- **Env:** `BLING_CLIENT_ID` / `BLING_CLIENT_SECRET` só no serviço **web** (o worker não usa Bling). Escopos do app no Bling: **Produtos + Estoques** (config externa, não código).

---

### Task 1: Schema — `clientId`/`clientSecret` opcionais + `accountName` + migração

**Files:**
- Modify: `prisma/schema.prisma` (modelo `ProjectBlingApp`, ~linhas 42-56)
- Create: `prisma/migrations/<timestamp>_bling_optional_creds_account_name/migration.sql` (gerado)

**Interfaces:**
- Produces: coluna `ProjectBlingApp.clientId` e `clientSecret` agora `NULL`-able; nova coluna `accountName TEXT NULL`. O Prisma Client passa a tipar `clientId`/`clientSecret`/`accountName` como `string | null`.

- [ ] **Step 1: Editar o modelo no schema**

Em `prisma/schema.prisma`, substitua o modelo `ProjectBlingApp` por:

```prisma
// App Bling do projeto: OU o app proprio do cliente (clientId/secret preenchidos,
// modelo legado) OU o app UNICO da empresa (clientId/secret nulos -> usa env
// BLING_CLIENT_ID/SECRET). Tokens sempre por projeto.
model ProjectBlingApp {
  id           String    @id @default(cuid())
  projectId    String    @unique
  clientId     String?
  clientSecret String?
  accessToken  String?
  refreshToken String?
  expiresAt    DateTime?
  scope        String?
  accountName  String?
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt
  project      Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)
}
```

- [ ] **Step 2: Gerar a migração**

Rode (precisa de um banco de dev acessível via `DIRECT_URL`; use um branch do Supabase ou um Postgres local):

Run: `npx prisma migrate dev --name bling_optional_creds_account_name`
Expected: cria a pasta de migração e aplica. O SQL gerado deve ser equivalente a:

```sql
ALTER TABLE "ProjectBlingApp" ALTER COLUMN "clientId" DROP NOT NULL;
ALTER TABLE "ProjectBlingApp" ALTER COLUMN "clientSecret" DROP NOT NULL;
ALTER TABLE "ProjectBlingApp" ADD COLUMN "accountName" TEXT;
```

Confirme que o SQL é **só** isso (aditivo, não-destrutivo). Se `prisma migrate dev` não estiver disponível no ambiente, crie a pasta `prisma/migrations/<timestamp>_bling_optional_creds_account_name/migration.sql` com o SQL acima e rode `npx prisma generate`.

- [ ] **Step 3: Regenerar o client e validar tipos**

Run: `npx prisma generate && npx tsc --noEmit`
Expected: sem erros (o build já usa `?` nesses campos onde necessário; ajuste chamadas que assumam `string` não-nulo se o `tsc` reclamar — nesta task não deve reclamar porque o código atual só lê esses campos).

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(bling): clientId/secret opcionais + accountName no ProjectBlingApp"
```

---

### Task 2: `getBlingCredentials` (núcleo da resolução)

**Files:**
- Modify: `lib/bling-client.ts` (adicionar a função perto de `getProjectBlingApp`, ~linha 45)
- Test: `tests/bling-credentials.test.ts` (criar)

**Interfaces:**
- Consumes: `getProjectBlingApp(projectId)` (já existe) → `Promise<ProjectBlingApp | null>`.
- Produces: `getBlingCredentials(projectId: string): Promise<{ clientId: string; clientSecret: string }>` — usada pelas tasks 3, 5.

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/bling-credentials.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { projectBlingApp: { findUnique } } }));

import { getBlingCredentials } from "@/lib/bling-client";

beforeEach(() => {
  findUnique.mockReset();
  delete process.env.BLING_CLIENT_ID;
  delete process.env.BLING_CLIENT_SECRET;
});

describe("getBlingCredentials", () => {
  it("usa o app PROPRIO quando clientId e secret estao preenchidos", async () => {
    findUnique.mockResolvedValue({ clientId: "own-id", clientSecret: "own-secret" });
    process.env.BLING_CLIENT_ID = "empresa-id";
    process.env.BLING_CLIENT_SECRET = "empresa-secret";
    expect(await getBlingCredentials("p")).toEqual({ clientId: "own-id", clientSecret: "own-secret" });
  });

  it("usa o app da EMPRESA (env) quando o projeto nao tem app proprio", async () => {
    findUnique.mockResolvedValue(null);
    process.env.BLING_CLIENT_ID = "empresa-id";
    process.env.BLING_CLIENT_SECRET = "empresa-secret";
    expect(await getBlingCredentials("p")).toEqual({ clientId: "empresa-id", clientSecret: "empresa-secret" });
  });

  it("usa a EMPRESA quando a linha existe mas sem clientId/secret (so tokens)", async () => {
    findUnique.mockResolvedValue({ clientId: null, clientSecret: null, accessToken: "t" });
    process.env.BLING_CLIENT_ID = "empresa-id";
    process.env.BLING_CLIENT_SECRET = "empresa-secret";
    expect(await getBlingCredentials("p")).toEqual({ clientId: "empresa-id", clientSecret: "empresa-secret" });
  });

  it("erro quando nao ha app proprio NEM app da empresa", async () => {
    findUnique.mockResolvedValue(null);
    await expect(getBlingCredentials("p")).rejects.toThrow(/App Bling da empresa/);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/bling-credentials.test.ts`
Expected: FAIL (`getBlingCredentials` não existe / não exportada).

- [ ] **Step 3: Implementar**

Em `lib/bling-client.ts`, logo após `getProjectBlingApp`, adicione:

```ts
// Resolve as credenciais do app Bling de um projeto: app PROPRIO se o projeto
// cadastrou clientId+secret; senao o app UNICO da empresa (env). Erro se nenhum.
export async function getBlingCredentials(projectId: string): Promise<{ clientId: string; clientSecret: string }> {
  const app = await getProjectBlingApp(projectId);
  if (app?.clientId && app?.clientSecret) {
    return { clientId: app.clientId, clientSecret: app.clientSecret };
  }
  const clientId = process.env.BLING_CLIENT_ID || "";
  const clientSecret = process.env.BLING_CLIENT_SECRET || "";
  if (clientId && clientSecret) return { clientId, clientSecret };
  throw new Error("App Bling da empresa nao configurado (defina BLING_CLIENT_ID e BLING_CLIENT_SECRET).");
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/bling-credentials.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/bling-client.ts tests/bling-credentials.test.ts
git commit -m "feat(bling): getBlingCredentials resolve app proprio ou da empresa"
```

---

### Task 3: Token functions usam `getBlingCredentials` + `saveTokens` vira `upsert`

**Files:**
- Modify: `lib/bling-client.ts` (`exchangeBlingAuthorizationCode` ~56-62, `getBlingAccessToken` ~75-92, `refreshAccessToken` ~94-98, `saveTokens` ~121-127)
- Test: `tests/bling-tokens.test.ts` (criar)

**Interfaces:**
- Consumes: `getBlingCredentials(projectId)` (Task 2).
- Produces: `saveBlingTokens(projectId: string, data: TokenResponse): Promise<void>` (renomeada de `saveTokens`, exportada, faz `upsert`). `refreshAccessToken(projectId: string, refreshToken: string)` (sem mais os params clientId/secret).

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/bling-tokens.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { upsert } = vi.hoisted(() => ({ upsert: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { projectBlingApp: { upsert } } }));

import { saveBlingTokens } from "@/lib/bling-client";

beforeEach(() => upsert.mockReset());

describe("saveBlingTokens (upsert)", () => {
  it("chama upsert com create e update contendo os tokens", async () => {
    upsert.mockResolvedValue({});
    await saveBlingTokens("proj-1", {
      access_token: "acc", refresh_token: "ref", expires_in: 21600, scope: "produtos",
    });
    expect(upsert).toHaveBeenCalledTimes(1);
    const arg = upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ projectId: "proj-1" });
    expect(arg.create).toMatchObject({ projectId: "proj-1", accessToken: "acc", refreshToken: "ref", scope: "produtos" });
    expect(arg.update).toMatchObject({ accessToken: "acc", refreshToken: "ref", scope: "produtos" });
    // create NAO deve setar clientId/secret (conexao via app da empresa nasce com eles nulos)
    expect(arg.create.clientId).toBeUndefined();
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/bling-tokens.test.ts`
Expected: FAIL (`saveBlingTokens` não existe).

- [ ] **Step 3: Implementar — renomear/exportar `saveTokens` como `saveBlingTokens` com `upsert`**

Em `lib/bling-client.ts`, substitua a função `saveTokens` por:

```ts
export async function saveBlingTokens(projectId: string, data: TokenResponse): Promise<void> {
  const expiresAt = new Date(Date.now() + Math.max(60, (data.expires_in || 21600) - 60) * 1000);
  const tokenData = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt,
    scope: data.scope || null,
  };
  await prisma.projectBlingApp.upsert({
    where: { projectId },
    create: { projectId, ...tokenData },
    update: tokenData,
  });
}
```

- [ ] **Step 4: Implementar — as 3 funções passam a resolver credencial**

Em `lib/bling-client.ts`:

Substitua `exchangeBlingAuthorizationCode`:

```ts
export async function exchangeBlingAuthorizationCode(code: string, projectId: string) {
  const { clientId, clientSecret } = await getBlingCredentials(projectId);
  const data = await requestToken({ grant_type: "authorization_code", code, redirect_uri: blingRedirectUri() }, clientId, clientSecret);
  await saveBlingTokens(projectId, data);
  return data;
}
```

Substitua o bloco de refresh dentro de `getBlingAccessToken` (a criação da promise) por:

```ts
  let promise = refreshPromises.get(projectId);
  if (!promise) {
    promise = refreshAccessToken(projectId, app.refreshToken).finally(() => {
      refreshPromises.delete(projectId);
    });
    refreshPromises.set(projectId, promise);
  }
  return promise;
```

Substitua `refreshAccessToken`:

```ts
async function refreshAccessToken(projectId: string, refreshToken: string) {
  const { clientId, clientSecret } = await getBlingCredentials(projectId);
  const data = await requestToken({ grant_type: "refresh_token", refresh_token: refreshToken }, clientId, clientSecret);
  await saveBlingTokens(projectId, data);
  return data.access_token;
}
```

- [ ] **Step 5: Rodar os testes de token e a suíte de bling**

Run: `npx vitest run tests/bling-tokens.test.ts tests/bling-credentials.test.ts`
Expected: PASS.

- [ ] **Step 6: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros. (Se algum lugar ainda importava `saveTokens`, renomeie o import para `saveBlingTokens`.)

- [ ] **Step 7: Commit**

```bash
git add lib/bling-client.ts tests/bling-tokens.test.ts
git commit -m "feat(bling): token funcs usam getBlingCredentials + saveBlingTokens (upsert)"
```

---

### Task 4: `getBlingConnectionStatus` retorna `mode` / `companyAppAvailable` / `accountName`

**Files:**
- Modify: `lib/bling-client.ts` (`getBlingConnectionStatus` ~64-71)
- Test: `tests/bling-status.test.ts` (criar)

**Interfaces:**
- Produces: `getBlingConnectionStatus(projectId)` retorna `{ connected: boolean; configured: boolean; mode: "own" | "company"; companyAppAvailable: boolean; accountName: string | null; clientId: string | null; expiresAt: Date | null; scope: string | null }`.

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/bling-status.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { projectBlingApp: { findUnique } } }));

import { getBlingConnectionStatus } from "@/lib/bling-client";

beforeEach(() => {
  findUnique.mockReset();
  delete process.env.BLING_CLIENT_ID;
  delete process.env.BLING_CLIENT_SECRET;
});

describe("getBlingConnectionStatus", () => {
  it("app da empresa disponivel e sem app proprio: mode=company, configured=true, connected=false", async () => {
    findUnique.mockResolvedValue(null);
    process.env.BLING_CLIENT_ID = "e";
    process.env.BLING_CLIENT_SECRET = "s";
    const st = await getBlingConnectionStatus("p");
    expect(st).toMatchObject({ mode: "company", companyAppAvailable: true, configured: true, connected: false });
  });

  it("app proprio conectado: mode=own, connected=true, accountName exposto", async () => {
    findUnique.mockResolvedValue({
      clientId: "own", clientSecret: "sec", accessToken: "a", refreshToken: "r",
      expiresAt: new Date(Date.now() + 3600_000), scope: "produtos", accountName: "Loja X",
    });
    const st = await getBlingConnectionStatus("p");
    expect(st).toMatchObject({ mode: "own", connected: true, accountName: "Loja X" });
  });

  it("nada configurado: configured=false", async () => {
    findUnique.mockResolvedValue(null);
    const st = await getBlingConnectionStatus("p");
    expect(st).toMatchObject({ configured: false, connected: false, companyAppAvailable: false });
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/bling-status.test.ts`
Expected: FAIL (campos `mode`/`companyAppAvailable`/`accountName` ausentes).

- [ ] **Step 3: Implementar**

Substitua `getBlingConnectionStatus` por:

```ts
export async function getBlingConnectionStatus(projectId: string) {
  const app = await getProjectBlingApp(projectId);
  const companyAppAvailable = Boolean(process.env.BLING_CLIENT_ID && process.env.BLING_CLIENT_SECRET);
  const hasOwnApp = Boolean(app?.clientId && app?.clientSecret);
  const mode: "own" | "company" = hasOwnApp ? "own" : "company";
  const connected = Boolean(app?.accessToken && app?.refreshToken && app?.expiresAt);
  const configured = hasOwnApp || companyAppAvailable;
  return {
    connected,
    configured,
    mode,
    companyAppAvailable,
    accountName: app?.accountName ?? null,
    clientId: app?.clientId ?? null,
    expiresAt: app?.expiresAt ?? null,
    scope: app?.scope ?? null,
  };
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/bling-status.test.ts`
Expected: PASS (3 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/bling-client.ts tests/bling-status.test.ts
git commit -m "feat(bling): status expoe mode/companyAppAvailable/accountName"
```

---

### Task 5: Rotas OAuth — `start` resolve credencial + `callback` salva o nome da conta

**Files:**
- Modify: `app/api/bling/oauth/start/route.ts` (18-22)
- Modify: `app/api/bling/oauth/callback/route.ts` (19-25)
- Modify: `lib/bling-client.ts` (adicionar `fetchBlingAccountName`)

**Interfaces:**
- Consumes: `getBlingCredentials` (Task 2), `exchangeBlingAuthorizationCode` (Task 3), `blingFetch` (existe).
- Produces: `fetchBlingAccountName(projectId: string): Promise<string | null>` — best-effort.

- [ ] **Step 1: Implementar `fetchBlingAccountName` (best-effort)**

Em `lib/bling-client.ts`, adicione perto do fim (antes dos helpers):

```ts
// Best-effort: busca o nome da empresa/conta Bling conectada e salva em accountName.
// NUNCA lanca (token valido = conectado). O endpoint da conta no Bling v3 pode variar
// conforme o escopo — se falhar (403/404/rede), retorna null e a UI mostra so "Conectado".
export async function fetchBlingAccountName(projectId: string): Promise<string | null> {
  try {
    const res = await blingFetch<{ data?: { nome?: string; fantasia?: string; email?: string } }>("/empresas/me", {}, projectId);
    const d = res.ok ? res.body?.data : undefined;
    const name = (d?.fantasia || d?.nome || d?.email || "").trim() || null;
    if (name) {
      await prisma.projectBlingApp.update({ where: { projectId }, data: { accountName: name } });
    }
    return name;
  } catch {
    return null;
  }
}
```

> **Confirmar o endpoint:** `/empresas/me` é o palpite. Ao testar com a conta Bling real, verifique na doc oficial (developer.bling.com.br) qual endpoint retorna os dados da conta autenticada e ajuste o path e os campos se necessário. Como é best-effort, um path errado só deixa `accountName` nulo — não quebra a conexão.

- [ ] **Step 2: Ajustar a rota `start`**

Substitua o corpo do `GET` em `app/api/bling/oauth/start/route.ts` por:

```ts
import { NextResponse } from "next/server";
import { buildBlingAuthorizationUrl, getBlingCredentials } from "@/lib/bling-client";
import { resolveAccessibleProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  const requestedId = new URL(request.url).searchParams.get("projectId");
  const project = await resolveAccessibleProject(user, requestedId);
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de conectar o Bling." }, { status: 400 });
  }
  let clientId: string;
  try {
    ({ clientId } = await getBlingCredentials(project.id));
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "App Bling nao configurado." }, { status: 400 });
  }
  return NextResponse.redirect(buildBlingAuthorizationUrl(clientId, project.id));
}
```

- [ ] **Step 3: Ajustar a rota `callback` (mostrar a conta)**

Em `app/api/bling/oauth/callback/route.ts`, troque o `import` e o bloco `try`:

```ts
import { exchangeBlingAuthorizationCode, fetchBlingAccountName } from "@/lib/bling-client";
```

```ts
  try {
    await exchangeBlingAuthorizationCode(code, state);
    const accountName = await fetchBlingAccountName(state);
    const conta = accountName ? `<p>Conta vinculada: <b>${escapeHtml(accountName)}</b></p>` : "";
    return htmlResponse(
      `<h2>Bling conectado com sucesso ✔</h2>
       ${conta}
       <p>O token sera renovado automaticamente. Pode fechar esta aba.</p>
       <p><a href="/dashboard">Ir para o dashboard</a></p>`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return htmlResponse(`<h2>Falha ao trocar o codigo por token</h2><p>${escapeHtml(message)}</p><p><a href="/api/bling/oauth/start">Tentar novamente</a></p>`, 500);
  }
```

- [ ] **Step 4: Verificar tipos e build**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 5: Commit**

```bash
git add lib/bling-client.ts app/api/bling/oauth/start/route.ts app/api/bling/oauth/callback/route.ts
git commit -m "feat(bling): start resolve credencial + callback mostra a conta vinculada"
```

---

### Task 6: UI — painel em 2 modos + rota de status + env de exemplo + verificação final

**Files:**
- Modify: `app/api/bling/status/route.ts` (garantir que repassa os campos novos)
- Modify: `components/BlingProjectPanel.tsx` (2 modos)
- Modify: `.env.example` (comentário do app único)

**Interfaces:**
- Consumes: `/api/bling/status` retornando `{ ok, mode, companyAppAvailable, accountName, connected, configured, projectName, clientId, expiresAt }`.

- [ ] **Step 1: Garantir que `/api/bling/status` repassa os campos**

Leia `app/api/bling/status/route.ts`. Se ele faz `return NextResponse.json({ ok: true, ...status, projectName })`, os campos novos já saem (spread). Se ele monta o objeto campo a campo, adicione `mode`, `companyAppAvailable`, `accountName`. Garanta que a resposta inclui esses três.

- [ ] **Step 2: Reescrever o `BlingProjectPanel` com os 2 modos**

Em `components/BlingProjectPanel.tsx`, ajuste a interface `Status` e a renderização:

```tsx
interface Status {
  connected: boolean;
  configured: boolean;
  mode?: "own" | "company";
  companyAppAvailable?: boolean;
  accountName?: string | null;
  clientId?: string;
  projectName?: string;
  expiresAt?: string;
}
```

No badge, mostre o nome da conta quando conectado:

```tsx
{status.connected ? (status.accountName ? `Conectado · ${status.accountName}` : "Conectado")
  : status.configured ? "Falta conectar" : "Nao configurado"}
```

Na área aberta (`{!open ? null : (...)}`), renderize condicional ao modo. **Modo empresa** (padrão) mostra só o botão conectar; o formulário de app próprio fica num bloco "avançado":

```tsx
{status?.mode === "company" ? (
  <div className="mt-3">
    <p className="mb-3 text-sm text-slate-600">
      Vincula a conta Bling do cliente a este projeto pelo <b>app da empresa</b>. Sem cadastrar nada.
    </p>
    <a href={`/api/bling/oauth/start${qs}`}
       className="inline-flex h-10 items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800">
      <Link2 size={15} /> {status.connected ? "Reconectar" : "Conectar Bling"}
    </a>
    {status?.connected && <Button variant="ghost" onClick={disconnect} disabled={busy} className="ml-2">Desconectar</Button>}
    <details className="mt-4">
      <summary className="cursor-pointer text-xs font-medium text-slate-500">Usar meu proprio app Bling (avancado)</summary>
      <div className="mt-3">{renderOwnAppForm()}</div>
    </details>
  </div>
) : (
  renderOwnAppForm()
)}
```

Extraia o guia + formulário + botões atuais (o conteúdo entre `<ol>...` e o `<p>` final) para uma função `renderOwnAppForm()` dentro do componente, retornando exatamente o JSX que já existe hoje (guia de 3 passos, inputs de clientId/secret, Salvar, Conectar/Reconectar, Desconectar). Assim o modo "own" e o bloco "avançado" reaproveitam o mesmo JSX (DRY).

Atualize o texto do rodapé de "Cada projeto usa o seu proprio Bling..." para "Conecta pelo app da empresa; o token renova sozinho depois de conectar."

- [ ] **Step 3: Build (typecheck da UI e rotas)**

Run: `npm run build`
Expected: `✓ Compiled successfully`. Sem erros de tipo no componente.

- [ ] **Step 4: Atualizar `.env.example`**

Perto de `BLING_CLIENT_ID=` / `BLING_CLIENT_SECRET=`, ajuste o comentário:

```
# App Bling UNICO da empresa (OAuth multi-tenant). So no servico WEB.
# Projeto sem app proprio cadastrado usa estas credenciais automaticamente.
# Escopos do app no Bling: Produtos + Estoques. Redirect: {APP_BASE_URL}/api/bling/oauth/callback
BLING_CLIENT_ID=
BLING_CLIENT_SECRET=
```

- [ ] **Step 5: Rodar a suíte completa**

Run: `npm test`
Expected: todos os testes passam (incluindo `bling-credentials`, `bling-tokens`, `bling-status`).

- [ ] **Step 6: Commit**

```bash
git add app/api/bling/status/route.ts components/BlingProjectPanel.tsx .env.example
git commit -m "feat(bling): painel em 2 modos (empresa/proprio) + status/env"
```

---

## Verificação manual (após implementar, com a conta Bling real)

1. Setar `BLING_CLIENT_ID`/`BLING_CLIENT_SECRET` no env (web).
2. Num projeto **novo** (sem app próprio): o painel mostra só **"Conectar Bling"** → clicar → autorizar na sua conta Bling → volta com "Bling conectado ✔ — Conta vinculada: <sua empresa>".
3. Conferir no banco que a linha `ProjectBlingApp` foi criada com `clientId/secret = null` e tokens preenchidos.
4. Rodar um export de produto pra confirmar que `getBlingAccessToken` funciona com as credenciais da empresa.
5. Projeto **legado** (com app próprio): continua no formulário/fluxo antigo, sem mudança.

---

## Self-Review (autor)

- **Cobertura da spec:** §3.1 núcleo → Task 2. §3.2 schema → Task 1. §3.3 OAuth (start/callback/upsert/salvaguarda) → Tasks 3+5. §3.4 UI + status → Tasks 4+6. §3.5 config/env → Task 6 (+ verificação manual). §4 testes → Tasks 2/3/4. §6 migração (sem quebra) → Task 1 (aditivo) + híbrido em todas.
- **Placeholders:** o único ponto aberto (endpoint da conta Bling) tem código concreto (`/empresas/me`) + é best-effort com degradação graciosa + passo explícito de confirmação na Task 5.
- **Consistência de tipos:** `getBlingCredentials → {clientId, clientSecret}`, `saveBlingTokens(projectId, TokenResponse)`, `refreshAccessToken(projectId, refreshToken)`, `fetchBlingAccountName(projectId) → string|null`, status com `mode/companyAppAvailable/accountName` — nomes usados igualmente entre tasks.
