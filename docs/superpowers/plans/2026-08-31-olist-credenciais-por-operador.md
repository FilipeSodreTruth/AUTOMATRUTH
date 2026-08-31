# Olist Credentials for Operators Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir que administradores, donos e operadores com acesso ao projeto configurem e controlem a conexão Olist, bloqueando clientes não proprietários tanto na interface quanto na API.

**Architecture:** Uma função pura em `lib/erp-connection-access.ts` centraliza a política a partir do perfil e da condição de dono. As páginas e rotas continuam responsáveis por validar o acesso ao projeto e usam essa função como segunda barreira antes de mostrar controles ou realizar mutações.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Vitest e Prisma.

## Global Constraints

- Podem gerenciar a conexão: `admin`, dono do projeto independentemente do perfil e `operador` com acesso ao projeto.
- Cliente não proprietário pode consultar status, mas não pode salvar/remover credenciais, iniciar OAuth, reconectar ou desconectar.
- O Client Secret e os tokens nunca podem ser devolvidos ao navegador.
- Textos de erro e interface permanecem em pt-BR.
- Não alterar schema, credenciais existentes, cliente HTTP Olist nem renovação de tokens.

---

### Task 1: Regra compartilhada de autorização

**Files:**
- Create: `lib/erp-connection-access.ts`
- Create: `tests/erp-connection-access.test.ts`

**Interfaces:**
- Consumes: `role: string` e `isProjectOwner: boolean`, calculado somente depois da validação de acesso ao projeto.
- Produces: `canManageErpConnection(input: { role: string; isProjectOwner: boolean }): boolean`.

- [ ] **Step 1: Escrever o teste falhando da política**

```ts
import { describe, expect, it } from "vitest";
import { canManageErpConnection } from "@/lib/erp-connection-access";

describe("canManageErpConnection", () => {
  it.each([
    [{ role: "admin", isProjectOwner: false }, true],
    [{ role: "operador", isProjectOwner: false }, true],
    [{ role: "cliente", isProjectOwner: true }, true],
    [{ role: "cliente", isProjectOwner: false }, false]
  ])("aplica a política para %o", (input, expected) => {
    expect(canManageErpConnection(input)).toBe(expected);
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar RED**

Run: `npx vitest run tests/erp-connection-access.test.ts`

Expected: FAIL porque `@/lib/erp-connection-access` ainda não existe.

- [ ] **Step 3: Implementar a função mínima**

```ts
export type ErpConnectionAccess = {
  role: string;
  isProjectOwner: boolean;
};

export function canManageErpConnection(input: ErpConnectionAccess): boolean {
  return input.isProjectOwner || input.role === "admin" || input.role === "operador";
}
```

- [ ] **Step 4: Rodar o teste e confirmar GREEN**

Run: `npx vitest run tests/erp-connection-access.test.ts`

Expected: 4 casos PASS.

- [ ] **Step 5: Commitar a regra**

```bash
git add lib/erp-connection-access.ts tests/erp-connection-access.test.ts
git commit -m "feat(olist): definir quem gerencia a conexão ERP"
```

### Task 2: Proteger as operações sensíveis da API Olist

**Files:**
- Create: `tests/olist-connection-access-routes.test.ts`
- Modify: `app/api/olist/app/route.ts`
- Modify: `app/api/olist/oauth/start/route.ts`

**Interfaces:**
- Consumes: `canManageErpConnection({ role, isProjectOwner })` da Task 1, `getSessionUser()` e o projeto já validado por `resolveAccessibleProject()`.
- Produces: HTTP `403` com `{ ok: false, error: "Sem permissão para gerenciar a conexão Olist deste projeto." }` antes de qualquer gravação, remoção ou emissão de `state` OAuth.

- [ ] **Step 1: Escrever testes de rota que falham no comportamento atual**

Usar este conjunto de doubles, mantendo reais as três funções de rota e a política de autorização:

```ts
const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  resolveAccessibleProject: vi.fn(),
  saveProjectOlistApp: vi.fn(),
  getProjectOlistApp: vi.fn(),
  getOlistCredentials: vi.fn(),
  buildOlistAuthorizationUrl: vi.fn(() => "https://accounts.tiny.test/auth"),
  signToken: vi.fn(),
  projectOlistAppUpdate: vi.fn(),
  projectOlistAppDelete: vi.fn()
}));

vi.mock("@/lib/session", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/lib/project-context", () => ({ resolveAccessibleProject: mocks.resolveAccessibleProject }));
vi.mock("@/lib/auth-token", () => ({ signToken: mocks.signToken }));
vi.mock("@/lib/olist-client", () => ({
  saveProjectOlistApp: mocks.saveProjectOlistApp,
  getProjectOlistApp: mocks.getProjectOlistApp,
  getOlistCredentials: mocks.getOlistCredentials,
  buildOlistAuthorizationUrl: mocks.buildOlistAuthorizationUrl
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { projectOlistApp: { update: mocks.projectOlistAppUpdate, delete: mocks.projectOlistAppDelete } }
}));

import { POST, DELETE } from "@/app/api/olist/app/route";
import { GET as START } from "@/app/api/olist/oauth/start/route";

function appRequest(body: unknown) {
  return new Request("http://localhost/api/olist/app", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}
```

Cobrir estes resultados observáveis:

```ts
it("cliente não proprietário recebe 403 no POST sem salvar credenciais", async () => {
  getSessionUser.mockResolvedValue({ id: "cliente-1", role: "cliente" });
  resolveAccessibleProject.mockResolvedValue({ id: "p1", ownerId: "owner-1" });
  const response = await POST(appRequest({ clientId: "id", clientSecret: "secret" }));
  expect(response.status).toBe(403);
  expect(saveProjectOlistApp).not.toHaveBeenCalled();
});

it("cliente não proprietário recebe 403 no DELETE sem limpar tokens", async () => {
  getSessionUser.mockResolvedValue({ id: "cliente-1", role: "cliente" });
  resolveAccessibleProject.mockResolvedValue({ id: "p1", ownerId: "owner-1" });
  const response = await DELETE(new Request("http://localhost/api/olist/app", { method: "DELETE" }));
  expect(response.status).toBe(403);
  expect(projectOlistAppUpdate).not.toHaveBeenCalled();
  expect(projectOlistAppDelete).not.toHaveBeenCalled();
});

it("cliente não proprietário recebe 403 no início OAuth sem emitir state", async () => {
  getSessionUser.mockResolvedValue({ id: "cliente-1", role: "cliente" });
  resolveAccessibleProject.mockResolvedValue({ id: "p1", ownerId: "owner-1" });
  const response = await START(new Request("http://localhost/api/olist/oauth/start"));
  expect(response.status).toBe(403);
  expect(signToken).not.toHaveBeenCalled();
});

it("operador com acesso pode salvar credenciais", async () => {
  getSessionUser.mockResolvedValue({ id: "operator-1", role: "operador" });
  resolveAccessibleProject.mockResolvedValue({ id: "p1", ownerId: "owner-1" });
  const response = await POST(appRequest({ clientId: "id", clientSecret: "secret" }));
  expect(response.status).toBe(200);
  expect(saveProjectOlistApp).toHaveBeenCalledWith("p1", "id", "secret");
});
```

- [ ] **Step 2: Rodar os testes e confirmar RED**

Run: `npx vitest run tests/olist-connection-access-routes.test.ts`

Expected: os três casos de cliente retornam sucesso/redirecionamento ou executam efeitos colaterais, demonstrando a falta da segunda barreira.

- [ ] **Step 3: Aplicar a autorização depois de resolver o projeto**

Adicionar em POST, DELETE e GET OAuth/start, antes de ler/gravar credenciais ou emitir o state:

```ts
if (!canManageErpConnection({
  role: user.role,
  isProjectOwner: project.ownerId === user.id
})) {
  return NextResponse.json(
    { ok: false, error: "Sem permissão para gerenciar a conexão Olist deste projeto." },
    { status: 403 }
  );
}
```

- [ ] **Step 4: Rodar os testes de rota e confirmar GREEN**

Run: `npx vitest run tests/olist-connection-access-routes.test.ts tests/erp-connection-access.test.ts`

Expected: todos PASS e nenhum efeito colateral ocorre nos casos 403.

- [ ] **Step 5: Commitar a proteção da API**

```bash
git add app/api/olist/app/route.ts app/api/olist/oauth/start/route.ts tests/olist-connection-access-routes.test.ts
git commit -m "fix(olist): proteger configuração e OAuth por perfil"
```

### Task 3: Alinhar página Olist e modal de projetos

**Files:**
- Create: `tests/olist-page-access.test.ts`
- Modify: `app/olist/page.tsx`
- Modify: `app/projects/page.tsx`
- Modify: `components/ProjectsBoard.tsx`
- Modify: `components/OlistProjectPanel.tsx`

**Interfaces:**
- Consumes: `canManageErpConnection({ role, isProjectOwner })` e as props existentes `card.isOwner`/`user.role`.
- Produces: `showCredentials=true` para admin, dono e operador; `false` para cliente não proprietário em `/olist` e no modal `/projects`.

- [ ] **Step 1: Escrever o teste falhando da página do operador**

Usar um componente marcador para o painel e percorrer a árvore React retornada pela Server Component sem renderizar mocks do framework:

```ts
const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getCurrentProject: vi.fn(),
  PanelMarker: vi.fn(() => null)
}));

vi.mock("@/lib/session", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: mocks.getCurrentProject }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/components/OlistProjectPanel", () => ({ OlistProjectPanel: mocks.PanelMarker }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: unknown }) => children }));
vi.mock("@/components/HelpLink", () => ({ HelpLink: () => null }));
vi.mock("@/components/hud", () => ({ Kicker: ({ children }: { children: unknown }) => children }));

import OlistPage from "@/app/olist/page";

function findPanel(node: any): any {
  if (!node || typeof node !== "object") return null;
  if (node.type === mocks.PanelMarker) return node;
  const children = Array.isArray(node.props?.children) ? node.props.children : [node.props?.children];
  for (const child of children) {
    const found = findPanel(child);
    if (found) return found;
  }
  return null;
}
```

```ts
it("operador com projeto atual recebe o painel com credenciais visíveis", async () => {
  getSessionUser.mockResolvedValue({ id: "operator-1", role: "operador" });
  getCurrentProject.mockResolvedValue({ id: "p1", ownerId: "owner-1", name: "Loja" });
  const tree = await OlistPage();
  expect(findPanel(tree).props.showCredentials).toBe(true);
});

it("cliente não proprietário recebe o painel somente de status", async () => {
  getSessionUser.mockResolvedValue({ id: "cliente-1", role: "cliente" });
  getCurrentProject.mockResolvedValue({ id: "p1", ownerId: "owner-1", name: "Loja" });
  const tree = await OlistPage();
  expect(findPanel(tree).props.showCredentials).toBe(false);
});

it("cliente proprietário recebe o painel com credenciais visíveis", async () => {
  getSessionUser.mockResolvedValue({ id: "owner-1", role: "cliente" });
  getCurrentProject.mockResolvedValue({ id: "p1", ownerId: "owner-1", name: "Loja" });
  const tree = await OlistPage();
  expect(findPanel(tree).props.showCredentials).toBe(true);
});
```

- [ ] **Step 2: Rodar o teste e confirmar RED**

Run: `npx vitest run tests/olist-page-access.test.ts`

Expected: operador e cliente proprietário recebem `showCredentials=false` com a implementação atual baseada apenas em `isAdmin(user)`.

- [ ] **Step 3: Usar a política compartilhada na página e no modal**

Em `app/olist/page.tsx`, substituir a checagem exclusiva de admin:

```tsx
<OlistProjectPanel
  showCredentials={canManageErpConnection({
    role: user.role,
    isProjectOwner: project.ownerId === user.id
  })}
/>
```

Em `app/projects/page.tsx`, passar `viewerRole={user.role}` ao `ProjectsBoard`. No modal de `components/ProjectsBoard.tsx`, calcular:

```tsx
<OlistProjectPanel
  projectId={connCard.id}
  showCredentials={canManageErpConnection({
    role: viewerRole,
    isProjectOwner: connCard.isOwner
  })}
/>
```

Atualizar o comentário de `OlistProjectPanel` para descrever a política real, sem alterar o tratamento do Client Secret.

- [ ] **Step 4: Rodar os testes focados e confirmar GREEN**

Run: `npx vitest run tests/olist-page-access.test.ts tests/olist-connection-access-routes.test.ts tests/erp-connection-access.test.ts`

Expected: todos PASS.

- [ ] **Step 5: Rodar verificação completa**

Run: `npm test`

Expected: suíte completa PASS.

Run: `npx tsc --noEmit`

Expected: zero erros de TypeScript.

- [ ] **Step 6: Atualizar changelog técnico e commit final**

Adicionar ao topo de `HANDOFF.md` uma nota datada de 2026-08-31 informando que admin, dono e operador com acesso podem configurar Olist, com testes executados. Não adicionar `PATCH_NOTES`, pois é correção de permissão/configuração interna.

```bash
git add app/olist/page.tsx app/projects/page.tsx components/ProjectsBoard.tsx components/OlistProjectPanel.tsx tests/olist-page-access.test.ts HANDOFF.md
git commit -m "fix(olist): liberar conexão para operadores e donos"
```
