import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { verifyToken } = vi.hoisted(() => ({ verifyToken: vi.fn() }));
vi.mock("@/lib/auth-token", () => ({ verifyToken }));

const { findUnique, update, updateMany } = vi.hoisted(() => ({
  findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { productReview: { findUnique, update }, productImage: { updateMany } },
}));

import { POST } from "@/app/api/images/report-block/route";

const chamar = (reason: string) =>
  POST(new NextRequest("https://app.test/api/images/report-block?token=t", {
    method: "POST",
    body: JSON.stringify({ productId: "p1", reason, slot: "5-referencia-1", generationId: "g1" }),
  }));

const LICENCIADO = "Recusado pela politica de conteudo da OpenAI (produto licenciado/marca registrada).";
const SENSIVEL = "OpenAI 400: rejected by the safety system. safety_violations=[sexual].";

const produto = (extra: Record<string, unknown> = {}) => ({
  projectId: "proj-1", plainPrintMode: false, sensitiveSceneLevel: 0, blockRetryCount: 0, ...extra,
});

beforeEach(() => {
  verifyToken.mockReset(); update.mockReset(); findUnique.mockReset(); updateMany.mockReset();
  verifyToken.mockResolvedValue({ scope: "robot", projectId: "proj-1" });
  updateMany.mockResolvedValue({count:1});
  update.mockResolvedValue({});
});

// O filtro da IA e PROBABILISTICO: o pijama da Mulher-Maravilha gerou as 4 artes
// inteiras e o dos Simpsons foi recusado uma vez (caso real 2026-08-31). Degradar
// no primeiro "nao" condenava o produto a sair sem estampa para sempre.
describe("primeira recusa nao degrada", () => {
  it("licenciado: primeira recusa so conta e re-tenta, sem ligar o modo", async () => {
    findUnique.mockResolvedValue(produto());
    const json = await (await chamar(LICENCIADO)).json();
    expect(json.retry).toBe(true);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      data: { blockRetryCount: 1, imageGenError: null },
    }));
  });

  it("sensivel: primeira recusa tambem so re-tenta, sem subir a escada", async () => {
    findUnique.mockResolvedValue(produto());
    await chamar(SENSIVEL);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      data: { blockRetryCount: 1, imageGenError: null },
    }));
  });
});

describe("segunda recusa seguida liga o contorno", () => {
  it("licenciado -> modo sem estampa, e zera a contagem", async () => {
    findUnique.mockResolvedValue(produto({ blockRetryCount: 1 }));
    const json = await (await chamar(LICENCIADO)).json();
    expect(json.retry).toBe(true);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      data: { plainPrintMode: true, blockRetryCount: 0, imageGenError: null },
    }));
  });

  it("sensivel -> sobe um degrau da escada, e zera a contagem", async () => {
    findUnique.mockResolvedValue(produto({ blockRetryCount: 1 }));
    await chamar(SENSIVEL);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      data: { sensitiveSceneLevel: 1, blockRetryCount: 0, imageGenError: null },
    }));
  });

  it("esgotados os contornos, pausa o produto", async () => {
    findUnique.mockResolvedValue(produto({ blockRetryCount: 1, plainPrintMode: true }));
    const json = await (await chamar(LICENCIADO)).json();
    expect(json.retry).toBe(false);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ imageGenApproved: false }),
    }));
  });
});

it("recusa antiga não libera a geração de outro robô nem muda o produto",async()=>{
 findUnique.mockResolvedValue(produto());updateMany.mockResolvedValue({count:0});
 const response=await chamar(LICENCIADO);
 expect(response.status).toBe(409);expect(update).not.toHaveBeenCalled();
});
