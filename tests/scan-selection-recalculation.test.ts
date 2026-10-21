import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { selectionFixture } from "./fixtures/opportunities/scan-selection";

const db = vi.hoisted(() => ({ scope: vi.fn(), study: vi.fn(), save: vi.fn(), item: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { sourcingBatch: { findFirst: db.scope, findUnique: db.study, updateMany: db.save }, sourcingItem: { findFirst: db.item } } }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => ({ email: "op@example.com", name: "Operador", role: "operador" }), isCliente: () => false }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: async () => ({ id: "proj-1" }) }));
vi.mock("@/lib/opportunities/category-dimensions", () => ({
  ensureDimensionForCategory: async () => ({ label: "Torneiras", source: "manual", weightG: 500, heightCm: 10, widthCm: 10, lengthCm: 20 }),
  missingDimensionCategories: async () => []
}));
vi.mock("@/lib/ml-pricing-scenarios", () => ({ calculateMlPricingScenario: async () => ({ suggestedPrice: 45, quoteConfidence: "official" }) }));
import { POST } from "@/app/api/opportunities/studies/[id]/competitiveness/route";
import { GET } from "@/app/api/opportunities/scan/item/[id]/simular/route";

const version = new Date("2026-10-21T12:00:00Z");
function manualItem() {
  const { item } = selectionFixture();
  return { ...item, comparables: item.comparables.map(c => ({ ...c, included: c.id === "c2", reviewedAt: version })) };
}
beforeEach(() => {
  vi.clearAllMocks();
  db.scope.mockResolvedValue({ id: "b1" });
  db.study.mockResolvedValue({ id: "b1", name: "Rodada", studyType: "market_scan", updatedAt: version, items: [manualItem()] });
  db.save.mockResolvedValue({ count: 1 });
  db.item.mockResolvedValue(manualItem());
});
async function calculate() {
  const response = await POST(new NextRequest("http://localhost/api/opportunities/studies/b1/competitiveness?margem=20&imposto=6&encargo=0", { method: "POST" }), { params: Promise.resolve({ id: "b1" }) });
  if (!response) throw new Error("A rota nao respondeu.");
  return (await response.text()).trim().split("\n").map(line => JSON.parse(line));
}

describe("seleção persistida nos cálculos seguintes", () => {
  it("recalcular toda a rodada mantém somente o anúncio escolhido", async () => {
    const events = await calculate();
    expect(events.find(e => e.tipo === "produto").produto).toMatchObject({ selecaoManual: true, mercado: { mediana: 60 }, veredito: "muito_competitivo" });
    expect(events.at(-1)?.tipo).toBe("fim");
    const saved = JSON.parse(db.save.mock.calls[0][0].data.competitivenessJson);
    expect(saved.produtos[0].anuncios.filter((a: { naFaixa: boolean }) => a.naFaixa).map((a: { id: string }) => a.id)).toEqual(["c2"]);
  });

  it("um cálculo antigo não sobrescreve uma seleção concorrente", async () => {
    db.save.mockResolvedValue({ count: 0 });
    const events = await calculate();
    expect(events.at(-1)).toMatchObject({ tipo: "erro", error: expect.stringMatching(/rodada mudou/i) });
    expect(events.some(e => e.tipo === "fim")).toBe(false);
    expect(db.save.mock.calls[0][0].where).toEqual({ id: "b1", updatedAt: version });
  });

  it("o fluxo auditável de catálogo mantém sua política automática", async () => {
    db.study.mockResolvedValue({ id: "b1", name: "Catálogo", studyType: "catalog_opportunity", updatedAt: version, items: [manualItem()] });
    const events = await calculate();
    expect(events.find(e => e.tipo === "produto").produto).toMatchObject({ selecaoManual: false, veredito: "sem_dados" });
  });

  it("seleção vazia permanece vazia ao recalcular e preserva preços para uma próxima seleção", async () => {
    const item = manualItem();
    db.study.mockResolvedValue({ id: "b1", name: "Rodada", studyType: "market_scan", updatedAt: version, items: [{ ...item, comparables: item.comparables.map(c => ({ ...c, included: false })) }] });
    const events = await calculate();
    const produto = events.find(e => e.tipo === "produto").produto;
    expect(produto).toMatchObject({ selecaoManual: true, bloqueio: "sem_concorrente", mercado: null });
    expect(produto.anuncios.every((a: { naFaixa: boolean }) => !a.naFaixa)).toBe(true);
    expect(produto.cenarios.classico_comprador.precoAlvo).toBe(45);
    expect(produto.cenarios.classico_comprador.veredito).toBeNull();
  });

  it("a simulação também usa a seleção salva", async () => {
    const result = await GET(new NextRequest("http://localhost/api/opportunities/scan/item/p1/simular"), { params: Promise.resolve({ id: "p1" }) });
    expect(await result.json()).toMatchObject({ ok: true, mercado: { min: 60, mediana: 60, max: 60, naFaixa: 1 } });
  });
});
