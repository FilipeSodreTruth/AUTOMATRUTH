import { beforeEach, describe, expect, it, vi } from "vitest";
import React, { type ReactNode } from "react";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(() => false),
  isCliente: (user: any) => user?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); })
}));

const {
  pricingRunFindFirst,
  productReviewFindMany,
  productReviewGroupBy,
  pricingProductResultFindMany
} = vi.hoisted(() => ({
  pricingRunFindFirst: vi.fn(),
  productReviewFindMany: vi.fn(),
  productReviewGroupBy: vi.fn(),
  pricingProductResultFindMany: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingRun: { findFirst: pricingRunFindFirst },
    productReview: {
      findMany: productReviewFindMany,
      groupBy: productReviewGroupBy
    },
    pricingProductResult: { findMany: pricingProductResultFindMany }
  }
}));

import PricingPage from "@/app/precificacao/page";
import { MlPricingPanel } from "@/components/MlPricingPanel";
import { ShopeePricingPanel } from "@/components/ShopeePricingPanel";
import { TikTokPricingPanel } from "@/components/TikTokPricingPanel";
import { buildPricingCardItems, resolveManualPricesPayload, type AguardandoCardProduct } from "@/lib/pricing-cards";
import { PricingCompetitorSetQueue } from "@/components/PricingCompetitorSetQueue";
import { PricingExtensionInstall } from "@/components/PricingExtensionInstall";
import { PricingImportForm } from "@/components/PricingImportForm";
import { getCurrentProject } from "@/lib/project-context";
import { toCompetitorSummary } from "@/lib/pricing-competitor-view";
import { getSessionUser } from "@/lib/session";

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.mocked(getSessionUser).mockResolvedValue({
    id: "u1",
    email: "u@x",
    name: null,
    role: "operador",
    theme: null,
    clientAccountId: null
  });
  vi.mocked(getCurrentProject).mockResolvedValue({ id: "project-1" } as any);
  pricingRunFindFirst.mockResolvedValue(null);
  productReviewFindMany.mockResolvedValue([]);
  productReviewGroupBy.mockResolvedValue([]);
  // .mockClear() e essencial aqui (diferente dos outros mocks acima, que so
  // usam toHaveBeenCalledWith): o teste "nao consulta pricingProductResult
  // quando nao ha produto elegivel" usa .not.toHaveBeenCalled(), que falha
  // se uma chamada de um teste anterior no mesmo arquivo ficar no historico.
  pricingProductResultFindMany.mockClear();
  pricingProductResultFindMany.mockResolvedValue([]);
});

describe("fila de concorrentes da pagina de precificacao", () => {
  it.each([
    { marketplace: "mercado_livre", component: MlPricingPanel },
    { marketplace: "shopee", component: ShopeePricingPanel },
    { marketplace: "tiktok", component: TikTokPricingPanel }
  ])("reflete custo alterado no cadastro em resultado ja precificado no $marketplace", async ({ marketplace, component }) => {
    const saved = { ...manualModeResult(), productReviewId: "review-1",
      productReview: { ...manualModeResult().productReview, cost: 28.25 } };
    productReviewFindMany.mockResolvedValue([{ id: "review-1", sku: "SKU-1", originalName: "Produto",
      price: 79.9, cost: 28.25, rawSpreadsheetData: '{"Custo":28.25}' }]);
    pricingProductResultFindMany.mockResolvedValue([saved]);
    const page = await PricingPage({ searchParams: Promise.resolve({ marketplace }) });
    const panel = findElement(page, component) as React.ReactElement<{ decidedResults: { cost: number; costChanged: boolean; suggestedPrice: number }[] }>;
    expect(panel.props.decidedResults[0]).toMatchObject({ cost: 28.25, costChanged: true, suggestedPrice: 120 });
    expect(saved.cost).toBe(50);
  });

  it.each([
    { marketplace: "mercado_livre", component: MlPricingPanel },
    { marketplace: "shopee", component: ShopeePricingPanel },
    { marketplace: "tiktok", component: TikTokPricingPanel }
  ])("mostra o custo atualizado apos tentativa sem custo no $marketplace", async ({ marketplace, component }) => {
    const failed = {
      ...manualModeResult(), productReviewId: "review-1", cost: 0,
      status: "error", suggestedPrice: null,
      error: "Sem custo valido. Defina o custo no card do produto, na tela do produto ou no Bling.",
      categoryStatus: "suggested"
    };
    pricingRunFindFirst.mockResolvedValue({ ...latestRun(), results: [failed] });
    productReviewFindMany.mockResolvedValue([
      { id: "review-1", sku: "SC0004", originalName: "Mochila", price: 79.9,
        rawSpreadsheetData: JSON.stringify({ Custo: "28,25" }), ownImages: null }
    ]);
    pricingProductResultFindMany.mockResolvedValue([failed]);

    const page = await PricingPage({ searchParams: Promise.resolve({ marketplace }) });
    const panel = findElement(page, component) as React.ReactElement<{
      manualPricingProducts: AguardandoCardProduct[];
      decidedResults: typeof failed[];
    }>;
    const items = buildPricingCardItems(panel.props.manualPricingProducts, panel.props.decidedResults);
    expect(items).toEqual([{
      kind: "aguardando",
      product: { id: "review-1", sku: "SC0004", name: "Mochila", cost: 28.25, defaultPrice: 79.9, thumbnail: null }
    }]);
    expect(resolveManualPricesPayload({
      selectedIds: ["review-1"], products: panel.props.manualPricingProducts,
      decidedResults: panel.props.decidedResults, manualPrices: { "review-1": "45" }
    })).toEqual({ ok: true, payload: { "review-1": 45 } });
    // O historico da tentativa original continua intacto.
    expect(failed.cost).toBe(0);
    expect(failed.status).toBe("error");
  });

  it("preserva cotacao manual sem custo e falha de cotacao com custo valido", async () => {
    const manual = { ...manualModeResult(), productReviewId: "review-1", cost: null };
    const failedQuote = { ...manualModeResult(), id: "failed-quote", productReviewId: "review-2",
      status: "error", suggestedPrice: null, error: "Cotação ML incompleta." };
    const failedManualQuote = { ...failedQuote, id: "failed-manual", productReviewId: "review-3", cost: null };
    productReviewFindMany.mockResolvedValue([
      { id: "review-1", originalName: "Manual", price: 79.9, rawSpreadsheetData: "{}" },
      { id: "review-2", originalName: "Falhou", price: 79.9, rawSpreadsheetData: '{"Custo":50}' },
      { id: "review-3", originalName: "Manual sem custo", price: 79.9, rawSpreadsheetData: '{}' }
    ]);
    pricingProductResultFindMany.mockResolvedValue([manual, failedQuote, failedManualQuote]);
    const page = await PricingPage({ searchParams: Promise.resolve({}) });
    const panel = findElement(page, MlPricingPanel) as React.ReactElement<{ decidedResults: { id: string }[] }>;
    expect(panel.props.decidedResults.map(result => result.id)).toEqual([manual.id, failedQuote.id, failedManualQuote.id]);
  });

  it("compoe as regras e a lista de cards num unico MlPricingPanel, com a ultima decisao por produto", async () => {
    // Antes da fusao (Tarefa 5), "regras" (MlPricingPanel) e "workspace"
    // (PricingWorkspace) eram dois componentes separados, e o teste checava
    // a ordem entre eles - agora sao o mesmo componente, entao so resta
    // confirmar que ele aparece e recebe a ultima decisao por produto em
    // `decidedResults` (aqui vazia, ja que a rodada mockada nao tem
    // resultado elegivel em pricingProductResultFindMany).
    pricingRunFindFirst.mockResolvedValue(latestRun());
    const page = await PricingPage({ searchParams: Promise.resolve({}) });
    const order = componentOrder(page);
    const panel = findElement(page, MlPricingPanel) as React.ReactElement<{
      decidedResults?: unknown[];
    }> | undefined;

    expect(order).toContain(MlPricingPanel);
    expect(panel?.props.decidedResults).toEqual([]);
  });

  it("mantem importacao avulsa depois do painel de precificacao sem fila vertical", async () => {
    pricingRunFindFirst.mockResolvedValue(latestRun());
    const page = await PricingPage({ searchParams: Promise.resolve({}) });
    const order = componentOrder(page);

    expect(order.indexOf(MlPricingPanel)).toBeLessThan(
      order.indexOf(PricingImportForm)
    );
    expect(order).not.toContain(PricingCompetitorSetQueue);
  });

  it("exibe o acesso de instalacao da extensao apenas com projeto aberto", async () => {
    const withProject = await PricingPage({ searchParams: Promise.resolve({}) });
    expect(componentOrder(withProject)).toContain(PricingExtensionInstall);

    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const withoutProject = await PricingPage({ searchParams: Promise.resolve({}) });
    expect(componentOrder(withoutProject)).not.toContain(PricingExtensionInstall);
  });

  it("consulta pais explicitos e relationType nulo, excluindo somente variation", async () => {
    await PricingPage({ searchParams: Promise.resolve({}) });

    expect(productReviewFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        projectId: "project-1",
        OR: [
          { relationType: null },
          { relationType: { not: "variation" } }
        ]
      }
    }));
  });

  it("valida o handoff e seleciona no painel ML o produto do projeto atual", async () => {
    productReviewFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        id: "review-1",
        sku: "SKU-1",
        originalName: "Finalista",
        price: 79.9,
        rawSpreadsheetData: JSON.stringify({ Custo: 42.5 })
      }]);

    const page = await PricingPage({
      searchParams: Promise.resolve({ project: "project-1", product: "review-1" })
    });
    const panel = findElement(page, MlPricingPanel) as React.ReactElement<{
      focusedProductId?: string;
    }>;

    expect(panel.props.focusedProductId).toBe("review-1");
  });

  it("rejeita handoff de outro projeto ou produto fora do escopo", async () => {
    await expect(PricingPage({
      searchParams: Promise.resolve({ project: "project-2", product: "review-1" })
    })).rejects.toThrow("NEXT_NOT_FOUND");

    productReviewFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    await expect(PricingPage({
      searchParams: Promise.resolve({ project: "project-1", product: "review-de-outro-projeto" })
    })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("rejeita handoff parcial ou desviado para outro marketplace", async () => {
    await expect(PricingPage({
      searchParams: Promise.resolve({ project: "project-1" })
    })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(PricingPage({
      searchParams: Promise.resolve({ product: "review-1" })
    })).rejects.toThrow("NEXT_NOT_FOUND");
    productReviewFindMany.mockResolvedValueOnce([{
      id: "review-1",
      sku: "SKU-1",
      originalName: "Finalista",
      price: 79.9,
      rawSpreadsheetData: JSON.stringify({ Custo: 42.5 })
    }]);
    await expect(PricingPage({
      searchParams: Promise.resolve({
        marketplace: "shopee",
        project: "project-1",
        product: "review-1"
      })
    })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("nao reseta imposto/encargo extra/frete pro hardcoded quando a ultima rodada foi 100% manual (desiredMarginPercent null em todos os resultados)", async () => {
    pricingRunFindFirst.mockResolvedValue({
      ...latestRun(),
      sellerReputation: "amarelo",
      results: [manualModeResult()]
    });

    const page = await PricingPage({ searchParams: Promise.resolve({}) });
    const panel = findElement(page, MlPricingPanel) as React.ReactElement<{
      defaults?: Record<string, unknown>;
    }>;

    // Modo manual persiste desiredMarginPercent null de proposito (nao ha
    // margem alvo pra reaproveitar), mas taxPercent/extraPercent/
    // extraFixedFee/buyerFreeShipping sao preenchidos igual ao modo margem -
    // uma rodada 100% manual nao pode fazer esses campos silenciosamente
    // voltar pro hardcoded 0%/pago.
    expect(panel?.props.defaults).toMatchObject({
      marginPercent: null,
      taxPercent: 8,
      extraPercent: 2,
      extraFixedFee: 3,
      buyerFreeShipping: true,
      reputation: "amarelo"
    });
  });

  it("monta a media SSR com a mesma elegibilidade do fluxo concluido", () => {
    const summary = toCompetitorSummary({
      id: "product-1",
      originalName: "Produto",
      sku: null,
      competitorSetAsRoot: {
        status: "active",
        refreshFlowId: "flow-new",
        refreshExpectedCount: 2,
        refreshCompletedCount: 2,
        lastRefreshedAt: new Date("2026-07-25T12:00:00.000Z"),
        updatedAt: new Date("2026-07-25T12:00:00.000Z"),
        selections: [
          {
            id: "current",
            mlItemId: "MLB1",
            sellerId: null,
            catalogProductId: null,
            title: "Atual",
            permalink: "https://produto.mercadolivre.com.br/MLB-1",
            imageUrl: null,
            isActive: true,
            lastCapturedPrice: 125,
            lastCapturedAt: new Date("2026-07-25T12:00:00.000Z"),
            lastCaptureStatus: "updated",
            refreshFlowId: "flow-new",
            lastRefreshFlowId: "flow-new",
            updatedAt: new Date("2026-07-25T12:00:00.000Z")
          },
          {
            id: "old",
            mlItemId: "MLB2",
            sellerId: null,
            catalogProductId: null,
            title: "Antigo",
            permalink: "https://produto.mercadolivre.com.br/MLB-2",
            imageUrl: null,
            isActive: true,
            lastCapturedPrice: 999,
            lastCapturedAt: new Date("2026-07-24T12:00:00.000Z"),
            lastCaptureStatus: "updated",
            refreshFlowId: "flow-new",
            lastRefreshFlowId: "flow-old",
            updatedAt: new Date("2026-07-25T12:00:00.000Z")
          }
        ]
      }
    } as any);

    expect(summary.competitorSet.capturedAverage).toBe(125);
    expect(summary.competitorSet.hasSuccessfulRefresh).toBe(true);
  });

  it("busca a ultima decisao por produto com distinct, restrita ao projeto e marketplace atuais", async () => {
    // 1a chamada de productReviewFindMany e a de competitorProducts, 2a e a
    // de pricingProducts (fonte de eligibleProductIds) - ver ordem no
    // proprio page.tsx.
    productReviewFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        id: "review-1",
        sku: "SKU-1",
        originalName: "Produto",
        price: 79.9,
        rawSpreadsheetData: JSON.stringify({ Custo: 42.5 }),
        ownImages: null
      }]);

    await PricingPage({ searchParams: Promise.resolve({}) });

    expect(pricingProductResultFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        productReviewId: { in: ["review-1"] },
        pricingRun: { projectId: "project-1", marketplace: "mercado_livre" }
      }),
      orderBy: { createdAt: "desc" },
      distinct: ["productReviewId"]
    }));
  });

  it("nao consulta pricingProductResult quando nao ha produto elegivel", async () => {
    productReviewFindMany.mockResolvedValueOnce([]);

    await PricingPage({ searchParams: Promise.resolve({}) });

    expect(pricingProductResultFindMany).not.toHaveBeenCalled();
  });
});

function latestRun() {
  return {
    id: "run-1",
    name: "Rodada ML",
    createdAt: new Date("2026-07-28T12:00:00.000Z"),
    totalRows: 0,
    okRows: 0,
    errorRows: 0,
    sellerType: null,
    results: []
  };
}

// Formato de um resultado gerado em modo preco manual: desiredMarginPercent
// e null de proposito (sem margem alvo), mas taxPercent/extraPercent/
// extraFixedFee/buyerFreeShipping sao preenchidos igual ao modo margem.
function manualModeResult() {
  return {
    id: "result-1",
    rowNumber: 1,
    createdAt: new Date("2026-07-28T12:00:00.000Z"),
    productReviewId: "product-1",
    productName: "Produto manual",
    sku: "SKU-1",
    status: "ok",
    error: null,
    cost: 50,
    suggestedPrice: 120,
    desiredMarginPercent: null,
    taxPercent: 8,
    extraPercent: 2,
    extraFixedFee: 3,
    buyerFreeShipping: true,
    marketplaceFeeAmount: 20,
    shippingCostAmount: 0,
    competitorAverage: null,
    competitorCount: 0,
    competitivenessStatus: null,
    categoryId: "MLB123",
    categoryName: "Categoria",
    currentPrice: null,
    competitorMin: null,
    competitorMax: null,
    marketplaceFeePercent: 12,
    fixedFeeAmount: 0,
    listingTypeId: "gold_special",
    competitors: [],
    scenarios: [],
    productReview: {
      blingProductId: "100",
      ownImages: null,
      marketplacePriceApprovals: []
    }
  };
}

function componentOrder(node: ReactNode): unknown[] {
  if (!React.isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode };
  return [
    node.type,
    ...React.Children.toArray(props.children).flatMap(componentOrder)
  ];
}

function findElement(node: ReactNode, type: unknown): ReactNode | undefined {
  if (!React.isValidElement(node)) return undefined;
  if (node.type === type) return node;
  const props = node.props as { children?: ReactNode };
  for (const child of React.Children.toArray(props.children)) {
    const found = findElement(child, type);
    if (found) return found;
  }
  return undefined;
}
