import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { verifyToken, productFindUnique, extractReferenceStyle } = vi.hoisted(() => ({
  verifyToken: vi.fn(), productFindUnique: vi.fn(), extractReferenceStyle: vi.fn()
}));
vi.mock("@/lib/auth-token", () => ({ verifyToken }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findUnique: productFindUnique } } }));
vi.mock("@/lib/image-reference-style", () => ({ extractReferenceStyle }));

import { POST } from "@/app/api/images/style-brief/route";

// O cache da rota vive no modulo, entao cada teste usa uma URL propria - senao um
// teste "sujaria" o outro com um brief ja cacheado.
function req(payload: unknown, token = "t") {
  return new NextRequest(`http://localhost/api/images/style-brief?token=${token}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload)
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  verifyToken.mockResolvedValue({ scope: "robot", projectId: "proj1" });
  extractReferenceStyle.mockResolvedValue({ styleBrief: "Cards arredondados a esquerda.", raw: "{}" });
});

describe("POST /api/images/style-brief", () => {
  it("token que nao e do robo: 401", async () => {
    verifyToken.mockResolvedValue({ scope: "session", projectId: "proj1" });
    expect((await POST(req({ productId: "p1", slot: "5-referencia-1" }))).status).toBe(401);
  });

  it("slot que nao e 5/6: 400", async () => {
    expect((await POST(req({ productId: "p1", slot: "1-fundo-branco" }))).status).toBe(400);
  });

  it("produto de outro projeto: 404", async () => {
    productFindUnique.mockResolvedValue({ projectId: "outro", images: [] });
    expect((await POST(req({ productId: "p1", slot: "5-referencia-1" }))).status).toBe(404);
  });

  it("slot sem referencia de estilo: 422 e nao chama a IA", async () => {
    productFindUnique.mockResolvedValue({ projectId: "proj1", images: [{ styleReferenceUrl: null }] });
    expect((await POST(req({ productId: "p1", slot: "5-referencia-1" }))).status).toBe(422);
    expect(extractReferenceStyle).not.toHaveBeenCalled();
  });

  // A url vem do BANCO: o robo roda no PC do operador e nao pode escolher que
  // imagem a IA vai ler mandando outra url no corpo.
  it("usa a url do banco, ignorando a que veio no corpo", async () => {
    productFindUnique.mockResolvedValue({ projectId: "proj1", images: [{ styleReferenceUrl: "https://cdn/do-banco-a.jpg" }] });
    const res = await POST(req({ productId: "p1", slot: "5-referencia-1", imageUrl: "https://evil/x.jpg" }));
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, styleBrief: "Cards arredondados a esquerda." });
    expect(extractReferenceStyle).toHaveBeenCalledWith({ imageUrl: "https://cdn/do-banco-a.jpg" });
  });

  // A mesma foto de categoria serve a todo produto dela - sem cache, um projeto de
  // 100 produtos pagaria 200 extracoes da mesma imagem.
  it("segunda chamada com a MESMA url vem do cache, sem nova extracao", async () => {
    productFindUnique.mockResolvedValue({ projectId: "proj1", images: [{ styleReferenceUrl: "https://cdn/do-banco-b.jpg" }] });
    await POST(req({ productId: "p1", slot: "5-referencia-1" }));
    const res = await POST(req({ productId: "p2", slot: "6-referencia-2" }));
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, cached: true, styleBrief: "Cards arredondados a esquerda." });
    expect(extractReferenceStyle).toHaveBeenCalledTimes(1);
  });

  it("falha da IA vira 502 (o robo pula so aquele slot)", async () => {
    productFindUnique.mockResolvedValue({ projectId: "proj1", images: [{ styleReferenceUrl: "https://cdn/do-banco-c.jpg" }] });
    extractReferenceStyle.mockRejectedValue(new Error("timeout"));
    const res = await POST(req({ productId: "p1", slot: "5-referencia-1" }));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toContain("timeout");
  });
});
