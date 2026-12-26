// @vitest-environment happy-dom

import React, { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAllSelectionsForTests } from "@/lib/selection-storage";

const {
  pricingRunFindFirst,
  productReviewFindMany,
  productReviewGroupBy,
  marketplaceConfigFindUnique,
  pricingProductResultFindMany,
  routerRefresh
} = vi.hoisted(() => ({
  pricingRunFindFirst: vi.fn(),
  productReviewFindMany: vi.fn(),
  productReviewGroupBy: vi.fn(),
  marketplaceConfigFindUnique: vi.fn(),
  pricingProductResultFindMany: vi.fn(),
  routerRefresh: vi.fn()
}));

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(() => false),
  isCliente: (user: any) => user?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ refresh: routerRefresh })
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingRun: { findFirst: pricingRunFindFirst },
    productReview: {
      findMany: productReviewFindMany,
      groupBy: productReviewGroupBy
    },
    projectMarketplaceConfig: { findUnique: marketplaceConfigFindUnique },
    pricingProductResult: { findMany: pricingProductResultFindMany }
  }
}));

import { MultiPublisher } from "@/components/pricing/MultiPublisher";
import PricingPage from "@/app/precificacao/page";
import { BlingPricePublisher } from "@/components/BlingPricePublisher";
import { MlPricingPanel } from "@/components/MlPricingPanel";
import { PricingCompetitorSetQueue } from "@/components/PricingCompetitorSetQueue";
import { PricingMarketplaceTabs } from "@/components/PricingMarketplaceTabs";
import {
  PricingDecisionTable,
  type PricingDecisionResult
} from "@/components/PricingDecisionTable";
import {
  filterWorkspaceResults,
  type PricingWorkspaceResult
} from "@/components/pricing/PricingWorkspace";
import { MlCategoryConfirmation } from "@/components/pricing/MlCategoryConfirmation";
import { MlMarketPosition } from "@/components/pricing/MlMarketPosition";
import type { PricingCompetitorSetData } from "@/components/PricingCompetitorSetPanel";
import { ShopeePricingPanel } from "@/components/ShopeePricingPanel";
import type { ShopeePricingTableResult } from "@/components/ShopeePricingTable";
import { TikTokPricingPanel } from "@/components/TikTokPricingPanel";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

function hasComponent(node: ReactNode, component: unknown): boolean {
  if (!React.isValidElement(node)) return false;
  if (node.type === component) return true;
  const props = node.props as { children?: ReactNode };
  return React.Children.toArray(props.children).some((child) =>
    hasComponent(child, component)
  );
}

function findComponent(
  node: ReactNode,
  component: unknown
): React.ReactElement | null {
  if (!React.isValidElement(node)) return null;
  if (node.type === component) return node;
  const props = node.props as { children?: ReactNode };
  for (const child of React.Children.toArray(props.children)) {
    const found = findComponent(child, component);
    if (found) return found;
  }
  return null;
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function jsonResponse(
  data: Record<string, unknown>,
  ok = true
): Pick<Response, "ok" | "json"> {
  return {
    ok,
    json: async () => data
  };
}

function publisherSelection(
  approvalId: string,
  productReviewId: string
) {
  return { approvalId, productReviewId };
}

function generateButton(container: HTMLElement): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button"))
    .find((candidate) =>
      candidate.textContent?.includes("Gerar precificação Shopee")
    );
  if (!button) throw new Error("Botão de geração Shopee não encontrado.");
  return button;
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function changeInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function shopeeResult(
  patch: Partial<ShopeePricingTableResult> = {}
): ShopeePricingTableResult {
  return {
    id: "result-1",
    productReviewId: "product-1",
    productName: "Produto Shopee",
    sku: "SKU-1",
    cost: 50,
    suggestedPrice: 100,
    marketplaceFeeAmount: 14,
    fixedFeeAmount: 20,
    shippingCostAmount: 0,
    taxPercent: 5,
    extraPercent: 1,
    extraFixedFee: 2,
    rawMarketplaceFee: JSON.stringify({
      percentBps: 1400,
      percentFeeCents: 1400,
      fixedFeeCents: 2000,
      cpfExtraCents: 100,
      totalFeeCents: 3500,
      pixSubsidyBps: 500
    }),
    productReview: {
      blingProductId: "bling-1",
      marketplacePriceApprovals: []
    },
    ...patch
  };
}

function mlResult(
  patch: Partial<PricingDecisionResult> = {}
): PricingDecisionResult {
  return {
    id: "ml-result-1",
    productReviewId: "ml-parent-1",
    productName: "Produto ML",
    sku: "ML-1",
    status: "ok",
    error: null,
    cost: 50,
    suggestedPrice: 150,
    marketplaceFeeAmount: 20,
    shippingCostAmount: 12,
    competitorAverage: 155,
    competitorCount: 1,
    desiredMarginPercent: 20,
    competitivenessStatus: "competitivo",
    categoryName: "Categoria",
    categoryId: "MLB123",
    currentPrice: 150,
    competitorMin: 140,
    competitorMax: 160,
    marketplaceFeePercent: 12,
    fixedFeeAmount: 0,
    buyerFreeShipping: false,
    listingTypeId: "gold_special",
    competitors: [],
    productReview: {
      blingProductId: "100",
      marketplacePriceApprovals: []
    },
    scenarios: [{
      id: "scenario-ml-1",
      listingTypeId: "gold_special",
      suggestedPrice: 150,
      marketplaceFeePercent: 12,
      marketplaceFeeAmount: 20,
      fixedFeeAmount: 0,
      shippingCostAmount: 12,
      taxAmount: 0,
      extraFeeAmount: 0,
      netReceivable: 118,
      netProfit: 68,
      netMarginPercent: 45.33,
      buyerShippingStatus: "paid_by_buyer",
      quoteConfidence: "official",
      missingContext: null
    }],
    ...patch
  };
}

function workspaceResult(
  patch: Partial<PricingWorkspaceResult> = {}
): PricingWorkspaceResult {
  return {
    ...mlResult(),
    categoryStatus: "confirmed_listing",
    categoryPath: null,
    categorySuggestions: null,
    categoryConfirmedAt: "2026-07-28T12:00:00.000Z",
    categoryRevision: 1,
    variationCount: 0,
    ...patch
  };
}

function competitorSet(
  prices: Array<number | null> = [24.9, 25.9, 27.9, 27.9, 28.9, 31.9]
): PricingCompetitorSetData {
  return {
    rootProductId: "ml-parent-1",
    rootProductName: "Produto ML",
    status: "active",
    lastRefreshedAt: "2026-07-28T12:00:00.000Z",
    version: "v1",
    hasSuccessfulRefresh: true,
    activeCount: prices.length,
    capturedAverage: 27.9,
    selections: prices.map((price, index) => ({
      id: `selection-${index}`,
      mlItemId: `MLB${index}`,
      sellerId: null,
      catalogProductId: null,
      title: `Concorrente ${index}`,
      permalink: `https://produto.mercadolivre.com.br/MLB-${index}`,
      imageUrl: null,
      isActive: true,
      lastCapturedPrice: price,
      lastCapturedAt: "2026-07-28T12:00:00.000Z",
      lastCaptureStatus: price == null ? "failed" : "success"
    }))
  };
}

// buildPricingCardItems (lib/pricing-cards.ts) so um card "decidido" por
// productReviewId que TAMBEM aparece em manualPricingProducts (o merge e
// feito iterando manualPricingProducts, nao decidedResults) - nos testes que
// montam MlPricingPanel direto (fora de app/precificacao/page.tsx, onde
// manualPricingProducts sempre inclui todo elegivel) precisa desse stub pra
// cada productReviewId presente em decidedResults, senao o card correspondente
// simplesmente nao aparece na lista.
function manualStubFor(
  results: Array<{ productReviewId?: string | null }>
) {
  const ids = new Set(
    results
      .map((result) => result.productReviewId)
      .filter((id): id is string => Boolean(id))
  );
  return [...ids].map((id) => ({
    id,
    sku: null,
    name: "",
    cost: null,
    defaultPrice: null,
    thumbnail: null
  }));
}

describe("interface de precificacao por marketplace", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("React", React);
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    // MlPricingPanel persiste a selecao de checkboxes em memoria (modulo JS,
    // nao sessionStorage - ver lib/selection-storage.ts) com a mesma chave
    // pra qualquer teste com projectId "project-1" - sem limpar aqui, a
    // selecao clicada num teste "vaza" pro proximo teste que monta outro
    // painel com o mesmo projectId.
    window.sessionStorage.clear();
    clearAllSelectionsForTests();

    vi.mocked(getSessionUser).mockResolvedValue({
      id: "u1",
      email: "u@example.com",
      name: null,
      role: "operador",
      theme: null,
      clientAccountId: null
    });
    vi.mocked(getCurrentProject).mockResolvedValue({ id: "project-1" } as never);
    pricingRunFindFirst.mockReset();
    pricingRunFindFirst.mockResolvedValue(null);
    productReviewFindMany.mockReset();
    productReviewFindMany.mockResolvedValue([]);
    productReviewGroupBy.mockReset();
    productReviewGroupBy.mockResolvedValue([]);
    marketplaceConfigFindUnique.mockReset();
    marketplaceConfigFindUnique.mockResolvedValue({
      sellerType: "cnpj"
    });
    pricingProductResultFindMany.mockReset();
    pricingProductResultFindMany.mockResolvedValue([]);
    routerRefresh.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("oferece links para Mercado Livre, Shopee e TikTok Shop e marca a aba ativa", async () => {
    await act(async () => {
      root.render(createElement(PricingMarketplaceTabs, { active: "shopee" }));
    });

    const links = Array.from(container.querySelectorAll("a"));
    expect(links.map((link) => [link.textContent, link.getAttribute("href")]))
      .toEqual([
        ["Mercado Livre", "/precificacao?marketplace=mercado_livre"],
        ["Shopee", "/precificacao?marketplace=shopee"],
        ["TikTok Shop", "/precificacao?marketplace=tiktok"]
      ]);
    expect(links[1].getAttribute("aria-current")).toBe("page");
    expect(links[0].getAttribute("aria-current")).toBeNull();
    expect(links[2].getAttribute("aria-current")).toBeNull();
  });

  it("mantem reputacao imposto taxas extras e margem editaveis na rodada ML", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      priced: 1,
      skipped: 0,
      failed: 0
    }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null }
        ],
        decidedResults: [],
        competitorProducts: []
      }));
    });

    await act(async () => {
      const checkbox = container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      );
      checkbox?.click();
    });

    function control(labelText: string) {
      const label = Array.from(container.querySelectorAll("label"))
        .find((candidate) => candidate.textContent?.includes(labelText));
      return label?.querySelector("input, select") as
        HTMLInputElement | HTMLSelectElement | null;
    }
    const margin = control("Margem %") as HTMLInputElement;
    const tax = control("Imposto %") as HTMLInputElement;
    const extraPercent = control("Encargo extra %") as HTMLInputElement;
    const extraFixed = control("Encargo extra R$") as HTMLInputElement;
    const reputation = control("Reputação") as HTMLSelectElement;
    const shippingType = control("Tipo de envio") as HTMLSelectElement;
    const listingType = control("Tipo de anúncio") as HTMLSelectElement;
    expect([margin, tax, extraPercent, extraFixed, reputation, shippingType, listingType].every(Boolean))
      .toBe(true);
    expect(shippingType.value).toBe("pago");
    expect(listingType.value).toBe("gold_pro");

    await act(async () => {
      changeInput(margin, "25");
      changeInput(tax, "7");
      changeInput(extraPercent, "1,5");
      changeInput(extraFixed, "2,75");
      reputation.value = "amarelo";
      reputation.dispatchEvent(new Event("change", { bubbles: true }));
      shippingType.value = "gratis";
      shippingType.dispatchEvent(new Event("change", { bubbles: true }));
      listingType.value = "gold_special";
      listingType.dispatchEvent(new Event("change", { bubbles: true }));
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Gerar precificação"))
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/generate-ml-prices",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          productReviewIds: ["p1"],
          taxPercent: 7,
          extraPercent: 1.5,
          extraFixedFee: 2.75,
          reputation: "amarelo",
          buyerFreeShipping: true,
          listingTypeId: "gold_special",
          marginPercent: 25
        })
      })
    );
  });

  it("handoff abre a grade manual e foca/rola ate o card do finalista validado (fix round 1, achado Important #4)", async () => {
    // Restaura o comportamento do ManualPriceGrid antigo (scrollIntoView +
    // foco no campo de valor desejado + realce visual), perdido na fusao
    // com o workspace e devolvido aqui via ref/aria-current no
    // AguardandoMlCard. happy-dom nao implementa scrollIntoView por
    // padrao (igual jsdom) - stub explicito pra poder espionar a chamada.
    const scrollIntoViewSpy = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;
    try {
      await act(async () => {
        root.render(createElement(MlPricingPanel, {
          projectId: "project-1",
          focusedProductId: "p2",
          manualPricingProducts: [
            { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null },
            { id: "p2", sku: "SKU2", name: "Finalista", cost: 30, defaultPrice: 49.9, thumbnail: null }
          ],
          decidedResults: [],
          competitorProducts: []
        }));
        await flushPromises();
      });

      const focused = container.querySelector<HTMLInputElement>('[aria-label="Valor desejado de Finalista"]');
      expect(focused).not.toBeNull();
      expect(focused?.value).toBe("49.9");
      expect(document.activeElement).toBe(focused);
      expect(focused?.closest('[aria-current="true"]')).not.toBeNull();
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });

      // O outro card (nao focado) nao ganha o mesmo realce.
      const otherCard = container.querySelector(
        '[aria-label="Valor desejado de Produto 1"]'
      )?.closest(".rounded-card");
      expect(otherCard?.getAttribute("aria-current")).toBeNull();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("modo manual usa o preco padrao pre-preenchido pra linhas nao editadas", async () => {
    // A grade mostra o preco padrao (atual/sugerido) ja preenchido no input
    // de cada produto - se o usuario nao mexer na linha, o envio precisa
    // usar esse mesmo preco visivel na tela, nao descartar o produto.
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      total: 2,
      runId: "run-manual-1"
    }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null },
          { id: "p2", sku: "SKU2", name: "Produto 2", cost: 30, defaultPrice: 49.9, thumbnail: null }
        ],
        decidedResults: [],
        competitorProducts: []
      }));
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Por valor desejado"))
        ?.click();
    });

    const price1Input = document.querySelector(
      '[aria-label="Valor desejado de Produto 1"]'
    ) as HTMLInputElement;
    expect(price1Input.value).toBe("79.9");

    // O checkbox de cada card, nos estados aguardando/decidido-nao-aprovado,
    // seleciona pra geracao - precisa marcar os dois antes de gerar (um
    // act() por clique pra cada card refletir seu novo `checked` antes do
    // proximo clique - controlado pelo React).
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 2 para gerar precificação"]'
      )?.click();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Gerar precificação"))
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/generate-ml-prices",
      expect.objectContaining({
        method: "POST",
        body: expect.any(String)
      })
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({
      productReviewIds: ["p1", "p2"],
      mode: "manual",
      manualPrices: { p1: 79.9, p2: 49.9 }
    });
  });

  it("modo manual sem nenhum preco valido (nem digitado nem padrao) bloqueia o envio", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: null, thumbnail: null }
        ],
        decidedResults: [],
        competitorProducts: []
      }));
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Por valor desejado"))
        ?.click();
    });

    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Gerar precificação"))
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Nenhum valor desejado válido informado.");
  });

  it("modo manual bloqueia card decidido selecionado em vez de usar um preco que o operador nunca viu (revisao final, achado Important #2)", async () => {
    // O input "Valor desejado (líquido)" so existe no card AGUARDANDO. A
    // versao antiga de buildManualPricesPayload iterava TODO
    // manualPricingProducts - que inclui tambem os produtos ja decididos - e
    // caia no defaultPrice deles (preco bruto da planilha, sem relacao com a
    // decisao atual), criando uma PricingProductResult nova com um preco que
    // nunca apareceu na tela. Agora isso e erro explicito.
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const results = [workspaceResult({ productName: "Produto ML", categoryStatus: "suggested" })];
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        // Mesmo id do productReviewId da decisao: e assim que o produto
        // decidido continua presente em manualPricingProducts.
        manualPricingProducts: [
          { id: "ml-parent-1", sku: "ML-1", name: "Produto ML", cost: 50, defaultPrice: 999.9, thumbnail: null }
        ],
        decidedResults: results,
        competitorProducts: []
      }));
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Por valor desejado"))
        ?.click();
    });
    // O filtro padrao e "Aguardando" e esse produto ja esta decidido.
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    // O card decidido nao expoe campo de valor desejado nenhum.
    expect(container.querySelector('[aria-label="Valor desejado de Produto ML"]')).toBeNull();

    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto ML para gerar precificação"]'
      )?.click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Gerar precificação"))
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Produto ML");
    expect(container.textContent).toContain('Valor desejado (líquido)');
    expect(container.textContent).toContain("Por margem");
  });

  it("salva o custo do card decidido ML no productReviewId certo (revisao final, achado Important #3)", async () => {
    // Paridade com Shopee/TikTok: o card decidido do ML nao tinha custo
    // editavel (so texto), e saveCost ainda relia editedCosts[productId]
    // internamente - o mesmo bug de key-space ja corrigido nos outros dois
    // paineis. Prova: editar o custo do card decidido dispara o PUT no
    // productReviewId (nao no id do PricingProductResult) com o valor certo.
    const results = [workspaceResult({ productName: "Produto ML", categoryStatus: "suggested" })];
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results,
        competitorProducts: []
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const cost = container.querySelector(
      'input[aria-label="Custo de Produto ML"]'
    ) as HTMLInputElement;
    // mlResult() traz cost 50 pre-preenchido no input do card decidido.
    expect(cost.value).toBe("50");
    await act(async () => {
      changeInput(cost, "65,00");
      // React 17+ delega onBlur via "focusout" (nao o "blur" nativo, que nao
      // borbulha) - disparar "blur" direto nao aciona o handler sintetico.
      cost.dispatchEvent(new Event("focusout", { bubbles: true }));
      await flushPromises();
    });

    // workspaceResult() default tem productReviewId "ml-parent-1" e id
    // "ml-result-1" - o PUT tem que usar o productReviewId, nunca o result.id.
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/products/ml-parent-1/cost",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ cost: 65 })
      })
    );
  });

  it("TikTok Shop: modo manual usa o preco padrao pre-preenchido pra linhas nao editadas", async () => {
    // Mesmo bug do ML corrigido aqui: a grade ja mostra o preco padrao
    // (atual/sugerido) no input, entao nao mexer na linha precisa enviar
    // esse mesmo preco, nao descartar o produto do payload.
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      priced: 2,
      skipped: 0,
      failed: 0,
      runId: "run-manual-tiktok-1"
    }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(TikTokPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null },
          { id: "p2", sku: "SKU2", name: "Produto 2", cost: 30, defaultPrice: 49.9, thumbnail: null }
        ],
        decidedResults: []
      }));
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Por valor desejado"))
        ?.click();
    });

    const price1Input = document.querySelector(
      '[aria-label="Valor desejado de Produto 1"]'
    ) as HTMLInputElement;
    expect(price1Input.value).toBe("79.9");

    // O checkbox de cada card, nos estados aguardando/decidido-nao-aprovado,
    // seleciona pra geracao - precisa marcar os dois antes de gerar (um
    // act() por clique pra cada card refletir seu novo `checked` antes do
    // proximo clique - controlado pelo React).
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 2 para gerar precificação"]'
      )?.click();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Gerar precificação"))
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/generate-tiktok-prices",
      expect.objectContaining({
        method: "POST",
        body: expect.any(String)
      })
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({
      productReviewIds: ["p1", "p2"],
      mode: "manual",
      manualPrices: { p1: 79.9, p2: 49.9 }
    });
  });

  it("TikTok Shop: modo manual sem nenhum preco valido (nem digitado nem padrao) bloqueia o envio", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(TikTokPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: null, thumbnail: null }
        ],
        decidedResults: []
      }));
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Por valor desejado"))
        ?.click();
    });

    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Gerar precificação"))
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Nenhum valor desejado válido informado.");
  });

  it("preenche margem, imposto, encargos e reputacao com os valores da ultima rodada", async () => {
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        defaults: {
          marginPercent: 25,
          taxPercent: 7,
          extraPercent: 1.5,
          extraFixedFee: 2.75,
          reputation: "amarelo",
          buyerFreeShipping: true
        },
        manualPricingProducts: [],
        decidedResults: [],
        competitorProducts: []
      }));
    });

    function control(labelText: string) {
      const label = Array.from(container.querySelectorAll("label"))
        .find((candidate) => candidate.textContent?.includes(labelText));
      return label?.querySelector("input, select") as
        HTMLInputElement | HTMLSelectElement | null;
    }
    expect((control("Margem %") as HTMLInputElement).value).toBe("25");
    expect((control("Imposto %") as HTMLInputElement).value).toBe("7");
    expect((control("Encargo extra %") as HTMLInputElement).value).toBe("1.5");
    expect((control("Encargo extra R$") as HTMLInputElement).value).toBe("2.75");
    expect((control("Reputação") as HTMLSelectElement).value).toBe("amarelo");
    expect((control("Tipo de envio") as HTMLSelectElement).value).toBe("gratis");
  });

  it("volta pro padrao 20%/0%/pago pelo comprador sem uma rodada anterior", async () => {
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [],
        decidedResults: [],
        competitorProducts: []
      }));
    });

    function control(labelText: string) {
      const label = Array.from(container.querySelectorAll("label"))
        .find((candidate) => candidate.textContent?.includes(labelText));
      return label?.querySelector("input, select") as
        HTMLInputElement | HTMLSelectElement | null;
    }
    expect((control("Margem %") as HTMLInputElement).value).toBe("20");
    expect((control("Imposto %") as HTMLInputElement).value).toBe("0");
    expect((control("Reputação") as HTMLSelectElement).value).toBe("verde");
    expect((control("Tipo de envio") as HTMLSelectElement).value).toBe("pago");
  });

  it("acompanha o progresso da rodada ML via poll ate a mensagem final", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, total: 3, runId: "run-poll-1" }))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        status: "processing",
        totalRows: 3,
        processedRows: 0,
        okRows: 0,
        errorRows: 0
      }))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        status: "completed",
        totalRows: 3,
        processedRows: 3,
        okRows: 2,
        errorRows: 0,
        skippedRows: 1
      }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null }
        ],
        decidedResults: [],
        competitorProducts: []
      }));
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Gerar precificação"))
        ?.click();
      await flushPromises();
    });

    expect(container.textContent).toContain("0 de 3 produtos processados");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/pricing/runs?id=run-poll-1");
    expect(container.textContent).toContain("0 de 3 produtos processados");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
      await flushPromises();
    });

    expect(container.textContent).toContain(
      "Preços gerados: 2. Pulados: 1. Falhas: 0."
    );
    expect(container.textContent).not.toContain("produtos processados");
    expect(routerRefresh).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("carrega o tipo salvo, persiste sua mudanca e envia os encargos da rodada", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          configs: [{
            marketplace: "shopee",
            blingStoreId: "store-22",
            blingStoreName: "Shopee",
            sellerType: "cpf_under_450"
          }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          priced: 7,
          skipped: 2,
          failed: 1
        })
      });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null }
        ],
        decidedResults: []
      }));
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });

    const labels = Array.from(container.querySelectorAll("label"))
      .map((label) => label.textContent);
    expect(labels.some((label) => label?.includes("Tipo de vendedor"))).toBe(true);
    expect(labels.some((label) => label?.includes("Margem %"))).toBe(true);
    expect(labels.some((label) => label?.includes("Imposto %"))).toBe(true);

    const sellerType = container.querySelector("select") as HTMLSelectElement;
    expect(sellerType.value).toBe("cpf_under_450");
    await act(async () => {
      sellerType.value = "cpf_over_450";
      sellerType.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-1/marketplace-config/shopee",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          blingStoreId: "store-22",
          sellerType: "cpf_over_450"
        })
      })
    );
    expect(routerRefresh).toHaveBeenCalledTimes(1);

    const generate = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Gerar precificação Shopee"));
    expect(generate).toBeTruthy();
    await act(async () => {
      generate?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/projects/project-1/generate-shopee-prices",
      expect.objectContaining({
        method: "POST",
        body: expect.any(String)
      })
    );
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      productReviewIds: ["p1"],
      marginPercent: 20,
      taxPercent: 0,
      extraPercent: 0,
      extraFixedFee: 0
    });
    expect(container.textContent).toContain(
      "Sucesso: 7. Pulados: 2. Falhas: 1."
    );
  });

  it("nao permite gerar com o tipo padrao antes de carregar o CPF salvo", async () => {
    const config = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn(() => config.promise);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null }
        ],
        decidedResults: []
      }));
      await flushPromises();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });

    const generate = generateButton(container);
    expect(generate.disabled).toBe(true);
    generate.click();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      config.resolve(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-22",
          sellerType: "cpf_over_450"
        }]
      }));
      await flushPromises();
    });

    expect((container.querySelector("select") as HTMLSelectElement).value)
      .toBe("cpf_over_450");
    expect(generate.disabled).toBe(false);
  });

  it("mantem o tipo efetivo e bloqueia a geracao enquanto o PUT esta pendente", async () => {
    const saving = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-22",
          sellerType: "cnpj"
        }]
      }))
      .mockImplementationOnce(() => saving.promise);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null }
        ],
        decidedResults: []
      }));
      await flushPromises();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });

    const select = container.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      select.value = "cpf_under_450";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });

    const generate = generateButton(container);
    expect(select.value).toBe("cnpj");
    expect(generate.disabled).toBe(true);
    generate.click();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("bloqueia a troca do tipo enquanto a geracao esta pendente", async () => {
    const generation = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-22",
          sellerType: "cnpj"
        }]
      }))
      .mockImplementationOnce(() => generation.promise);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null }
        ],
        decidedResults: []
      }));
      await flushPromises();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });

    const select = container.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      generateButton(container).click();
      await flushPromises();
    });

    expect(select.disabled).toBe(true);
    select.value = "cpf_under_450";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("mantem o tipo salvo e a falha de configuracao visivel apos erro do PUT", async () => {
    const saving = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-22",
          sellerType: "cpf_under_450"
        }]
      }))
      .mockImplementationOnce(() => saving.promise)
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        priced: 3,
        skipped: 0,
        failed: 0
      }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null }
        ],
        decidedResults: []
      }));
      await flushPromises();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });

    const select = container.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      select.value = "cpf_over_450";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });
    await act(async () => {
      saving.resolve(jsonResponse({
        ok: false,
        error: "Não foi possível salvar o tipo."
      }, false));
      await flushPromises();
    });

    expect(select.value).toBe("cpf_under_450");
    expect(container.textContent).toContain("Não foi possível salvar o tipo.");

    await act(async () => {
      generateButton(container).click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Não foi possível salvar o tipo.");
    expect(container.textContent).toContain(
      "Sucesso: 3. Pulados: 0. Falhas: 0."
    );
  });

  it("reseta a configuracao ao trocar projeto e ignora a resposta antiga tardia", async () => {
    const projectA = deferred<Pick<Response, "ok" | "json">>();
    const projectB = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("/project-a/")) return projectA.promise;
      if (url.includes("/project-b/")) return projectB.promise;
      throw new Error(`URL inesperada: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Mesmo produto ("p1") nos dois projetos so pra selecao sobreviver a
    // poda de ids obsoletos ao trocar de projeto (a poda so olha se o id
    // esta em manualPricingProducts/decidedResults ATUAIS) - o foco deste
    // teste e o gating por configuracao, nao a selecao em si.
    const manualPricingProducts = [
      { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null }
    ];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-a",
        manualPricingProducts,
        decidedResults: []
      }));
      await flushPromises();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-b",
        manualPricingProducts,
        decidedResults: []
      }));
      await flushPromises();
    });

    const select = container.querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe("cnpj");
    expect(generateButton(container).disabled).toBe(true);

    await act(async () => {
      projectB.resolve(jsonResponse({ ok: true, configs: [] }));
      await flushPromises();
    });
    expect(select.value).toBe("cnpj");
    expect(generateButton(container).disabled).toBe(false);

    await act(async () => {
      projectA.resolve(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-a",
          sellerType: "cpf_over_450"
        }]
      }));
      await flushPromises();
    });
    expect(select.value).toBe("cnpj");

    await act(async () => {
      select.value = "cpf_under_450";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(
      "Configure a loja Shopee do projeto antes de salvar o tipo de vendedor."
    );
  });

  it("Shopee: modo manual usa o preco padrao pre-preenchido pra linhas nao editadas", async () => {
    // Mesmo bug do ML/TikTok corrigido aqui: a grade ja mostra o preco
    // padrao (atual/sugerido) no input, entao nao mexer na linha precisa
    // enviar esse mesmo preco, nao descartar o produto do payload.
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, configs: [] }))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        priced: 2,
        skipped: 0,
        failed: 0,
        runId: "run-manual-shopee-1"
      }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: 79.9, thumbnail: null },
          { id: "p2", sku: "SKU2", name: "Produto 2", cost: 30, defaultPrice: 49.9, thumbnail: null }
        ],
        decidedResults: []
      }));
      await flushPromises();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Por valor desejado"))
        ?.click();
    });

    const price1Input = document.querySelector(
      '[aria-label="Valor desejado de Produto 1"]'
    ) as HTMLInputElement;
    expect(price1Input.value).toBe("79.9");

    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 2 para gerar precificação"]'
      )?.click();
    });

    await act(async () => {
      generateButton(container).click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-1/generate-shopee-prices",
      expect.objectContaining({
        method: "POST",
        body: expect.any(String)
      })
    );
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body).toMatchObject({
      productReviewIds: ["p1", "p2"],
      mode: "manual",
      manualPrices: { p1: 79.9, p2: 49.9 }
    });
  });

  it("Shopee: modo manual sem nenhum preco valido (nem digitado nem padrao) bloqueia o envio", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, configs: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [
          { id: "p1", sku: "SKU1", name: "Produto 1", cost: 50, defaultPrice: null, thumbnail: null }
        ],
        decidedResults: []
      }));
      await flushPromises();
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Por valor desejado"))
        ?.click();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto 1 para gerar precificação"]'
      )?.click();
    });

    await act(async () => {
      generateButton(container).click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Nenhum valor desejado válido informado.");
  });

  it("normaliza marketplace desconhecido para ML sem renderizar o painel Shopee", async () => {
    const page = await PricingPage({
      searchParams: Promise.resolve({ marketplace: "amazon" })
    });

    expect(pricingRunFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { projectId: "project-1", marketplace: "mercado_livre" }
    }));
    // 2 chamadas: fila de concorrentes (competitorProducts) e grade de preco
    // manual do painel ML (pricingProducts) - ambas exclusivas do ML.
    expect(productReviewFindMany).toHaveBeenCalledTimes(2);
    expect(productReviewGroupBy).toHaveBeenCalledTimes(1);
    expect(hasComponent(page, ShopeePricingPanel)).toBe(false);
  });

  it("renderiza um unico painel ML com a ultima decisao por produto, concorrentes persistidos e contagem de variacoes", async () => {
    pricingRunFindFirst.mockResolvedValue({
      id: "run-ml",
      name: "Rodada ML",
      createdAt: new Date("2026-07-28T12:00:00.000Z"),
      totalRows: 1,
      okRows: 1,
      errorRows: 0,
      sellerType: null,
      results: [workspaceResult({
        productReviewId: "ml-parent-1",
        variationCount: 0
      })]
    });
    productReviewGroupBy.mockResolvedValue([{
      parentSku: "ML-1",
      _count: { _all: 2 }
    }]);
    productReviewFindMany.mockResolvedValue([{
      id: "ml-parent-1",
      originalName: "Produto ML",
      sku: "ML-1",
      competitorSetAsRoot: null
    }]);
    // "Ultima decisao por produto" (Tarefa 2) - o que o MlPricingPanel
    // recebe em `decidedResults` vem de pricingProductResult.findMany, nao
    // mais direto de latestRun.results.
    const { variationCount: _unused, ...decidedRaw } = workspaceResult({
      productReviewId: "ml-parent-1"
    });
    pricingProductResultFindMany.mockResolvedValue([decidedRaw]);
    // Fix round 1, achado Important #2: o canal Bling salvo do projeto
    // precisa continuar chegando no MlPricingPanel (antes ficava preso em
    // PricingWorkspace, que sumiu na fusao).
    marketplaceConfigFindUnique.mockResolvedValue({
      sellerType: "cnpj",
      blingStoreId: "store-99"
    });

    const page = await PricingPage({
      searchParams: Promise.resolve({ marketplace: "mercado_livre" })
    });

    expect(productReviewGroupBy).toHaveBeenCalledWith({
      by: ["parentSku"],
      where: {
        projectId: "project-1",
        relationType: "variation",
        parentSku: { not: null }
      },
      _count: { _all: true }
    });
    expect(hasComponent(page, MlPricingPanel)).toBe(true);
    expect(hasComponent(page, PricingDecisionTable)).toBe(false);
    expect(hasComponent(page, PricingCompetitorSetQueue)).toBe(false);
    const panel = findComponent(page, MlPricingPanel);
    const panelProps = panel?.props as {
      decidedResults?: PricingWorkspaceResult[];
      competitorProducts?: Array<{ productId: string; productName: string }>;
      configuredStoreId?: string | null;
    } | undefined;
    expect(panelProps?.decidedResults).toEqual([
      expect.objectContaining({
        productReviewId: "ml-parent-1",
        variationCount: 2
      })
    ]);
    expect(panelProps?.competitorProducts).toEqual([
      expect.objectContaining({
        productId: "ml-parent-1",
        productName: "Produto ML"
      })
    ]);
    expect(panelProps?.configuredStoreId).toBe("store-99");
  });

  it("consulta a rodada Shopee sem buscar nem renderizar recursos exclusivos do ML", async () => {
    pricingRunFindFirst.mockResolvedValue({
      id: "run-1",
      name: "Rodada Shopee",
      createdAt: new Date("2026-07-28T12:00:00.000Z"),
      totalRows: 1,
      okRows: 1,
      errorRows: 0,
      sellerType: "cnpj",
      results: [shopeeResult()]
    });
    marketplaceConfigFindUnique.mockResolvedValue({
      sellerType: "cpf_over_450"
    });
    const page = await PricingPage({
      searchParams: Promise.resolve({ marketplace: "shopee" })
    });

    expect(pricingRunFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { projectId: "project-1", marketplace: "shopee" }
    }));
    // A grade de preco manual (ManualPriceGrid) e reaproveitada pela Shopee
    // tambem - por isso essa consulta agora roda na aba Shopee (Task 5).
    expect(productReviewFindMany).toHaveBeenCalledTimes(1);
    expect(productReviewGroupBy).not.toHaveBeenCalled();
    expect(hasComponent(page, ShopeePricingPanel)).toBe(true);
    // PricingWorkspace nao existe mais como componente renderizavel (Tarefa
    // 5 fundiu ele no MlPricingPanel) - checar a ausencia de MlPricingPanel
    // ja cobre "nenhum recurso exclusivo do ML" nessa aba.
    expect(hasComponent(page, MlPricingPanel)).toBe(false);
    expect(hasComponent(page, PricingCompetitorSetQueue)).toBe(false);
    expect(hasComponent(page, MlCategoryConfirmation)).toBe(false);
    expect(marketplaceConfigFindUnique).toHaveBeenCalledWith({
      where: {
        projectId_marketplace: {
          projectId: "project-1",
          marketplace: "shopee"
        }
      },
      select: {
        sellerType: true,
        blingStoreId: true
      }
    });
    // ShopeePricingTable nao existe mais como componente separado (Task 6
    // fundiu ele no ShopeePricingPanel) - sellerType/currentSellerType
    // tambem sumiram como props: o painel unico carrega o tipo de vendedor
    // sozinho via fetch, sem depender de latestRun.sellerType.
    const panel = findComponent(page, ShopeePricingPanel);
    expect(panel?.props).toMatchObject({
      projectId: "project-1"
    });
  });

  it("consulta a rodada Shopee e alimenta a grade de preco manual do painel", async () => {
    // Mesma checagem feita pro TikTok na Task 4: a busca de produtos pra
    // grade manual (pricingProducts/manualPricingProducts) precisa rodar
    // tambem na aba Shopee - senao o painel recebe a lista vazia e o modo
    // manual la nunca mostra nenhum produto (Task 5).
    pricingRunFindFirst.mockResolvedValue({
      id: "run-1",
      name: "Rodada Shopee",
      createdAt: new Date("2026-07-28T12:00:00.000Z"),
      totalRows: 1,
      okRows: 1,
      errorRows: 0,
      sellerType: "cnpj",
      results: [shopeeResult({ productReviewId: "shopee-parent-1" })]
    });
    productReviewFindMany.mockResolvedValue([{
      id: "shopee-parent-1",
      sku: "SKU-1",
      originalName: "Produto Shopee",
      price: 90,
      rawSpreadsheetData: JSON.stringify({ Custo: "40,00" })
    }]);
    const page = await PricingPage({
      searchParams: Promise.resolve({ marketplace: "shopee" })
    });

    expect(pricingRunFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { projectId: "project-1", marketplace: "shopee" }
    }));
    expect(productReviewFindMany).toHaveBeenCalledTimes(1);
    expect(hasComponent(page, ShopeePricingPanel)).toBe(true);
    const panel = findComponent(page, ShopeePricingPanel);
    expect(panel?.props).toMatchObject({
      projectId: "project-1",
      manualPricingProducts: [
        expect.objectContaining({
          id: "shopee-parent-1",
          sku: "SKU-1",
          name: "Produto Shopee",
          cost: 40,
          defaultPrice: 100
        })
      ]
    });
  });

  it("consulta a rodada TikTok Shop e alimenta a grade de preco manual do painel", async () => {
    // A busca de produtos pra grade manual (pricingProducts/manualPricingProducts)
    // precisa rodar tambem na aba TikTok - senao o painel recebe a lista vazia
    // e o modo manual nunca mostra nenhum produto (bug corrigido na Task 4).
    pricingRunFindFirst.mockResolvedValue({
      id: "run-1",
      name: "Rodada TikTok",
      createdAt: new Date("2026-07-28T12:00:00.000Z"),
      totalRows: 1,
      okRows: 1,
      errorRows: 0,
      sellerType: null,
      results: [shopeeResult({ productReviewId: "tiktok-parent-1" })]
    });
    productReviewFindMany.mockResolvedValue([{
      id: "tiktok-parent-1",
      sku: "SKU-1",
      originalName: "Produto TikTok",
      price: 90,
      rawSpreadsheetData: JSON.stringify({ Custo: "40,00" })
    }]);
    // "Ultima decisao por produto" (Tarefa 2) ja calculava tiktokDecidedResults,
    // mas a page nao repassava pro painel (bug desta Tarefa 7) - esse stub +
    // as asserts de panel?.props abaixo provam que o card decidido chega la.
    pricingProductResultFindMany.mockResolvedValue([
      shopeeResult({ productReviewId: "tiktok-parent-1" })
    ]);
    marketplaceConfigFindUnique.mockResolvedValue({
      sellerType: null,
      blingStoreId: "store-tiktok-1"
    });
    const page = await PricingPage({
      searchParams: Promise.resolve({ marketplace: "tiktok" })
    });

    expect(pricingRunFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { projectId: "project-1", marketplace: "tiktok" }
    }));
    expect(productReviewFindMany).toHaveBeenCalledTimes(1);
    expect(hasComponent(page, TikTokPricingPanel)).toBe(true);
    expect(hasComponent(page, ShopeePricingPanel)).toBe(false);
    expect(hasComponent(page, MlPricingPanel)).toBe(false);
    const panel = findComponent(page, TikTokPricingPanel);
    expect(panel?.props).toMatchObject({
      projectId: "project-1",
      manualPricingProducts: [
        expect.objectContaining({
          id: "tiktok-parent-1",
          sku: "SKU-1",
          name: "Produto TikTok",
          cost: 40,
          defaultPrice: 100
        })
      ],
      decidedResults: [
        expect.objectContaining({ productReviewId: "tiktok-parent-1" })
      ],
      configuredStoreId: "store-tiktok-1"
    });
  });

  it("nunca inclui produto TikTok ja aprovado no payload de geracao, mesmo selecionado (fix round 1)", async () => {
    // Mesmo teste do ML/Shopee ("nunca inclui produto ja aprovado no payload
    // de geracao..."), adaptado pro TikTok - prova direta de que
    // generationSelectedIds traduz selectedIds (productReviewId) pra
    // approvals (indexado por result.id) antes de comparar, em vez de
    // comparar approvals[productReviewId] direto (key-space errado).
    const approvedResult = {
      id: "result-approved",
      productReviewId: "product-approved",
      productName: "Produto Aprovado",
      sku: "SKU-APROVADO",
      cost: 50,
      suggestedPrice: 100,
      marketplaceFeeAmount: 14,
      fixedFeeAmount: 20,
      shippingCostAmount: 0,
      taxPercent: 5,
      extraPercent: 1,
      extraFixedFee: 2,
      rawMarketplaceFee: null,
      productReview: {
        blingProductId: "bling-1",
        marketplacePriceApprovals: [{
          id: "approval-1",
          status: "approved",
          approvedPriceCents: 15000
        }]
      }
    };
    const aguardandoProduct = {
      id: "product-aguardando",
      sku: "SKU-AGUARDANDO",
      name: "Produto Aguardando",
      cost: 50,
      defaultPrice: 80,
      thumbnail: null
    };
    // buildPricingCardItems so cria o card "decidido" pra um productReviewId
    // que TAMBEM tem entrada em manualPricingProducts - sem esse stub o
    // card do produto aprovado nunca existe no DOM e o teste passaria por
    // acidente (ver comentario identico na versao ML/Shopee deste teste).
    const approvedProductStub = {
      id: "product-approved",
      sku: "SKU-APROVADO",
      name: "Produto Aprovado",
      cost: null,
      defaultPrice: null,
      thumbnail: null
    };
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(jsonResponse({ ok: true, priced: 1, skipped: 0, failed: 0 })));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(TikTokPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [aguardandoProduct, approvedProductStub],
        decidedResults: [approvedResult]
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const tiktokGenerateButton = () => Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Gerar precificação TikTok Shop")) as HTMLButtonElement;

    // So o produto ja aprovado selecionado - botao fica desabilitado (nada
    // elegivel pra gerar).
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto Aprovado para envio ao Bling"]'
      )?.click();
    });
    expect(tiktokGenerateButton().disabled).toBe(true);

    // Seleciona tambem o aguardando - agora o botao habilita.
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto Aguardando para gerar precificação"]'
      )?.click();
    });
    expect(tiktokGenerateButton().disabled).toBe(false);

    await act(async () => {
      tiktokGenerateButton().click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/generate-tiktok-prices",
      expect.objectContaining({ method: "POST" })
    );
    const generateCall = fetchMock.mock.calls.find(([url]) => url === "/api/projects/project-1/generate-tiktok-prices");
    const body = JSON.parse(generateCall![1]!.body as string);
    // O payload so pode conter o produto aguardando - "product-approved"
    // (ja aprovado) nunca pode ir junto, mesmo com o checkbox marcado.
    expect(body.productReviewIds).toEqual(["product-aguardando"]);
  });

  it("salva o custo do card decidido TikTok no productReviewId certo, nao no result.id", async () => {
    // saveCost(productId) gravava o valor editado sob editedCosts[result.id]
    // mas era chamado com productReviewId - chaves diferentes, o PUT nunca
    // saia (mesmo risco identificado na revisao da Tarefa 6/Shopee). Prova
    // direta: editar o custo do card decidido e conferir que o PUT usa o
    // productReviewId (nao o id do PricingProductResult) com o valor certo.
    const results = [shopeeResult()];
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(TikTokPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const cost = container.querySelector(
      'input[aria-label="Custo de Produto Shopee"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(cost, "65,00");
      // React 17+ delega onBlur via "focusout" (nao o "blur" nativo, que nao
      // borbulha) - disparar "blur" direto nao aciona o handler sintetico.
      cost.dispatchEvent(new Event("focusout", { bubbles: true }));
      await flushPromises();
    });

    // shopeeResult() default tem productReviewId "product-1" e id
    // "result-1" - o PUT tem que usar o productReviewId, nunca o result.id.
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/products/product-1/cost",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ cost: 65 })
      })
    );
  });

  it("mostra o breakdown Shopee persistido e recalcula a simulacao ao editar o preco", async () => {
    // Painel unico busca a config Shopee no mount - sem stub aqui o teste
    // dispara uma requisicao de rede real (ruido/ECONNREFUSED no stderr).
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ ok: true, configs: [] })));
    const results = [shopeeResult()];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    // Card decidido: so aparece com o filtro "Todos" (o padrao "Aguardando"
    // esconde qualquer produto que ja tenha uma decisao de preco).
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    // Sem <th> nos cards (Task 6 trocou a tabela por PricingCardShell) - os
    // mesmos rotulos aparecem como texto (labels dos inputs + Field).
    for (const label of ["Custo", "Preço", "Taxas", "Você recebe", "Lucro", "Margem", "Situação"]) {
      expect(container.textContent).toContain(label);
    }
    expect(container.textContent).toContain("R$ 43,00");
    expect(container.textContent).toContain("R$ 57,00");
    expect(container.textContent).toContain("R$ 7,00");
    expect(container.textContent).toContain("7,00%");

    const price = container.querySelector(
      'input[aria-label="Preço de Produto Shopee"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(price, "120,00");
    });

    expect(container.textContent).toContain("R$ 46,00");
    expect(container.textContent).toContain("R$ 74,00");
    expect(container.textContent).toContain("R$ 24,00");
    expect(container.textContent).toContain("20,00%");
  });

  it("aprova o preco simulado no servidor e permite retirar a aprovacao", async () => {
    // O painel unico agora carrega a config Shopee no mount (antes, isso
    // ficava so no ShopeePricingPanel antigo, separado da tabela) - por
    // isso a 1a chamada de fetch e a config, nao mais a aprovacao.
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, configs: [] }))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        approval: {
          id: "approval-1",
          status: "approved",
          approvedPriceCents: 12000
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        approval: {
          id: "approval-1",
          status: "revoked",
          approvedPriceCents: 12000
        }
      }));
    vi.stubGlobal("fetch", fetchMock);

    const results = [shopeeResult()];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });
    const price = container.querySelector(
      'input[aria-label="Preço de Produto Shopee"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(price, "120,00");
      await Promise.resolve();
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/pricing/approvals",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          pricingProductResultId: "result-1",
          approvedPriceCents: 12000,
          pricingListingScenarioId: null
        })
      })
    );
    const revoke = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Retirar aprovação");
    expect(revoke).toBeTruthy();

    await act(async () => {
      revoke?.click();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/pricing/approvals/approval-1",
      expect.objectContaining({ method: "DELETE" })
    );
    expect(container.textContent).toContain("Aprovar preço");
  });

  it("apresenta todos os estados Shopee e marca o aprovado pra envio ao Bling", async () => {
    // Fundido com o card (Task 6), o checkbox virou de duplo proposito
    // (selecionar pra gerar OU pra enviar ao Bling quando ja aprovado) e
    // fica sempre habilitado - "selectable so quando aprovado" nao existe
    // mais (PricingCardShell nunca desabilita o checkbox). O que continua
    // valendo e a apresentacao de cada situacao e o "Pronto para enviar" ao
    // marcar o aprovado.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ ok: true, configs: [] })));
    const approved = {
      id: "approval-approved",
      status: "approved",
      approvedPriceCents: 10000
    };
    const results = [
      shopeeResult({ productReviewId: "product-1" }),
      shopeeResult({
        id: "result-approved",
        productReviewId: "product-2",
        productName: "Produto aprovado",
        productReview: {
          blingProductId: "bling-2",
          marketplacePriceApprovals: [approved]
        }
      }),
      shopeeResult({
        id: "result-stale",
        productReviewId: "product-3",
        productName: "Produto stale",
        productReview: {
          blingProductId: "bling-3",
          marketplacePriceApprovals: [{
            ...approved,
            id: "approval-stale",
            status: "stale"
          }]
        }
      }),
      shopeeResult({
        id: "result-unlinked",
        productReviewId: "product-4",
        productName: "Produto sem vínculo",
        productReview: {
          blingProductId: null,
          marketplacePriceApprovals: [{
            ...approved,
            id: "approval-unlinked"
          }]
        }
      })
    ];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    expect(container.textContent).toContain("Aguardando aprovação");
    expect(container.textContent).toContain("Aprovado");
    expect(container.textContent).toContain("Aprovação desatualizada");
    expect(container.textContent).toContain("Não vinculado no Bling");

    const approvedSelection = container.querySelector(
      'input[aria-label="Selecionar Produto aprovado para envio ao Bling"]'
    ) as HTMLInputElement;
    expect(approvedSelection).toBeTruthy();
    await act(async () => {
      approvedSelection.click();
    });
    expect(container.textContent).toContain("Pronto para enviar");
  });

  it("mostra a alíquota de imposto salva em cada card da Shopee", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ ok: true, configs: [] })));
    const results = [
      shopeeResult({ id: "tax-five", productReviewId: "product-five", taxPercent: 5 }),
      shopeeResult({ id: "tax-zero", productReviewId: "product-zero", taxPercent: 0 }),
      shopeeResult({ id: "tax-missing", productReviewId: "product-missing", taxPercent: null })
    ];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const taxValues = Array.from(container.querySelectorAll("p"))
      .filter((label) => label.textContent === "Imposto aplicado")
      .map((label) => label.nextElementSibling?.textContent);
    expect(taxValues).toEqual(["5,00%", "0,00%", "—"]);
  });

  it("inclui frete persistido na simulacao antes de enviar o preco ao servidor", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      approval: {
        id: "approval-1",
        status: "approved",
        approvedPriceCents: 12000
      }
    }));
    vi.stubGlobal("fetch", fetchMock);
    const results = [shopeeResult({ shippingCostAmount: 7.5 })];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const price = container.querySelector(
      'input[aria-label="Preço de Produto Shopee"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(price, "120,00");
    });
    expect(container.textContent).toContain("R$ 53,50");
    expect(container.textContent).toContain("R$ 66,50");
    expect(container.textContent).toContain("R$ 16,50");
    expect(container.textContent).toContain("13,75%");

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/pricing/approvals",
      expect.objectContaining({
        body: JSON.stringify({
          pricingProductResultId: "result-1",
          approvedPriceCents: 12000,
          pricingListingScenarioId: null
        })
      })
    );
  });

  it("faz lock atomico para clique duplo de aprovacao", async () => {
    // O painel unico busca a config Shopee no mount - com o fetch sempre
    // pendente, essa chamada tambem nunca resolve (inofensivo aqui: o botao
    // "Aprovar preço" do card nao depende de configReady). So filtra pelo
    // endpoint de aprovacao pra nao acoplar esse teste ao numero de
    // chamadas de config.
    const pending = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn((_url: string) => pending.promise);
    vi.stubGlobal("fetch", fetchMock);
    const results = [shopeeResult()];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const approve = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Aprovar preço");
    await act(async () => {
      approve?.click();
      approve?.click();
      await flushPromises();
    });
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/pricing/approvals")).toHaveLength(1);
  });

  it("finally antigo nao limpa a nova acao da mesma linha", async () => {
    const oldApproval = deferred<Pick<Response, "ok" | "json">>();
    const newApproval = deferred<Pick<Response, "ok" | "json">>();
    let approvalCalls = 0;
    const fetchMock = vi.fn((url: string) => {
      if (typeof url === "string" && url.includes("/marketplace-config")) {
        return Promise.resolve(jsonResponse({ ok: true, configs: [] }));
      }
      approvalCalls += 1;
      return approvalCalls === 1 ? oldApproval.promise : newApproval.promise;
    });
    vi.stubGlobal("fetch", fetchMock);
    const firstResults = [shopeeResult()];

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(firstResults),
        decidedResults: firstResults
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });
    // Novo array de decidedResults com o MESMO id "result-1" - simula um
    // router.refresh()/nova rodada pro mesmo card, que agora aborta a
    // operacao antiga em andamento (ver comentario no useEffect do painel).
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(firstResults),
        decidedResults: [shopeeResult()]
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });
    expect(approvalCalls).toBe(2);

    await act(async () => {
      oldApproval.resolve(jsonResponse({
        ok: true,
        approval: {
          id: "approval-old",
          status: "approved",
          approvedPriceCents: 10000
        }
      }));
      await flushPromises();
    });
    expect(container.textContent).toContain("Aprovando...");

    await act(async () => {
      newApproval.resolve(jsonResponse({
        ok: true,
        approval: {
          id: "approval-new",
          status: "approved",
          approvedPriceCents: 10000
        }
      }));
      await flushPromises();
    });
    expect(container.textContent).toContain("Retirar aprovação");
  });

  it("mantem aprovacao apos falha pendente ao retirar e libera nova tentativa", async () => {
    const pending = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn((url: string) => {
      if (typeof url === "string" && url.includes("/marketplace-config")) {
        return Promise.resolve(jsonResponse({ ok: true, configs: [] }));
      }
      return pending.promise;
    });
    vi.stubGlobal("fetch", fetchMock);
    const results = [shopeeResult({
      productReview: {
        blingProductId: "bling-1",
        marketplacePriceApprovals: [{
          id: "approval-1",
          status: "approved",
          approvedPriceCents: 10000
        }]
      }
    })];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const revoke = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Retirar aprovação");
    await act(async () => {
      revoke?.click();
      revoke?.click();
      await flushPromises();
    });
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/pricing/approvals/approval-1")).toHaveLength(1);
    const pendingButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Retirando...");
    expect(pendingButton?.disabled).toBe(true);

    await act(async () => {
      pending.resolve(jsonResponse({
        ok: false,
        error: "Falha ao retirar."
      }, false));
      await flushPromises();
    });
    expect(container.textContent).toContain("Falha ao retirar.");
    const retry = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Retirar aprovação");
    expect(retry?.disabled).toBe(false);
  });

  it("ignora aprovacao tardia ao trocar projeto e rodada", async () => {
    const oldApproval = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn((url: string) => {
      if (typeof url === "string" && url.includes("/marketplace-config")) {
        return Promise.resolve(jsonResponse({ ok: true, configs: [] }));
      }
      return oldApproval.promise;
    });
    vi.stubGlobal("fetch", fetchMock);
    const resultA = shopeeResult({ productName: "Produto antigo" });
    const resultB = shopeeResult({
      id: "result-2",
      productReviewId: "product-2",
      productName: "Produto novo"
    });

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-a",
        manualPricingProducts: manualStubFor([resultA]),
        decidedResults: [resultA]
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Aprovando...");

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-b",
        manualPricingProducts: manualStubFor([resultB]),
        decidedResults: [resultB]
      }));
      await flushPromises();
    });
    // O filtro "Todos" e estado local do componente, independente de
    // projectId/decidedResults - continua selecionado apos a troca.
    expect(container.textContent).toContain("Produto novo");
    expect(container.textContent).not.toContain("Aprovando...");

    await act(async () => {
      oldApproval.resolve(jsonResponse({
        ok: true,
        approval: {
          id: "approval-old",
          status: "approved",
          approvedPriceCents: 10000
        }
      }));
      await flushPromises();
    });
    expect(container.textContent).toContain("Aguardando aprovação");
    expect(container.textContent).not.toContain("Retirar aprovação");
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("mostra erro do servidor e libera uma nova tentativa de aprovacao", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (typeof url === "string" && url.includes("/marketplace-config")) {
        return Promise.resolve(jsonResponse({ ok: true, configs: [] }));
      }
      return Promise.resolve(jsonResponse({
        ok: false,
        error: "Os dados do produto mudaram."
      }, false));
    });
    vi.stubGlobal("fetch", fetchMock);

    const results = [shopeeResult()];
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });

    expect(container.textContent).toContain("Os dados do produto mudaram.");
    const approve = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Aprovar preço");
    expect(approve?.disabled).toBe(false);
  });

  it("nunca inclui produto Shopee ja aprovado no payload de geracao, mesmo selecionado (fix round 1)", async () => {
    // Mesmo teste do ML ("nunca inclui produto ja aprovado no payload de
    // geracao..."), adaptado pra Shopee - prova direta do fix de
    // generationSelectedIds (Important corrigido na revisao da Tarefa 6).
    const approvedResult = shopeeResult({
      id: "result-approved",
      productReviewId: "product-approved",
      productName: "Produto Aprovado",
      sku: "SKU-APROVADO",
      productReview: {
        blingProductId: "bling-1",
        marketplacePriceApprovals: [{
          id: "approval-1",
          status: "approved",
          approvedPriceCents: 15000
        }]
      }
    });
    const aguardandoProduct = {
      id: "product-aguardando",
      sku: "SKU-AGUARDANDO",
      name: "Produto Aguardando",
      cost: 50,
      defaultPrice: 80,
      thumbnail: null
    };
    // buildPricingCardItems so cria o card "decidido" pra um productReviewId
    // que TAMBEM tem entrada em manualPricingProducts - sem esse stub o
    // card do produto aprovado nunca existe no DOM e o teste passaria por
    // acidente (ver comentario identico na versao ML deste teste).
    const approvedProductStub = {
      id: "product-approved",
      sku: "SKU-APROVADO",
      name: "Produto Aprovado",
      cost: null,
      defaultPrice: null,
      thumbnail: null
    };
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (typeof url === "string" && url.includes("/marketplace-config")) {
        return Promise.resolve(jsonResponse({ ok: true, configs: [] }));
      }
      return Promise.resolve(jsonResponse({ ok: true, priced: 1, skipped: 0, failed: 0 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: [aguardandoProduct, approvedProductStub],
        decidedResults: [approvedResult]
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const shopeeGenerateButton = () => Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Gerar precificação Shopee")) as HTMLButtonElement;

    // So o produto ja aprovado selecionado - botao fica desabilitado (nada
    // elegivel pra gerar).
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto Aprovado para envio ao Bling"]'
      )?.click();
    });
    expect(shopeeGenerateButton().disabled).toBe(true);

    // Seleciona tambem o aguardando - agora o botao habilita.
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto Aguardando para gerar precificação"]'
      )?.click();
    });
    expect(shopeeGenerateButton().disabled).toBe(false);

    await act(async () => {
      shopeeGenerateButton().click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/generate-shopee-prices",
      expect.objectContaining({ method: "POST" })
    );
    const generateCall = fetchMock.mock.calls.find(([url]) => url === "/api/projects/project-1/generate-shopee-prices");
    const body = JSON.parse(generateCall![1]!.body as string);
    // O payload so pode conter o produto aguardando - "product-approved"
    // (ja aprovado) nunca pode ir junto, mesmo com o checkbox marcado.
    expect(body.productReviewIds).toEqual(["product-aguardando"]);
  });

  it("salva o custo do card decidido no productReviewId certo (fix round 1, achado Important #1)", async () => {
    // saveCost(productId) gravava o valor editado sob editedCosts[result.id]
    // mas era chamado com productReviewId - chaves diferentes, o PUT nunca
    // saia (ver comentario em ShopeePricingPanel.saveCost). Prova direta:
    // editar o custo do card decidido e conferir que o PUT usa o
    // productReviewId (nao o id do PricingProductResult) com o valor certo.
    const results = [shopeeResult()];
    const fetchMock = vi.fn((url: string) => {
      if (typeof url === "string" && url.includes("/marketplace-config")) {
        return Promise.resolve(jsonResponse({ ok: true, configs: [] }));
      }
      return Promise.resolve(jsonResponse({ ok: true }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    const cost = container.querySelector(
      'input[aria-label="Custo de Produto Shopee"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(cost, "65,00");
      // React 17+ delega onBlur via "focusout" (nao o "blur" nativo, que nao
      // borbulha) - disparar "blur" direto nao aciona o handler sintetico.
      cost.dispatchEvent(new Event("focusout", { bubbles: true }));
      await flushPromises();
    });

    // shopeeResult() default tem productReviewId "product-1" e id
    // "result-1" - o PUT tem que usar o productReviewId, nunca o result.id.
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/products/product-1/cost",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ cost: 65 })
      })
    );
  });

  it("sinaliza drift de sellerType por card e bloqueia a aprovacao antes do clique (fix round 1, achado Important #2)", async () => {
    // A decisao foi gerada com sellerType "cpf_under_450" (result.pricingRun),
    // mas o projeto esta configurado com "cnpj" agora - o card tem que
    // mostrar "Aprovação desatualizada" e desabilitar "Aprovar preço" ANTES
    // do clique (o servidor ja bloqueava com 409, mas a tela ficava
    // enganosa sem esse aviso visual).
    const results = [shopeeResult({ pricingRun: { sellerType: "cpf_under_450" } })];
    const fetchMock = vi.fn((url: string) => {
      if (typeof url === "string" && url.includes("/marketplace-config")) {
        return Promise.resolve(jsonResponse({
          ok: true,
          configs: [{ marketplace: "shopee", blingStoreId: "store-1", sellerType: "cnpj" }]
        }));
      }
      throw new Error(`URL inesperada: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    expect(container.textContent).toContain("Aprovação desatualizada");
    expect(container.textContent).toContain("Configuração alterada desde essa decisão");
    const approve = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Aprovar preço");
    expect(approve?.disabled).toBe(true);
  });

  it("nao sinaliza drift quando o sellerType da decisao bate com o atual", async () => {
    const results = [shopeeResult({ pricingRun: { sellerType: "cnpj" } })];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      configs: [{ marketplace: "shopee", blingStoreId: "store-1", sellerType: "cnpj" }]
    })));

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    expect(container.textContent).not.toContain("Aprovação desatualizada");
    const approve = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Aprovar preço");
    expect(approve?.disabled).toBe(false);
  });

  it("exige aprovados, mostra a previa pai e variacao e pede confirmacao explicita", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        preview: {
          batchId: "batch-1",
          expiresAt: "2026-07-28T20:00:00.000Z",
          items: [
            {
              id: "item-parent",
              parentProductReviewId: "parent-1",
              productReviewId: "parent-1",
              sku: "PAI-1",
              oldPriceCents: 8990,
              oldPromotionalPriceCents: 7990,
              newPriceCents: 9490,
              newPromotionalPriceCents: 0,
              status: "ready",
              message: null
            },
            {
              id: "item-variation",
              parentProductReviewId: "parent-1",
              productReviewId: "variation-1",
              sku: "VAR-1",
              oldPriceCents: 8990,
              oldPromotionalPriceCents: null,
              newPriceCents: 9490,
              newPromotionalPriceCents: 0,
              status: "ready",
              message: null
            },
            {
              id: "item-error",
              parentProductReviewId: "parent-1",
              productReviewId: "variation-error",
              sku: "VAR-ERRO",
              oldPriceCents: null,
              oldPromotionalPriceCents: null,
              newPriceCents: 9490,
              newPromotionalPriceCents: 0,
              status: "error",
              message: "Falha ao consultar o vínculo."
            }
          ]
        }
      })
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-1",
        marketplace: "mercado_livre",
        selections: [],
        configuredStoreId: "22"
      }));
    });
    const disabled = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Enviar preços ao Bling");
    expect(disabled?.disabled).toBe(true);

    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-1",
        marketplace: "mercado_livre",
        selections: [publisherSelection("approval-1", "parent-1")],
        configuredStoreId: "22"
      }));
    });
    const preview = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Enviar preços ao Bling");
    await act(async () => {
      preview?.click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/bling-prices/preview",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          marketplace: "mercado_livre",
          approvalIds: ["approval-1"]
        })
      })
    );
    expect(container.textContent).toContain("Preço atual");
    expect(container.textContent).toContain("Promocional atual");
    expect(container.textContent).toContain("Novo preço");
    expect(container.textContent).toContain("Novo promocional");
    expect(container.textContent).toContain("PAI-1");
    expect(container.textContent).toContain("VAR-1");
    const errorRow = Array.from(container.querySelectorAll("tr"))
      .find((row) => row.textContent?.includes("VAR-ERRO"));
    expect(errorRow?.textContent).toContain("Falha");
    expect(errorRow?.textContent).not.toContain("Conflito");
    expect(container.textContent).toContain("R$ 0,00");
    expect(container.textContent).toContain(
      "A Gestão de Anúncios pode sincronizar o preço automaticamente"
    );
    expect(container.textContent).toContain("Confirmar envio ao Bling");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("aprova o cenário escolhido do Mercado Livre e oferece o mesmo publicador", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        approval: {
          id: "approval-ml-1",
          status: "approved",
          approvedPriceCents: 15000
        }
      })
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(PricingDecisionTable, {
        projectId: "project-1",
        runId: "run-ml-1",
        configuredStoreId: "22",
        results: [mlResult()]
      }));
    });

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/pricing/approvals",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          pricingProductResultId: "ml-result-1",
          approvedPriceCents: 15000,
          pricingListingScenarioId: "scenario-ml-1"
        })
      })
    );
    const selection = container.querySelector(
      'input[aria-label="Selecionar aprovação de Produto ML"]'
    ) as HTMLInputElement;
    expect(selection.disabled).toBe(false);
    await act(async () => selection.click());
    const publisher = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Enviar preços ao Bling");
    expect(publisher?.disabled).toBe(false);
  });

  it("eleva a cotacao oficial digitada e aprova o preco simulado, nao o recomendado", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        scenarios: [{
          listingTypeId: "gold_special",
          suggestedPrice: 175,
          netReceivable: 140,
          netProfit: 90,
          netMarginPercent: 51.43,
          saleFeeAmount: 23,
          percentageFee: 12,
          fixedFeeAmount: 2,
          shippingCostAmount: 12,
          buyerFreeShipping: false,
          mandatoryFreeShipping: false,
          quoteSource: "official_api",
          billableWeightG: 500,
          shippingDiscountRate: 0,
          shippingDiscountType: "none",
          shippingPromotedAmount: 0,
          quoteConfidence: "official",
          missingContext: null
        }]
      }))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        approval: {
          id: "approval-ml-simulated",
          status: "approved",
          approvedPriceCents: 17_500
        }
      }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(PricingDecisionTable, {
        projectId: "project-1",
        runId: "run-ml-1",
        configuredStoreId: "22",
        results: [mlResult()]
      }));
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Detalhes de Produto ML"]'
      )?.click();
    });
    const simulatorPrice = container.querySelector(
      'input[aria-label="Preço de venda"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(simulatorPrice, "175");
      await vi.advanceTimersByTimeAsync(550);
      await flushPromises();
    });

    const approve = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Aprovar preço simulado");
    expect(approve?.disabled).toBe(false);
    await act(async () => {
      approve?.click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/pricing/approvals",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          pricingProductResultId: "ml-result-1",
          approvedPriceCents: 17_500,
          pricingListingScenarioId: "scenario-ml-1"
        })
      })
    );
    vi.useRealTimers();
  });

  it("desabilita a aprovacao enquanto a cotacao digitada atual ainda nao chegou", async () => {
    vi.useFakeTimers();
    const oldQuote = deferred<Pick<Response, "ok" | "json">>();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => oldQuote.promise));

    await act(async () => {
      root.render(createElement(PricingDecisionTable, {
        projectId: "project-1",
        runId: "run-ml-1",
        configuredStoreId: "22",
        results: [mlResult()]
      }));
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Detalhes de Produto ML"]'
      )?.click();
    });
    const simulatorPrice = container.querySelector(
      'input[aria-label="Preço de venda"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(simulatorPrice, "175");
    });

    const approve = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.startsWith("Aprovar preço"));
    expect(approve?.disabled).toBe(true);
    vi.useRealTimers();
  });

  it("não oferece confirmação de um lote incompleto se a consulta parar no meio", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, planId: "a", name: "A", changes: [] }))
      .mockRejectedValueOnce(new Error("offline")));
    await act(async () => root.render(createElement(MultiPublisher, {
      projectId: "project-1", market: "shopee", enabled: true,
      products: [{ id: "a", name: "A" }, { id: "b", name: "B" }]
    })));
    const button = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Conferir vínculos"));
    await act(async () => button!.click());
    expect(container.textContent).toContain("Refaça a conferência");
    expect(container.textContent).not.toContain("Confirmar envio");
  });

  it("agrupa por produto, busca variações e preserva a seleção ao filtrar pendências", async () => {
    const products = Array.from({ length: 24 }, (_, i) => ({
      id: String(i), name: "Garrafa", sku: "GAR-" + i
    }));
    const sent: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, req: RequestInit) => {
      const { productId, market, action, planId } = JSON.parse(String(req.body));
      if (action === "send") {
        sent.push(planId);
        return jsonResponse({ ok: true, sent: true });
      }
      if (productId === "22" && market === "shopee") return jsonResponse({ ok: false, error: "Vínculo ausente" });
      const sku = "GAR-" + productId;
      return jsonResponse({ ok: true, name: "Garrafa", skus: [sku, sku + "-VERDE"], store: 5,
        planId: productId === "9" ? null : market + productId,
        changes: [sku, sku + "-VERDE"].map(code => ({
          sku: code, code: "Loja-" + code, before: 10500, after: 9693, state: "Multiloja"
        })) });
    }));
    await act(async () => root.render(createElement(MultiPublisher, {
      projectId: "project-1", market: "mercado_livre", products, enabled: true
    })));
    const button = (label: string) => Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes(label));
    const click = async (label: string) => act(async () => button(label)!.click());
    const list = () => container.querySelectorAll('button[aria-expanded]');
    const search = () => container.querySelector<HTMLInputElement>('input[aria-label="Buscar no lote"]')!;
    await click("Shopee");
    await click("Conferir vínculos");
    expect(list().length).toBe(8);
    expect(container.textContent).not.toContain("GAR-22-VERDE");
    expect(container.textContent).toContain("23 produtos para envio");
    expect(container.textContent).toContain("1 produto com envio parcial");
    expect(container.textContent).toContain("Shopee (22)");
    await click("Próxima");
    expect(container.textContent).toContain("GAR-9");
    await click("Com pendência");
    expect(list().length).toBe(1);
    expect(container.textContent).toContain("GAR-22");
    expect(button("Confirmar envio")).toBeUndefined();
    await act(async () => (list()[0] as HTMLButtonElement).click());
    expect(container.textContent).toContain("Vínculo ausente");
    await click("Ver lote completo");
    await act(async () => changeInput(search(), "gar-18-verde"));
    expect(list().length).toBe(1);
    expect(container.textContent).toContain("GAR-18");
    const remove = container.querySelector<HTMLInputElement>('input[aria-label^="Enviar Garrafa"][aria-label$="Shopee"]')!;
    await act(async () => remove.click());
    await click("Ver lote completo");
    expect(container.textContent).toContain("Shopee (21)");
    expect(container.textContent).toContain("2 produtos com envio parcial");
    await act(async () => container.querySelector<HTMLInputElement>('[aria-label="Entendi a sincronização automática"]')!.click());
    await click("Confirmar envio");
    expect(sent).toHaveLength(44);
    expect(sent).not.toContain("shopee18");
    expect(sent).not.toContain("shopee22");
    expect(sent).toContain("mercado_livre22");
  });

  it("confere envio parcial sem repetir a gravação e encaminha o ajuste ao canal certo", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, req: RequestInit) => {
      const body = JSON.parse(String(req.body));
      calls.push(body.action);
      if (body.action === "preview") return jsonResponse(body.market === "shopee"
        ? { ok: false, recoveryId: "pendente", error: "Envio sem confirmação" }
        : { ok: false, priceChange: true, error: "O cliente pediu ajuste." });
      expect(body.planId).toBe("pendente");
      if (body.action === "review") return jsonResponse({ ok: true, review: {
        store: 5, skus: ["GAR", "GAR-AZ"], prices: [9693, 10000],
        changes: ["GAR", "GAR-AZ"].map(sku => ({ sku, code: sku, state: "Multiloja", before: 10000, after: 9693 }))
      } });
      expect(body).toEqual({ action: "resolve", planId: "pendente", prices: [9693, 10000], checked: true });
      return jsonResponse({ ok: true, resolved: true, outcome: "divergent" });
    }));
    await act(async () => root.render(createElement(MultiPublisher, {
      projectId: "p", market: "shopee", products: [{ id: "gar", name: "Garrafa" }], enabled: true
    })));
    const button = (s: string) => Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes(s))!;
    const click = async (s: string) => act(async () => button(s).click());
    await click("Mercado Livre");
    await click("Conferir vínculos");
    await click("Garrafa");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/precificacao?marketplace=mercado_livre&ajuste=gar#ajuste-gar");
    await click("Conferir envio");
    expect(container.textContent).toContain("Preço confere");
    expect(container.textContent).toContain("Preço diferente");
    expect(container.textContent).toContain("GAR-AZ");
    expect(button("Encerrar pendência").disabled).toBe(true);
    await act(async () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await click("Encerrar pendência");
    expect(container.textContent).toContain("Nenhum preço foi reenviado");
    expect(button("Confirmar envio")).toBeUndefined();
    expect(calls).toEqual(["preview", "preview", "review", "resolve"]);
  });

  it("confere duas lojas por seleção e exige confirmação do envio com aviso do ML", async () => {
    const calls: Record<string, string>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, req: RequestInit) => {
      expect(url).toContain("/bling-prices/multi");
      const data = JSON.parse(String(req.body));
      calls.push(data);
      if (data.action === "send") return jsonResponse({ ok: true, sent: true });
      if (data.productId === "bad") return jsonResponse({ ok: false, error: "Vínculo ausente" });
      const ml = data.market === "mercado_livre";
      return jsonResponse({ ok: true, name: "Garrafa", skus: ["GAR", "GAR-P"], store: 5, planId: data.market,
        changes: [{ sku: "GAR", code: ml ? "MLB321" : "SH123", before: 10500, after: ml ? 10000 : 9693, state: ml ? "Pausado" : "Multiloja" }]
      });
    }));
    const render = async (ids: string[], enabled: boolean) => {
      await act(async () => root.render(createElement(MultiPublisher, {
        projectId: "project-1", market: "mercado_livre", products: ids.map(id => ({ id, name: id })), enabled
      })));
    };
    const button = (s: string) => Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes(s))!;
    const click = async (s: string) => act(async () => button(s).click());
    await render(["p", "bad"], true);
    await click("Shopee");
    expect(calls).toEqual([]);
    await click("Conferir vínculos");
    expect(calls).toHaveLength(4);
    expect(calls.every(x => x.action === "preview")).toBe(true);
    expect(container.textContent).not.toContain("MLB321");
    await click("Garrafa");
    expect(container.textContent).toContain("MLB321");
    await click("bad");
    expect(container.textContent).toContain("Vínculo ausente");
    expect(container.textContent).toContain("96,93");
    expect(button("Confirmar envio").disabled).toBe(true);
    await act(async () => container.querySelector<HTMLInputElement>('[aria-label="Entendi a sincronização automática"]')!.click());
    await click("Confirmar envio");
    expect(calls.slice(4)).toEqual([{ action: "send", planId: "mercado_livre", acknowledgeSync: true }, { action: "send", planId: "shopee" }]);
    expect(container.textContent).toContain("Confirmado no Bling");
    await render(["p2"], false);
    expect(container.textContent).not.toContain("MLB321");
    await click("Conferir vínculos");
    expect(container.textContent).toContain("Somente consulta");
    expect(button("Confirmar envio")).toBeUndefined();
  });


  it.each(["Shopee", "TikTok"])("mostra composição e recalcula promoções no cartão %s, sem salvar", async channel => {
    const mock = vi.fn(async () => jsonResponse({ ok: true, configs: [] }));
    vi.stubGlobal("fetch", mock);
    const shop = channel === "Shopee";
    const item = { ...shopeeResult(), desiredMarginPercent: 15, ...(!shop && {
      rawMarketplaceFee: null, marketplaceFeeAmount: 6, fixedFeeAmount: 6, shippingCostAmount: 6
    }) };
    const props = {
      projectId: "project-1", decidedResults: [item],
      manualPricingProducts: [{ id: "product-1", name: "Produto", cost: 50, sku: "SKU-1", defaultPrice: null, thumbnail: null }]
    };
    await act(async () => root.render(shop ? createElement(ShopeePricingPanel, props) : createElement(TikTokPricingPanel, props)));
    const button = (label: string) => Array.from(container.querySelectorAll("button")).find(b => b.textContent?.trim() === label);
    const click = async (label: string) => {
      expect(button(label), label).toBeDefined();
      await act(async () => button(label)!.click());
    };
    const fill = async (label: string, value: string) =>
      act(async () => changeInput(container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!, value));
    const text = () => container.textContent?.replace(/\s/g, "");
    await click("Todos");
    mock.mockClear();
    await click("Composição");
    const composition = container.querySelector('[aria-label="Composição do preço"]')!.textContent?.replace(/\s/g, "");
    expect(composition).toContain(shop ? "ComissãoR$14,00" : "ComissãoR$6,00");
    expect(composition).toContain(shop ? "AdicionalCPFR$1,00" : "TaxadeserviçodeenvioR$6,00");
    expect(composition).toContain(shop ? "LucroR$7,00" : "LucroR$24,00");
    await click("Promoções");
    expect(container.querySelector('[aria-label="Composição do preço"]')).toBeNull();
    await fill("Desconto em porcentagem", "10");
    await click("Conferir margem");
    expect(text()).toContain("PreçofinalR$90,00");
    expect(text()).toContain(shop ? "LucrocomdescontoR$4,00" : "LucrocomdescontoR$15,80");
    expect(text()).toContain(shop ? "Abaixodametade15,00%" : "Atingeametade15,00%");
    await click("Preço antes do desconto");
    await fill("Desconto em porcentagem", "20");
    expect(text()).toContain("PreçodereferênciaR$125,00");
    await click("Margem alvo");
    await fill("Margem final desejada", "10");
    await click("Calcular desconto");
    expect(text()).toContain("Margemfinal");
    expect(text()).toContain("Atingeametadapromoçãode10,00%");
    expect(text()).toContain("Metaoriginal15,00%");
    expect(text()).not.toContain("Abaixodametade15,00%");
    await click("Preço alvo");
    await fill("Preço final desejado", "48,00");
    await click("Conferir margem");
    expect(text()).toContain(shop ? "Lucrocomdesconto-R$20,98" : "Lucrocomdesconto-R$18,56");
    await fill("Preço de Produto Shopee", "120");
    expect(text()).not.toContain("Lucrocomdesconto");
    expect(text()).toContain("PreçosimuladoR$120,00");
    await fill("Custo de Produto Shopee", "");
    expect(text()).toContain("Informeocusto");
    expect(mock).not.toHaveBeenCalled();
  });


  it("abre composição e promoções no próprio cartão, sem salvar nem enviar ao Bling", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ok: true, scenarios: [{ listingTypeId: "gold_special", suggestedPrice: 120, netProfit: 19.2, netMarginPercent: 16 }]
    }));
    vi.stubGlobal("fetch", fetchMock);
    const item = workspaceResult({
      taxPercent: 6, extraFixedFee: 2, fixedFeeAmount: 4,
      productReview: { blingProductId: "100", marketplacePriceApprovals: [
        {id: "approval-a", status: "approved", approvedPriceCents: 15000}
      ] }
    });
    await act(async () => root.render(createElement(MlPricingPanel, {
      projectId: "project-1", manualPricingProducts: manualStubFor([item]), decidedResults: [item], competitorProducts: []
    })));
    const click = async (label: string) => {
      const b = Array.from(container.querySelectorAll("button")).find(b=>b.textContent?.trim()===label);
      expect(b, label).toBeDefined();
      await act(async()=>b!.click());
    };
    await click("Composição");
    const composition = container.querySelector('[aria-label="Composição do preço recomendado"]')!;
    const summary = composition.textContent?.replace(/\s/g,"");
    expect(summary).toContain("ComissãoR$16,00");
    expect(summary).toContain("TarifafixaR$4,00");
    expect(summary).toContain("LucroR$57,00");
    await click("Promoções");
    expect(container.contains(composition)).toBe(false);
    const input = () => container.querySelector<HTMLInputElement>('input[aria-label="Desconto em porcentagem"]')!;
    await act(async()=>changeInput(input(), "20"));
    expect(container.textContent?.replace(/\s/g,"")).toContain("PreçofinalR$120,00");
    expect(fetchMock).not.toHaveBeenCalled();
    await click("Conferir margem");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/pricing/results/ml-result-1/simulate");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).price).toBe(120);
    expect(container.textContent).toContain("16,00%");
    await click("Preço antes do desconto");
    await act(async()=>changeInput(input(), "20"));
    expect(container.textContent?.replace(/\s/g,"")).toContain("R$187,50");
    await act(async()=>changeInput(input(), "100"));
    expect(container.textContent).not.toContain("187,50");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await click("Promoções");
    expect(input()).toBeNull();
  });

  it("expande e recolhe cada linha de forma independente, sem duplicar o simulador", async () => {
    const results = [
      workspaceResult({
        id: "workspace-a",
        productReviewId: "review-a",
        productName: "Cabo USB",
        sku: "CAB-1",
        productReview: {
          blingProductId: "bling-a",
          marketplacePriceApprovals: [{
            id: "approval-a",
            status: "approved",
            approvedPriceCents: 15000
          }]
        }
      }),
      workspaceResult({
        id: "workspace-b",
        productReviewId: "review-b",
        productName: "Fone Bluetooth",
        sku: "FON-2",
        categoryStatus: "suggested"
      }),
      workspaceResult({
        id: "workspace-c",
        productReviewId: "review-c",
        productName: "Mouse sem fio",
        sku: "MOU-3",
        categoryStatus: "missing"
      })
    ];

    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results,
        competitorProducts: []
      }));
    });
    // Card fundido: o filtro padrao agora e "Aguardando" (sem produto
    // aguardando aqui, a lista ficaria vazia) - troca pra "Pendentes", que
    // ja exclui o Cabo USB (aprovado) igual o antigo padrao do workspace.
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Pendentes")
        ?.click();
    });

    // O filtro "Pendentes" ja exclui o Cabo USB, que ja esta
    // aprovado - as duas linhas pendentes ficam visiveis ao mesmo tempo,
    // sem "produto selecionado" nenhum.
    expect(container.textContent).not.toContain("Cabo USB");
    expect(container.textContent).toContain("Fone Bluetooth");
    expect(container.textContent).toContain("Mouse sem fio");
    // Fundido com as "Regras desta rodada" (Tarefa 5), o painel sempre tem 4
    // inputs decimais fixos no topo (Margem %, Imposto %, Encargo extra % e
    // Encargo extra R$), mesmo sem nenhum card expandido - antes esses
    // campos ficavam num componente separado (MlPricingPanel antigo).
    const RULE_DECIMAL_INPUTS = 4;
    // Cada card decidido visivel (Fone e Mouse) tem tambem seu input de
    // Custo, mesmo recolhido - o card decidido do ML ganhou custo editavel
    // na revisao final (achado Important #3), igual Shopee/TikTok ja tinham.
    const BASE_DECIMAL_INPUTS = RULE_DECIMAL_INPUTS + 2;
    expect(container.querySelectorAll('input[inputmode="decimal"]'))
      .toHaveLength(BASE_DECIMAL_INPUTS);

    const headsetToggle = container.querySelector(
      'button[aria-label="Detalhes de Fone Bluetooth"]'
    ) as HTMLButtonElement;
    await act(async () => headsetToggle.click());
    expect(headsetToggle.getAttribute("aria-expanded")).toBe("true");
    // Seu custo + Preço de venda do simulador, mais o campo alvo da
    // calculadora de cupom (modo "Preço alvo" por padrao) do Fone Bluetooth -
    // so essa linha esta expandida (+ os 4 fixos das regras da rodada).
    expect(container.querySelectorAll('input[inputmode="decimal"]'))
      .toHaveLength(BASE_DECIMAL_INPUTS + 3);

    const mouseToggle = container.querySelector(
      'button[aria-label="Detalhes de Mouse sem fio"]'
    ) as HTMLButtonElement;
    await act(async () => mouseToggle.click());
    // Diferente do painel unico de antes: as duas linhas ficam abertas
    // simultaneamente, cada uma com seu proprio simulador + calculadora de cupom.
    expect(container.querySelectorAll('input[inputmode="decimal"]'))
      .toHaveLength(BASE_DECIMAL_INPUTS + 6);
    expect(headsetToggle.getAttribute("aria-expanded")).toBe("true");

    await act(async () => headsetToggle.click());
    expect(headsetToggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelectorAll('input[inputmode="decimal"]'))
      .toHaveLength(BASE_DECIMAL_INPUTS + 3);
  });

  it("busca por nome e SKU e mantém categoria não confirmada como pendente", async () => {
    const results = [
      workspaceResult({
        id: "workspace-a",
        productReviewId: "review-a",
        productName: "Cabo USB",
        sku: "CAB-1"
      }),
      workspaceResult({
        id: "workspace-b",
        productReviewId: "review-b",
        productName: "Fone Bluetooth",
        sku: "FON-ALERTA",
        categoryStatus: "suggested"
      }),
      workspaceResult({
        id: "workspace-c",
        productReviewId: "review-c",
        productName: "Mouse sem fio",
        sku: "MOU-3"
      })
    ];

    expect(filterWorkspaceResults(results, "all", "fone", {}))
      .toEqual([results[1]]);
    expect(filterWorkspaceResults(results, "all", "fon-alerta", {}))
      .toEqual([results[1]]);
    expect(filterWorkspaceResults(results, "pending", "", {}))
      .toEqual([results[1]]);
    expect(filterWorkspaceResults(results, "alerts", "", {}))
      .toEqual([]);

    const unavailable = workspaceResult({
      id: "workspace-unavailable",
      status: "error",
      suggestedPrice: null,
      error: "Cotação oficial indisponível",
      scenarios: [{
        ...workspaceResult().scenarios![0],
        quoteConfidence: "unavailable"
      }]
    });
    const negativeProfit = workspaceResult({
      id: "workspace-negative",
      cost: 200
    });
    const aboveMarket = workspaceResult({
      id: "workspace-above",
      competitivenessStatus: "acima do mercado"
    });
    expect(filterWorkspaceResults(
      [unavailable, negativeProfit, aboveMarket],
      "alerts",
      "",
      {}
    ).map((result) => result.id)).toEqual([
      "workspace-unavailable"
    ]);

    const currentApproval = {
      id: "approval-current",
      status: "approved",
      approvedPriceCents: 15000
    };
    expect(filterWorkspaceResults(
      results,
      "pending",
      "",
      { [results[0].id]: currentApproval }
    )).toEqual([results[1]]);
    expect(filterWorkspaceResults(
      results,
      "approved",
      "",
      { [results[0].id]: currentApproval }
    )).toEqual([results[0]]);

    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results,
        competitorProducts: []
      }));
    });
    const search = container.querySelector(
      'input[aria-label="Buscar produto ou SKU"]'
    ) as HTMLInputElement;
    await act(async () => changeInput(search, "MOU-3"));
    expect(container.querySelector(
      'button[aria-label="Detalhes de Mouse sem fio"]'
    )).not.toBeNull();
    expect(container.querySelector(
      'button[aria-label="Detalhes de Cabo USB"]'
    )).toBeNull();

    await act(async () => {
      changeInput(search, "");
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Pendentes")
        ?.click();
    });
    expect(container.querySelector(
      'button[aria-label="Detalhes de Fone Bluetooth"]'
    )).not.toBeNull();
    expect(container.querySelector(
      'button[aria-label="Detalhes de Mouse sem fio"]'
    )).toBeNull();
  });

  it("mantém como pronto um preço gerado sem cenário de cotação correspondente", () => {
    const withoutCurrentQuote = workspaceResult({
      id: "workspace-without-current-quote",
      scenarios: [{
        ...workspaceResult().scenarios![0],
        listingTypeId: "gold_pro"
      }]
    });

    expect(filterWorkspaceResults(
      [withoutCurrentQuote],
      "ready",
      "",
      {}
    )).toEqual([withoutCurrentQuote]);
  });

  it("mantem selecao e todas as linhas visiveis ao trocar de filtro, sem navegacao", async () => {
    const approved = {
      id: "approval-workspace-a",
      status: "approved",
      approvedPriceCents: 15000
    };
    const results = [
      workspaceResult({
        id: "workspace-a",
        productReviewId: "review-a",
        productName: "Cabo USB",
        sku: "CAB-1",
        productReview: {
          blingProductId: "bling-a",
          marketplacePriceApprovals: [approved]
        }
      }),
      workspaceResult({
        id: "workspace-b",
        productReviewId: "review-b",
        productName: "Fone Bluetooth",
        sku: "FON-2",
        categoryStatus: "suggested"
      }),
      workspaceResult({
        id: "workspace-c",
        productReviewId: "review-c",
        productName: "Mouse sem fio",
        sku: "MOU-3",
        categoryStatus: "missing"
      })
    ];

    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(results),
        decidedResults: results,
        competitorProducts: []
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    // Todas as linhas ficam visiveis de uma vez - nao ha "navegacao" entre produtos.
    expect(container.textContent).toContain("Cabo USB");
    expect(container.textContent).toContain("Fone Bluetooth");
    expect(container.textContent).toContain("Mouse sem fio");

    const selection = container.querySelector(
      'input[aria-label="Selecionar Cabo USB para gerar precificação ou envio ao Bling"]'
    ) as HTMLInputElement;
    await act(async () => selection.click());
    expect(selection.checked).toBe(true);

    await act(async () => container.querySelector<HTMLButtonElement>(
      'button[aria-label="Detalhes de Fone Bluetooth"]'
    )?.click());
    // Expandir outra linha nao mexe na selecao/aprovacao de Cabo USB.
    expect((container.querySelector(
      'input[aria-label="Selecionar Cabo USB para gerar precificação ou envio ao Bling"]'
    ) as HTMLInputElement).checked).toBe(true);

    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Pendentes")
        ?.click();
    });
    expect(container.textContent).toContain("Fone Bluetooth");
    expect(container.textContent).toContain("Mouse sem fio");
    expect(container.textContent).not.toContain("Cabo USB");
  });

  it("abre os concorrentes persistidos do produto expandido dentro do workspace", async () => {
    const result = workspaceResult({
      productReviewId: "ml-parent-1",
      variationCount: 2
    });
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor([result]),
        decidedResults: [result],
        competitorProducts: [{
          productId: "ml-parent-1",
          productName: "Produto ML",
          hasSuccessfulRefresh: true,
          competitorSet: competitorSet()
        }]
      }));
    });
    // Sem produto "aguardando" nesse cenario - troca pro filtro "Todos".
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    expect(container.textContent).toContain("2 variações");
    await act(async () => container.querySelector<HTMLButtonElement>(
      'button[aria-label="Detalhes de Produto ML"]'
    )?.click());

    const review = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Ver concorrentes (6)");
    await act(async () => review?.click());

    expect(container.querySelector(
      '[role="dialog"][aria-label="Concorrentes de Produto ML"]'
    )).not.toBeNull();
    expect(container.textContent).toContain("Concorrente 0");
  });

  it("mantem controles editaveis por linha e publica numa unica barra no rodape", async () => {
    const approved = {
      id: "approval-workspace-a",
      status: "approved",
      approvedPriceCents: 15000
    };
    const decidedResults = [
      workspaceResult({
        id: "workspace-a",
        productReviewId: "review-a",
        productReview: {
          blingProductId: "bling-a",
          marketplacePriceApprovals: [approved]
        }
      }),
      workspaceResult({
        id: "workspace-b",
        productReviewId: "review-b",
        productName: "Outro produto"
      })
    ];
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor(decidedResults),
        decidedResults,
        competitorProducts: []
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });

    // Uma unica barra de publicacao, no rodape - igual Shopee/TikTok, sem
    // ser sticky (o layout mestre-detalhe que precisava dela sumiu).
    const publishers = container.querySelectorAll('[data-presentation="panel"]');
    expect(publishers).toHaveLength(1);
    // As duas linhas ficam visiveis e editaveis ao mesmo tempo (cards, nao
    // mais tabela) - a barra de publicacao vem depois delas no documento.
    const cards = container.querySelectorAll('input[type="checkbox"]');
    expect(cards).toHaveLength(2);
    expect(
      cards[cards.length - 1].compareDocumentPosition(publishers[0]) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    const selection = container.querySelector(
      'input[aria-label="Selecionar Produto ML para gerar precificação ou envio ao Bling"]'
    ) as HTMLInputElement;
    await act(async () => selection.click());
    expect(selection.checked).toBe(true);
    // O preço do outro produto já foi gerado, então o card fica pronto e o
    // checkbox também representa seleção para envio ao Bling.
    const otherSelection = container.querySelector(
      'input[aria-label="Selecionar Outro produto para gerar precificação ou envio ao Bling"]'
    ) as HTMLInputElement;
    expect(otherSelection).not.toBeNull();
    await act(async () => otherSelection.click());
    expect(otherSelection.checked).toBe(true);
    expect(selection.checked).toBe(true);
  });

  it.each([true, false])("reprecifica produto ML pronto selecionado, com aprovação=%s", async (approved) => {
    const readyResult = workspaceResult({
      id: "result-ready",
      productReviewId: "review-ready",
      productName: "Produto Pronto",
      productReview: {
        blingProductId: "bling-1",
        marketplacePriceApprovals: approved ? [{
          id: "approval-1", status: "approved", approvedPriceCents: 15000
        }] : []
      }
    });
    const unselected = workspaceResult({
      id: "result-unselected", productReviewId: "review-unselected", productName: "Não selecionado"
    });
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url === "/api/projects/project-1/generate-ml-prices") {
        return jsonResponse({ ok: true, total: 2, runId: "run-1" });
      }
      return jsonResponse({ ok: true, approval: {
        id: "approval-auto", status: "approved", approvedPriceCents: 15000
      } });
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        defaults: { marginPercent: 27, taxPercent: 6 },
        manualPricingProducts: [
          ...manualStubFor([readyResult, unselected]),
          { id: "review-pending", sku: null, name: "Produto Pendente", cost: 50, defaultPrice: 80, thumbnail: null }
        ],
        decidedResults: [readyResult, unselected],
        competitorProducts: []
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")?.click();
    });
    const generateButton = () => Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Gerar precificação")) as HTMLButtonElement;
    expect(generateButton().disabled).toBe(true);
    const selection = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
      .find((input) => input.getAttribute("aria-label")?.startsWith("Selecionar Produto Pronto "))!;
    expect(selection).toBeDefined();
    await act(async () => selection.click());
    expect(selection.checked).toBe(true);
    expect(generateButton().disabled).toBe(false);
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto Pendente para gerar precificação"]'
      )!.click();
    });
    await act(async () => {
      generateButton().click();
      await flushPromises();
    });
    const generationCalls = fetchMock.mock.calls.filter(([url]) => url === "/api/projects/project-1/generate-ml-prices");
    expect(generationCalls).toHaveLength(1);
    expect(JSON.parse(generationCalls[0][1].body)).toMatchObject({
      productReviewIds: ["review-ready", "review-pending"], marginPercent: 27, taxPercent: 6
    });
    const busyButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Gerando...")) as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/bling/"))).toBe(false);
  });

  it("repassa configuredStoreId pro BlingPricePublisher, sem exigir reselecao manual do canal (fix round 1, achado Important #2)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      batchId: "batch-1",
      expiresAt: "2026-08-01T00:00:00.000Z",
      items: []
    }));
    vi.stubGlobal("fetch", fetchMock);
    const approval = { id: "approval-1", status: "approved", approvedPriceCents: 15000 };
    const result = workspaceResult({
      id: "result-approved",
      productReviewId: "review-approved",
      productReview: { blingProductId: "bling-1", marketplacePriceApprovals: [approval] }
    });

    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor([result]),
        decidedResults: [result],
        competitorProducts: [],
        configuredStoreId: "store-22"
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto ML para gerar precificação ou envio ao Bling"]'
      )?.click();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Enviar preços ao Bling")
        ?.click();
      await flushPromises();
    });

    // Com configuredStoreId presente, o publisher vai direto pra preview
    // (POST /bling-prices/preview) em vez de listar canais primeiro - sem o
    // fix, o publisher nao recebia o prop e sempre caia no fluxo de
    // reselecionar canal (GET /bling-stores).
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/project-1/bling-prices/preview",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/projects/project-1/bling-stores",
      expect.anything()
    );
  });

  it("não oferece ações manuais de aprovação ou retirada de preço", async () => {
    const approval = { id: "approval-1", status: "approved", approvedPriceCents: 15000 };
    const result = workspaceResult({
      id: "result-approved",
      productReviewId: "review-approved",
      productReview: { blingProductId: "bling-1", marketplacePriceApprovals: [approval] }
    });

    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor([result]),
        decidedResults: [result],
        competitorProducts: []
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });
    await act(async () => {
      container.querySelector<HTMLInputElement>(
        '[aria-label="Selecionar Produto ML para gerar precificação ou envio ao Bling"]'
      )?.click();
    });
    expect((container.querySelector(
      '[aria-label="Selecionar Produto ML para gerar precificação ou envio ao Bling"]'
    ) as HTMLInputElement).checked).toBe(true);

    expect(Array.from(container.querySelectorAll("button"))
      .some((button) => /Aprovar preço|Retirar aprovação/.test(button.textContent || "")))
      .toBe(false);
    expect(container.querySelector(
      '[aria-label="Selecionar Produto ML para gerar precificação ou envio ao Bling"]'
    )).not.toBeNull();
  });

  it("apresenta categoria confirmada com id, nome e origem oficial", async () => {
    const cases = [
      ["confirmed_listing", "Anúncio confirmado"],
      ["confirmed_catalog", "Catálogo confirmado"],
      ["confirmed_manual", "Confirmação manual"]
    ] as const;

    for (const [categoryStatus, origin] of cases) {
      await act(async () => {
        root.render(createElement(MlCategoryConfirmation, {
          result: workspaceResult({
            categoryStatus,
            categoryId: "MLB123",
            categoryName: "Acessórios eletrônicos"
          }),
          busy: false,
          onUpdated: vi.fn()
        }));
      });
      expect(container.textContent).toContain("MLB123");
      expect(container.textContent).toContain("Acessórios eletrônicos");
      expect(container.textContent).toContain(origin);
    }
  });

  it("limita sugestoes a tres, confirma a escolhida e entrega a matriz atualizada", async () => {
    const updated = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      ok: true,
      result: {
        categoryId: "MLB202",
        categoryName: "Categoria escolhida",
        categoryStatus: "confirmed_manual",
        categoryConfirmedAt: "2026-07-28T15:00:00.000Z",
        categoryRevision: 2,
        suggestedPrice: 180,
        marketplaceFeePercent: 13,
        marketplaceFeeAmount: 23.4,
        fixedFeeAmount: 2,
        shippingCostAmount: 14,
        buyerFreeShipping: true,
        listingTypeId: "gold_pro",
        scenarios: [{
          id: "scenario-new",
          listingTypeId: "gold_pro",
          suggestedPrice: 180,
          marketplaceFeePercent: 13,
          marketplaceFeeAmount: 23.4,
          fixedFeeAmount: 2,
          shippingCostAmount: 14,
          taxAmount: 9,
          extraFeeAmount: 3,
          netReceivable: 140.6,
          netProfit: 75.6,
          netMarginPercent: 42,
          buyerShippingStatus: "free",
          quoteConfidence: "official",
          missingContext: null
        }]
      }
    }));
    vi.stubGlobal("fetch", fetchMock);
    const suggested = workspaceResult({
      categoryStatus: "suggested",
      categorySuggestions: JSON.stringify([
        { categoryId: "MLB201", categoryName: "Primeira" },
        { categoryId: "MLB202", categoryName: "Segunda" },
        { categoryId: "MLB203", categoryName: "Terceira" },
        { categoryId: "MLB204", categoryName: "Quarta" }
      ])
    });

    await act(async () => {
      root.render(createElement(MlCategoryConfirmation, {
        result: suggested,
        busy: false,
        onUpdated: updated
      }));
    });

    expect(container.querySelectorAll('input[name="ml-category-ml-result-1"]'))
      .toHaveLength(3);
    const second = container.querySelector(
      'input[value="MLB202"]'
    ) as HTMLInputElement;
    await act(async () => second.click());
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Confirmar categoria")
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/pricing/results/ml-result-1/category",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ categoryId: "MLB202" })
      })
    );
    expect(updated).toHaveBeenCalledWith(expect.objectContaining({
      categoryId: "MLB202",
      suggestedPrice: 180,
      listingTypeId: "gold_pro",
      scenarios: [expect.objectContaining({ id: "scenario-new" })]
    }));
    expect(routerRefresh).toHaveBeenCalledTimes(1);
    expect(updated.mock.invocationCallOrder[0])
      .toBeLessThan(routerRefresh.mock.invocationCallOrder[0]);
  });

  it("mantem a categoria escolhida e mostra a mensagem em conflito", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      ok: false,
      error: "A categoria mudou durante a confirmação."
    }, false)));
    await act(async () => {
      root.render(createElement(MlCategoryConfirmation, {
        result: workspaceResult({
          categoryStatus: "suggested",
          categorySuggestions: JSON.stringify([
            { categoryId: "MLB201", categoryName: "Primeira" },
            { categoryId: "MLB202", categoryName: "Segunda" }
          ])
        }),
        busy: false,
        onUpdated: vi.fn()
      }));
    });
    const second = container.querySelector(
      'input[value="MLB202"]'
    ) as HTMLInputElement;
    await act(async () => second.click());
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Confirmar categoria")
        ?.click();
      await flushPromises();
    });

    expect(second.checked).toBe(true);
    expect(container.textContent).toContain(
      "A categoria mudou durante a confirmação."
    );
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("recategoriza estado ausente e ignora resposta pertencente a outro produto", async () => {
    const pending = deferred<Pick<Response, "ok" | "json">>();
    const updated = vi.fn();
    vi.stubGlobal("fetch", vi.fn(() => pending.promise));
    await act(async () => {
      root.render(createElement(MlCategoryConfirmation, {
        result: workspaceResult({
          id: "missing-a",
          categoryStatus: "missing",
          categoryId: null,
          categoryName: null
        }),
        busy: false,
        onUpdated: updated
      }));
    });
    const retry = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Tentar categorizar novamente");
    expect(retry).toBeTruthy();
    await act(async () => retry?.click());
    await act(async () => {
      root.render(createElement(MlCategoryConfirmation, {
        result: workspaceResult({ id: "missing-b", categoryStatus: "missing" }),
        busy: false,
        onUpdated: updated
      }));
    });
    await act(async () => {
      pending.resolve(jsonResponse({
        ok: true,
        suggestions: [{ categoryId: "MLB999", categoryName: "Antiga" }]
      }));
      await flushPromises();
    });

    expect(updated).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Antiga");
  });

  it("resume posicao pelo conjunto persistente e abre a revisao detalhada", async () => {
    const review = vi.fn();
    await act(async () => {
      root.render(createElement(MlMarketPosition, {
        simulatedPrice: 30,
        competitorSet: competitorSet(),
        onReview: review
      }));
    });

    expect(container.textContent).toContain("R$ 2,10 acima da média");
    expect(container.textContent).toContain("R$ 24,90 — R$ 31,90");
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === "Ver concorrentes (6)");
    await act(async () => button?.click());
    expect(review).toHaveBeenCalledTimes(1);
  });

  it("mantem a categoria não confirmada pendente sem botão de aprovação", async () => {
    const result = workspaceResult({
      categoryStatus: "suggested",
      categorySuggestions: JSON.stringify([
        { categoryId: "MLB201", categoryName: "Primeira" }
      ])
    });
    await act(async () => {
      root.render(createElement(MlPricingPanel, {
        projectId: "project-1",
        manualPricingProducts: manualStubFor([result]),
        decidedResults: [result],
        competitorProducts: []
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Todos")
        ?.click();
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        `button[aria-label="Detalhes de ${result.productName}"]`
      )?.click();
      await flushPromises();
    });

    expect(Array.from(container.querySelectorAll("button"))
      .some((button) => button.textContent?.includes("Aprovar preço")))
      .toBe(false);
    expect(container.textContent).toContain("Pendente · confirmar categoria");
    for (const label of [
      "Preço de venda",
      "Clássico",
      "Premium",
      "Frete para comprador",
      "Reputação",
      "Imposto",
      "Encargo extra %",
      "Encargo extra R$"
    ]) {
      expect(container.textContent).toContain(label);
    }
    expect(container.textContent).toContain("Nenhum concorrente com preço capturado");
  });

  it("não exibe botão de aprovação manual no workspace de precificação", async () => {
    const harnessResult = workspaceResult();
    let renderIndex = 0;

    async function renderExpandedRow() {
      renderIndex += 1;
      await act(async () => {
        root.render(createElement(MlPricingPanel, {
          key: String(renderIndex),
          projectId: "project-1",
          manualPricingProducts: manualStubFor([harnessResult]),
          decidedResults: [harnessResult],
          competitorProducts: []
        }));
      });
      await act(async () => {
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent === "Todos")
          ?.click();
      });
      await act(async () => {
        container.querySelector<HTMLButtonElement>(
          `button[aria-label="Detalhes de ${harnessResult.productName}"]`
        )?.click();
        await flushPromises();
      });
      await act(async () => {
        await flushPromises();
      });
      expect(Array.from(container.querySelectorAll("button"))
        .some((button) => button.textContent?.includes("Aprovar preço")))
        .toBe(false);
    }

    await renderExpandedRow();
  });

  it("faz lock do push, registra resultado honesto e conserva somente falhos para retry", async () => {
    const push = deferred<{
      ok: boolean;
      status: number;
      json: () => Promise<Record<string, unknown>>;
    }>();
    const retained = vi.fn();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          preview: {
            batchId: "batch-1",
            expiresAt: "2026-07-28T20:00:00.000Z",
            items: [
              {
                id: "item-a",
                parentProductReviewId: "parent-a",
                productReviewId: "parent-a",
                sku: "A",
                oldPriceCents: 1000,
                oldPromotionalPriceCents: 900,
                newPriceCents: 1200,
                newPromotionalPriceCents: 0,
                status: "ready",
                message: null
              },
              {
                id: "item-b",
                parentProductReviewId: "parent-b",
                productReviewId: "parent-b",
                sku: "B",
                oldPriceCents: 2000,
                oldPromotionalPriceCents: 1900,
                newPriceCents: 2200,
                newPromotionalPriceCents: 0,
                status: "ready",
                message: null
              }
            ]
          }
        })
      })
      .mockImplementationOnce(() => push.promise);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-1",
        marketplace: "mercado_livre",
        selections: [
          publisherSelection("approval-a", "parent-a"),
          publisherSelection("approval-b", "parent-b")
        ],
        configuredStoreId: "22",
        onRetainSelections: retained
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Enviar preços ao Bling")
        ?.click();
      await flushPromises();
    });
    const confirm = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Confirmar envio ao Bling");
    await act(async () => {
      confirm?.click();
      confirm?.click();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-1/bling-prices/push",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ batchId: "batch-1" })
      })
    );

    await act(async () => {
      push.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          result: {
            batchId: "batch-1",
            status: "partial",
            items: [
              { id: "item-a", status: "already_updated", message: null },
              {
                id: "item-b",
                status: "conflict",
                message: "Preço mudou."
              }
            ]
          }
        })
      });
      await flushPromises();
    });

    expect(container.textContent).toContain("Enviado parcialmente");
    const alreadyUpdatedRow = Array.from(container.querySelectorAll("tr"))
      .find((row) => row.textContent?.includes("Pai · A"));
    expect(alreadyUpdatedRow?.textContent).toContain("Já atualizado");
    expect(container.textContent).toContain("Conflito");
    expect(retained).toHaveBeenCalledWith(["approval-b"]);
    expect(routerRefresh).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        preview: {
          batchId: "batch-retry",
          expiresAt: "2026-07-28T20:05:00.000Z",
          items: [{
            id: "item-b-retry",
            parentProductReviewId: "parent-b",
            productReviewId: "parent-b",
            sku: "B",
            oldPriceCents: 2000,
            oldPromotionalPriceCents: 1900,
            newPriceCents: 2200,
            newPromotionalPriceCents: 0,
            status: "ready",
            message: null
          }]
        }
      })
    });
    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-1",
        marketplace: "shopee",
        selections: [publisherSelection("approval-b", "parent-b")],
        configuredStoreId: "22",
        onRetainSelections: retained
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Enviar preços ao Bling")
        ?.click();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/projects/project-1/bling-prices/preview",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          marketplace: "shopee",
          approvalIds: ["approval-b"]
        })
      })
    );
  });

  it("confere vínculo Mercado Livre sem enviar preço e exige confirmar antes de associar o SKU", async () => {
    const item = {
      id: "item", parentProductReviewId: "pai", productReviewId: "pai", sku: "ABC",
      oldPriceCents: null, oldPromotionalPriceCents: null, newPriceCents: 4500,
      newPromotionalPriceCents: 0, status: "missing_product_id", message: "Sem ID"
    };
    const f = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ok:true, preview:{batchId:"b",expiresAt:"2099-01-01",items:[item]}}))
      .mockResolvedValueOnce(jsonResponse({ok:true, match:{productId:"55",bindingId:"60",code:"MLB123"}}))
      .mockResolvedValueOnce(jsonResponse({ok:true,linked:true}));
    vi.stubGlobal("fetch", f);
    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "p", marketplace: "mercado_livre", configuredStoreId: "77",
        selections: [publisherSelection("approval", "pai")]
      }));
    });
    const click = async (name: string) => act(async () => {
      Array.from(container.querySelectorAll("button")).find(button => button.textContent === name)!.click();
      await flushPromises();
    });
    await click("Enviar preços ao Bling");
    await click("Conferir SKU no Bling");
    expect(container.textContent).toContain("MLB123");
    expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ itemId:"item", sku:"ABC" });
    await click("Confirmar vínculo");
    expect(JSON.parse(f.mock.calls[2][1].body).confirm).toMatchObject({productId:"55",bindingId:"60",code:"MLB123"});
    expect(f.mock.calls.map(call => call[0].split("/").pop())).toEqual(["preview","sku","sku"]);
    expect(container.textContent).toContain("Nenhum preço foi enviado");
    expect(container.textContent).not.toContain("Confirmar envio ao Bling");
  });

  it("nao finge sucesso em indisponibilidade e orienta refazer preview em conflito", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          preview: {
            batchId: "batch-1",
            expiresAt: "2026-07-28T20:00:00.000Z",
            items: [{
              id: "item-1",
              parentProductReviewId: "parent-1",
              productReviewId: "parent-1",
              sku: "PAI",
              oldPriceCents: null,
              oldPromotionalPriceCents: null,
              newPriceCents: 1200,
              newPromotionalPriceCents: 0,
              status: "missing_link",
              message: "Sem vínculo."
            }]
          }
        })
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          ok: false,
          error: "A prévia expirou. Gere uma nova prévia."
        })
      });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-1",
        marketplace: "mercado_livre",
        selections: [publisherSelection("approval-1", "parent-1")],
        configuredStoreId: "22"
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Enviar preços ao Bling")
        ?.click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Não vinculado");
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Confirmar envio ao Bling")
        ?.click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Refaça a prévia");
    expect(container.textContent).not.toContain("Enviado");
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("faz refresh fail-safe quando a prévia descobre aprovação stale", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({
        ok: false,
        error: "Os dados usados na aprovação mudaram."
      })
    }));

    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-1",
        marketplace: "shopee",
        selections: [publisherSelection("approval-stale", "parent-1")],
        configuredStoreId: "22"
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Enviar preços ao Bling")
        ?.click();
      await flushPromises();
    });

    expect(container.textContent).toContain(
      "Os dados usados na aprovação mudaram."
    );
    expect(routerRefresh).toHaveBeenCalledOnce();
  });

  it("mostra indisponibilidade 503 sem perder sucessos confirmados nem reenviá-los", async () => {
    const retained = vi.fn();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          preview: {
            batchId: "batch-503",
            expiresAt: "2026-07-28T20:00:00.000Z",
            items: [
              {
                id: "item-ok",
                parentProductReviewId: "parent-ok",
                productReviewId: "parent-ok",
                sku: "OK",
                oldPriceCents: 1000,
                oldPromotionalPriceCents: null,
                newPriceCents: 1200,
                newPromotionalPriceCents: 0,
                status: "ready",
                message: null
              },
              {
                id: "item-failed",
                parentProductReviewId: "parent-failed",
                productReviewId: "parent-failed",
                sku: "FALHA",
                oldPriceCents: 1000,
                oldPromotionalPriceCents: null,
                newPriceCents: 1200,
                newPromotionalPriceCents: 0,
                status: "ready",
                message: null
              }
            ]
          }
        })
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({
          ok: false,
          error: "O lote foi processado, mas a auditoria falhou.",
          result: {
            batchId: "batch-503",
            status: "partial",
            items: [
              { id: "item-ok", status: "sent", message: null },
              {
                id: "item-failed",
                status: "error",
                message: "Auditoria indisponível."
              }
            ]
          }
        })
      });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-1",
        marketplace: "shopee",
        selections: [
          publisherSelection("approval-ok", "parent-ok"),
          publisherSelection("approval-failed", "parent-failed")
        ],
        configuredStoreId: "22",
        onRetainSelections: retained
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Enviar preços ao Bling")
        ?.click();
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Confirmar envio ao Bling")
        ?.click();
      await flushPromises();
    });

    expect(container.textContent).toContain(
      "O lote foi processado, mas a auditoria falhou."
    );
    expect(container.textContent).toContain("Enviado parcialmente");
    expect(retained).toHaveBeenCalledWith(["approval-failed"]);
    expect(routerRefresh).toHaveBeenCalledTimes(1);
  });

  it("aborta e ignora preview tardia ao trocar projeto", async () => {
    const oldPreview = deferred<{
      ok: boolean;
      status: number;
      json: () => Promise<Record<string, unknown>>;
    }>();
    const fetchMock = vi.fn(
      (_url: string, _init?: RequestInit) => oldPreview.promise
    );
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-a",
        marketplace: "shopee",
        selections: [publisherSelection("approval-a", "parent-a")],
        configuredStoreId: "22"
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Enviar preços ao Bling")
        ?.click();
      await flushPromises();
    });
    const signal = fetchMock.mock.calls[0]?.[1]?.signal as AbortSignal;

    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-b",
        marketplace: "mercado_livre",
        selections: [publisherSelection("approval-b", "parent-b")],
        configuredStoreId: "33"
      }));
      await flushPromises();
    });
    expect(signal.aborted).toBe(true);

    await act(async () => {
      oldPreview.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          preview: {
            batchId: "old-batch",
            expiresAt: "2026-07-28T20:00:00.000Z",
            items: [{
              id: "old-item",
              parentProductReviewId: "parent-a",
              productReviewId: "parent-a",
              sku: "SKU ANTIGO",
              oldPriceCents: 1000,
              oldPromotionalPriceCents: null,
              newPriceCents: 1200,
              newPromotionalPriceCents: 0,
              status: "ready",
              message: null
            }]
          }
        })
      });
      await flushPromises();
    });
    expect(container.textContent).not.toContain("SKU ANTIGO");
    expect(container.textContent).not.toContain("Confirmar envio ao Bling");
  });

  it("salva somente canal retornado pela rota e invalida a selecao antes de continuar", async () => {
    const retained = vi.fn();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          stores: [
            { id: "22", descricao: "Shopee habilitada" },
            { id: "33", descricao: "Outra habilitada" }
          ]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, config: { blingStoreId: "22" } })
      });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      root.render(createElement(BlingPricePublisher, {
        projectId: "project-1",
        marketplace: "shopee",
        selections: [publisherSelection("approval-1", "parent-1")],
        configuredStoreId: null,
        sellerType: "cnpj",
        onRetainSelections: retained
      }));
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Enviar preços ao Bling")
        ?.click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Shopee habilitada");
    const select = container.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      select.value = "22";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Salvar canal")
        ?.click();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-1/marketplace-config/shopee",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ blingStoreId: "22", sellerType: "cnpj" })
      })
    );
    expect(retained).toHaveBeenCalledWith([]);
    expect(container.textContent).toContain("Aprove novamente");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(routerRefresh).toHaveBeenCalledTimes(1);
  });
});
