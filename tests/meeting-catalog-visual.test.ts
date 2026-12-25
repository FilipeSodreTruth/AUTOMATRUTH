// @vitest-environment happy-dom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi, afterEach } from "vitest";
import { CatalogPresentation } from "@/components/MeetingCatalog";
import { ChannelCosts } from "@/components/MeetingChannels";
import { Comparison } from "@/components/MeetingResult";
import { analyze, newProduct } from "@/lib/meeting-project";
import { emptyFiscal } from "@/lib/meeting-tax";

afterEach(() => vi.unstubAllGlobals());

function example(id: number, cost: string, simulated = false) {
  const p = newProduct(id);
  p.listing.manual = true;
  p.catalog = { sku: String(id), simulated };
  Object.assign(p.scenario, {
    name: "Item " + id,
    price: "100",
    cost,
    commission: "10",
    freight: "5",
    fee: "0",
    packing: "2",
    ads: "3"
  });
  const a = analyze(p, { ...emptyFiscal, mode: "manual", manual: "5" });
  return { p, a };
}

function render(node: React.ReactElement) {
  vi.stubGlobal("React", React);
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(node);
  return el;
}

function resultView(cost: string) {
  const { p, a } = example(1, cost);
  return render(
    React.createElement(Comparison, {
      product: { ...p, scenario: a.scenario },
      pricing: a.pricing,
      summary: a.summary,
      message: "",
      setPrice: vi.fn(),
      checked: { floor: null, target: null, pending: false, failed: false, retry: vi.fn() }
    })
  );
}

test("separa os preços simulados dos preços informados e das linhas pendentes", () => {
  const lines = [
    example(1, "65"),
    example(2, "70"),
    example(3, "80"),
    example(4, "65", true),
    example(5, "")
  ];
  const el = render(React.createElement(CatalogPresentation, { lines, select: vi.fn() }));
  expect([...el.querySelectorAll("li")].map((li) => li.querySelector("strong")?.textContent)).toEqual([
    "1",
    "1",
    "1",
    "1",
    "1"
  ]);
  expect(el.querySelectorAll("button:disabled")).toHaveLength(1);
  expect(el.querySelectorAll("input,select")).toHaveLength(0);
});

test("a composição soma os adicionais e mantém o detalhamento e a meta", () => {
  const el = resultView("65");
  expect(el.textContent).toContain("Meta de 10% atingida");
  expect(el.querySelector('[aria-label^="Adicionais,"]')?.getAttribute("aria-label")).toContain(
    "5,00% da venda"
  );
  expect(el.querySelector("details")?.textContent).toContain("Publicidade");
  expect(el.querySelector('[aria-label^="Sobra,"]')?.getAttribute("aria-label")).toContain("10,00% da venda");
});

test("em déficit a base do gráfico é o custo total e não há fatia de sobra", () => {
  const el = resultView("100");
  expect(el.textContent).toContain("Déficit por venda");
  expect(el.querySelector('[aria-label^="Sobra,"]')).toBeNull();
  expect(el.querySelector('[aria-label^="Produto,"]')?.getAttribute("aria-label")).toContain(
    "80,00% dos custos"
  );
});

test.each(["shopee", "tiktok"] as const)("mostra só as tarifas automáticas em %s", (market) => {
  const el = render(React.createElement(ChannelCosts, { market, price: "29,90" }));
  expect(el.querySelectorAll("input,select")).toHaveLength(0);
  expect(el.textContent).not.toMatch(/frete/i);
  expect(el.textContent).toContain(market === "tiktok" ? "1,79" : "4,50");
  const { p } = example(1, "9,50");
  const a = analyze(p, { ...emptyFiscal, mode: "manual", manual: "5" }, undefined, undefined, market);
  const view = render(React.createElement(Comparison, {
    product: { ...p, scenario: a.scenario },
    pricing: a.pricing,
    summary: a.summary,
    message: "",
    setPrice: vi.fn(),
    checked: { floor: null, target: null, pending: false, failed: false, retry: vi.fn() }
  }));
  expect(view.textContent).toContain("Tarifas do canal");
  expect(view.textContent).not.toMatch(/frete|envio/i);
});

test("explica a margem inicial e o desconto simulado em reais, sem cobrar publicidade duas vezes", () => {
  const el = resultView("65");
  expect(el.textContent).toContain("Antes da publicidade");
  expect(el.textContent).toContain("13,00%");
  expect(el.textContent?.replaceAll("\u00a0", " ")).toContain("R$ 3,00");
});

test("quantifica a negociação do fornecedor em reais e percentual apenas quando necessária", () => {
  const el = resultView("80");
  expect(el.textContent?.replaceAll("\u00a0", " ")).toContain("R$ 15,00 por unidade (18,75%)");
  expect(el.textContent).toContain("Origem dos dados");
  expect(resultView("65").textContent).not.toContain("negocie uma redução");
});
