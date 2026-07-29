// @vitest-environment happy-dom

import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import {
  ProductSimulator,
  type PricingDecisionResult
} from "@/components/PricingDecisionTable";

const result = {
  id: "result-component",
  productName: "Produto do simulador",
  sku: "SIM-1",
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
  scenarios: [{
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
    mandatoryFreeShipping: false,
    quoteSource: "official_api",
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: null,
    quoteConfidence: "official",
    missingContext: null
  }]
} satisfies PricingDecisionResult;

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

function scenario(price: number, netReceivable: number) {
  return {
    listingTypeId: "gold_special",
    suggestedPrice: price,
    netReceivable,
    netProfit: netReceivable - 50,
    netMarginPercent: 20,
    saleFeeAmount: 20,
    percentageFee: 12,
    fixedFeeAmount: 0,
    shippingCostAmount: 12,
    buyerFreeShipping: false,
    mandatoryFreeShipping: false,
    quoteSource: "official_api",
    billableWeightG: 500,
    shippingDiscountRate: 0,
    shippingDiscountType: "none",
    shippingPromotedAmount: null,
    quoteConfidence: "official",
    missingContext: null
  };
}

function changePrice(container: HTMLElement, value: string) {
  // [0] = Seu custo, [1] = Preço de venda.
  const input = container.querySelectorAll("input")[1] as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("ProductSimulator", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal("React", React);
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(ProductSimulator, { result }));
    });
    vi.clearAllTimers();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("oculta a cotacao anterior e mostra atualizacao durante todo o debounce", async () => {
    const pending = deferred<Response>();
    const fetchMock = vi.fn(() => pending.promise);
    vi.stubGlobal("fetch", fetchMock);

    expect(container.textContent).toContain("R$ 118,00");
    await act(async () => changePrice(container, "175"));

    expect(container.textContent).toContain("Atualizando comissão");
    expect(container.textContent).not.toContain("R$ 118,00");
    vi.advanceTimersByTime(549);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("mantem a resposta atual quando uma requisicao anterior rejeita depois", async () => {
    const older = deferred<Response>();
    const current = deferred<Response>();
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => older.promise)
      .mockImplementationOnce(() => current.promise);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => changePrice(container, "175"));
    vi.advanceTimersByTime(550);
    await act(async () => changePrice(container, "200"));
    vi.advanceTimersByTime(550);

    await act(async () => {
      current.resolve({
        ok: true,
        json: async () => ({ scenarios: [scenario(200, 222)] })
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      older.reject(new Error("falha atrasada"));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("R$ 222,00");
    expect(container.textContent).not.toContain("Cotação indisponível");
  });
});
