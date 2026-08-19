import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

const { productFindUnique, productUpdate, projectFindUnique } = vi.hoisted(() => ({
  productFindUnique: vi.fn(), productUpdate: vi.fn(), projectFindUnique: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findUnique: productFindUnique, update: productUpdate }, project: { findUnique: projectFindUnique } }
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (u: { role: string }) => u?.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: vi.fn() }));
const { upsertReferenceSlot, clearReferenceSlot } = vi.hoisted(() => ({ upsertReferenceSlot: vi.fn(), clearReferenceSlot: vi.fn() }));
vi.mock("@/lib/product-category-images", () => ({ upsertReferenceSlot, clearReferenceSlot }));

import { PATCH } from "@/app/api/products/[id]/manual-reference-mode/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { gateProjectMutation } from "@/lib/client-gate";

const params = { params: Promise.resolve({ id: "p1" }) };
function body(payload: unknown) {
  return new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "admin" } as never);
  projectFindUnique.mockResolvedValue({ id: "proj1", ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  vi.mocked(gateProjectMutation).mockResolvedValue(null);
});

describe("PATCH /api/products/[id]/manual-reference-mode", () => {
  it("enabled true, com as 2 fotos manuais ja guardadas: upsert dos 2 slots, categoria limpa", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: "https://cdn/1.jpg", manualReferencePhoto2Url: "https://cdn/2.jpg" });
    const res = await PATCH(body({ enabled: true }), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferenceMode: true, categoryId: null } });
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/1.jpg");
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2", "https://cdn/2.jpg");
    expect(clearReferenceSlot).not.toHaveBeenCalled();
  });

  it("enabled true, sem nenhuma foto manual guardada ainda: limpa os 2 slots (nao upsert vazio)", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: null, manualReferencePhoto2Url: null });
    const res = await PATCH(body({ enabled: true }), params);
    expect(res.status).toBe(200);
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1");
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2");
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("enabled true, so a foto 1 guardada: upsert do slot 5, clear do slot 6", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: "https://cdn/1.jpg", manualReferencePhoto2Url: null });
    await PATCH(body({ enabled: true }), params);
    expect(upsertReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1", "https://cdn/1.jpg");
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2");
  });

  it("enabled false: limpa os 2 slots, nao mexe em categoryId", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: "https://cdn/1.jpg", manualReferencePhoto2Url: "https://cdn/2.jpg" });
    const res = await PATCH(body({ enabled: false }), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { manualReferenceMode: false, categoryId: undefined } });
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "5-referencia-1");
    expect(clearReferenceSlot).toHaveBeenCalledWith("p1", "6-referencia-2");
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("conta cliente fora de ativa: devolve o 403 do gate sem tocar em nada", async () => {
    productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1", manualReferencePhoto1Url: null, manualReferencePhoto2Url: null });
    vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ ok: false, error: "Plano encerrado." }, { status: 403 }));
    const res = await PATCH(body({ enabled: true }), params);
    expect(res.status).toBe(403);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(upsertReferenceSlot).not.toHaveBeenCalled();
  });

  it("usuario role cliente: 403, nao consulta nem toca em nada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u2", role: "cliente" } as never);
    const res = await PATCH(body({ enabled: true }), params);
    expect(res.status).toBe(403);
    expect(productFindUnique).not.toHaveBeenCalled();
  });
});
