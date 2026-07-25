import { describe, it, expect, vi, beforeEach } from "vitest";

const { findFirst } = vi.hoisted(() => ({ findFirst: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { reviewDecision: { findFirst } } }));

import { resolveCompetitorSource } from "@/lib/pricing-competitor-source";

beforeEach(() => {
  findFirst.mockReset();
});

describe("resolveCompetitorSource", () => {
  it("decisao confirmed retorna vinculo com skipAiValidation=true", async () => {
    findFirst.mockResolvedValue({
      decision: "confirmed",
      candidate: { mlProductId: "MLB1", mlItemId: "MLB456789", title: "Produto X", name: null }
    });
    const source = await resolveCompetitorSource("pr1");
    expect(source).toEqual({ catalogProductId: "MLB1", mlItemId: "MLB456789", title: "Produto X", skipAiValidation: true });
  });

  it("decisao partial_reference retorna vinculo fraco com skipAiValidation=false", async () => {
    findFirst.mockResolvedValue({
      decision: "partial_reference",
      candidate: { mlProductId: null, mlItemId: "MLB456789", title: null, name: "Produto Y" }
    });
    const source = await resolveCompetitorSource("pr1");
    expect(source).toEqual({ catalogProductId: undefined, mlItemId: "MLB456789", title: "Produto Y", skipAiValidation: false });
  });

  it("decisao visual_reference conta como vinculo fraco", async () => {
    findFirst.mockResolvedValue({ decision: "visual_reference", candidate: { title: "V" } });
    expect((await resolveCompetitorSource("pr1"))?.skipAiValidation).toBe(false);
  });

  it("decisao manual_source conta como vinculo fraco", async () => {
    findFirst.mockResolvedValue({ decision: "manual_source", candidate: { title: "M" } });
    expect((await resolveCompetitorSource("pr1"))?.skipAiValidation).toBe(false);
  });

  it("sem ReviewDecision nenhuma retorna null", async () => {
    findFirst.mockResolvedValue(null);
    expect(await resolveCompetitorSource("pr1")).toBeNull();
  });

  it("decisao sem candidate vinculado (candidateId null) retorna null", async () => {
    findFirst.mockResolvedValue({ decision: "confirmed", candidate: null });
    expect(await resolveCompetitorSource("pr1")).toBeNull();
  });

  it("decisao com valor fora da lista conhecida (ex: rejected) retorna null", async () => {
    findFirst.mockResolvedValue({ decision: "rejected", candidate: { title: "Z" } });
    expect(await resolveCompetitorSource("pr1")).toBeNull();
  });

  it("busca a decisao mais recente do produto, com o candidate incluido", async () => {
    findFirst.mockResolvedValue(null);
    await resolveCompetitorSource("pr1");
    expect(findFirst).toHaveBeenCalledWith({
      where: { productReviewId: "pr1" },
      orderBy: { createdAt: "desc" },
      include: { candidate: true }
    });
  });
});
