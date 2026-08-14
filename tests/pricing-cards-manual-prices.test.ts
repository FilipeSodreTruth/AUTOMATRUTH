import { describe, expect, it } from "vitest";
import { resolveManualPricesPayload } from "@/lib/pricing-cards";

// Logica compartilhada pelos 3 paineis (ML, Shopee, TikTok) no modo
// "Por valor desejado" - achado Important #2 da revisao final.
const aguardando = {
  id: "p1",
  sku: "SKU1",
  name: "Produto 1",
  cost: 50,
  defaultPrice: 79.9,
  thumbnail: null
};
const decidido = {
  id: "p2",
  sku: "SKU2",
  name: "Produto 2",
  cost: 30,
  defaultPrice: 999.9,
  thumbnail: null
};
const decidedResults = [{ productReviewId: "p2", productName: "Produto 2" }];

describe("resolveManualPricesPayload", () => {
  it("usa o valor pre-preenchido e visivel do card aguardando quando nao foi editado", () => {
    const result = resolveManualPricesPayload({
      selectedIds: ["p1"],
      products: [aguardando, decidido],
      decidedResults,
      manualPrices: {}
    });
    expect(result).toEqual({ ok: true, payload: { p1: 79.9 } });
  });

  it("ignora produto nao selecionado, mesmo com defaultPrice valido", () => {
    // A versao antiga iterava TODO manualPricingProducts e mandava tambem o
    // preco de quem o operador nunca marcou.
    const outro = { ...aguardando, id: "p3", name: "Produto 3", defaultPrice: 12.5 };
    const result = resolveManualPricesPayload({
      selectedIds: ["p1"],
      products: [aguardando, outro],
      decidedResults: [],
      manualPrices: {}
    });
    expect(result).toEqual({ ok: true, payload: { p1: 79.9 } });
  });

  it("recusa card decidido selecionado em vez de cair no defaultPrice invisivel", () => {
    const result = resolveManualPricesPayload({
      selectedIds: ["p1", "p2"],
      products: [aguardando, decidido],
      decidedResults,
      manualPrices: {}
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Produto 2");
    expect(result.error).toContain('Valor desejado (líquido)');
  });

  it("prioriza o valor digitado e recusa valor invalido do card aguardando", () => {
    expect(resolveManualPricesPayload({
      selectedIds: ["p1"],
      products: [aguardando],
      decidedResults: [],
      manualPrices: { p1: "1.234,50" }
    })).toEqual({ ok: true, payload: { p1: 1234.5 } });

    const invalido = resolveManualPricesPayload({
      selectedIds: ["p1"],
      products: [aguardando],
      decidedResults: [],
      manualPrices: { p1: "0" }
    });
    expect(invalido).toEqual({ ok: false, error: 'Valor desejado inválido para "Produto 1".' });
  });

  it("bloqueia quando o selecionado nao tem nem digitado nem padrao valido", () => {
    const result = resolveManualPricesPayload({
      selectedIds: ["p1"],
      products: [{ ...aguardando, defaultPrice: null }],
      decidedResults: [],
      manualPrices: {}
    });
    expect(result).toEqual({ ok: false, error: "Nenhum valor desejado válido informado." });
  });
});
