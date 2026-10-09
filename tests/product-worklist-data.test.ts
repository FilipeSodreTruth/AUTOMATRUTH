import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_SLOTS } from "@/lib/image-roles";

const db = vi.hoisted(() => ({ products: vi.fn(), decisions: vi.fn(), generations: vi.fn(), images: vi.fn(), packed: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  productReview: { findMany: db.products }, reviewDecision: { findMany: db.decisions },
  aiGeneration: { findMany: db.generations }, productImage: { findMany: db.images }, $queryRaw: db.packed
} }));
import { getProductWorklistData, getQueueCounts } from "@/lib/product-queue";

function row(id: string, overrides: Record<string, unknown> = {}) {
  return { id, originalName: id, sku: id, parentSku: null, relationType: "simple", cloneParentData: false,
    shareParentDescription: false, status: "confirmed", gtin: null, useOwnImages: false, ownImages: null,
    manualPhotoUrl: null, confidenceLevel: "alta", scoreChosen: 90, blingExportedAt: null, olistExportedAt: null,
    prohibitedMarketplaces: null, prohibitedReason: null, decisions: [], candidates: [], aiGenerations: [], images: [], category: null,
    ...overrides };
}
const approved = ALL_SLOTS.map(slot => ({ slot, status: "approved", publicUrl: "https://example.com/foto" }));
function fixture() {
  return [
    row("pending", { status: "pending_review", confidenceLevel: "baixa", scoreChosen: 40 }),
    row("ai", { decisions: [{ decision: "confirmed" }], aiGenerations: [{ status: "ai_rejected", titleSeo: "Texto antigo", descriptionHtml: null }] }),
    row("ready", { status: "ai_approved", images: approved }),
    row("exported", { status: "ai_approved", images: approved, blingExportedAt: new Date("2026-10-01") }),
    row("own", { status: "ai_approved", useOwnImages: true, ownImages: JSON.stringify(["a", "b", "c", "d"]) }),
    row("review", { status: "ai_approved", images: approved.map((image, i) => ({ ...image, status: i === 0 ? "approved" : i === 1 ? "pending_review" : "discarded" })) }),
    row("generating", { images: [{ slot: ALL_SLOTS[0], status: "generating", publicUrl: null }] }),
    row("prohibited", { status: "prohibited", confidenceLevel: "baixa", scoreChosen: 0, prohibitedMarketplaces: "bling", prohibitedReason: "restrito" }),
    row("discarded", { status: "ai_approved", images: approved.map((image, i) => ({ ...image, status: i < 2 ? "approved" : "discarded" })) })
  ];
}
beforeEach(() => { for (const mock of Object.values(db)) mock.mockReset(); });

describe("lista e contadores na mesma leitura", () => {
  it.each([
    [4, false, 1, 1, 3],
    [6, false, 4, 1, 0],
    [4, true, 0, 0, 4]
  ])("mantém regras de fotos com meta %i e baseOnly %s", async (required, baseOnly, photosToReview, photosGenerating, readyToExport) => {
    const rows = fixture();
    db.products.mockResolvedValue(rows);
    db.packed.mockResolvedValue(rows);
    const result = await getProductWorklistData("project", required, baseOnly);
    expect(result.counts).toEqual({ total: 8, pendingReview: 1, readyForAi: 1, generatedTexts: 0,
      photosToReview, photosGenerating, readyToExport, exported: 1 });
    expect(result.firstPendingId).toBe("pending");
    expect(result.lowConfidence).toBe(1);
    expect(result.prohibited).toEqual([{ id: "prohibited", originalName: "prohibited", sku: "prohibited", prohibitedMarketplaces: "bling", prohibitedReason: "restrito" }]);
    expect(result.products.map(p => p.id)).toEqual(rows.map(p => p.id));
    expect(result.products.find(p => p.id === "ai")).toMatchObject({ hasAi: true });
    expect(result.products[0]).not.toHaveProperty("aiGenerations");
    expect(result.products[0]).not.toHaveProperty("prohibitedReason");
    expect(db.decisions).not.toHaveBeenCalled();
    expect(db.generations).not.toHaveBeenCalled();
    expect(db.images).not.toHaveBeenCalled();
    expect(db.packed).toHaveBeenCalledOnce();
    expect(db.products.mock.calls[0][0].select).not.toHaveProperty("images");
    expect(db.products.mock.calls[0][0].select).not.toHaveProperty("aiGenerations");
  });

  it("mantém pai e variações intercalados e usa somente a geração mais recente", async () => {
    db.products.mockResolvedValueOnce([
      row("parent", { sku: "P", relationType: "parent", scoreChosen: 40, decisions: [{ decision: "confirmed" }] }),
      row("clone", { sku: "C", relationType: "parent", cloneParentData: true, status: "ai_generated", decisions: [{ decision: "confirmed" }], aiGenerations: [{ status: "ai_generated" }] })
    ]).mockResolvedValueOnce([
      row("v1", { parentSku: "P", relationType: "variation", status: "variation_no_ml", aiGenerations: [{ status: "ai_rejected" }] }),
      row("v2", { parentSku: "P", relationType: "variation", status: "ai_generated", aiGenerations: [{ status: "ai_generated" }] })
    ]);
    db.packed.mockResolvedValue([
      row("v2", { parentSku:"P",relationType:"variation",status:"ai_generated",aiGenerations:[{status:"ai_generated"}] }),
      row("clone", { sku:"C",relationType:"parent",cloneParentData:true,status:"ai_generated",decisions:[{decision:"confirmed"}],aiGenerations:[{status:"ai_generated"}] }),
      row("parent", { sku:"P",relationType:"parent",scoreChosen:40,decisions:[{decision:"confirmed"}] }),
      row("v1", { parentSku:"P",relationType:"variation",status:"variation_no_ml",aiGenerations:[{status:"ai_rejected"}] })
    ]);
    const result = await getProductWorklistData("project");
    expect(result.products.map(p => p.id)).toEqual(["parent", "v1", "v2", "clone"]);
    expect(result.counts).toEqual({ total: 4, pendingReview: 0, readyForAi: 2, generatedTexts: 2,
      photosToReview: 0, photosGenerating: 0, readyToExport: 0, exported: 0 });
    expect(result.lowConfidence).toBe(1);
    expect(result.firstPendingId).toBeNull();
    expect(db.products.mock.calls[1][0].where.parentSku.in).toEqual(["P"]);
  });

  it("preserva o caminho enxuto do dashboard e os mesmos totais", async () => {
    const rows = fixture();
    db.products.mockResolvedValue(rows);
    db.packed.mockResolvedValue(rows);
    db.decisions.mockResolvedValue(rows.flatMap(p => (p.decisions as any[]).map(d => ({ productReviewId: p.id, decision: d.decision }))));
    db.generations.mockResolvedValue(rows.flatMap(p => (p.aiGenerations as any[]).map(g => ({ productReviewId: p.id, status: g.status }))));
    db.images.mockResolvedValue(rows.flatMap(p => (p.images as any[]).map(image => ({ productReviewId: p.id, ...image }))));
    const dashboard = await getQueueCounts("project");
    const { products: _products, ...summary } = await getProductWorklistData("project");
    expect(summary).toEqual(dashboard);
  });

  it("preserva o candidato do caminho anterior e parametriza o identificador do projeto", async () => {
    const candidate={id:"previous",warnings:"alerta salvo",conflicts:null};
    db.products.mockResolvedValue([row("p",{candidates:[candidate]})]);
    db.packed.mockResolvedValue([row("p",{candidates:[]})]);
    const id="project'; SELECT 1; --";
    const result=await getProductWorklistData(id);
    expect(result.products[0].candidates).toEqual([candidate]);
    const statement=db.packed.mock.calls[0][0];
    expect(statement.text).not.toContain(id);
    expect(statement.values).toContain(id);
  });

  it("nao faz a consulta agrupada quando a fila esta vazia", async () => {
    db.products.mockResolvedValue([]);
    const result=await getProductWorklistData("empty");
    expect(result.products).toEqual([]);
    expect(result.counts.total).toBe(0);
    expect(db.packed).not.toHaveBeenCalled();
  });
});
