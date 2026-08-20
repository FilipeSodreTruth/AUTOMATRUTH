import { describe, it, expect, vi, beforeEach } from "vitest";

const { getSessionUser } = vi.hoisted(() => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser }));
const { batchUpdate, classifyProductCategories } = vi.hoisted(() => ({
  batchUpdate: vi.fn(),
  classifyProductCategories: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({ prisma: { importBatch: { update: batchUpdate } } }));
vi.mock("@/lib/product-category-import", () => ({ classifyProductCategories }));

import { PATCH } from "@/app/api/import-batches/[id]/route";

const params = { params: Promise.resolve({ id: "batch1" }) };
function body(payload: unknown) {
  return new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
}

beforeEach(() => {
  vi.clearAllMocks();
  getSessionUser.mockResolvedValue({ id: "u1" });
  batchUpdate.mockResolvedValue({ id: "batch1", projectId: "proj1" });
  classifyProductCategories.mockResolvedValue(undefined);
});

describe("PATCH /api/import-batches/[id]", () => {
  it("classifica so os productReviewId das linhas importadas com sucesso", async () => {
    const res = await PATCH(
      body({
        imported: 2,
        failed: 1,
        detail: [
          { ok: true, productReviewId: "p1" },
          { ok: true, productReviewId: "p2" },
          { ok: false, error: "falhou" }
        ]
      }),
      params
    );
    expect(res.status).toBe(200);
    expect(classifyProductCategories).toHaveBeenCalledWith("proj1", ["p1", "p2"]);
  });

  it("sem detail, classifica com lista vazia (nao quebra)", async () => {
    const res = await PATCH(body({ imported: 0, failed: 0 }), params);
    expect(res.status).toBe(200);
    expect(classifyProductCategories).toHaveBeenCalledWith("proj1", []);
  });

  it("lote sem projectId, nao chama a classificacao", async () => {
    batchUpdate.mockResolvedValue({ id: "batch1", projectId: null });
    const res = await PATCH(body({ detail: [{ ok: true, productReviewId: "p1" }] }), params);
    expect(res.status).toBe(200);
    expect(classifyProductCategories).not.toHaveBeenCalled();
  });

  it("nao autenticado: 401, nao mexe em nada", async () => {
    getSessionUser.mockResolvedValue(null);
    const res = await PATCH(body({}), params);
    expect(res.status).toBe(401);
    expect(batchUpdate).not.toHaveBeenCalled();
  });
});
