import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn(() => false) }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/import-row", () => ({ importRow: vi.fn() }));

const {
  productReviewFindMany,
  productReviewUpdate,
  approvalUpdateMany,
  transaction
} = vi.hoisted(() => ({
  productReviewFindMany: vi.fn(),
  productReviewUpdate: vi.fn(),
  approvalUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findMany: productReviewFindMany, update: productReviewUpdate },
    marketplacePriceApproval: { updateMany: approvalUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/sheet-sync/route";
import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", name: "Projeto" };

const REQUIRED_ROW = {
  "Tipo de Produto": "Simples", "Código SKU": "100", "Nome do Produto": "Produto X", NCM: "1234",
  Unidade: "Un", "Preço": "50,00", Estoque: "10", Custo: "30,00", "Peso líquido (Kg)": "1",
  "Peso bruto (Kg)": "1", "GTIN/EAN (Código de Barras)": "", "Largura do Produto Embalado(cm)": "10",
  "Altura do Produto Embalado(cm)": "10", "Profundidade do produto Embalado(cm)": "10",
  "Marca do produto": "", "Principais informações do produto": "", LinkAnuncio: ""
};

function request(rows: Record<string, unknown>[]) {
  return new Request("http://localhost/api/products/sheet-sync", {
    method: "POST",
    body: JSON.stringify({ rows })
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(getCurrentProject).mockReset();
  productReviewFindMany.mockReset();
  productReviewUpdate.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    productReview: { update: productReviewUpdate },
    marketplacePriceApproval: { updateMany: approvalUpdateMany }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
});

describe("POST /api/products/sheet-sync - custo do produto existente", () => {
  it("custo mudou -> grava cost novo e invalida aprovacoes aprovadas", async () => {
    productReviewFindMany.mockResolvedValue([{ id: "review-1", sku: "100", cost: 20, rawSpreadsheetData: null }]);

    await POST(request([REQUIRED_ROW]));

    expect(productReviewUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "review-1" },
        data: expect.objectContaining({ cost: 30 })
      })
    );
    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: { productReviewId: "review-1", status: "approved" },
      data: { status: "stale", invalidatedAt: expect.any(Date) }
    });
  });

  it("custo igual ao atual -> nao invalida aprovacoes", async () => {
    productReviewFindMany.mockResolvedValue([{ id: "review-1", sku: "100", cost: 30, rawSpreadsheetData: null }]);

    await POST(request([REQUIRED_ROW]));

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalled();
  });

  // Regressao do Finding 1 (revisao final): emptyCanonicalRow() sempre inicializa
  // a coluna "Custo" com "" - entao um CSV exportado ANTES desta feature existir
  // (ou qualquer planilha de fornecedor sem coluna de custo) chega aqui com
  // Custo: "" em toda linha, nunca undefined. Reimportar esse CSV NAO PODE apagar
  // o custo real do produto nem invalidar aprovacoes de preco ja aprovadas.
  it("Custo em branco (CSV antigo/sem coluna de custo) -> mantem o custo existente e nao invalida aprovacoes", async () => {
    productReviewFindMany.mockResolvedValue([{ id: "review-1", sku: "100", cost: 20, rawSpreadsheetData: null }]);

    await POST(request([{ ...REQUIRED_ROW, Custo: "" }]));

    expect(productReviewUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "review-1" },
        data: expect.objectContaining({ cost: 20 })
      })
    );
    const call = productReviewUpdate.mock.calls[0][0] as { data: { rawSpreadsheetData: string } };
    const sheet = JSON.parse(call.data.rawSpreadsheetData);
    expect(sheet).not.toHaveProperty("Custo");
    expect(approvalUpdateMany).not.toHaveBeenCalled();
  });
});
