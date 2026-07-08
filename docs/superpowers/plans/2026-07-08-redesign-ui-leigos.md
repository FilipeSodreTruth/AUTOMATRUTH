# Redesign UI para Usuários Leigos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **Modelo de execução:** o usuário pediu explicitamente que os subagentes de implementação rodem com **Opus 4.8** (`model: "opus"` no Agent tool).

**Goal:** Transformar a UI densa do AUTOMATRUTH em telas de propósito único para usuários leigos (abas /robo, /bling, /ajuda; dashboard enxuto com trilha de etapas; grid de produtos de 4 colunas com status humano), escondendo o técnico atrás de `role === "admin"`, sem perder nenhuma funcionalidade e sem mudar nenhuma API.

**Architecture:** Camada de apresentação apenas. Novas funções puras testáveis (`statusHumano`, `workflowStage`, `getProductQueue`) alimentam páginas reescritas (dashboard, products) e novas (/robo, /bling, /ajuda). A lógica pesada do `DashboardProductGrid.tsx` (exportação com log ao vivo, seleção em massa, modal de texto) é EXTRAÍDA em hooks/componentes reutilizáveis, não reescrita. Painéis existentes (Robô, Bling) são movidos com ajustes mínimos.

**Tech Stack:** Next.js 15 App Router (Server Components + client components), Prisma, Tailwind + tokens CSS `var(--*)` (design system "Mission Control" dual-theme), lucide-react, Vitest (environment: node — testes são de funções puras, não de componentes).

**Spec:** `docs/superpowers/specs/2026-07-08-redesign-ui-leigos-design.md` (aprovada). Ler antes de começar.

## Global Constraints

- **Branch de trabalho:** `feat/redesign-ui-leigos` (já existe, contém a spec).
- **Nenhuma API muda.** Não tocar em `app/api/**`, `prisma/schema.prisma`, worker, robô local.
- **Visual Mission Control mantido:** cores/estilos SEMPRE via tokens `var(--ink|--muted|--line|--panel|--bg|--neon|--ok|--warn|--info|--danger|--green-text)` com `style={{}}` inline (padrão do repo). NUNCA classes Tailwind de cor hardcoded (`bg-slate-*`, `text-white` fora da sidebar).
- **Copy em pt-BR COM acentuação correta** em toda string nova ou tocada ("revisão", "descrição", "Configurações"). Strings não tocadas podem ficar como estão.
- **Gating por papel:** `role` vem de `getSessionUser()` (`lib/session.ts:5-28`, já exporta `isAdmin(user)`). Server Components passam `isAdmin: boolean` como prop aos client components. Client components NUNCA decidem papel sozinhos.
- **Testes:** `npx vitest run` (config `vitest.config.ts`, testes em `tests/*.test.ts`, environment node — só funções puras/lib). Typecheck: `npx tsc --noEmit`. Ambos devem passar ao final de cada task.
- **Commits frequentes**, mensagens em pt sem acento (padrão do repo: `feat(ui): ...`, `chore(ui): ...`).
- **Componentes de tabela/painel** seguem os primitivos existentes: `Panel`, `Chip`, `Kicker`, `StatTile` (`components/hud/index.tsx`), `Button`, `Card`, `Input`, `Select`, `Textarea`, `LinkButton` (`components/ui.tsx`), `CollapsibleSection` (`components/CollapsibleSection.tsx`).

## File Structure (visão geral)

```
lib/
  product-status-humano.ts   [novo] statusHumano() + imageCategory() + grupos de filtro
  workflow-stage.ts          [novo] workflowStage() — etapa atual + frase + Continuar
  product-queue.ts           [novo] getProductQueue()/getQueueCounts() (server, extraído do dashboard)
  help-content.ts            [novo] conteúdo central de ajuda (tipado, com âncoras)
components/
  ConfirmDialog.tsx          [novo] modal de confirmação (substitui window.confirm/prompt)
  HelpLink.tsx               [novo] botão "?" → /ajuda#secao
  AppShell.tsx               [modif] sidebar em grupos + novas rotas + acentos
  RobotImagesPanel.tsx       [modif] props isAdmin/status, remove passo-a-passo longo, tokens
  BlingProjectPanel.tsx      [modif] prop showOwnApp (admin)
  BulkEnrichButton.tsx       [modif] ConfirmDialog no lugar de window.confirm
  RelookupButton.tsx         [modif] ConfirmDialog no lugar de window.confirm
  dashboard/StageTrack.tsx   [novo] trilha ①→⑤ do dashboard
  dashboard/DashboardProductGrid.tsx  [REMOVIDO ao final — lógica migra p/ products/]
  dashboard/WorkflowActions.tsx       [REMOVIDO ao final — ações migram p/ products/]
  products/useProductSelection.ts     [novo] hook seleção em massa (extraído)
  products/useBlingExport.ts          [novo] hook exportação+log ao vivo (extraído)
  products/TextEditModal.tsx          [novo] modal de texto (extraído do grid)
  products/ProductsWorklist.tsx       [novo] grid simplificado 4 colunas + bulk bar
  products/WorklistHeader.tsx         [novo] progresso + Continuar + menu ⋯
  settings/ResetProductsButton.tsx    [novo] reset com ConfirmDialog (movido do dashboard)
app/
  dashboard/page.tsx         [reescrito] visão enxuta
  products/page.tsx          [reescrito] tela principal do operador
  products/[id]/page.tsx     [modif] perguntas por aba + Detalhes técnicos + HelpLink
  robo/page.tsx              [novo]
  bling/page.tsx             [novo]
  ajuda/page.tsx             [novo]
  settings/page.tsx          [modif] link Uso (admin) + reset produtos + acentos
  usage/page.tsx             [modif] gate admin
tests/
  product-status-humano.test.ts  [novo]
  workflow-stage.test.ts         [novo]
```

Ordem de execução: Tasks 1→15 (as primeiras criam as fundações puras; as páginas vêm depois; remoção dos arquivos velhos por último).

---

### Task 1: `statusHumano()` — status único em linguagem humana

**Files:**
- Create: `lib/product-status-humano.ts`
- Test: `tests/product-status-humano.test.ts`

**Interfaces:**
- Consumes: nada (função pura). Labels de referência em `lib/utils.ts:54-74` (`productStatusLabel`).
- Produces: `statusHumano(p: StatusHumanoInput): StatusHumanoResult`, `imageCategory(p): "own" | "approved" | "review" | "generating" | "none"`, `FILTER_GROUPS` e `matchesFilter(p, filter)` — usados pela Task 9 (ProductsWorklist) e Task 11 (dashboard).

- [ ] **Step 1: Escrever os testes que falham**

Criar `tests/product-status-humano.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { imageCategory, matchesFilter, statusHumano } from "@/lib/product-status-humano";

const base = { status: "pending_review", images: [] as Array<{ status: string }> };

describe("statusHumano", () => {
  it("proibido tem prioridade maxima", () => {
    const r = statusHumano({ ...base, status: "prohibited", blingExportedAt: new Date() });
    expect(r).toEqual({ text: "Proibido em marketplace", tone: "danger", group: "proibido" });
  });

  it("exportado pro Bling vence os demais estados", () => {
    const r = statusHumano({ ...base, status: "ai_approved", blingExportedAt: "2026-07-01T00:00:00Z" });
    expect(r).toEqual({ text: "Exportado pro Bling", tone: "info", group: "exportado" });
  });

  it("status exported (planilha) tambem conta como exportado", () => {
    expect(statusHumano({ ...base, status: "exported" }).group).toBe("exportado");
  });

  it("pendente de revisao", () => {
    expect(statusHumano({ ...base, status: "pending_review" })).toEqual({
      text: "Falta revisar", tone: "warn", group: "revisar"
    });
    expect(statusHumano({ ...base, status: "reviewing" }).text).toBe("Falta revisar");
  });

  it("gerando texto", () => {
    expect(statusHumano({ ...base, status: "ai_pending" })).toEqual({
      text: "Gerando texto...", tone: "info", group: "andamento"
    });
  });

  it("gerando fotos mostra progresso x/4 (rejeitadas nao contam)", () => {
    const r = statusHumano({
      ...base,
      status: "ai_approved",
      images: [{ status: "generating" }, { status: "approved" }, { status: "rejected" }]
    });
    expect(r).toEqual({ text: "Gerando fotos (1/4)", tone: "info", group: "andamento" });
  });

  it("texto gerado aguarda aprovacao humana", () => {
    expect(statusHumano({ ...base, status: "ai_generated" })).toEqual({
      text: "Texto para aprovar", tone: "warn", group: "revisar"
    });
  });

  it("fotos aguardando aprovacao humana", () => {
    const r = statusHumano({
      ...base,
      status: "ai_approved",
      images: [{ status: "pending_review" }, { status: "approved" }]
    });
    expect(r).toEqual({ text: "Fotos para aprovar (2/4)", tone: "warn", group: "revisar" });
  });

  it("pronto para exportar: texto aprovado e fotos resolvidas (4/4 ou fotos proprias)", () => {
    const fourApproved = Array(4).fill({ status: "approved" });
    expect(statusHumano({ ...base, status: "ai_approved", images: fourApproved })).toEqual({
      text: "Pronto para exportar", tone: "ok", group: "pronto"
    });
    expect(statusHumano({ ...base, status: "ready_to_export", useOwnImages: true }).group).toBe("pronto");
    expect(statusHumano({ ...base, status: "ai_approved", images: [] }).group).toBe("pronto");
  });

  it("revisado mas sem texto ainda", () => {
    for (const status of ["confirmed", "partial_reference", "visual_reference", "manual_source", "ignored_ml", "variation_no_ml"]) {
      expect(statusHumano({ ...base, status })).toEqual({
        text: "Falta gerar o texto", tone: "muted", group: "revisar"
      });
    }
  });

  it("erros viram avisos acionaveis", () => {
    expect(statusHumano({ ...base, status: "export_error" })).toEqual({
      text: "Erro ao exportar", tone: "danger", group: "revisar"
    });
    expect(statusHumano({ ...base, status: "ai_rejected" })).toEqual({
      text: "Texto reprovado", tone: "warn", group: "revisar"
    });
  });

  it("status desconhecido cai no fallback sem quebrar", () => {
    const r = statusHumano({ ...base, status: "algo_novo" });
    expect(r.group).toBe("revisar");
    expect(r.text).toBe("algo_novo");
  });
});

describe("imageCategory", () => {
  it("minhas fotos vence tudo", () => {
    expect(imageCategory({ useOwnImages: true, images: [{ status: "generating" }] })).toBe("own");
    expect(imageCategory({ ownImages: JSON.stringify(["http://x/1.jpg"]), images: [] })).toBe("own");
  });
  it("4 aprovadas = approved", () => {
    expect(imageCategory({ images: Array(4).fill({ status: "approved" }) })).toBe("approved");
  });
  it("pendencia = review; gerando = generating; nada = none", () => {
    expect(imageCategory({ images: [{ status: "pending_review" }] })).toBe("review");
    expect(imageCategory({ images: [{ status: "generating" }] })).toBe("generating");
    expect(imageCategory({ images: [] })).toBe("none");
    expect(imageCategory({ images: [{ status: "rejected" }] })).toBe("none");
  });
});

describe("matchesFilter", () => {
  it("filtros do operador mapeiam por grupo", () => {
    const pendente = { ...base, status: "pending_review" };
    const pronto = { ...base, status: "ai_approved" };
    const exportado = { ...base, status: "exported" };
    expect(matchesFilter(pendente, "revisar")).toBe(true);
    expect(matchesFilter(pendente, "prontos")).toBe(false);
    expect(matchesFilter(pronto, "prontos")).toBe(true);
    expect(matchesFilter(exportado, "exportados")).toBe(true);
    expect(matchesFilter(exportado, "todos")).toBe(true);
    expect(matchesFilter(pendente, "qualquer_coisa")).toBe(true); // filtro invalido = todos
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/product-status-humano.test.ts`
Expected: FAIL — `Cannot find module '@/lib/product-status-humano'`.

- [ ] **Step 3: Implementar `lib/product-status-humano.ts`**

```ts
import { fromJsonString } from "@/lib/json";
import { productStatusLabel } from "@/lib/utils";

// Entrada minima: qualquer objeto de produto do Prisma serve (campos opcionais).
export type StatusHumanoInput = {
  status: string;
  useOwnImages?: boolean | null;
  ownImages?: string | null; // JSON string de URLs (campo do Prisma)
  images?: Array<{ status: string }> | null;
  blingExportedAt?: Date | string | null;
};

export type StatusGroup = "revisar" | "andamento" | "pronto" | "exportado" | "proibido";
export type StatusHumanoResult = {
  text: string;
  tone: "ok" | "warn" | "info" | "danger" | "muted";
  group: StatusGroup;
};

// Contagem de imagens visiveis (rejeitadas voltam pra fila do robo e nao contam).
// Mesma regra do antigo imageBadge (DashboardProductGrid.tsx:50-60).
function imageCounts(images?: Array<{ status: string }> | null) {
  const visible = (images ?? []).filter((i) => i.status !== "rejected");
  return {
    generating: visible.filter((i) => i.status === "generating").length,
    pending: visible.filter((i) => i.status === "pending_review").length,
    approved: visible.filter((i) => i.status === "approved").length,
    generated: visible.filter((i) => i.status === "approved" || i.status === "pending_review").length
  };
}

function hasOwnImages(p: StatusHumanoInput) {
  if (p.useOwnImages) return true;
  return fromJsonString<string[]>(p.ownImages ?? null, []).filter((u) => typeof u === "string" && u.trim()).length > 0;
}

// Categoria de imagem (era imageCategory em DashboardProductGrid.tsx:25-35).
export function imageCategory(p: Omit<StatusHumanoInput, "status"> & { status?: string }): "own" | "approved" | "review" | "generating" | "none" {
  if (hasOwnImages({ status: "", ...p })) return "own";
  const c = imageCounts(p.images);
  if (c.approved >= 4) return "approved";
  if (c.pending > 0 || c.approved > 0) return "review";
  if (c.generating > 0) return "generating";
  return "none";
}

const REVIEWED_NO_TEXT = new Set([
  "confirmed", "partial_reference", "visual_reference", "manual_source", "ignored_ml", "variation_no_ml"
]);

// UM status por produto, em linguagem de leigo. Prioridade de cima pra baixo:
// problema > exportado > acao humana pendente > maquina trabalhando > pronto.
export function statusHumano(p: StatusHumanoInput): StatusHumanoResult {
  if (p.status === "prohibited") return { text: "Proibido em marketplace", tone: "danger", group: "proibido" };
  if (p.blingExportedAt || p.status === "exported") return { text: "Exportado pro Bling", tone: "info", group: "exportado" };
  if (p.status === "export_error") return { text: "Erro ao exportar", tone: "danger", group: "revisar" };
  if (p.status === "pending_review" || p.status === "reviewing") return { text: "Falta revisar", tone: "warn", group: "revisar" };
  if (p.status === "ai_pending") return { text: "Gerando texto...", tone: "info", group: "andamento" };
  if (p.status === "ai_rejected") return { text: "Texto reprovado", tone: "warn", group: "revisar" };
  if (p.status === "ai_generated") return { text: "Texto para aprovar", tone: "warn", group: "revisar" };

  const own = hasOwnImages(p);
  const img = imageCounts(p.images);
  if (!own && img.generating > 0) return { text: `Gerando fotos (${img.generated}/4)`, tone: "info", group: "andamento" };

  if (p.status === "ai_approved" || p.status === "ready_to_export") {
    if (!own && img.approved < 4 && (img.pending > 0 || img.approved > 0)) {
      return { text: `Fotos para aprovar (${img.generated}/4)`, tone: "warn", group: "revisar" };
    }
    return { text: "Pronto para exportar", tone: "ok", group: "pronto" };
  }

  if (REVIEWED_NO_TEXT.has(p.status)) return { text: "Falta gerar o texto", tone: "muted", group: "revisar" };

  // Fallback: nunca quebrar por status novo — mostra o rotulo tecnico existente.
  return { text: productStatusLabel(p.status), tone: "muted", group: "revisar" };
}

// Filtro unico do operador: Todos / Falta revisar / Prontos / Exportados.
export const OPERATOR_FILTERS = [
  ["todos", "Todos"],
  ["revisar", "Falta revisar"],
  ["prontos", "Prontos"],
  ["exportados", "Exportados"]
] as const;
export type OperatorFilter = (typeof OPERATOR_FILTERS)[number][0];

export function matchesFilter(p: StatusHumanoInput, filter: string): boolean {
  const group = statusHumano(p).group;
  if (filter === "revisar") return group === "revisar";
  if (filter === "prontos") return group === "pronto";
  if (filter === "exportados") return group === "exportado";
  return true; // "todos" e qualquer valor invalido
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/product-status-humano.test.ts`
Expected: PASS (todas). Rodar também `npx tsc --noEmit` — sem erros.

- [ ] **Step 5: Commit**

```bash
git add lib/product-status-humano.ts tests/product-status-humano.test.ts
git commit -m "feat(ui): statusHumano - status unico em linguagem de leigo + filtro do operador"
```

---

### Task 2: `workflowStage()` — etapa atual, frase e botão Continuar

**Files:**
- Create: `lib/workflow-stage.ts`
- Test: `tests/workflow-stage.test.ts`

**Interfaces:**
- Consumes: nada (função pura).
- Produces: `workflowStage(counts: StageCounts, opts?: { firstPendingId?: string | null }): WorkflowStageResult` e tipos `StageCounts`, `StageId` — usados pela Task 11 (dashboard) e Task 10 (header do products).

- [ ] **Step 1: Escrever os testes que falham**

Criar `tests/workflow-stage.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { workflowStage, type StageCounts } from "@/lib/workflow-stage";

const zero: StageCounts = {
  total: 0, pendingReview: 0, readyForAi: 0, generatedTexts: 0,
  photosToReview: 0, photosGenerating: 0, readyToExport: 0, exported: 0
};

describe("workflowStage", () => {
  it("sem produtos -> etapa importar", () => {
    const r = workflowStage(zero);
    expect(r.current).toBe("importar");
    expect(r.continueHref).toBe("/import");
    expect(r.steps[0]).toEqual({ id: "importar", label: "Importar", state: "current" });
  });

  it("com pendentes -> etapa revisar, Continuar abre o primeiro pendente", () => {
    const r = workflowStage({ ...zero, total: 100, pendingReview: 63 }, { firstPendingId: "abc" });
    expect(r.current).toBe("revisar");
    expect(r.continueHref).toBe("/products/abc");
    expect(r.phrase).toBe("Você está revisando produtos: 37 de 100 feitos.");
    expect(r.steps.find((s) => s.id === "importar")?.state).toBe("done");
  });

  it("revisado, faltam textos -> etapa textos", () => {
    const r = workflowStage({ ...zero, total: 10, readyForAi: 4 });
    expect(r.current).toBe("textos");
    expect(r.continueHref).toBe("/products");
    expect(r.continueLabel).toBe("Gerar textos (4)");
  });

  it("textos gerados aguardando aprovacao tambem e etapa textos", () => {
    const r = workflowStage({ ...zero, total: 10, generatedTexts: 3 });
    expect(r.current).toBe("textos");
    expect(r.continueLabel).toBe("Aprovar textos (3)");
    expect(r.continueHref).toBe("/products?f=revisar");
  });

  it("fotos pra revisar ou gerando -> etapa fotos", () => {
    expect(workflowStage({ ...zero, total: 10, photosToReview: 2 }).current).toBe("fotos");
    expect(workflowStage({ ...zero, total: 10, photosToReview: 2 }).continueHref).toBe("/products?img=review");
    expect(workflowStage({ ...zero, total: 10, photosGenerating: 5 }).current).toBe("fotos");
  });

  it("prontos -> etapa exportar", () => {
    const r = workflowStage({ ...zero, total: 10, readyToExport: 7 });
    expect(r.current).toBe("exportar");
    expect(r.continueHref).toBe("/products?f=prontos");
    expect(r.continueLabel).toBe("Exportar (7)");
  });

  it("tudo exportado -> exportar concluida, frase de fim", () => {
    const r = workflowStage({ ...zero, total: 10, exported: 10 });
    expect(r.current).toBe("exportar");
    expect(r.phrase).toBe("Tudo exportado! 10 produtos enviados.");
    expect(r.steps.every((s) => s.state === "done" || s.id === "exportar")).toBe(true);
  });

  it("prioridade: revisar vence textos/fotos/exportar quando ha pendentes", () => {
    const r = workflowStage({ ...zero, total: 10, pendingReview: 1, readyForAi: 5, readyToExport: 3 });
    expect(r.current).toBe("revisar");
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/workflow-stage.test.ts`
Expected: FAIL — módulo não existe.

- [ ] **Step 3: Implementar `lib/workflow-stage.ts`**

```ts
export type StageId = "importar" | "revisar" | "textos" | "fotos" | "exportar";

export type StageCounts = {
  total: number;           // produtos na fila (excluindo proibidos)
  pendingReview: number;   // status pending_review | reviewing
  readyForAi: number;      // revisados sem texto (inclui variacoes elegiveis)
  generatedTexts: number;  // ai_generated aguardando aprovacao
  photosToReview: number;  // fotos pending_review/parciais (regra do dashboard antigo)
  photosGenerating: number;
  readyToExport: number;   // ai_approved + ready_to_export (nao exportados)
  exported: number;
};

export type WorkflowStageResult = {
  current: StageId;
  steps: Array<{ id: StageId; label: string; state: "done" | "current" | "todo" }>;
  phrase: string;
  continueHref: string;
  continueLabel: string;
};

const ORDER: Array<{ id: StageId; label: string }> = [
  { id: "importar", label: "Importar" },
  { id: "revisar", label: "Revisar produtos" },
  { id: "textos", label: "Gerar textos" },
  { id: "fotos", label: "Gerar fotos" },
  { id: "exportar", label: "Exportar" }
];

// Deriva a etapa atual dos contadores. Prioridade = ordem do fluxo: a primeira
// etapa com trabalho pendente e a atual (revisar vence textos, que vence fotos...).
export function workflowStage(c: StageCounts, opts?: { firstPendingId?: string | null }): WorkflowStageResult {
  let current: StageId;
  let phrase: string;
  let continueHref: string;
  let continueLabel: string;

  const done = c.total - c.pendingReview;

  if (c.total === 0) {
    current = "importar";
    phrase = "Comece importando a planilha de produtos.";
    continueHref = "/import";
    continueLabel = "Importar planilha";
  } else if (c.pendingReview > 0) {
    current = "revisar";
    phrase = `Você está revisando produtos: ${done} de ${c.total} feitos.`;
    continueHref = opts?.firstPendingId ? `/products/${opts.firstPendingId}` : "/products?f=revisar";
    continueLabel = "Continuar revisão";
  } else if (c.readyForAi > 0) {
    current = "textos";
    phrase = `Revisão concluída. ${c.readyForAi} produto${c.readyForAi === 1 ? "" : "s"} pronto${c.readyForAi === 1 ? "" : "s"} para gerar texto.`;
    continueHref = "/products";
    continueLabel = `Gerar textos (${c.readyForAi})`;
  } else if (c.generatedTexts > 0) {
    current = "textos";
    phrase = `${c.generatedTexts} texto${c.generatedTexts === 1 ? "" : "s"} gerado${c.generatedTexts === 1 ? "" : "s"} aguardando sua aprovação.`;
    continueHref = "/products?f=revisar";
    continueLabel = `Aprovar textos (${c.generatedTexts})`;
  } else if (c.photosToReview > 0 || c.photosGenerating > 0) {
    current = "fotos";
    phrase = c.photosToReview > 0
      ? `${c.photosToReview} produto${c.photosToReview === 1 ? "" : "s"} com fotos para aprovar.`
      : `Gerando fotos de ${c.photosGenerating} produto${c.photosGenerating === 1 ? "" : "s"}...`;
    continueHref = "/products?img=review";
    continueLabel = c.photosToReview > 0 ? `Aprovar fotos (${c.photosToReview})` : "Acompanhar fotos";
  } else if (c.readyToExport > 0) {
    current = "exportar";
    phrase = `${c.readyToExport} produto${c.readyToExport === 1 ? "" : "s"} pronto${c.readyToExport === 1 ? "" : "s"} para exportar.`;
    continueHref = "/products?f=prontos";
    continueLabel = `Exportar (${c.readyToExport})`;
  } else {
    current = "exportar";
    phrase = c.exported > 0
      ? `Tudo exportado! ${c.exported} produto${c.exported === 1 ? "" : "s"} enviado${c.exported === 1 ? "" : "s"}.`
      : "Nenhuma etapa pendente.";
    continueHref = "/products?f=exportados";
    continueLabel = "Ver exportados";
  }

  const currentIndex = ORDER.findIndex((s) => s.id === current);
  const allDone = c.total > 0 && c.pendingReview === 0 && c.readyForAi === 0 && c.generatedTexts === 0
    && c.photosToReview === 0 && c.photosGenerating === 0 && c.readyToExport === 0;
  const steps = ORDER.map((s, i) => ({
    ...s,
    state: (i < currentIndex || (allDone && s.id !== "exportar") ? "done" : i === currentIndex ? "current" : "todo") as "done" | "current" | "todo"
  }));

  return { current, steps, phrase, continueHref, continueLabel };
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/workflow-stage.test.ts`
Expected: PASS. `npx tsc --noEmit` limpo.

- [ ] **Step 5: Commit**

```bash
git add lib/workflow-stage.ts tests/workflow-stage.test.ts
git commit -m "feat(ui): workflowStage - etapa atual do fluxo + botao Continuar"
```

---

### Task 3: `getProductQueue()` — consulta da fila compartilhada (server)

**Files:**
- Create: `lib/product-queue.ts`

A lógica "pais + variações de pais que não clonam, em ordem de planilha" está DUPLICADA hoje em `app/dashboard/page.tsx:25-122` e `app/products/[id]/page.tsx:70-105`. Esta task extrai para um módulo único usado pelo dashboard novo, pelo products novo e pela navegação prev/next.

**Interfaces:**
- Consumes: `prisma` (`lib/prisma`), tipos do `@prisma/client`.
- Produces:
  - `getProductQueue(projectId: string)` → `Promise<QueueProduct[]>` (produtos com include `decisions(1)+candidate`, `candidates(1)`, `aiGenerations(1)`, `images(status)` — MESMO include de `app/dashboard/page.tsx:25-30`).
  - `getQueueCounts(projectId: string)` → `Promise<{ counts: StageCounts; firstPendingId: string | null; totalReadyForAi: number; lowConfidence: number; prohibited: ProhibitedRow[] }>` (agrega TODA a lógica de contagem de `app/dashboard/page.tsx:63-122` — photosToReview, readyForAi incluindo variações elegíveis, lowConfidence, proibidos).

- [ ] **Step 1: Implementar `lib/product-queue.ts`**

Mover VERBATIM (copiar, não reescrever) os blocos de `app/dashboard/page.tsx`:
- linhas 25-61 (include + baseProducts + variações não-clonadas + flatMap) → função `getProductQueue(projectId)`;
- linhas 63-72 (photosToReview) + 74-99 (counts/firstPending/readyForAi/prohibited/lowConfidence) + 111-122 (variationsReadyForAi) → função `getQueueCounts(projectId)` que retorna:

```ts
import { prisma } from "@/lib/prisma";
import type { StageCounts } from "@/lib/workflow-stage";

export type ProhibitedRow = {
  id: string; originalName: string; sku: string | null;
  prohibitedMarketplaces: string | null; prohibitedReason: string | null;
};

const QUALIFY_DECISIONS = ["confirmed", "partial_reference", "visual_reference", "manual_source"];

const productInclude = {
  decisions: { orderBy: { createdAt: "desc" as const }, take: 1, include: { candidate: true } },
  candidates: { orderBy: [{ score: "desc" as const }, { createdAt: "desc" as const }], take: 1 },
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
  images: { select: { status: true } }
};

export type QueueProduct = Awaited<ReturnType<typeof getProductQueue>>[number];

export async function getProductQueue(projectId: string) {
  /* corpo copiado de app/dashboard/page.tsx:33-61, trocando inProject por { projectId } */
}

export async function getQueueCounts(projectId: string): Promise<{
  counts: StageCounts;
  firstPendingId: string | null;
  prohibited: ProhibitedRow[];
  lowConfidence: number;
}> {
  /* corpo copiado de app/dashboard/page.tsx:63-122; monta StageCounts assim: */
  // total: produtos da fila com status !== "prohibited"
  // pendingReview: (count.pending_review ?? 0) + (count.reviewing ?? 0)
  // readyForAi: totalReadyForAi (readyForAi + variationsReadyForAi, linhas 111-122)
  // generatedTexts: count.ai_generated ?? 0
  // photosToReview: regra das linhas 65-72
  // photosGenerating: produtos da fila com alguma imagem status "generating" (e nao useOwnImages)
  // readyToExport: (count.ai_approved ?? 0) + (count.ready_to_export ?? 0)
  // exported: (count.exported ?? 0) + produtos com blingExportedAt != null (usar
  //   prisma.productReview.count({ where: { projectId, blingExportedAt: { not: null } } }))
}
```

IMPORTANTE: `getQueueCounts` chama `getProductQueue` internamente (para photosToReview/photosGenerating/variações) — não duplicar a consulta nos callers: dashboard chama as duas e passa a mesma lista adiante.

- [ ] **Step 2: Atualizar a navegação prev/next de `app/products/[id]/page.tsx:70-105`**

Substituir o bloco `navBase`/`navVariations`/`allProducts` (linhas 71-95) por:

```ts
import { getProductQueue } from "@/lib/product-queue";
// ...
const queue = product.projectId ? await getProductQueue(product.projectId) : [];
const allProducts = queue.map((p) => ({ id: p.id, status: p.status }));
```

O restante (currentIndex, pendingCount, nextPendingId, prevProductId, nextProductId — linhas 96-105) permanece igual.

- [ ] **Step 3: Verificar**

Run: `npx tsc --noEmit && npx vitest run`
Expected: sem erros; todos os testes existentes passam (não mudamos comportamento, só o local do código).

- [ ] **Step 4: Commit**

```bash
git add lib/product-queue.ts app/products/[id]/page.tsx
git commit -m "refactor(ui): extrai fila de produtos e contagens para lib/product-queue"
```

---

### Task 4: `ConfirmDialog` — fim dos `window.confirm/prompt`

**Files:**
- Create: `components/ConfirmDialog.tsx`

**Interfaces:**
- Consumes: `Button` (`components/ui.tsx`), tokens CSS.
- Produces: `ConfirmDialog(props)` — usado nas Tasks 8, 9, 12 e 14. Assinatura EXATA:

```ts
export function ConfirmDialog({
  open, title, description, confirmLabel = "Confirmar", cancelLabel = "Cancelar",
  tone = "default", requireText, busy = false, onConfirm, onCancel
}: {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  requireText?: string;      // se presente, o usuário precisa digitar EXATAMENTE este texto
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
})
```

- [ ] **Step 1: Implementar `components/ConfirmDialog.tsx`**

```tsx
"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button, Input } from "@/components/ui";

// Modal de confirmacao padrao do design system — substitui window.confirm/prompt.
// requireText: confirmacao digitada (ex.: nome do projeto) para acoes destrutivas.
export function ConfirmDialog({
  open, title, description, confirmLabel = "Confirmar", cancelLabel = "Cancelar",
  tone = "default", requireText, busy = false, onConfirm, onCancel
}: {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  requireText?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState("");
  useEffect(() => { if (open) setTyped(""); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;
  const blocked = Boolean(requireText) && typed.trim() !== requireText?.trim();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,.6)" }} role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-md rounded-[14px] border shadow-xl" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-base font-semibold" style={{ color: tone === "danger" ? "var(--danger)" : "var(--ink)" }}>{title}</h3>
          <button className="inline-flex h-8 w-8 items-center justify-center rounded-md border hover:bg-[color:var(--line)]" style={{ borderColor: "var(--line)", color: "var(--muted)" }} onClick={onCancel} aria-label="Fechar">
            <X size={16} />
          </button>
        </div>
        <div className="px-5 py-4">
          {description && <div className="text-sm" style={{ color: "var(--ink)" }}>{description}</div>}
          {requireText && (
            <div className="mt-3">
              <p className="mb-1 text-xs" style={{ color: "var(--muted)" }}>
                Digite <strong style={{ color: "var(--ink)" }}>{requireText}</strong> para confirmar:
              </p>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
            <Button variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm} disabled={busy || blocked}>
              {busy ? "Aguarde..." : confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verificar e commitar**

Run: `npx tsc --noEmit`
Expected: limpo.

```bash
git add components/ConfirmDialog.tsx
git commit -m "feat(ui): ConfirmDialog padrao (substitui window.confirm/prompt)"
```

---

### Task 5: Conteúdo de ajuda central + página `/ajuda` + `HelpLink`

**Files:**
- Create: `lib/help-content.ts`
- Create: `components/HelpLink.tsx`
- Create: `app/ajuda/page.tsx`

**Interfaces:**
- Consumes: `AppShell`, `CollapsibleSection`, `Kicker`.
- Produces: `HELP_SECTIONS: HelpSection[]` e `HelpLink({ section, label? })` — usados por TODAS as telas (Tasks 6, 7, 9, 11, 13). IDs de seção válidos (âncoras): `"fluxo" | "importar" | "revisar" | "textos" | "fotos" | "robo" | "bling" | "exportar" | "confianca"`.

- [ ] **Step 1: Implementar `lib/help-content.ts`**

Todo o texto instrucional removido das telas mora aqui (reescrito em linguagem de leigo, COM acentos). Estrutura:

```ts
export type HelpSection = {
  id: "fluxo" | "importar" | "revisar" | "textos" | "fotos" | "robo" | "bling" | "exportar" | "confianca";
  title: string;
  intro: string;          // 1-2 frases
  steps?: string[];       // passo a passo numerado
  note?: string;          // observacao final (ex.: validade do token)
};

export const HELP_SECTIONS: HelpSection[] = [ /* 9 secoes */ ];
```

Conteúdo obrigatório por seção (fonte = textos removidos das telas):
- `fluxo`: visão geral das 5 etapas (Importar → Revisar → Textos → Fotos → Exportar), espelhando a trilha do dashboard.
- `importar`: colar a planilha, o que acontece depois (busca automática no Mercado Livre).
- `revisar`: o que é "confirmar o anúncio certo"; o que fazer quando nenhum anúncio serve (texto manual/fotos próprias); explicação de "Clonar dados do pai" (texto do `title` em `DashboardProductGrid.tsx:649`).
- `textos`: gerar em lote, revisar/aprovar, o que o "Aplicar ajuste com IA" faz.
- `fotos`: cards 2 e 3 saem sozinhos no servidor; fotos 1 (fundo branco) e 4 (ambientada) dependem do robô no PC (texto de `RobotImagesPanel.tsx:81-85`).
- `robo`: passo a passo COMPLETO de instalação (Node.js, `codex login`, extrair .zip, dois cliques em iniciar.cmd — texto de `RobotImagesPanel.tsx:91-103`), note: token vale ~90 dias.
- `bling`: o que é conectar (app da empresa, sem cadastrar nada — texto de `BlingProjectPanel.tsx:192-193`); passo a passo do app próprio (developer.bling.com.br, URL de redirecionamento, Client ID/Secret — texto de `BlingProjectPanel.tsx:95-115`) marcado como "para administradores".
- `exportar`: selecionar produtos (caixinhas), Baixar planilha vs Enviar pro Bling, o que a Tag do Bling faz ("Só vale na exportação por planilha (CSV). O envio direto pro Bling (API) não leva a tag." — texto atual da tela).
- `confianca`: o que significa Alta/Média/Baixa e o que fazer com Baixa (conferir o anúncio com mais atenção).

- [ ] **Step 2: Implementar `components/HelpLink.tsx`**

```tsx
import Link from "next/link";
import { HelpCircle } from "lucide-react";

// "?" contextual: leva a secao correspondente da pagina Como funciona.
export function HelpLink({ section, label = "Como funciona" }: { section: string; label?: string }) {
  return (
    <Link
      href={`/ajuda#${section}`}
      title={label}
      className="inline-flex h-7 w-7 items-center justify-center rounded-full border transition hover:bg-[color:var(--line)]"
      style={{ borderColor: "var(--line)", color: "var(--muted)" }}
    >
      <HelpCircle size={15} />
      <span className="sr-only">{label}</span>
    </Link>
  );
}
```

- [ ] **Step 3: Implementar `app/ajuda/page.tsx`**

Server component com `AppShell`. Estrutura: cabeçalho (`Kicker`AJUDA + h1 "Como funciona" + subtítulo de 1 frase), depois a trilha das 5 etapas como resumo visual (reusar `StageTrack` da Task 11 — se esta task rodar antes, usar uma lista numerada simples e a Task 11 troca), e um `CollapsibleSection` por seção de `HELP_SECTIONS` com `id` de âncora:

```tsx
{HELP_SECTIONS.map((s, i) => (
  <div key={s.id} id={s.id} className="scroll-mt-6">
    <CollapsibleSection title={s.title} step={i + 1} defaultOpen={false}>
      <p className="text-sm" style={{ color: "var(--ink)" }}>{s.intro}</p>
      {s.steps && (
        <ol className="list-decimal space-y-1 pl-5 text-sm" style={{ color: "var(--ink)" }}>
          {s.steps.map((st) => <li key={st}>{st}</li>)}
        </ol>
      )}
      {s.note && <p className="text-xs" style={{ color: "var(--muted)" }}>{s.note}</p>}
    </CollapsibleSection>
  </div>
))}
```

Gate: `getSessionUser()` + redirect `/login` (mesmo padrão das outras páginas). `export const dynamic = "force-dynamic";` NÃO é necessário (conteúdo estático) — omitir.

Limitação conhecida: `CollapsibleSection` começa fechado e âncora `#secao` não abre sozinha. Aceitável nesta fase (a seção fica visível no topo da viewport); NÃO adicionar JS de auto-abrir agora (YAGNI).

- [ ] **Step 4: Verificar e commitar**

Run: `npx tsc --noEmit` — limpo. Rodar `npm run dev` e conferir `/ajuda` a olho (9 seções, âncoras funcionam).

```bash
git add lib/help-content.ts components/HelpLink.tsx app/ajuda/page.tsx
git commit -m "feat(ui): pagina Como funciona (/ajuda) + HelpLink contextual + copy central"
```

---

### Task 6: Sidebar em grupos (`AppShell.tsx`)

**Files:**
- Modify: `components/AppShell.tsx` (nav em `:8-17`, render desktop `:39-68`, mobile `:143-160`, footer `:71-109`)

**Interfaces:**
- Consumes: rotas novas `/robo`, `/bling`, `/ajuda` (páginas criadas nas Tasks 5, 7, 8 — links podem 404 até lá; por isso esta task roda DEPOIS da 5 e as páginas 7/8 vêm em seguida).
- Produces: nenhuma API nova — só estrutura visual.

- [ ] **Step 1: Substituir o array `nav` (linhas 8-17) por grupos**

```tsx
import { BarChart3, Bot, Boxes, FileSpreadsheet, FolderKanban, HelpCircle, LayoutDashboard, Link2, LogOut, Rocket, Search, Settings, Tags } from "lucide-react";

type NavItem = { href: string; label: string; icon: typeof FolderKanban };
const navGroups: Array<{ title: string | null; items: NavItem[] }> = [
  {
    title: "Fluxo",
    items: [
      { href: "/projects", label: "Projetos", icon: FolderKanban },
      { href: "/import", label: "Importar", icon: FileSpreadsheet },
      { href: "/products", label: "Produtos", icon: Boxes },
      { href: "/dashboard", label: "Progresso", icon: LayoutDashboard }
    ]
  },
  {
    title: "Conexões",
    items: [
      { href: "/robo", label: "Robô de fotos", icon: Bot },
      { href: "/bling", label: "Bling", icon: Link2 }
    ]
  },
  {
    title: "Análises",
    items: [
      { href: "/sourcing", label: "Análise de produtos", icon: Search },
      { href: "/ranking", label: "Ranking", icon: BarChart3 },
      { href: "/precificacao", label: "Precificação", icon: Tags }
    ]
  }
];
// Itens do rodape (fora dos grupos): Como funciona + Configuracoes.
const footerNav: NavItem[] = [
  { href: "/ajuda", label: "Como funciona", icon: HelpCircle },
  { href: "/settings", label: "Configurações", icon: Settings }
];
```

REMOVIDO da sidebar: `/usage` ("Uso (Codex)") — vira link dentro de Configurações (Task 14). O label de `/dashboard` muda para "Progresso" (a tela agora é acompanhamento, não central de tudo).

- [ ] **Step 2: Render desktop com títulos de grupo**

No `SidebarContent`, substituir o `<nav>` (linhas 39-68) por um loop de grupos. Título de grupo:

```tsx
<nav className="flex-1 space-y-4 overflow-y-auto px-3">
  {navGroups.map((group) => (
    <div key={group.title ?? "solo"}>
      {group.title && (
        <p className="mb-1 px-3 font-mono text-[10px] font-bold uppercase tracking-[.18em]" style={{ color: "var(--sidebar-muted)" }}>
          {group.title}
        </p>
      )}
      <div className="space-y-0.5">
        {group.items.map((item) => { /* MESMO markup de item das linhas 42-65, inalterado */ })}
      </div>
    </div>
  ))}
</nav>
```

No footer (antes do bloco do avatar, linhas 71-85), renderizar `footerNav` com o MESMO markup de item — o link de `/settings` atual (linhas 72-85) é substituído por esse loop. A detecção de ativo continua `pathname === item.href || pathname.startsWith(item.href + "/")`.

- [ ] **Step 3: Mobile topbar**

Nas pills mobile (linhas 143-160), usar a lista achatada `[...navGroups.flatMap((g) => g.items), ...footerNav]` no lugar de `nav` — sem títulos de grupo (não cabem), mesma ordem.

- [ ] **Step 4: Verificar e commitar**

Run: `npx tsc --noEmit` — limpo. `npm run dev` → sidebar mostra 3 grupos + rodapé com Como funciona/Configurações; sem "Uso (Codex)"; acentos corretos; item ativo verde funciona; mobile rola horizontalmente.

```bash
git add components/AppShell.tsx
git commit -m "feat(ui): sidebar em grupos (Fluxo/Conexoes/Analises) + rotas novas + acentos"
```

---

### Task 7: Página `/robo` (Robô de fotos)

**Files:**
- Create: `app/robo/page.tsx`
- Modify: `components/RobotImagesPanel.tsx`

**Interfaces:**
- Consumes: `RobotImagesPanel` (novas props), `getSessionUser`/`isAdmin`, `getCurrentProject` (`lib/project-context`), `prisma`, `HelpLink` (Task 5).
- Produces: nova assinatura `RobotImagesPanel({ isAdmin, lastPhotoAt, generatingCount }: { isAdmin: boolean; lastPhotoAt: string | null; generatingCount: number })`.

- [ ] **Step 1: Criar `app/robo/page.tsx` (server)**

```tsx
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { HelpLink } from "@/components/HelpLink";
import { Kicker } from "@/components/hud";
import { RobotImagesPanel } from "@/components/RobotImagesPanel";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export default async function RoboPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  // Status do robo derivado das imagens do projeto: ultima foto recebida +
  // quantas ainda estao na fila de geracao.
  const [lastPhoto, generatingCount] = await Promise.all([
    prisma.productImage.findFirst({
      where: { productReview: { projectId: project.id }, status: { in: ["approved", "pending_review"] } },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true }
    }),
    prisma.productImage.count({
      where: { productReview: { projectId: project.id }, status: "generating" }
    })
  ]);

  return (
    <AppShell>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>{project.name}</Kicker>
          <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Robô de fotos</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Gera as fotos 1 e 4 no seu computador, sem custo.
          </p>
        </div>
        <HelpLink section="robo" />
      </div>
      <div className="max-w-2xl">
        <RobotImagesPanel
          isAdmin={isAdmin(user)}
          lastPhotoAt={lastPhoto?.updatedAt?.toISOString() ?? null}
          generatingCount={generatingCount}
        />
      </div>
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
```

NOTA: conferir no schema (`prisma/schema.prisma`) o nome exato da relação `productReview` em `ProductImage` antes de usar (se for outro nome, ajustar o `where`).

- [ ] **Step 2: Ajustar `components/RobotImagesPanel.tsx`**

Mudanças (mantendo TODA a lógica de download/token existente — linhas 18-73 intactas):
1. Assinatura: `export function RobotImagesPanel({ isAdmin, lastPhotoAt, generatingCount }: { isAdmin: boolean; lastPhotoAt: string | null; generatingCount: number })`.
2. Título (linha 79) vira só "Robô de fotos"; REMOVER o parágrafo-jargão das linhas 81-85.
3. NOVO bloco de status no topo do card (linguagem humana):

```tsx
<p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
  {generatingCount > 0
    ? `O robô tem ${generatingCount} foto${generatingCount === 1 ? "" : "s"} na fila para gerar.`
    : lastPhotoAt
      ? `Última foto recebida em ${new Date(lastPhotoAt).toLocaleString("pt-BR")}.`
      : "O robô ainda não gerou nenhuma foto neste projeto."}
</p>
```

4. Caixa "Como usar" (linhas 91-103): TROCAR as cores hardcoded `bg-slate-*`/`text-slate-*` por tokens (`background: "var(--bg)"`, `color: "var(--muted)"` etc.) e ENCURTAR para 3 passos de uma linha (instalação detalhada vai para `/ajuda#robo`):

```tsx
<ol className="mt-3 list-decimal space-y-1 rounded-md border p-3 pl-8 text-sm" style={{ borderColor: "var(--line)", background: "var(--bg)", color: "var(--ink)" }}>
  <li>Baixe o robô no botão acima e <b>extraia</b> o .zip.</li>
  <li>Dê <b>dois cliques em &quot;iniciar.cmd&quot;</b> (Mac: &quot;iniciar.command&quot;).</li>
  <li>Deixe a janela aberta — as fotos aparecem sozinhas aqui no sistema.</li>
</ol>
<p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>
  Primeira vez? Veja o passo a passo completo em <a className="font-medium hover:underline" style={{ color: "var(--info)" }} href="/ajuda#robo">Como funciona</a>.
</p>
```

5. Modo avançado (linhas 107-146): envolver em `{isAdmin && (...)}`. O `<pre>` do `CommandBlock` (linha 164) troca `bg-slate-900 text-slate-100` por `style={{ background: "var(--bg)", color: "var(--ink)", border: "1px solid var(--line)" }}`.
6. O dashboard atual usa `<RobotImagesPanel />` sem props (`app/dashboard/page.tsx:175`) — essa chamada SOME na Task 11; até lá o typecheck quebra, então nesta task JÁ REMOVER a linha 175 e o import (linha 8) de `app/dashboard/page.tsx` (o painel deixa de aparecer no dashboard antes da reescrita — ok).

- [ ] **Step 3: Verificar e commitar**

Run: `npx tsc --noEmit && npx vitest run` — limpos. `npm run dev` → `/robo` mostra status + botão + 3 passos; modo avançado só logado como admin; dashboard sem o painel do robô.

```bash
git add app/robo/page.tsx components/RobotImagesPanel.tsx app/dashboard/page.tsx
git commit -m "feat(ui): aba Robo de fotos (/robo) com status humano; modo avancado so admin"
```

---

### Task 8: Página `/bling`

**Files:**
- Create: `app/bling/page.tsx`
- Modify: `components/BlingProjectPanel.tsx`
- Modify: `app/settings/page.tsx:49` (passar prop nova)

**Interfaces:**
- Consumes: `BlingProjectPanel` (nova prop), `HelpLink`.
- Produces: assinatura estendida `BlingProjectPanel({ collapsible = false, projectId, showOwnApp = true }: { collapsible?: boolean; projectId?: string; showOwnApp?: boolean })`.

- [ ] **Step 1: Criar `app/bling/page.tsx`**

Mesmo esqueleto da `/robo` (Kicker projeto + h1 "Bling" + subtítulo "Conecte a conta Bling deste projeto para enviar os produtos prontos." + `<HelpLink section="bling" />`), corpo:

```tsx
<div className="max-w-2xl">
  <BlingProjectPanel showOwnApp={isAdmin(user)} />
</div>
```

(`BlingProjectPanel` já resolve o projeto atual pelo cookie quando não recebe `projectId` — `BlingProjectPanel.tsx:20-22`.)

- [ ] **Step 2: Prop `showOwnApp` em `BlingProjectPanel.tsx`**

1. Assinatura (linha 21): adicionar `showOwnApp = true`.
2. No modo company (linhas 218-221), envolver o `<details>` "Usar meu proprio app Bling (avancado)" em `{showOwnApp && (...)}`.
3. No modo own (linha 224 `renderOwnAppForm()`): se `!showOwnApp`, renderizar no lugar do form um aviso simples: `<p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>Este projeto usa um app Bling próprio. Peça a um administrador para configurar.</p>`.
4. Acentos nas strings tocadas ("Não configurado" na linha 175, "próprio", "avançado").

- [ ] **Step 3: Settings continua completo**

Em `app/settings/page.tsx:49`, trocar `<BlingProjectPanel />` por `<BlingProjectPanel showOwnApp={isAdmin(user)} />`.
Também REMOVER de `app/dashboard/page.tsx` as linhas 176-178 (`<BlingProjectPanel collapsible />`) e o import da linha 4 — o painel agora vive em `/bling`.

- [ ] **Step 4: Verificar e commitar**

Run: `npx tsc --noEmit && npx vitest run` — limpos (os testes `bling-*.test.ts` existentes não tocam o componente). `/bling` mostra chip de status + botão Conectar; form de app próprio só para admin.

```bash
git add app/bling/page.tsx components/BlingProjectPanel.tsx app/settings/page.tsx app/dashboard/page.tsx
git commit -m "feat(ui): aba Bling (/bling); app proprio do Bling visivel so para admin"
```

---

### Task 9: Extração dos hooks do grid (seleção + exportação + modal de texto)

**Files:**
- Create: `components/products/useProductSelection.ts`
- Create: `components/products/useBlingExport.ts`
- Create: `components/products/TextEditModal.tsx`

Extração VERBATIM da lógica de `components/dashboard/DashboardProductGrid.tsx` — copiar os corpos, não reescrever. O grid velho continua existindo até a Task 10 (não alterá-lo nesta task).

**Interfaces (Produces):**

```ts
// useProductSelection.ts  (extraido de DashboardProductGrid.tsx:72, 89-96, 98-118)
export function useProductSelection() : {
  selectedIds: Set<string>;
  toggleSelect: (id: string) => void;
  setAll: (ids: string[], checked: boolean) => void;   // corpo do onChange da linha 494
  clear: () => void;
  deleteSelected: (opts: { onConfirmNeeded: (count: number, run: () => void) => void }) => Promise<void>;
  deleting: boolean;
}
// A confirmacao NAO usa window.confirm: o hook expoe onConfirmNeeded e o
// componente chama com ConfirmDialog (Task 4).

// useBlingExport.ts  (extraido de DashboardProductGrid.tsx:74-87, 120-234)
export function useBlingExport(products: Array<{ id: string; originalName: string }>) : {
  downloadSheet: (ids: string[]) => Promise<void>;
  sendToBling: (ids: string[], opts: {
    confirm: (msg: { eligible: number; ignored: number }) => Promise<boolean>;  // substitui window.confirm da linha 178
    onNotConnected: () => void;                                                  // substitui o confirm da linha 168
  }) => Promise<void>;
  downloadingSheet: boolean;
  exporting: boolean;
  bulkMsg: string; bulkMsgType: "ok" | "err" | "info";
  exportLog: Array<{ name: string; ok: boolean; action?: string; error?: string }>;
  exportProgress: { done: number; total: number } | null;
  exportedNow: Set<string>;
  notify: (text: string, type?: "ok" | "err" | "info") => void;
}

// TextEditModal.tsx  (extraido de DashboardProductGrid.tsx:64-69, 309-397, 700-756)
export function TextEditModal({ product, onClose, onStatusChange }: {
  product: { id: string; originalName: string; aiGenerations?: Array<{ titleSeo: string | null; descriptionHtml: string | null; status?: string | null }>; decisions?: ...; candidates?: ... };
  onClose: () => void;
  onStatusChange: (productId: string, status: string) => void;  // p/ statusOverrides do caller
})
// Internamente carrega draft/instrucao/mensagens locais e as funcoes
// saveManualAi/approveText/applyAiAdjustment (copiar corpos das linhas 334-397),
// os helpers htmlToPlainText/plainTextToHtml (linhas 825-842) e o
// ProductPhotoGptButton com photoDisabledReason (linhas 582-589, 742-749).
```

- [ ] **Step 1: Criar os 3 arquivos** copiando os corpos indicados. Helpers compartilhados (`htmlToPlainText`, `plainTextToHtml`) vão para `components/products/text-html.ts` e são importados pelo modal (evita duplicar).
- [ ] **Step 2: Verificar** `npx tsc --noEmit` — limpo (arquivos novos ainda sem consumidores).
- [ ] **Step 3: Commit**

```bash
git add components/products/
git commit -m "refactor(ui): extrai selecao, exportacao Bling e modal de texto do grid em modulos reutilizaveis"
```

---

### Task 10: `ProductsWorklist` + página `/products` reescrita (tela principal do operador)

**Files:**
- Create: `components/products/ProductsWorklist.tsx`
- Create: `components/products/WorklistHeader.tsx`
- Rewrite: `app/products/page.tsx`

**Interfaces:**
- Consumes: `statusHumano`/`imageCategory`/`OPERATOR_FILTERS`/`matchesFilter` (Task 1), `workflowStage` (Task 2), `getProductQueue`/`getQueueCounts` (Task 3), `ConfirmDialog` (4), `HelpLink` (5), hooks + `TextEditModal` (9), `BlingTagInput`, `BulkEnrichButton`, `RelookupButton`, `ConfidenceBadge`, `Chip`, `CollapsibleSection`.
- Produces:
  - `ProductsWorklist({ products, isAdmin, initialFilter, initialImgFilter, projectId, blingTag })` — client component principal.
  - `WorklistHeader({ stage, isAdmin, readyForAi })` — progresso + Continuar + menu ⋯.

- [ ] **Step 1: `WorklistHeader.tsx`** (client)

Recebe `stage: WorkflowStageResult` (serializável) e `readyForAi: number`. Renderiza:
- Barra de progresso fina (mesmo padrão de `products/[id]/page.tsx:371-373`) + frase `stage.phrase`.
- Botão primário: se `stage.current === "textos" && readyForAi > 0` → `<Button>` que faz o POST de gerar em lote (copiar `generateAll` de `WorkflowActions.tsx:18-30`, incluindo `router.refresh()` e mensagem de resultado); senão → `<LinkButton href={stage.continueHref}>{stage.continueLabel}</LinkButton>`.
- Menu "⋯": botão que abre dropdown simples (mesmo padrão do dropdown de filtro em `DashboardProductGrid.tsx:526-555`: overlay fixed + card absolute) com itens: "Revisar fotos (N)" (link `/products?img=review`), "Gerar textos (N)" (mesma ação do botão quando não é o primário), e — SÓ admin — "Editar em planilha" (link `/products?view=sheet`).

- [ ] **Step 2: `ProductsWorklist.tsx`** (client)

Estrutura (aproveitando os padrões visuais do grid antigo — container `DashboardProductGrid.tsx:400`, barra `401-436`, faixas de feedback `437-481`):

1. **Barra superior**: `<Select>` único com `OPERATOR_FILTERS` (Todos/Falta revisar/Prontos/Exportados), inicializado por `initialFilter` (query `?f=`); contador "N produto(s)". Se `initialImgFilter === "review"` (query `?img=review`), aplicar adicionalmente `imageCategory(p) === "review"` ao filtro e mostrar chip "Fotos para aprovar" com botão limpar. Admin extra: select de imagens com as 6 opções antigas (`DashboardProductGrid.tsx:409-415`) e ordenação por status (reusar `statusOrderRank` — copiá-la para este arquivo, linhas 774-781).
2. **Barra de ações em massa** (aparece com seleção — mesma lógica de `419-435`): "Baixar planilha (N)", "Enviar pro Bling (N)", "Excluir (N)", "limpar" — via `useProductSelection` + `useBlingExport`. Confirmações com `ConfirmDialog` (excluir: tone danger, texto "Excluir N produto(s)? Candidatos, textos e imagens vão junto. Não tem como desfazer."; enviar: texto com eligible/ignored igual à linha 178).
3. **Faixas de feedback**: copiar VERBATIM os blocos `bulkMsg` (437-453) e `exportProgress`+`exportLog` (454-481), alimentados pelo hook.
4. **Tabela de 4 colunas + checkbox**:

```
| ☐ | Produto (foto 44px + nome-link + SKU) | Status (Chip statusHumano) | Ação |
```

- Célula Produto: markup das linhas 605-622, acrescentando o SKU embaixo do nome (`SKU {product.sku ?? "-"}` em text-xs) — a coluna Identificação some.
- Célula Status: `const s = statusHumano(product); <Chip tone={s.tone}>{s.text}</Chip>`, e SOMENTE quando `product.confidenceLevel === "baixa" && s.group === "revisar"`, uma segunda linha `<Chip tone="warn">Confiança baixa</Chip>` com `title={confidenceReason(product)}` (copiar `confidenceReason`/`reasonLabel` das linhas 784-807). Toggle "Clonar dados do pai" (linhas 643-661) permanece, mas SÓ para admin (`{isAdmin && product.relationType === "parent" && ...}`) — operador não precisa decidir isso.
- Célula Ação: `LinkButton` "Revisar" (se `s.group === "revisar"`) ou "Ver" (demais), href `/products/${product.id}`; e quando o produto tem texto (`hasAi`, linha 577), botão secundário pequeno "Texto" que abre `TextEditModal`.
- `statusOverrides` local (linha 70) mantido para refletir mudanças do modal sem reload (via `onStatusChange`).
5. **Painel "Opções de exportação"** (embaixo da tabela): `CollapsibleSection` título "Opções de exportação" `defaultOpen={false}` contendo `BlingTagInput` + texto de 1 linha "A tag vale só para a exportação por planilha (CSV)." e — SÓ admin — `BulkEnrichButton` e `RelookupButton` (movidos do dashboard).
6. **Empty states**: copiar linhas 763-767 ("Nenhum produto encontrado." / "Nenhum produto com esse filtro.").

- [ ] **Step 3: Reescrever `app/products/page.tsx`**

```tsx
export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ f?: string; img?: string; view?: string }> })
```

- Gate padrão (user/project). `const admin = isAdmin(user);`
- `view === "sheet"`: manter EXATAMENTE o comportamento atual (`ProductSheetEditor`, linhas 94-108) mas SÓ para admin (operador cai na worklist). Os 13 filter-pills antigos (linhas 11-25, 77-93) e `ProductReviewTable` são REMOVIDOS (a worklist cobre; edição em planilha continua para admin).
- Caso padrão: `const products = await getProductQueue(project.id);` + `const { counts, firstPendingId } = await getQueueCounts(project.id);` + `const stage = workflowStage(counts, { firstPendingId });`
- Render: cabeçalho (Kicker projeto, h1 "Produtos", `<HelpLink section="revisar" />`), `<WorklistHeader stage={stage} isAdmin={admin} readyForAi={counts.readyForAi} />`, `<ProductsWorklist products={products} isAdmin={admin} initialFilter={f ?? "todos"} initialImgFilter={img ?? ""} projectId={project.id} blingTag={project.blingTag ?? ""} />`.
- Manter `export const dynamic = "force-dynamic";`.

- [ ] **Step 4: Verificar e commitar**

Run: `npx tsc --noEmit && npx vitest run` — limpos. QA manual: filtro único funciona; seleção + baixar planilha + enviar pro Bling com log ao vivo funcionam; modal de texto abre/salva/aprova; `?img=review` filtra fotos; admin vê extras.

```bash
git add components/products/ app/products/page.tsx
git commit -m "feat(ui): aba Produtos simplificada (4 colunas, status humano, filtro unico)"
```

---

### Task 11: Dashboard novo (visão enxuta) + `StageTrack`

**Files:**
- Create: `components/dashboard/StageTrack.tsx`
- Rewrite: `app/dashboard/page.tsx`

**Interfaces:**
- Consumes: `workflowStage` (2), `getQueueCounts` (3), `HelpLink` (5), `StatTile`/`CountUp`/`Kicker`/`Panel`/`Chip`, `UnblockProductButton` (existente), `marketplaceLabel` (`lib/prohibited-products`).
- Produces: `StageTrack({ steps }: { steps: WorkflowStageResult["steps"] })`.

- [ ] **Step 1: `components/dashboard/StageTrack.tsx`**

```tsx
import { Check } from "lucide-react";
import type { WorkflowStageResult } from "@/lib/workflow-stage";

// Trilha (1)→(5) do fluxo. done = check verde; current = numero em neon; todo = cinza.
export function StageTrack({ steps }: { steps: WorkflowStageResult["steps"] }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-3">
      {steps.map((s, i) => (
        <li key={s.id} className="flex items-center gap-2">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
            style={
              s.state === "current"
                ? { background: "var(--neon)", color: "#000", boxShadow: "var(--glow)" }
                : s.state === "done"
                  ? { background: "color-mix(in srgb, var(--ok) 18%, transparent)", color: "var(--ok)" }
                  : { background: "color-mix(in srgb, var(--line) 70%, transparent)", color: "var(--muted)" }
            }
          >
            {s.state === "done" ? <Check size={13} /> : i + 1}
          </span>
          <span
            className="text-sm font-medium"
            style={{ color: s.state === "current" ? "var(--ink)" : "var(--muted)", fontWeight: s.state === "current" ? 700 : 500 }}
          >
            {s.label}
          </span>
          {i < steps.length - 1 && <span aria-hidden className="mx-1 hidden h-px w-6 sm:block" style={{ background: "var(--line)" }} />}
        </li>
      ))}
    </ol>
  );
}
```

- [ ] **Step 2: Reescrever `app/dashboard/page.tsx`**

O arquivo INTEIRO é substituído (as consultas migraram para `lib/product-queue.ts` na Task 3; os painéis Robô/Bling/grid/lote já saíram nas Tasks 7, 8 e vão embora de vez aqui):

```tsx
import { AlertTriangle } from "lucide-react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { StageTrack } from "@/components/dashboard/StageTrack";
import { UnblockProductButton } from "@/components/dashboard/UnblockProductButton";
import { HelpLink } from "@/components/HelpLink";
import { Chip, CountUp, Kicker, Panel, StatTile } from "@/components/hud";
import { getQueueCounts } from "@/lib/product-queue";
import { getCurrentProject } from "@/lib/project-context";
import { marketplaceLabel } from "@/lib/prohibited-products";
import { getSessionUser } from "@/lib/session";
import { workflowStage } from "@/lib/workflow-stage";

export default async function DashboardPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  const { counts, firstPendingId, prohibited, lowConfidence } = await getQueueCounts(project.id);
  const stage = workflowStage(counts, { firstPendingId });

  const tiles: Array<[string, number]> = [
    ["A revisar", counts.pendingReview],
    ["Em andamento", counts.readyForAi + counts.generatedTexts + counts.photosToReview + counts.photosGenerating],
    ["Prontos para exportar", counts.readyToExport]
  ];

  return (
    <AppShell>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>{project.name}</Kicker>
          <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Progresso</h1>
        </div>
        <HelpLink section="fluxo" />
      </div>

      <Panel variant="showcase" className="mb-6 p-6">
        <StageTrack steps={stage.steps} />
        <p className="mt-5 text-base font-medium" style={{ color: "var(--ink)" }}>{stage.phrase}</p>
        <Link
          className="mt-4 inline-flex h-12 items-center gap-2 rounded-[10px] px-6 text-base font-semibold text-black hover:brightness-110"
          style={{ background: "var(--neon)", boxShadow: "var(--glow)" }}
          href={stage.continueHref}
        >
          {stage.continueLabel}
        </Link>
      </Panel>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {tiles.map(([label, value]) => (
          <StatTile key={label} label={label} value={<CountUp value={value} />} accent={label === "Prontos para exportar"} showcase />
        ))}
      </div>

      {lowConfidence > 0 && (
        <Panel variant="flat" className="mb-6 flex items-center gap-3 p-4" style={{ borderColor: "color-mix(in srgb, var(--warn) 40%, transparent)" }}>
          <AlertTriangle size={18} style={{ color: "var(--warn)" }} />
          <p className="text-sm" style={{ color: "var(--ink)" }}>
            {lowConfidence} produto{lowConfidence === 1 ? "" : "s"} com <b>confiança baixa</b> — confira o anúncio com atenção ao revisar.
          </p>
          <span className="ml-auto"><HelpLink section="confianca" /></span>
        </Panel>
      )}

      {prohibited.length > 0 && (
        <Panel variant="flat" className="mb-6 p-5" style={{ borderColor: "color-mix(in srgb, var(--danger) 45%, transparent)" }}>
          <div className="flex items-center gap-2">
            <AlertTriangle style={{ color: "var(--danger)" }} size={20} />
            <h2 className="text-sm font-bold uppercase tracking-wide" style={{ color: "var(--danger)" }}>
              {prohibited.length} produto{prohibited.length === 1 ? "" : "s"} proibido{prohibited.length === 1 ? "" : "s"} em marketplace
            </h2>
          </div>
          <ul className="mt-3 space-y-1.5">
            {prohibited.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
                <span className="font-semibold">{p.originalName}</span>
                <Chip tone="danger">
                  {String(p.prohibitedMarketplaces ?? "").split(",").filter(Boolean).map(marketplaceLabel).join(" e ")}
                </Chip>
                <UnblockProductButton productId={p.id} productName={p.originalName} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
```

O que MORREU do dashboard (e onde foi parar): 7 StatTiles → 3 tiles; `WorkflowActions` → header do /products (Task 10); `RobotImagesPanel` → /robo (7); `BlingProjectPanel` → /bling (8); `BulkEnrichButton`/`RelookupButton`/`BlingTagInput` → painel "Opções de exportação" do /products (10); `DashboardProductGrid` → `ProductsWorklist` (10); "Resetar produtos" → Configurações (Task 12).

- [ ] **Step 3: Verificar e commitar**

Run: `npx tsc --noEmit && npx vitest run` — limpos. QA: dashboard cabe numa tela; trilha correta em cada estado (importar vazio / revisando / prontos); botão Continuar leva ao lugar certo.

```bash
git add app/dashboard/page.tsx components/dashboard/StageTrack.tsx
git commit -m "feat(ui): dashboard enxuto - trilha de etapas + Continuar + 3 numeros"
```

---

### Task 12: Reset de produtos vai para Configurações + remoção dos componentes velhos

**Files:**
- Create: `components/settings/ResetProductsButton.tsx`
- Modify: `app/settings/page.tsx`
- Delete: `components/dashboard/WorkflowActions.tsx`
- Delete: `components/dashboard/DashboardProductGrid.tsx`

- [ ] **Step 1: `ResetProductsButton.tsx`** (client)

Reimplementa `resetAllProducts` de `WorkflowActions.tsx:32-48` com `ConfirmDialog` (requireText = nome do projeto):

```tsx
"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui";

export function ResetProductsButton({ projectName }: { projectName: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function run() {
    setBusy(true);
    setMessage("Limpando produtos e logs da fila...");
    const response = await fetch("/api/curation/products/reset", { method: "POST" });
    const data = await response.json();
    setMessage(`Reset concluído. Produtos removidos: ${data.products ?? 0}. Logs removidos: ${data.webhookLogs ?? 0}.`);
    setBusy(false);
    setOpen(false);
    window.location.reload();
  }

  return (
    <div>
      <Button variant="danger" onClick={() => setOpen(true)}>Resetar produtos do projeto</Button>
      <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
        Remove todos os produtos, candidatos, textos e imagens do projeto atual. Não tem como desfazer.
      </p>
      {message && <p className="mt-2 text-sm font-medium" style={{ color: "var(--ink)" }}>{message}</p>}
      <ConfirmDialog
        open={open}
        title="Resetar produtos"
        tone="danger"
        description={<>Remover <b>todos</b> os produtos do projeto <b>{projectName}</b> (candidatos, textos e imagens junto)? Só afeta este projeto e <b>não tem como desfazer</b>.</>}
        confirmLabel="Resetar tudo"
        requireText={projectName}
        busy={busy}
        onConfirm={run}
        onCancel={() => setOpen(false)}
      />
    </div>
  );
}
```

- [ ] **Step 2: Montar em `app/settings/page.tsx`**

Após os painéis admin (linha 78), adicionar — SÓ para admin e SÓ se houver projeto atual:

```tsx
{isAdmin(user) && project && (
  <Card className="p-5">
    <h2 className="mb-2 text-base font-semibold" style={{ color: "var(--ink)" }}>Zona de perigo</h2>
    <ResetProductsButton projectName={project.name} />
  </Card>
)}
```

(Buscar `project` com `getCurrentProject(user)` no topo — pode ser null, tratar.)

- [ ] **Step 3: Deletar os componentes velhos**

```bash
git rm components/dashboard/WorkflowActions.tsx components/dashboard/DashboardProductGrid.tsx
```

Rodar `npx tsc --noEmit` — se algo ainda importar esses arquivos, o typecheck aponta; corrigir os imports restantes (não deve haver: dashboard e products já foram reescritos).

- [ ] **Step 4: Verificar e commitar**

Run: `npx tsc --noEmit && npx vitest run && npx next build` — todos limpos (o build pega imports quebrados em páginas).

```bash
git add app/settings/page.tsx components/settings/ResetProductsButton.tsx
git commit -m "feat(ui): reset de produtos migra para Configuracoes (admin) com ConfirmDialog; remove grid e WorkflowActions antigos"
```

---

### Task 13: Revisão de produto limpa (`products/[id]`)

**Files:**
- Modify: `app/products/[id]/page.tsx`
- Modify: `components/ProductReviewTabs.tsx` (acentos nos labels)

**Interfaces:**
- Consumes: `CollapsibleSection`, `HelpLink`, `isAdmin`.
- Produces: nenhuma nova — reorganização da página.

- [ ] **Step 1: Perguntas claras por aba**

Em `ProductReviewTabs.tsx:30-34`, corrigir labels: "Anúncio", "Descrição", "Imagens". Adicionar prop opcional `question?: Partial<Record<Stage, string>>` que, quando presente, renderiza acima do conteúdo da aba ativa:

```tsx
{question?.[stage] && (
  <h2 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>{question[stage]}</h2>
)}
```

Na página (`app/products/[id]/page.tsx:384`), passar:

```tsx
question={{
  anuncio: "Este é o anúncio certo do Mercado Livre?",
  descricao: "O texto está bom?",
  imagens: "Aprove as 4 fotos do produto."
}}
```

E REMOVER os títulos/textos redundantes que a pergunta substitui: o h2+p do `candidatesSection` (linhas 242-247) vira só a lista de candidatos.

- [ ] **Step 2: Detalhes técnicos recolhidos por papel**

1. No topo da página, carregar `const admin = isAdmin(user);` (import de `lib/session`).
2. Layout: trocar o grid 2 colunas (linha 376) por coluna única (`<div className="space-y-4">`). A coluna esquerda inteira (ProductSheetDataPanel + ProductVariationsPanel, linhas 379-382) e o ScoreSafetyPanel (linha 392) MIGRAM para um `CollapsibleSection` "Detalhes técnicos" `defaultOpen={admin}` renderizado APÓS as tabs, junto do Historico existente (linha 460-462) — que entra dentro dele:

```tsx
<CollapsibleSection title="Detalhes técnicos" defaultOpen={admin}>
  <ProductSheetDataPanel product={product} />
  <ProductVariationsPanel variations={variations} />
  <ScoreSafetyPanel product={product} candidate={selectedCandidate} />
  <StatusTimeline decisions={product.decisions} ai={product.aiGenerations} exports={product.exports} bare />
</CollapsibleSection>
```

3. `ManualMlLinkPanel` (linha 391) permanece na aba Anúncio (é o caminho de "Trocar por link") mas DEPOIS da lista de candidatos. `ManualDescriptionPanel` (linha 432) permanece na aba Descrição (fluxo de fonte manual usado por leigos quando não há anúncio).
4. Barra superior (linhas 323-375): manter navegação Anterior/Próximo/progresso/pendentes; MOVER o `ProductPhotoGptButton` (linhas 361-370) para dentro da aba Imagens (é ação de foto, não de navegação). Adicionar `<HelpLink section="revisar" />` no cabeçalho da página (junto ao h1, linha 318).
5. Título das seções internas com acento onde tocar ("Histórico" → o title do CollapsibleSection some pois virou parte de Detalhes técnicos).

- [ ] **Step 3: Verificar e commitar**

Run: `npx tsc --noEmit && npx vitest run` — limpos. QA: abrir um produto como operador → 3 abas com pergunta clara, detalhes técnicos fechados; como admin → abertos; prev/next e progresso intactos; galeria de imagens continua funcionando (poll preservado — as abas continuam montadas via `hidden`).

```bash
git add app/products/[id]/page.tsx components/ProductReviewTabs.tsx
git commit -m "feat(ui): revisao de produto com pergunta clara por aba e Detalhes tecnicos por papel"
```

---

### Task 14: Configurações agrega Uso (Codex) + acentuação

**Files:**
- Modify: `app/settings/page.tsx`
- Modify: `app/usage/page.tsx`

- [ ] **Step 1: Gate admin em `/usage`**

Em `app/usage/page.tsx:48-49`, após o gate de login: `if (!isAdmin(user)) redirect("/dashboard");` (a página some da sidebar na Task 6; segue acessível por URL só para admin).

- [ ] **Step 2: Link em Configurações**

Em `app/settings/page.tsx`, no bloco admin, adicionar um `Card` "Uso do Codex" com 1 linha de descrição ("Consumo de imagens por projeto e limites da assinatura.") e `<LinkButton href="/usage">Abrir relatório de uso</LinkButton>`.

- [ ] **Step 3: Acentuação do cabeçalho**

`app/settings/page.tsx:41-45`: "CONFIGURACOES" → "CONFIGURAÇÕES", "Configuracoes" → "Configurações", revisar subtítulo ("integrações" já está certo; conferir o resto da frase).

- [ ] **Step 4: Verificar e commitar**

Run: `npx tsc --noEmit` — limpo.

```bash
git add app/settings/page.tsx app/usage/page.tsx
git commit -m "feat(ui): Uso (Codex) vira relatorio admin dentro de Configuracoes"
```

---

### Task 15: Varredura final — window.confirm restantes, acentos e verificação completa

**Files:**
- Modify: `components/BulkEnrichButton.tsx`, `components/RelookupButton.tsx` (têm `window.confirm` em `:30`/`:31`)
- Modify: strings visíveis sem acento nas telas do fluxo (grep abaixo)

- [ ] **Step 1: ConfirmDialog nos botões de lote**

Em `BulkEnrichButton.tsx` e `RelookupButton.tsx`: trocar o `window.confirm(...)` por estado `open` + `<ConfirmDialog>` com o MESMO texto de aviso atual (mantendo comportamento). Padrão idêntico ao `ResetProductsButton` (Task 12), sem `requireText`.

- [ ] **Step 2: Varredura de confirm/alert e acentos**

```bash
grep -rn "window.confirm\|window.prompt\|window.alert" components/ app/ --include=*.tsx
```

Esperado ao final: NENHUMA ocorrência em componentes das telas do fluxo (products, dashboard, robo, bling, settings). Ocorrências em telas fora do escopo (sourcing, precificacao, ranking, projects) podem ficar — anotar no PR como dívida.

Acentos: revisar apenas as telas tocadas (dashboard, products, products/[id], robo, bling, ajuda, settings, AppShell) — títulos, botões e parágrafos visíveis com acentuação correta.

- [ ] **Step 3: Verificação completa**

```bash
npx vitest run          # todos os testes (existentes + novos) verdes
npx tsc --noEmit        # typecheck limpo
npx next build          # build de produção limpo
```

QA manual (dois temas, escuro e claro, e mobile):
1. Login como OPERADOR: sidebar em grupos; dashboard enxuto com Continuar; /products com 4 colunas e filtro único; sem modo avançado no /robo; sem app próprio no /bling; sem "Uso"; revisão de produto com Detalhes técnicos fechados.
2. Login como ADMIN: tudo do operador + filtros técnicos, clonar-pai, Editar em planilha, modo avançado do robô, app próprio Bling, Zona de perigo (reset), relatório de Uso.
3. Fluxo ponta a ponta: importar → revisar 1 produto → gerar texto → aprovar → exportar planilha (selecionar + baixar) — nada quebrado.
4. `/ajuda`: 9 seções, âncoras `#robo`, `#bling` etc. funcionam a partir dos HelpLinks.

- [ ] **Step 4: Commit final**

```bash
git add -A
git commit -m "chore(ui): ConfirmDialog nos botoes de lote + varredura de acentos e confirmacoes"
```

---

## Self-Review (executado na escrita do plano)

1. **Cobertura da spec:** 4.1 sidebar → Task 6; 4.2 dashboard → Tasks 2, 3, 11; 4.3 produtos → Tasks 1, 9, 10; 4.4 revisão → Task 13; 4.5 robô/bling → Tasks 7, 8; 4.6 ajuda → Task 5; 4.7 roles/confirm/acentos → Tasks 4, 12, 14, 15. Testes (spec §6) → Tasks 1, 2 + suite existente nas verificações de cada task. Riscos (spec §7) → extração antes do grid novo (Task 9 antes da 10). Sem gaps.
2. **Placeholders:** os corpos marcados "copiar verbatim de X:linhas" são instruções de MOVIMENTAÇÃO de código existente com origem exata — não placeholders. Nenhum TBD/TODO.
3. **Consistência de tipos:** `StageCounts` definido na Task 2 e consumido nas 3, 10, 11 com os mesmos campos; `statusHumano`/`matchesFilter` (Task 1) usados na 10; `WorkflowStageResult` (2) usado na 10 e 11; props de `RobotImagesPanel`/`BlingProjectPanel` declaradas nas Tasks 7/8 e usadas nas páginas correspondentes; `ConfirmDialog` (4) usado nas 10, 12, 15 com a mesma assinatura.

## Execution Handoff

Executar com **superpowers:subagent-driven-development**, um subagente por task, **modelo Opus 4.8** (`model: "opus"`), revisão entre tasks. Tasks 1↔2 podem rodar em paralelo; o resto é sequencial (3 depende de 2; 10 depende de 1,2,3,4,5,9; 11 depende de 2,3,5; 12 depende de 4,10,11).
