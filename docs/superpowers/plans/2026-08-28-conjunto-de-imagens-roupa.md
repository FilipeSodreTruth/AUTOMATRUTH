# Conjunto de imagens "roupa" — Plano de implementação (Fase 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao projeto um campo "conjunto de imagens" (`padrao` | `roupa`), editável na tela de projetos por admin ou dono, sem que nada no comportamento de geração mude ainda.

**Architecture:** Um campo novo em `Project` com default `padrao`, um parser único em `lib/image-sets.ts` que valida o valor, a rota `PATCH /api/projects/[id]` aceitando o campo, e um botão no card do projeto em `ProjectsBoard`. Espelha exatamente o que já existe para `baseOnly` (campo → rota → toggle no card), que é o precedente do repo para flag por projeto.

**Tech Stack:** Next.js App Router, Prisma/Postgres, vitest, TypeScript.

## Global Constraints

- pt-BR em UI, mensagens de erro e comentários de código.
- Rotas de API devolvem `NextResponse.json({ ok: boolean, ..., error?: "mensagem" })` com status condizente.
- Cores só via CSS custom properties de `app/globals.css`, aplicadas com `style={{}}` inline. Nunca cor Tailwind hardcoded.
- **Nunca rodar `prisma migrate dev` / `migrate reset` nesta máquina**: o `.env` local aponta para o Postgres de **produção** (ref `hdscprcplumxjfhbdnap`). A migration é escrita à mão e aplicada depois como job controlado (`npx prisma migrate deploy`), conforme `CLAUDE.md`.
- Ao final da fase: `npx vitest run` e `npx tsc --noEmit` limpos, citando a contagem no `HANDOFF.md`.
- Valores válidos do conjunto, exatos: `"padrao"` e `"roupa"`.

---

## Estrutura de arquivos

| arquivo | responsabilidade |
|---|---|
| `prisma/schema.prisma` (modificar) | campo `imageSet String @default("padrao")` em `Project` |
| `prisma/migrations/20260828000000_project_image_set/migration.sql` (criar) | `ALTER TABLE` da coluna |
| `lib/image-sets.ts` (criar) | catálogo dos conjuntos e `parseImageSet()` — ponto único de validação |
| `tests/image-sets.test.ts` (criar) | teste do parser |
| `app/api/projects/[id]/route.ts` (modificar) | `PATCH` aceita `imageSet` |
| `tests/projects-route-image-set.test.ts` (criar) | teste da rota |
| `app/projects/page.tsx` (modificar) | projeta `imageSet` no card |
| `components/ProjectsBoard.tsx` (modificar) | botão de alternar conjunto, só admin/dono |
| `lib/patch-notes.ts` (modificar) | novidade da tela |

---

### Task 1: Campo `imageSet` no projeto

**Files:**
- Modify: `prisma/schema.prisma` (model `Project`, junto de `baseOnly`)
- Create: `prisma/migrations/20260828000000_project_image_set/migration.sql`

**Interfaces:**
- Consumes: nada.
- Produces: `Project.imageSet: string` (default `"padrao"`), disponível no client do Prisma.

- [ ] **Step 1: Adicionar o campo no schema**

Em `prisma/schema.prisma`, no model `Project`, logo depois da linha `baseOnly Boolean @default(false)` e do bloco de comentário dela:

```prisma
  // Conjunto de imagens do projeto: "padrao" (as 4 artes de sempre) ou "roupa"
  // (conjunto de vestuario, ver docs/superpowers/specs/2026-08-28-conjunto-de-imagens-roupa-design.md).
  // Default "padrao": projeto existente nao muda de comportamento.
  imageSet              String        @default("padrao")
```

- [ ] **Step 2: Escrever a migration à mão**

Criar `prisma/migrations/20260828000000_project_image_set/migration.sql` com exatamente:

```sql
-- Conjunto de imagens por projeto. Default "padrao" = comportamento atual.
ALTER TABLE "Project" ADD COLUMN "imageSet" TEXT NOT NULL DEFAULT 'padrao';
```

Não rode `prisma migrate dev` — ver Global Constraints.

- [ ] **Step 3: Gerar o client e checar tipos**

Run: `npx prisma generate && npx tsc --noEmit`
Expected: sem erro.

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260828000000_project_image_set/migration.sql
git commit -m "feat(projeto): campo imageSet com default padrao"
```

---

### Task 2: Parser dos conjuntos

**Files:**
- Create: `lib/image-sets.ts`
- Test: `tests/image-sets.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `type ImageSetId = "padrao" | "roupa"`
  - `IMAGE_SETS: Array<{ id: ImageSetId; label: string }>`
  - `parseImageSet(value: unknown): ImageSetId | null` — devolve o id quando o valor é um conjunto válido, `null` caso contrário.
  - `imageSetLabel(value: unknown): string` — rótulo pt-BR do conjunto, caindo em "Padrão" para valor desconhecido.

- [ ] **Step 1: Escrever o teste que falha**

Criar `tests/image-sets.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { IMAGE_SETS, imageSetLabel, parseImageSet } from "@/lib/image-sets";

describe("parseImageSet", () => {
  it("aceita os conjuntos conhecidos", () => {
    expect(parseImageSet("padrao")).toBe("padrao");
    expect(parseImageSet("roupa")).toBe("roupa");
  });

  it("recusa qualquer outro valor", () => {
    expect(parseImageSet("moveis")).toBeNull();
    expect(parseImageSet("")).toBeNull();
    expect(parseImageSet(null)).toBeNull();
    expect(parseImageSet(7)).toBeNull();
  });
});

describe("imageSetLabel", () => {
  it("da o rotulo em pt-BR e cai em Padrao quando o valor e desconhecido", () => {
    expect(imageSetLabel("roupa")).toBe("Roupa");
    expect(imageSetLabel("padrao")).toBe("Padrão");
    expect(imageSetLabel("qualquer-coisa")).toBe("Padrão");
  });

  it("IMAGE_SETS lista os dois conjuntos, padrao primeiro", () => {
    expect(IMAGE_SETS.map((s) => s.id)).toEqual(["padrao", "roupa"]);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/image-sets.test.ts`
Expected: FAIL — não resolve `@/lib/image-sets`.

- [ ] **Step 3: Implementar**

Criar `lib/image-sets.ts`:

```ts
// Conjunto de imagens de um projeto. "padrao" e o de sempre (4 artes); "roupa" e
// o conjunto de vestuario (ver docs/superpowers/specs/2026-08-28-conjunto-de-imagens-roupa-design.md).
// Ponto UNICO de validacao: rota e UI perguntam aqui, ninguem compara string solta.
export type ImageSetId = "padrao" | "roupa";

export const IMAGE_SETS: Array<{ id: ImageSetId; label: string }> = [
  { id: "padrao", label: "Padrão" },
  { id: "roupa", label: "Roupa" }
];

export function parseImageSet(value: unknown): ImageSetId | null {
  const found = IMAGE_SETS.find((set) => set.id === value);
  return found ? found.id : null;
}

export function imageSetLabel(value: unknown): string {
  return IMAGE_SETS.find((set) => set.id === value)?.label ?? "Padrão";
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/image-sets.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 5: Commit**

```bash
git add lib/image-sets.ts tests/image-sets.test.ts
git commit -m "feat(imagens): catalogo e parser dos conjuntos de imagem"
```

---

### Task 3: `PATCH /api/projects/[id]` aceita o conjunto

**Files:**
- Modify: `app/api/projects/[id]/route.ts` (bloco que monta `data`, junto da linha do `baseOnly`)
- Test: `tests/projects-route-image-set.test.ts`

**Interfaces:**
- Consumes: `parseImageSet` da Task 2.
- Produces: `PATCH` com corpo `{ imageSet: "roupa" }` grava o campo; valor inválido devolve 400 sem gravar nada.

- [ ] **Step 1: Escrever o teste que falha**

Criar `tests/projects-route-image-set.test.ts` (espelha `tests/projects-route-base-only.test.ts`):

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser, isAdmin: () => false }));
const { ensureProjectAccess } = vi.hoisted(() => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
const { projectFindUnique, projectUpdate } = vi.hoisted(() => ({ projectFindUnique: vi.fn(), projectUpdate: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findUnique: projectFindUnique, update: projectUpdate, create: vi.fn(), findMany: vi.fn() } } }));

import { PATCH } from "@/app/api/projects/[id]/route";

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "p1" }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "p1", ownerId: "u1", name: "Projeto" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectUpdate.mockResolvedValue({ id: "p1", imageSet: "roupa" });
});

describe("PATCH /api/projects/[id] - imageSet", () => {
  it("grava o conjunto quando o valor e valido", async () => {
    const res = await patch({ imageSet: "roupa" });
    expect(res.status).toBe(200);
    expect(projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { imageSet: "roupa" } });
  });

  it("recusa valor invalido com 400 e nao grava nada", async () => {
    const res = await patch({ imageSet: "moveis" });
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.ok).toBe(false);
    expect(projectUpdate).not.toHaveBeenCalled();
  });

  it("nao mexe no conjunto quando o campo nao vem no corpo", async () => {
    await patch({ name: "Outro nome" });
    expect(projectUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { name: "Outro nome" } });
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/projects-route-image-set.test.ts`
Expected: FAIL — o primeiro teste chama `update` sem `imageSet`, o segundo devolve 200 em vez de 400.

- [ ] **Step 3: Implementar na rota**

Em `app/api/projects/[id]/route.ts`, adicionar o import no topo, junto dos outros:

```ts
import { parseImageSet } from "@/lib/image-sets";
```

E, logo depois da linha `if (typeof payload.baseOnly === "boolean") data.baseOnly = payload.baseOnly;`:

```ts
  // Conjunto de imagens do projeto. Valor invalido e erro explicito, nunca
  // silencioso: gravar um conjunto que nao existe deixaria o projeto sem
  // nenhum slot pra gerar.
  if (payload.imageSet !== undefined) {
    const imageSet = parseImageSet(payload.imageSet);
    if (!imageSet) {
      return NextResponse.json({ ok: false, error: "Conjunto de imagens inválido." }, { status: 400 });
    }
    data.imageSet = imageSet;
  }
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/projects-route-image-set.test.ts tests/projects-route-base-only.test.ts`
Expected: PASS nos dois arquivos (o do `baseOnly` é regressão: a rota não pode ter mudado de comportamento).

- [ ] **Step 5: Commit**

```bash
git add app/api/projects/\[id\]/route.ts tests/projects-route-image-set.test.ts
git commit -m "feat(projeto): PATCH aceita conjunto de imagens"
```

---

### Task 4: Botão na tela de projetos

**Files:**
- Modify: `app/projects/page.tsx` (função `toCard`, junto de `baseOnly: project.baseOnly`)
- Modify: `components/ProjectsBoard.tsx` (tipo `ProjectCard`, função nova, linha de ações do card)
- Modify: `lib/patch-notes.ts`

**Interfaces:**
- Consumes: `PATCH /api/projects/[id]` da Task 3; `imageSetLabel` da Task 2.
- Produces: nada para tarefas seguintes.

- [ ] **Step 1: Levar o campo até o card**

Em `app/projects/page.tsx`, dentro do objeto devolvido por `toCard`, logo abaixo de `baseOnly: project.baseOnly,`:

```ts
      imageSet: project.imageSet,
```

Em `components/ProjectsBoard.tsx`, no tipo `ProjectCard`, logo abaixo de `baseOnly: boolean;`:

```ts
  imageSet: string;
```

- [ ] **Step 2: Adicionar a função que alterna**

Em `components/ProjectsBoard.tsx`, logo depois da função `toggleBaseOnly`:

```tsx
  // Alterna o conjunto de imagens do projeto (padrao <-> roupa). So aparece
  // para admin ou dono: e configuracao de projeto, nao acao de operacao.
  async function toggleImageSet(projectId: string, imageSet: string) {
    setBusyId(projectId);
    setError(null);
    const response = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ imageSet: imageSet === "roupa" ? "padrao" : "roupa" })
    });
    setBusyId(null);
    if (!response.ok) { setError("Falha ao mudar o conjunto de imagens."); return; }
    router.refresh();
  }
```

- [ ] **Step 3: Renderizar o botão**

Em `components/ProjectsBoard.tsx`, adicionar o import junto dos outros de `@/lib`:

```tsx
import { imageSetLabel } from "@/lib/image-sets";
```

E, logo depois do `<Button ...>` de `toggleBaseOnly` (o que mostra "Cadastro base"/"Fluxo completo"):

```tsx
              {(viewerIsAdmin || card.isOwner) && (
                <Button
                  variant="ghost"
                  className="px-3"
                  disabled={busyId === card.id}
                  onClick={() => toggleImageSet(card.id, card.imageSet)}
                  title="Conjunto de imagens: Padrão (4 artes) ou Roupa (conjunto de vestuário)"
                >
                  Imagens: {imageSetLabel(card.imageSet)}
                </Button>
              )}
```

- [ ] **Step 4: Novidade pro usuário**

Em `lib/patch-notes.ts`, no TOPO do array `PATCH_NOTES`:

```ts
  {
    date: "2026-08-28",
    title: "Projeto pode ser marcado como de roupa",
    description: "Na tela de Projetos, quem é dono ou admin passa a escolher o conjunto de imagens do projeto: Padrão (as 4 artes de sempre) ou Roupa. Por enquanto a escolha só fica registrada — a geração continua igual para os dois; o conjunto de roupa entra nas próximas atualizações."
  },
```

- [ ] **Step 5: Verificar**

Run: `npx tsc --noEmit && npx vitest run`
Expected: sem erro de tipo; suíte inteira passando.

- [ ] **Step 6: Conferir na tela**

Run: `set -a; . ./.env; set +a; npm run dev` e abrir `/projects`.
Expected: o botão "Imagens: Padrão" aparece no card para dono/admin; clicar troca para "Imagens: Roupa" e a escolha sobrevive ao refresh. Conta cliente não vê o botão.

- [ ] **Step 7: Commit**

```bash
git add app/projects/page.tsx components/ProjectsBoard.tsx lib/patch-notes.ts
git commit -m "feat(projeto): escolher conjunto de imagens na tela de projetos"
```

---

### Task 5: Aplicar a migration em produção

**Files:** nenhum.

**Interfaces:**
- Consumes: a migration da Task 1.
- Produces: coluna existindo no banco, para as fases seguintes.

- [ ] **Step 1: Conferir para onde a env aponta**

Run: `grep -m1 "^DATABASE_URL" .env | sed -E 's#(://[^:]+):[^@]+@#\1:***@#'`
Expected: confirmar com o dono, em voz alta, que é o banco que ele quer migrar antes de qualquer comando de escrita.

- [ ] **Step 2: Aplicar como job controlado**

Run: `npx prisma migrate deploy`
Expected: `1 migration applied`. Não usar `migrate dev`.

- [ ] **Step 3: Conferir a coluna**

Run: `npx prisma db execute --stdin <<< 'SELECT "imageSet", count(*) FROM "Project" GROUP BY 1;'`
Expected: todas as linhas em `padrao`.

- [ ] **Step 4: Registrar no HANDOFF**

Adicionar entrada no `HANDOFF.md` com a data do commit, o que foi feito, e a contagem de testes/arquivos da suíte cheia.

```bash
git add HANDOFF.md
git commit -m "docs(handoff): fase 1 do conjunto de imagens de roupa"
```

---

## Próximas fases (planos separados, ainda não escritos)

Cada uma vira seu próprio plano quando chegar a vez. Nenhuma começa antes da Fase 1 estar rodando em produção.

- **Fase 2 — Slots por conjunto.** Tirar `ALL_SLOTS`/`IMAGE_ROLES` de constante global (`lib/image-roles.ts`) e derivar do conjunto do projeto, incluindo qual motor pega qual slot. É a fase que inverte prova social (para o robô) e cena de uso (para o pago).
- **Fase 3 — Contagem de "produto pronto".** Fazer toda contagem de imagens obrigatórias respeitar o conjunto, incluindo `maybeConsumeCredit` e os relatórios. **Maior risco do projeto**: mexe em cobrança que funciona hoje.
- **Fase 4 — Prompts do conjunto roupa.** As 5 artes em `scripts/image-prompt.mjs`, com a regra de dado (nada de atributo que não se enxerga na foto e não veio da ficha).
- **Fase 5 — Condicionais.** Grade de cenas só com 2+ usos sustentados; tabela de medidas só com imagem de tabela enviada, com os números transcritos.
- **Fase 6 — UI do produto.** `ProductImagesPanel` renderizando os slots do conjunto e escondendo "Minhas fotos extras" no conjunto roupa.
