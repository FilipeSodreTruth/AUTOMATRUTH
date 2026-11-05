import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: vi.fn(() => false) }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/import-row", () => ({ importRow: vi.fn() }));

const {
  productReviewFindMany,
  productReviewUpdate,
  productReviewUpdateMany,
  approvalUpdateMany,
  transaction
} = vi.hoisted(() => ({
  productReviewFindMany: vi.fn(),
  productReviewUpdate: vi.fn(),
  productReviewUpdateMany: vi.fn(),
  approvalUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findMany: productReviewFindMany, update: productReviewUpdate, updateMany: productReviewUpdateMany },
    marketplacePriceApproval: { updateMany: approvalUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/sheet-sync/route";
import { getSessionUser } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { importRow } from "@/lib/import-row";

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
  vi.mocked(importRow).mockReset();
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(getCurrentProject).mockReset();
  productReviewFindMany.mockReset();
  productReviewUpdate.mockReset();
  productReviewUpdateMany.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    productReview: { findMany: productReviewFindMany, update: productReviewUpdate, updateMany: productReviewUpdateMany },
    marketplacePriceApproval: { updateMany: approvalUpdateMany }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
});

describe("POST /api/products/sheet-sync - custo do produto existente", () => {
  it("atualiza atributos do CSV sem descartar os outros campos", async () => {
    productReviewFindMany.mockResolvedValue([
      { id: "pai", sku: "PAI", relationType: "parent", cost: 30, rawSpreadsheetData: null },
      { id: "review-1", sku: "100", parentSku: "PAI", relationType: "variation", cost: 30, rawSpreadsheetData: '{"Outro":"valor"}' }
    ]);
    const response = await POST(request([{ ...REQUIRED_ROW, "Atributos no Bling": " Cor: Branco ; Tamanho: 33 " }]));
    expect(response.status).toBe(200);
    expect(JSON.parse(productReviewUpdate.mock.calls[0][0].data.rawSpreadsheetData)).toMatchObject({ Outro: "valor", BlingVariationAttributes: "Cor:Branco;Tamanho:33" });
  });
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

describe("POST /api/products/sheet-sync - identidade do produto", () => {
  // O caso que motivou a coluna ID: trocar o SKU pela planilha casava so por SKU,
  // nao achava nada e criava um produto NOVO (perdendo imagens/copy/decisao ML).
  it("SKU trocado + coluna ID -> atualiza o existente e renomeia parentSku das variacoes", async () => {
    productReviewFindMany.mockResolvedValue([
      { id: "review-1", rowId: "row_2_100", blingProductId: null, sku: "100", relationType: "parent", parentSku: null, cost: 30, rawSpreadsheetData: null },
      { id: "child", rowId: "child-row", sku: "101", relationType: "variation", parentSku: "100", cost: 30, rawSpreadsheetData: '{"CodigoPai":"100"}' }
    ]);

    const response = await POST(request([
      { ...REQUIRED_ROW, "Código SKU": "200", ID: "row_2_100" }
    ]));

    expect(await response.json()).toMatchObject({ ok: true, updated: 1, created: 0 });
    expect(importRow).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "review-1" }, data: expect.objectContaining({ sku: "200" }) })
    );
    expect(productReviewUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "child" }, data: expect.objectContaining({ parentSku: "200" })
    }));
  });

  it("ID desconhecido (planilha de outro projeto) bloqueia sem atualizar ou criar", async () => {
    productReviewFindMany.mockResolvedValue([
      { id: "review-1", rowId: "row_2_100", blingProductId: null, sku: "100", cost: 30, rawSpreadsheetData: null }
    ]);

    const response = await POST(request([{ ...REQUIRED_ROW, ID: "row_9_de-outro-projeto" }]));

    expect(response.status).toBe(400);
    expect(productReviewUpdate).not.toHaveBeenCalled();
    expect(importRow).not.toHaveBeenCalled();
    expect(productReviewUpdateMany).not.toHaveBeenCalled();
  });

  it("casa pela coluna ID Bling quando a planilha veio do Bling (sem coluna ID)", async () => {
    productReviewFindMany.mockResolvedValue([
      { id: "review-1", rowId: "row_2_100", blingProductId: "99887", sku: "100", cost: 30, rawSpreadsheetData: null }
    ]);

    await POST(request([{ ...REQUIRED_ROW, "Código SKU": "200", "ID Bling": "99887" }]));

    expect(importRow).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "review-1" }, data: expect.objectContaining({ sku: "200" }) })
    );
  });
});

describe("POST /api/products/sheet-sync - vinculos e atomicidade", () => {
  const family = [
    { id: "parent", rowId: "p", sku: "PAI-1", relationType: "parent", parentSku: null, cost: 30, rawSpreadsheetData: null },
    { id: "child", rowId: "v", sku: "VAR-1", relationType: "variation", parentSku: "PAI-1", cost: 30, rawSpreadsheetData: '{"CodigoPai":"PAI-1","preservado":"sim"}' },
    { id: "dest", rowId: "d", sku: "DESTINO", relationType: "parent", parentSku: null, cost: 30, rawSpreadsheetData: null }
  ];

  it("criacao recebe identidade nova para nao sobrescrever um produto que ja mudou de SKU", async () => {
    productReviewFindMany.mockResolvedValue([{ ...family[0], rowId: "row_2_ABC1", sku: "RENOMEADO" }]);
    vi.mocked(importRow).mockResolvedValue({ ok: true, productReviewId: "new", rowId: "novo", sku: "ABC1", name: "Produto", candidates: 0, score: null, confidence: null });
    const response = await POST(request([{ ...REQUIRED_ROW, "Código SKU": "ABC1" }]));
    expect(await response.json()).toMatchObject({ created: 1 });
    const input = vi.mocked(importRow).mock.calls[0][1];
    expect(input.RowId).toEqual(expect.any(String));
    expect(input.RowId).not.toBe("row_2_ABC1");
    expect(productReviewUpdate).not.toHaveBeenCalled();
  });

  it("atualiza SKU da variacao e vinculo no mesmo registro e transacao", async () => {
    productReviewFindMany.mockResolvedValue(family);
    const response = await POST(request([{ ...REQUIRED_ROW, ID: "v", "Código SKU": "VAR-2", "SKU do pai": "DESTINO" }]));
    expect(await response.json()).toMatchObject({ ok: true, updated: 1, created: 0 });
    const update = productReviewUpdate.mock.calls[0][0];
    expect(update).toMatchObject({ where: { id: "child" }, data: { sku: "VAR-2", parentSku: "DESTINO" } });
    expect(update.data).not.toHaveProperty("rowId");
    expect(update.data).not.toHaveProperty("images");
    expect(JSON.parse(update.data.rawSpreadsheetData)).toMatchObject({ Codigo: "VAR-2", CodigoPai: "DESTINO", preservado: "sim" });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
    expect(importRow).not.toHaveBeenCalled();
  });

  it("CSV exportado permite renomear filha antes do pai preservando o vinculo", async () => {
    productReviewFindMany.mockResolvedValue(family);
    const response = await POST(request([
      { ...REQUIRED_ROW, ID: "v", "Código SKU": "VAR-2", "SKU do pai": "PAI-1" },
      { ...REQUIRED_ROW, ID: "p", "Código SKU": "PAI-2" }
    ]));
    expect(await response.json()).toMatchObject({ ok: true, updated: 2 });
    expect(productReviewUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "child" }, data: expect.objectContaining({ sku: "VAR-2", parentSku: "PAI-2" }) }));
  });

  it("pai invalido na segunda linha recusa o lote antes de qualquer escrita", async () => {
    productReviewFindMany.mockResolvedValue(family);
    const response = await POST(request([
      { ...REQUIRED_ROW, ID: "p", "Código SKU": "PAI-2" },
      { ...REQUIRED_ROW, ID: "v", "Código SKU": "VAR-2", "SKU do pai": "INEXISTENTE" }
    ]));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, error: expect.stringContaining("Linha 3") });
    expect(productReviewUpdate).not.toHaveBeenCalled();
    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(importRow).not.toHaveBeenCalled();
  });

  it("conflito serializavel retorna 409 e nao inicia criacao de linhas novas", async () => {
    transaction.mockRejectedValue(Object.assign(new Error("conflict"), { code: "P2034" }));
    const response = await POST(request([REQUIRED_ROW]));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, error: expect.stringMatching(/tente novamente/i) });
    expect(importRow).not.toHaveBeenCalled();
  });
});
