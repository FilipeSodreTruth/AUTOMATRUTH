import { describe, it, expect, vi, beforeEach } from "vitest";

const { blingFetch } = vi.hoisted(() => ({ blingFetch: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ blingFetch }));

const { fetchImageBytes, uploadImage } = vi.hoisted(() => ({
  fetchImageBytes: vi.fn(),
  uploadImage: vi.fn()
}));
vi.mock("@/lib/image-rehost", () => ({ fetchImageBytes }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage }));

const {
  findFirst,
  update,
  create,
  approvalFindMany,
  approvalUpdateMany,
  freshProductFindUnique,
  transaction
} = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  approvalFindMany: vi.fn(),
  approvalUpdateMany: vi.fn(),
  freshProductFindUnique: vi.fn(),
  transaction: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findFirst, update, create },
    marketplacePriceApproval: {
      findMany: approvalFindMany,
      updateMany: approvalUpdateMany
    },
    $transaction: transaction
  }
}));

import { listBlingProducts, getBlingProductDetail, mapBlingProductToReview, importBlingProducts, extractBlingDescription } from "@/lib/bling-import";

beforeEach(() => {
  blingFetch.mockReset();
  findFirst.mockReset();
  update.mockReset();
  create.mockReset();
  approvalFindMany.mockReset();
  approvalUpdateMany.mockReset();
  freshProductFindUnique.mockReset();
  transaction.mockReset();
  fetchImageBytes.mockReset();
  uploadImage.mockReset();
  fetchImageBytes.mockResolvedValue(null);
  approvalFindMany.mockResolvedValue([]);
  approvalUpdateMany.mockResolvedValue({ count: 1 });
  freshProductFindUnique.mockImplementation(async ({ where }: any) => ({
    id: where.id,
    cost: 33,
    rawSpreadsheetData: JSON.stringify({ Outro: "valor", Custo: 33 }),
    decisions: []
  }));
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    productReview: { findUnique: freshProductFindUnique, update },
    marketplacePriceApproval: {
      findMany: approvalFindMany,
      updateMany: approvalUpdateMany
    }
  }));
});

describe("listBlingProducts", () => {
  it("pagina ate a pagina incompleta", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: Array.from({ length: 100 }, (_, i) => ({ id: i, codigo: `S${i}` })) } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 100, codigo: "S100" }] } });

    const products = await listBlingProducts("proj1");

    expect(products).toHaveLength(101);
    expect(blingFetch).toHaveBeenCalledTimes(2);
    expect(blingFetch.mock.calls[0][1]).toMatchObject({ query: { pagina: 1, limite: 100 } });
    expect(blingFetch.mock.calls[1][1]).toMatchObject({ query: { pagina: 2, limite: 100 } });
  });

  it("para na primeira pagina se ela ja vier incompleta", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "S1" }] } });
    const products = await listBlingProducts("proj1");
    expect(products).toHaveLength(1);
    expect(blingFetch).toHaveBeenCalledTimes(1);
  });

  it("lanca erro se uma pagina falhar", async () => {
    blingFetch.mockResolvedValueOnce({ ok: false, status: 500, body: {} });
    await expect(listBlingProducts("proj1")).rejects.toThrow(/Falha ao listar/);
  });
});

describe("getBlingProductDetail", () => {
  it("retorna o corpo data em sucesso", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 5, codigo: "X" } } });
    const detail = await getBlingProductDetail(5, "proj1");
    expect(detail).toMatchObject({ id: 5, codigo: "X" });
    expect(blingFetch).toHaveBeenCalledWith("/produtos/5", {}, "proj1");
  });

  it("retorna null em falha", async () => {
    blingFetch.mockResolvedValueOnce({ ok: false, status: 404, body: {} });
    expect(await getBlingProductDetail(5, "proj1")).toBeNull();
  });
});

describe("mapBlingProductToReview", () => {
  it("mapeia campos basicos do produto", () => {
    const mapped = mapBlingProductToReview({
      id: 123,
      codigo: "SKU1",
      nome: "Produto Teste",
      preco: 99.9,
      precoCusto: 40,
      gtin: "789",
      marca: "MarcaX",
      tributacao: { ncm: "1234.56.78" },
      estoque: { saldoFisicoTotal: 10 }
    });

    expect(mapped).toMatchObject({
      blingProductId: "123",
      sku: "SKU1",
      originalName: "Produto Teste",
      price: 99.9,
      cost: 40,
      gtin: "789",
      ncm: "1234.56.78",
      brand: "MarcaX",
      stock: 10
    });
    expect(mapped.variations).toEqual([]);
  });

  it("custo ausente mapeia cost=undefined (nao 0 nem null)", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N" });
    expect(mapped.cost).toBeUndefined();
  });

  it("custo vem de fornecedor.precoCusto (onde o Bling realmente grava, aba Fornecedores)", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N", fornecedor: { precoCusto: 133.9 } });
    expect(mapped.cost).toBe(133.9);
  });

  it("fornecedor.precoCusto tem prioridade sobre o precoCusto da raiz quando os dois vem preenchidos", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N", precoCusto: 999, fornecedor: { precoCusto: 133.9 } });
    expect(mapped.cost).toBe(133.9);
  });

  it("variacao tambem le custo de fornecedor.precoCusto", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "PAI",
      nome: "Pai",
      variacoes: [{ id: 11, codigo: "PAI-P", fornecedor: { precoCusto: 239.5 } }]
    });
    expect(mapped.variations[0].cost).toBe(239.5);
  });

  it("nome ausente cai pro codigo, depois pro id", () => {
    expect(mapBlingProductToReview({ id: 1, codigo: "S1" }).originalName).toBe("S1");
    expect(mapBlingProductToReview({ id: 7 }).originalName).toBe("Produto Bling 7");
  });

  it("mapeia variacoes com seu proprio blingProductId e nome combinado", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "PAI",
      nome: "Camiseta",
      variacoes: [
        { id: 11, codigo: "PAI-P", precoCusto: 20, variacao: { nome: "P" } },
        { id: 12, codigo: "PAI-M", precoCusto: 22, variacao: { nome: "M" } }
      ]
    });

    expect(mapped.variations).toHaveLength(2);
    expect(mapped.variations[0]).toMatchObject({ blingProductId: "11", sku: "PAI-P", originalName: "Camiseta - P", cost: 20 });
    expect(mapped.variations[1]).toMatchObject({ blingProductId: "12", sku: "PAI-M", originalName: "Camiseta - M", cost: 22 });
  });

  it("estoque usa saldoVirtualTotal quando saldoFisicoTotal nao vem", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N", estoque: { saldoVirtualTotal: 5.7 } });
    expect(mapped.stock).toBe(6);
  });

  it("mapeia peso e dimensoes do produto e de cada variacao", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "PAI",
      nome: "Pai",
      pesoLiquido: 2.839,
      pesoBruto: 2.9,
      dimensoes: { largura: 37, altura: 33, profundidade: 11 },
      variacoes: [{ id: 11, codigo: "PAI-P", pesoLiquido: 0.5, dimensoes: { largura: 10 } }]
    });

    expect(mapped).toMatchObject({ pesoLiquido: 2.839, pesoBruto: 2.9, largura: 37, altura: 33, profundidade: 11 });
    expect(mapped.variations[0]).toMatchObject({ pesoLiquido: 0.5, largura: 10 });
    expect(mapped.variations[0].altura).toBeUndefined();
  });

  it("peso/dimensoes ausentes mapeiam undefined (nao 0)", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N" });
    expect(mapped.pesoLiquido).toBeUndefined();
    expect(mapped.largura).toBeUndefined();
  });

  it("extrai so a primeira foto do pai de midia.imagens.internas", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "S",
      nome: "N",
      midia: { imagens: { internas: [{ link: "https://foto1" }, { link: "https://foto2" }] } }
    });
    expect(mapped.imageLink).toBe("https://foto1");
  });

  it("ignora entrada de midia sem link (imagemLink vazio ou ausente)", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "S",
      nome: "N",
      midia: { imagens: { internas: [{ link: "" }, {}] } }
    });
    expect(mapped.imageLink).toBeUndefined();
  });

  it("sem midia mapeia imageLink undefined; variacao nunca tem imageLink", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "S", nome: "N" });
    expect(mapped.imageLink).toBeUndefined();
    const withVariation = mapBlingProductToReview({
      id: 1,
      codigo: "PAI",
      nome: "Pai",
      variacoes: [{ id: 11, codigo: "PAI-P" }]
    });
    expect(withVariation.variations[0]).not.toHaveProperty("imageLink");
  });

  it("descricao: prefere descricaoComplementar sobre descricaoCurta quando os dois vem preenchidos", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "X",
      nome: "Produto",
      descricaoCurta: "curta",
      descricaoComplementar: "completa"
    });
    expect(mapped.description).toBe("completa");
  });

  it("descricao: sem nenhum campo de descricao mapeia undefined", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "X", nome: "Produto" });
    expect(mapped.description).toBeUndefined();
  });
});

describe("extractBlingDescription", () => {
  it("remove tags HTML de descricaoComplementar (campo rico/HTML documentado do Bling)", () => {
    const description = extractBlingDescription({
      id: 1,
      codigo: "X",
      descricaoComplementar: "<p>Produto <b>incrivel</b>&nbsp;com detalhes.</p>"
    });
    expect(description).toBe("Produto incrivel com detalhes.");
  });

  it("remove tags HTML de descricaoCurta quando so ela vem preenchida", () => {
    const description = extractBlingDescription({
      id: 1,
      codigo: "X",
      descricaoCurta: "<div>Resumo curto</div>"
    });
    expect(description).toBe("Resumo curto");
  });
});

describe("importBlingProducts", () => {
  it("cria produto novo (sem match existente)", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NEW1", nome: "Novo" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 1, codigo: "NEW1", nome: "Novo", preco: 10, precoCusto: 5 } } });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 1, updated: 0, skipped: 0, errors: [] });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({
      sku: "NEW1",
      cost: 5,
      blingProductId: "1",
      rowId: "bling-1",
      status: "pending_review",
      projectId: "proj1",
      relationType: "simple"
    });
  });

  it("atualiza produto existente casado por blingProductId, preservando curadoria de IA", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 1, codigo: "SKU1", nome: "Existente", precoCusto: 33 } } });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: JSON.stringify({ Outro: "valor" }) });
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 0, updated: 1, skipped: 0, errors: [] });
    expect(update).toHaveBeenCalledTimes(1);
    const [args] = update.mock.calls[0];
    expect(args.where).toEqual({ id: "pr1" });
    expect(args.data.cost).toBe(33);
    expect(JSON.parse(args.data.rawSpreadsheetData)).toMatchObject({ Outro: "valor", Custo: 33 });
    expect(args.data).not.toHaveProperty("status");
    expect(args.data).not.toHaveProperty("aiGenerations");
  });

  it("mudança de custo invalida approval antigo com CAS sem atingir reaprovação", async () => {
    const approvalUpdatedAt = new Date("2026-07-28T12:00:00.000Z");
    blingFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          data: {
            id: 1,
            codigo: "SKU1",
            nome: "Existente",
            fornecedor: { precoCusto: 55 }
          }
        }
      });
    findFirst.mockResolvedValueOnce({
      id: "pr1",
      sku: "SKU1",
      blingProductId: "1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Custo: 33 })
    });
    approvalFindMany.mockResolvedValueOnce([{
      id: "approval-old",
      status: "approved",
      inputHash: "hash-old",
      updatedAt: approvalUpdatedAt,
      calculationSnapshot: JSON.stringify({ costCents: 3300 })
    }]);

    await importBlingProducts("proj1");

    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: {
        id: "approval-old",
        status: "approved",
        inputHash: "hash-old",
        updatedAt: approvalUpdatedAt
      },
      data: {
        status: "stale",
        invalidatedAt: expect.any(Date)
      }
    });
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: "Serializable" }
    );
  });

  it("preserva custo quando o Bling omite o campo e invalida quando remove explicitamente", async () => {
    const existing = {
      id: "pr1",
      sku: "SKU1",
      blingProductId: "1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Custo: 33 })
    };
    blingFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente" } }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          data: {
            id: 1,
            codigo: "SKU1",
            nome: "Existente",
            fornecedor: { precoCusto: null }
          }
        }
      });
    findFirst.mockResolvedValue(existing);
    freshProductFindUnique.mockResolvedValue({
      id: "pr1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Custo: 33 }),
      decisions: []
    });
    approvalFindMany.mockResolvedValue([{
      id: "approval-old",
      inputHash: "hash-old",
      updatedAt: new Date("2026-07-28T12:00:00.000Z"),
      calculationSnapshot: JSON.stringify({ costCents: 3300 })
    }]);

    await importBlingProducts("proj1");
    expect(update.mock.calls[0][0].data).not.toHaveProperty("cost");
    expect(approvalUpdateMany).not.toHaveBeenCalled();

    await importBlingProducts("proj1");
    expect(update.mock.calls[1][0].data.cost).toBeNull();
    // A linha nao fica mais vazia: Nome/Codigo/GTIN sao gravados sempre desde
    // 2026-09-02 (a busca do ML monta a consulta a partir dela, nao das colunas).
    // O que este teste tranca e o Custo SUMIR da linha, nao a linha virar null.
    const linhaSemCusto = JSON.parse(update.mock.calls[1][0].data.rawSpreadsheetData);
    expect(linhaSemCusto).not.toHaveProperty("Custo");
    expect(linhaSemCusto).toMatchObject({ Nome: "Existente", Codigo: "SKU1" });
    expect(approvalUpdateMany).toHaveBeenCalledOnce();
  });

  it("barrier: custo omitido relê e preserva edição concorrente dentro da Serializable", async () => {
    blingFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente" } }
      });
    findFirst.mockResolvedValueOnce({
      id: "pr1",
      sku: "SKU1",
      blingProductId: "1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Custo: 33 })
    });
    freshProductFindUnique.mockResolvedValueOnce({
      id: "pr1",
      cost: 44,
      decisions: [],
      rawSpreadsheetData: JSON.stringify({
        Custo: 44,
        EdicaoConcorrente: true
      })
    });

    await importBlingProducts("proj1");

    const data = update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("cost");
    expect(JSON.parse(data.rawSpreadsheetData)).toMatchObject({
      Custo: 44,
      EdicaoConcorrente: true
    });
    expect(approvalUpdateMany).not.toHaveBeenCalled();
  });

  it("null explícito faz update e invalidação na mesma transação e ambos sofrem rollback", async () => {
    blingFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          data: {
            id: 1,
            codigo: "SKU1",
            nome: "Existente",
            fornecedor: { precoCusto: null }
          }
        }
      });
    findFirst.mockResolvedValueOnce({
      id: "pr1",
      sku: "SKU1",
      blingProductId: "1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Custo: 33 })
    });
    approvalFindMany.mockResolvedValueOnce([{
      id: "approval-old",
      inputHash: "hash-old",
      updatedAt: new Date("2026-07-28T12:00:00.000Z"),
      calculationSnapshot: JSON.stringify({ costCents: 3300 })
    }]);
    transaction.mockImplementationOnce(async (callback: any) => {
      await callback({
        productReview: {
          findUnique: freshProductFindUnique,
          update
        },
        marketplacePriceApproval: {
          findMany: approvalFindMany,
          updateMany: approvalUpdateMany
        }
      });
      throw new Error("commit failed");
    });

    const summary = await importBlingProducts("proj1");

    expect(update).toHaveBeenCalledOnce();
    expect(approvalUpdateMany).toHaveBeenCalledOnce();
    expect(summary.errors).toEqual([
      expect.objectContaining({ error: "commit failed" })
    ]);
  });

  it("grava peso/dimensoes em rawSpreadsheetData (create) e preserva o resto no update", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NOVO", nome: "Novo" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "NOVO", nome: "Novo", pesoLiquido: 2.839, pesoBruto: 2.9, dimensoes: { largura: 37, altura: 33, profundidade: 11 } } }
      });
    findFirst.mockResolvedValueOnce(null);
    create.mockResolvedValue({});

    await importBlingProducts("proj1");

    expect(JSON.parse(create.mock.calls[0][0].data.rawSpreadsheetData)).toMatchObject({
      PesoLiquido: 2.839,
      PesoBruto: 2.9,
      Largura: 37,
      Altura: 33,
      Profundidade: 11
    });
  });

  it("update: mescla peso/dimensoes sem apagar outras chaves ja existentes na planilha", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 1, codigo: "SKU1", nome: "Existente", pesoLiquido: 1.2, dimensoes: { largura: 5 } } } });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: JSON.stringify({ Outro: "valor" }) });
    update.mockResolvedValue({});

    await importBlingProducts("proj1");

    const parsed = JSON.parse(update.mock.calls[0][0].data.rawSpreadsheetData);
    expect(parsed).toMatchObject({ Outro: "valor", PesoLiquido: 1.2, Largura: 5 });
  });

  it("grava a descricao do Bling na coluna Principais informacoes do produto (create)", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NOVO", nome: "Novo" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "NOVO", nome: "Novo", descricaoComplementar: "Descricao completa do Bling" } }
      });
    findFirst.mockResolvedValueOnce(null);
    create.mockResolvedValue({});

    await importBlingProducts("proj1");

    expect(JSON.parse(create.mock.calls[0][0].data.rawSpreadsheetData)).toMatchObject({
      "Principais informações do produto": "Descricao completa do Bling"
    });
  });

  it("update: preenche a descricao quando a coluna ainda esta vazia", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", descricaoCurta: "Descricao curta do Bling" } }
      });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: JSON.stringify({ Outro: "valor" }) });
    freshProductFindUnique.mockResolvedValueOnce({
      id: "pr1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Outro: "valor" }),
      aiReferenceImages: null,
      decisions: []
    });
    update.mockResolvedValue({});

    await importBlingProducts("proj1");

    const parsed = JSON.parse(update.mock.calls[0][0].data.rawSpreadsheetData);
    expect(parsed).toMatchObject({ Outro: "valor", "Principais informações do produto": "Descricao curta do Bling" });
  });

  it("update: nunca sobrescreve descricao ja preenchida na planilha", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", descricaoComplementar: "Descricao nova do Bling" } }
      });
    findFirst.mockResolvedValueOnce({
      id: "pr1",
      sku: "SKU1",
      blingProductId: "1",
      rawSpreadsheetData: JSON.stringify({ "Principais informações do produto": "Descricao ja escrita pelo usuario" })
    });
    freshProductFindUnique.mockResolvedValueOnce({
      id: "pr1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ "Principais informações do produto": "Descricao ja escrita pelo usuario" }),
      aiReferenceImages: null,
      decisions: []
    });
    update.mockResolvedValue({});

    await importBlingProducts("proj1");

    const parsed = JSON.parse(update.mock.calls[0][0].data.rawSpreadsheetData);
    expect(parsed).toMatchObject({ "Principais informações do produto": "Descricao ja escrita pelo usuario" });
  });

  it("casa por SKU quando ainda nao ha blingProductId gravado (produto veio de planilha)", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 9, codigo: "PLAN1", nome: "Da planilha" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 9, codigo: "PLAN1", nome: "Da planilha" } } });
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "pr2", sku: "PLAN1", blingProductId: null, rawSpreadsheetData: null });
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.updated).toBe(1);
    expect(findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { projectId: "proj1", blingProductId: "9" } }));
    expect(findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { projectId: "proj1", sku: "PLAN1" } }));
  });

  it("pula produto sem codigo/SKU (nao busca detalhe, nao cria)", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "", nome: "Sem sku" }] } });

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 0, updated: 0, skipped: 1, errors: [] });
    expect(blingFetch).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it("registra erro do item que falhou e continua os demais", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "A", nome: "A" }, { id: 2, codigo: "B", nome: "B" }] } })
      .mockResolvedValueOnce({ ok: false, status: 500, body: {} })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 2, codigo: "B", nome: "B" } } });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0].name).toBe("A");
  });

  it("importa variacoes vinculadas ao SKU do pai, com rowId proprio", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "PAI", nome: "Pai" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "PAI", nome: "Pai", variacoes: [{ id: 11, codigo: "PAI-P", variacao: { nome: "P" } }] } }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(2);
    expect(create).toHaveBeenCalledTimes(2);
    // Pai com variacoes filhas vira "parent" (nunca fica null - ver comentario em UpsertInput.relationType).
    expect(create.mock.calls[0][0].data).toMatchObject({ sku: "PAI", relationType: "parent" });
    expect(create.mock.calls[1][0].data).toMatchObject({ sku: "PAI-P", relationType: "variation", parentSku: "PAI", rowId: "bling-11" });
  });

  it("separa no resumo produtos principais e variacoes", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "PAI", nome: "Pai" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "PAI", nome: "Pai", variacoes: [{ id: 11, codigo: "PAI-P", variacao: { nome: "P" } }] } }
      });
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "var1", sku: "PAI-P", blingProductId: "11", rawSpreadsheetData: null });
    create.mockResolvedValue({});
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({
      created: 1,
      updated: 1,
      products: { created: 1, updated: 0 },
      variations: { created: 0, updated: 1 }
    });
  });

  it("pula variacao sem codigo/SKU mas importa o pai", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "PAI", nome: "Pai" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "PAI", nome: "Pai", variacoes: [{ id: 11, codigo: "", variacao: { nome: "P" } }] } }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 1, updated: 0, skipped: 1, errors: [] });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("baixa e re-hospeda so a primeira foto do produto novo, salva em aiReferenceImages com source own", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NEW1", nome: "Novo" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          data: {
            id: 1,
            codigo: "NEW1",
            nome: "Novo",
            preco: 10,
            precoCusto: 5,
            midia: { imagens: { internas: [{ link: "https://bling.s3/foto1.jpg" }, { link: "https://bling.s3/foto2.jpg" }] } }
          }
        }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "new-id" });
    fetchImageBytes.mockResolvedValueOnce({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
    uploadImage.mockResolvedValueOnce({ path: "proj1/new-id/bling.jpg", publicUrl: "https://storage/foto1.jpg" });

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(1);
    expect(fetchImageBytes).toHaveBeenCalledTimes(1);
    expect(fetchImageBytes).toHaveBeenCalledWith("https://bling.s3/foto1.jpg");
    expect(uploadImage).toHaveBeenCalledWith("proj1/new-id/bling.jpg", expect.any(Uint8Array), "image/jpeg");
    expect(update).toHaveBeenCalledWith({
      where: { id: "new-id" },
      data: { aiReferenceImages: JSON.stringify(["https://storage/foto1.jpg"]), aiReferenceSource: "own", imageArtDirection: null, imageArtDirectionAt: null }
    });
  });

  it("nao sobrescreve fotos quando o produto atualizado ja tem referencia de IA propria", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", midia: { imagens: { internas: [{ link: "https://bling.s3/foto.jpg" }] } } } }
      });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: JSON.stringify({ Outro: "valor" }) });
    freshProductFindUnique.mockResolvedValueOnce({
      id: "pr1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Outro: "valor" }),
      aiReferenceImages: JSON.stringify(["https://ja-tenho.com/foto.jpg"]),
      decisions: []
    });
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(0);
    expect(fetchImageBytes).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1); // so a sincronizacao de campos Bling
  });

  it("preenche fotos do Bling no update quando o produto existente ainda nao tem referencia de IA", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", midia: { imagens: { internas: [{ link: "https://bling.s3/foto.jpg" }] } } } }
      });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: null });
    freshProductFindUnique.mockResolvedValueOnce({ id: "pr1", cost: 33, rawSpreadsheetData: null, aiReferenceImages: null, decisions: [] });
    update.mockResolvedValue({});
    fetchImageBytes.mockResolvedValueOnce({ bytes: new Uint8Array([9]), contentType: "image/png", ext: "png" });
    uploadImage.mockResolvedValueOnce({ path: "proj1/pr1/bling.png", publicUrl: "https://storage/pr1-0.png" });

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(1);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith({
      where: { id: "pr1" },
      data: { aiReferenceImages: JSON.stringify(["https://storage/pr1-0.png"]), aiReferenceSource: "own", imageArtDirection: null, imageArtDirectionAt: null }
    });
  });

  it("nao popula foto do Bling no update quando ja existe candidato ML confirmado vinculado (decisao do produto: Finding 2)", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", midia: { imagens: { internas: [{ link: "https://bling.s3/foto.jpg" }] } } } }
      });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: null });
    // Sem aiReferenceImages, mas COM decisao confirmada - o candidato ML deve
    // ganhar prioridade sobre a foto do Bling (produto owner decision).
    freshProductFindUnique.mockResolvedValueOnce({
      id: "pr1",
      cost: 33,
      rawSpreadsheetData: null,
      aiReferenceImages: null,
      decisions: [{ id: "decision-1" }]
    });
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(0);
    expect(fetchImageBytes).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1); // so a sincronizacao de campos Bling, nunca aiReferenceImages
    expect(update.mock.calls[0][0].data).not.toHaveProperty("aiReferenceImages");
  });

  it("candidato ML confirmado NAO afeta o path de CREATE - produto novo continua populando a foto do Bling", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NEW1", nome: "Novo" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "NEW1", nome: "Novo", midia: { imagens: { internas: [{ link: "https://bling.s3/foto1.jpg" }] } } } }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "new-id" });
    fetchImageBytes.mockResolvedValueOnce({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
    uploadImage.mockResolvedValueOnce({ path: "proj1/new-id/bling.jpg", publicUrl: "https://storage/foto1.jpg" });

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: "new-id" },
      data: { aiReferenceImages: JSON.stringify(["https://storage/foto1.jpg"]), aiReferenceSource: "own", imageArtDirection: null, imageArtDirectionAt: null }
    });
  });

  it("produto com variacoes: busca foto so do pai, nunca das variacoes", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "PAI", nome: "Pai" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          data: {
            id: 1,
            codigo: "PAI",
            nome: "Pai",
            midia: { imagens: { internas: [{ link: "https://bling.s3/foto-pai.jpg" }] } },
            variacoes: [{ id: 11, codigo: "PAI-P", variacao: { nome: "P" } }]
          }
        }
      });
    findFirst.mockResolvedValue(null);
    create
      .mockResolvedValueOnce({ id: "parent-id" })
      .mockResolvedValueOnce({ id: "var-id" });
    fetchImageBytes.mockResolvedValueOnce({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
    uploadImage.mockResolvedValueOnce({ path: "proj1/parent-id/bling.jpg", publicUrl: "https://storage/pai.jpg" });

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(1);
    expect(fetchImageBytes).toHaveBeenCalledTimes(1);
    expect(fetchImageBytes).toHaveBeenCalledWith("https://bling.s3/foto-pai.jpg");
    expect(update).toHaveBeenCalledWith({
      where: { id: "parent-id" },
      data: { aiReferenceImages: JSON.stringify(["https://storage/pai.jpg"]), aiReferenceSource: "own", imageArtDirection: null, imageArtDirectionAt: null }
    });
  });

  it("filtra fora o item de variacao listado solto (idProdutoPai), nunca reprocessa como produto", async () => {
    // Confirmado contra uma conta real: GET /produtos tambem lista variacoes
    // como itens proprios (com idProdutoPai preenchido). Sem o filtro em
    // importBlingProducts, esse item seria buscado/detalhado e reupsertado
    // aqui como se fosse um produto solto - sobrescrevendo o relationType
    // "variation" (gravado no processamento do pai) de volta pra "simple".
    blingFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { data: [{ id: 11, codigo: "PAI-P", nome: "Pai - P", idProdutoPai: 1 }] }
    });

    const summary = await importBlingProducts("proj1");

    expect(summary).toMatchObject({ created: 0, updated: 0, skipped: 0, errors: [] });
    expect(blingFetch).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("busca e importa a foto da propria variacao via GET /produtos/{id} direto (nao vem embutida no detalhe do pai)", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "PAI", nome: "Pai" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "PAI", nome: "Pai", variacoes: [{ id: 11, codigo: "PAI-P", variacao: { nome: "P" } }] } }
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          data: {
            id: 11,
            codigo: "PAI-P",
            nome: "Pai - P",
            midia: { imagens: { internas: [{ link: "https://bling.s3/foto-variacao.jpg" }] } }
          }
        }
      });
    findFirst.mockResolvedValue(null);
    create
      .mockResolvedValueOnce({ id: "parent-id" })
      .mockResolvedValueOnce({ id: "var-id" });
    fetchImageBytes.mockResolvedValueOnce({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
    uploadImage.mockResolvedValueOnce({ path: "proj1/var-id/bling.jpg", publicUrl: "https://storage/var.jpg" });

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(1);
    expect(fetchImageBytes).toHaveBeenCalledWith("https://bling.s3/foto-variacao.jpg");
    expect(update).toHaveBeenCalledWith({
      where: { id: "var-id" },
      data: { aiReferenceImages: JSON.stringify(["https://storage/var.jpg"]), aiReferenceSource: "own", imageArtDirection: null, imageArtDirectionAt: null }
    });
  });

  it("falha ao baixar a foto nao impede a importacao do produto", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NEW1", nome: "Novo" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "NEW1", nome: "Novo", midia: { imagens: { internas: [{ link: "https://bling.s3/foto.jpg" }] } } } }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "new-id" });
    fetchImageBytes.mockResolvedValueOnce(null);

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(1);
    expect(summary.errors).toEqual([]);
    expect(summary.imagesImported).toBe(0);
    expect(update).not.toHaveBeenCalled();
  });

  it("erro ao subir a foto no storage vira log, nao erro de importacao", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NEW1", nome: "Novo" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "NEW1", nome: "Novo", midia: { imagens: { internas: [{ link: "https://bling.s3/foto.jpg" }] } } } }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "new-id" });
    fetchImageBytes.mockResolvedValueOnce({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
    uploadImage.mockRejectedValueOnce(new Error("storage indisponivel"));

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(1);
    expect(summary.errors).toEqual([]);
    expect(summary.imagesImported).toBe(0);
    consoleError.mockRestore();
  });
});

// Teto de cadastros (conta cliente): o catalogo do Bling pode ser muito maior
// que o plano - o loop tem que parar no teto e dizer quantos ficaram de fora.
describe("importBlingProducts com maxNewProducts (conta cliente)", () => {
  const listaDeTres = () => {
    blingFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { data: [{ id: 1, codigo: "A" }, { id: 2, codigo: "B" }, { id: 3, codigo: "C" }] }
    });
    for (const id of [1, 2, 3]) {
      blingFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id, codigo: String.fromCharCode(64 + id), nome: `Produto ${id}` } }
      });
    }
  };

  it("para no teto e reporta quantos ficaram de fora", async () => {
    listaDeTres();
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1", { maxNewProducts: 2 });

    expect(summary.created).toBe(2);
    expect(summary.notImported).toBe(1);
    expect(summary.limitMessage).toMatch(/1 produto/);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("teto maior que o catalogo: importa tudo, sem aviso", async () => {
    listaDeTres();
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1", { maxNewProducts: 10 });

    expect(summary.created).toBe(3);
    expect(summary.notImported).toBe(0);
    expect(summary.limitMessage).toBeUndefined();
  });

  it("teto zero: nao importa nada e reporta o catalogo inteiro de fora", async () => {
    listaDeTres();
    findFirst.mockResolvedValue(null);

    const summary = await importBlingProducts("proj1", { maxNewProducts: 0 });

    expect(summary.created).toBe(0);
    expect(summary.notImported).toBe(3);
    expect(create).not.toHaveBeenCalled();
  });

  it("produto ja existente (update) nao gasta o teto", async () => {
    listaDeTres();
    findFirst.mockResolvedValue({ id: "pr1", sku: "A", blingProductId: "1", cost: null, rawSpreadsheetData: null });
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1", { maxNewProducts: 1 });

    expect(summary.created).toBe(0);
    expect(summary.updated).toBe(3);
    expect(summary.notImported).toBe(0);
  });

  it("projeto interno (sem teto): importa o catalogo inteiro", async () => {
    listaDeTres();
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(3);
    expect(summary.notImported).toBe(0);
  });
});

describe("importBlingProducts com filtro de codigos", () => {
  function listaComTres() {
    blingFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: {
        data: [
          { id: 1, codigo: "ABC-1", nome: "Produto A" },
          { id: 2, codigo: "abc-2", nome: "Produto B" },
          { id: 3, codigo: "XYZ-3", nome: "Produto C" }
        ]
      }
    });
  }

  it("so busca detalhe dos produtos cujo codigo bate com a lista (sem diferenciar maiusculas)", async () => {
    listaComTres();
    blingFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { data: { id: 1, codigo: "ABC-1", nome: "Produto A" } }
    });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1", { codes: ["abc-1"] });

    expect(summary.created).toBe(1);
    expect(summary.notFoundCodes).toEqual([]);
    // So 2 chamadas ao Bling no total: a listagem + o detalhe do unico produto
    // que bateu - Produto B e Produto C nunca tem detalhe buscado.
    expect(blingFetch).toHaveBeenCalledTimes(2);
  });

  it("codigo colado sem correspondencia entra em notFoundCodes, sem travar os demais", async () => {
    listaComTres();
    blingFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { data: { id: 2, codigo: "ABC-2", nome: "Produto B" } }
    });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1", { codes: ["ABC-2", "NAO-EXISTE"] });

    expect(summary.created).toBe(1);
    expect(summary.notFoundCodes).toEqual(["NAO-EXISTE"]);
  });

  it("sem filtro (codes ausente): importa tudo, notFoundCodes vazio", async () => {
    listaComTres();
    for (const id of [1, 2, 3]) {
      blingFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id, codigo: `COD-${id}`, nome: `Produto ${id}` } }
      });
    }
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(3);
    expect(summary.notFoundCodes).toEqual([]);
  });
});
