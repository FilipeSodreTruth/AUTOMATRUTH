import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: () => false }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const { productFindUnique, productFindMany, productUpdate, imageFindUnique, imageUpsert, imageDeleteMany } = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  productUpdate: vi.fn(),
  imageFindUnique: vi.fn(),
  imageUpsert: vi.fn(),
  imageDeleteMany: vi.fn()
}));
const { projectFindUnique } = vi.hoisted(() => ({ projectFindUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique, findMany: productFindMany, update: productUpdate },
    project: { findUnique: projectFindUnique },
    productImage: { findUnique: imageFindUnique, upsert: imageUpsert, deleteMany: imageDeleteMany }
  }
}));

const { uploadImage, deleteImage } = vi.hoisted(() => ({ uploadImage: vi.fn(), deleteImage: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage, deleteImage }));

const { renderSizeChartCard } = vi.hoisted(() => ({ renderSizeChartCard: vi.fn() }));
vi.mock("@/lib/size-chart-card", () => ({ renderSizeChartCard }));

import { DELETE, GET, PUT } from "@/app/api/products/[id]/size-chart/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const params = { params: Promise.resolve({ id: "p1" }) };
const chartValido = { columns: ["Largura"], rows: [{ size: "4", values: ["30"] }] };

function req(body: unknown) {
  return new Request("http://localhost/api", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "operador" } as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  productFindUnique.mockResolvedValue({
    id: "p1", projectId: "proj1", sku: "191", originalName: "Baby Doll Girafa",
    relationType: "parent", sizeChart: null
  });
  projectFindUnique.mockResolvedValue({
    id: "proj1", ownerId: "u1", imageSet: "roupa", owner: { clientAccountId: null }
  });
  productFindMany.mockResolvedValue([{ originalName: "Cor:Azul;Tamanho:4" }, { originalName: "Cor:Azul;Tamanho:6" }]);
  renderSizeChartCard.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), format: "png" });
  uploadImage.mockResolvedValue({ publicUrl: "https://storage/tabela.png" });
  productUpdate.mockResolvedValue({});
  imageFindUnique.mockResolvedValue(null);
  imageUpsert.mockResolvedValue({});
  imageDeleteMany.mockResolvedValue({ count: 1 });
  deleteImage.mockResolvedValue(undefined);
});

describe("gate do conjunto", () => {
  it("projeto que nao e roupa recusa com 422 e nao grava nem desenha nada", async () => {
    projectFindUnique.mockResolvedValue({
      id: "proj1", ownerId: "u1", imageSet: "padrao", owner: { clientAccountId: null }
    });
    const res = await PUT(req({ chart: chartValido }), params);
    expect(res.status).toBe(422);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(renderSizeChartCard).not.toHaveBeenCalled();
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("projeto de conta CLIENTE marcado como roupa tambem recusa - imageSetOf forca padrao", async () => {
    projectFindUnique.mockResolvedValue({
      id: "proj1", ownerId: "u1", imageSet: "roupa", owner: { clientAccountId: "acc1" }
    });
    const res = await PUT(req({ chart: chartValido }), params);
    expect(res.status).toBe(422);
    expect(productUpdate).not.toHaveBeenCalled();
  });

  it("sem sessao devolve 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null as never);
    expect((await PUT(req({ chart: chartValido }), params)).status).toBe(401);
  });

  it("produto ORFAO (sem projeto) e barrado com 403 nos tres verbos", async () => {
    // Vulnerabilidade real corrigida em 27e6957: com o gate de conjunto fora do
    // DELETE, produto cujo projeto foi apagado (projectId vira null por SetNull)
    // ficava sem checagem nenhuma - qualquer autenticado apagava a tabela e o
    // arquivo no Storage.
    productFindUnique.mockResolvedValue({
      id: "p1", projectId: null, sku: "191", originalName: "Orfao",
      relationType: "parent", sizeChart: null
    });
    expect((await PUT(req({ chart: chartValido }), params)).status).toBe(403);
    expect((await GET(new Request("http://localhost/api"), params)).status).toBe(403);
    expect((await DELETE(new Request("http://localhost/api"), params)).status).toBe(403);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(imageDeleteMany).not.toHaveBeenCalled();
  });

  it("sem acesso ao projeto devolve 403", async () => {
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    expect((await PUT(req({ chart: chartValido }), params)).status).toBe(403);
  });
});

describe("PUT", () => {
  it("tabela invalida devolve 400 com a mensagem da validacao e nao grava nada", async () => {
    const res = await PUT(req({ chart: { columns: ["Largura", "Manga"], rows: [{ size: "4", values: ["30"] }] } }), params);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.ok).toBe(false);
    expect(String(data.error)).toMatch(/coluna/i);
    expect(productUpdate).not.toHaveBeenCalled();
    expect(renderSizeChartCard).not.toHaveBeenCalled();
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("tabela valida grava, desenha, sobe e publica o slot em pending_review", async () => {
    const res = await PUT(req({ chart: chartValido }), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { sizeChart: JSON.stringify(chartValido) }
    });
    expect(renderSizeChartCard).toHaveBeenCalledWith(expect.objectContaining({
      chart: chartValido,
      title: "Baby Doll Girafa"
    }));
    expect(uploadImage).toHaveBeenCalled();
    expect(imageUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { productReviewId_slot: { productReviewId: "p1", slot: "tabela-medidas" } },
      create: expect.objectContaining({ slot: "tabela-medidas", status: "pending_review" })
    }));
  });

  it("republicar (ramo update do upsert) limpa error, rejectionReason e o carimbo de aprovacao", async () => {
    const res = await PUT(req({ chart: chartValido }), params);
    expect(res.status).toBe(200);
    expect(imageUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { productReviewId_slot: { productReviewId: "p1", slot: "tabela-medidas" } },
      update: expect.objectContaining({
        status: "pending_review",
        error: null,
        rejectionReason: null,
        approvedByEmail: null,
        approvedAt: null
      })
    }));
  });

  it("recusa celula em branco - tabela vazia nao vira arte publicavel", async () => {
    const res = await PUT(req({ chart: { columns: ["Largura"], rows: [{ size: "4", values: ["  "] }] } }), params);
    expect(res.status).toBe(400);
    expect(String((await res.json()).error)).toMatch(/preencha a medida/i);
    expect(renderSizeChartCard).not.toHaveBeenCalled();
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("grava e desenha o tamanho SEM o espaco que o operador digitou", async () => {
    const res = await PUT(req({ chart: { columns: [" Largura "], rows: [{ size: " 4", values: [" 30"] }] } }), params);
    expect(res.status).toBe(200);
    expect(renderSizeChartCard).toHaveBeenCalledWith(expect.objectContaining({ chart: chartValido }));
    expect(productUpdate).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { sizeChart: JSON.stringify(chartValido) }
    });
  });

  it("republicar apaga o PNG anterior (o nome leva Date.now(), nao sobrescreve)", async () => {
    imageFindUnique.mockResolvedValue({ storagePath: "proj1/p1/tabela-medidas-1.png" });
    const res = await PUT(req({ chart: chartValido }), params);
    expect(res.status).toBe(200);
    expect(deleteImage).toHaveBeenCalledWith("proj1/p1/tabela-medidas-1.png");
  });

  it("primeira publicacao nao tenta apagar nada", async () => {
    await PUT(req({ chart: chartValido }), params);
    expect(deleteImage).not.toHaveBeenCalled();
  });

  it("aceita texto colado do Excel e chega no mesmo resultado", async () => {
    const res = await PUT(req({ paste: "Tamanho\tLargura\n4\t30" }), params);
    expect(res.status).toBe(200);
    expect(renderSizeChartCard).toHaveBeenCalledWith(expect.objectContaining({ chart: chartValido }));
  });
});

describe("GET", () => {
  it("devolve a tabela salva e o esqueleto vindo das variacoes", async () => {
    productFindUnique.mockResolvedValue({
      id: "p1", projectId: "proj1", sku: "191", originalName: "Baby Doll Girafa",
      relationType: "parent", sizeChart: JSON.stringify(chartValido)
    });
    const res = await GET(new Request("http://localhost/api"), params);
    const data = await res.json();
    expect(data.chart).toEqual(chartValido);
    expect(data.skeleton.rows.map((r: { size: string }) => r.size)).toEqual(["4", "6"]);
  });
});

describe("DELETE", () => {
  it("apaga a tabela mesmo em projeto do conjunto PADRAO (arte orfa apos trocar o conjunto)", async () => {
    projectFindUnique.mockResolvedValue({
      id: "proj1", ownerId: "u1", imageSet: "padrao", owner: { clientAccountId: null }
    });
    const res = await DELETE(new Request("http://localhost/api"), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { sizeChart: null } });
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: "tabela-medidas" } });
  });

  it("continua exigindo sessao e acesso ao projeto", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null as never);
    expect((await DELETE(new Request("http://localhost/api"), params)).status).toBe(401);
    vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", role: "operador" } as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    expect((await DELETE(new Request("http://localhost/api"), params)).status).toBe(403);
  });

  it("apaga tambem o PNG do Storage, nao so a linha", async () => {
    imageFindUnique.mockResolvedValue({ storagePath: "proj1/p1/tabela-medidas-1.png" });
    await DELETE(new Request("http://localhost/api"), params);
    expect(deleteImage).toHaveBeenCalledWith("proj1/p1/tabela-medidas-1.png");
  });

  it("limpa o campo e apaga o slot", async () => {
    const res = await DELETE(new Request("http://localhost/api"), params);
    expect(res.status).toBe(200);
    expect(productUpdate).toHaveBeenCalledWith({ where: { id: "p1" }, data: { sizeChart: null } });
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: "tabela-medidas" } });
  });
});
