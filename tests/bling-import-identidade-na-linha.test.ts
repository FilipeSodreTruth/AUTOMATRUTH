import { describe, it, expect, vi, beforeEach } from "vitest";

// Produto importado do Bling tinha Nome/Codigo/GTIN so nas COLUNAS - a busca do
// ML monta a consulta a partir do rawSpreadsheetData e barrava tudo com
// "sem_dados" (nenhuma chamada chegava a sair). Aqui trancamos as duas metades:
// criacao grava a identidade na linha; atualizacao nao sobrescreve a que ja existe.
const { blingFetch } = vi.hoisted(() => ({ blingFetch: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ blingFetch }));
const { fetchImageBytes, uploadImage } = vi.hoisted(() => ({ fetchImageBytes: vi.fn(), uploadImage: vi.fn() }));
vi.mock("@/lib/image-rehost", () => ({ fetchImageBytes }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage }));

const { findFirst, update, create, freshProductFindUnique, transaction } = vi.hoisted(() => ({
  findFirst: vi.fn(), update: vi.fn(), create: vi.fn(), freshProductFindUnique: vi.fn(), transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findFirst, update, create },
    marketplacePriceApproval: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() },
    $transaction: transaction,
  },
}));

import { importBlingProducts } from "@/lib/bling-import";

const DETALHE = { id: 1, codigo: "SKU1", nome: "Tomada Industrial Soprano 32A", gtin: "7793878818664", precoCusto: 5 };

beforeEach(() => {
  for (const m of [blingFetch, findFirst, update, create, freshProductFindUnique, transaction, fetchImageBytes, uploadImage]) m.mockReset();
  fetchImageBytes.mockResolvedValue(null);
  blingFetch
    .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: DETALHE.nome }] } })
    .mockResolvedValueOnce({ ok: true, status: 200, body: { data: DETALHE } });
});

describe("identidade do produto na linha (rawSpreadsheetData)", () => {
  it("produto novo: grava Nome, Codigo e GTIN na linha", async () => {
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    await importBlingProducts("proj1");

    const linha = JSON.parse(create.mock.calls[0][0].data.rawSpreadsheetData);
    expect(linha).toMatchObject({ Nome: DETALHE.nome, Codigo: "SKU1", GTIN: DETALHE.gtin });
  });

  it("produto que ja existe: preenche o que falta e NAO troca o que ja esta la", async () => {
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: null, cost: 1 });
    freshProductFindUnique.mockResolvedValue({
      id: "pr1", cost: 1, decisions: [],
      // Nome veio da planilha e o operador ja curou em cima dele: nao pode virar o do Bling.
      rawSpreadsheetData: JSON.stringify({ Nome: "Nome da planilha", Outro: "valor" }),
    });
    transaction.mockImplementation(async (cb: (db: Record<string, unknown>) => Promise<unknown>) =>
      cb({ productReview: { findUnique: freshProductFindUnique, update }, marketplacePriceApproval: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() } }));
    update.mockResolvedValue({});

    await importBlingProducts("proj1");

    const linha = JSON.parse(update.mock.calls[0][0].data.rawSpreadsheetData);
    expect(linha.Nome).toBe("Nome da planilha");
    expect(linha).toMatchObject({ Codigo: "SKU1", GTIN: DETALHE.gtin, Outro: "valor" });
  });
});
