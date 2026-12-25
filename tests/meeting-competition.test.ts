// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { SalesMeeting } from "@/components/SalesMeeting";
import { compareAt, emptyScenario } from "@/lib/sales-meeting";
import { priceImpact, impactScale } from "@/lib/meeting-impact";
import { newMeeting } from "@/lib/meeting-project";

test("importa sem clique no ML e atualiza a margem na própria aba assim que chega a cotação", async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.documentElement.setAttribute("data-truth-vendas", "3.0.0");
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  const click = async (label: string) => {
    const button = [...node.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  };
  const room = newMeeting();
  room.fiscal = { ...room.fiscal, mode: "simples", confirmed: true, amount: "400000" };
  const p = room.products[0];
  Object.assign(p.scenario, { name: "Baby look", price: "34,90", packing: "1,20", cost: "9,50", goal: "15" });
  p.listing.free = false;
  p.listing.treeCategory = {
    categoryId: "MLB31447",
    categoryName: "Camisetas",
    categoryPath: [],
    domainName: null,
    domainId: null
  };
  const card = {
    title: "Baby look infantil",
    price: 29.9,
    thumbnail: "https://http2.mlstatic.com/D_Q_NP_123.webp",
    permalink: "https://produto.mercadolivre.com.br/MLB-123"
  };
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let transient = true;
  const competitorTypes: string[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const { price, listingTypeId } = JSON.parse(String(init.body));
    if (price === 29.9) {
      competitorTypes.push(listingTypeId);
      await wait;
      if (transient) {
        transient = false;
        return Response.json({ error: "Indisponível" }, { status: 500 });
      }
    }
    const fee = { commission: 14, total: price === 29.9 ? 4.19 : 4.89, fee: 0, required: false };
    return Response.json({
      standard: { ...fee, free: false, freight: 6.95 },
      free: { ...fee, free: true, freight: 13.85 }
    });
  });
  const post = vi.spyOn(window, "postMessage").mockImplementation(() => {});
  const respond = (requestId: string) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        origin: location.origin,
        data: {
          type: "truth-vendas-result",
          ok: true,
          requestId,
          cards: [
            ...Array.from({ length: 29 }, (_, i) => ({
              ...card,
              title: "Kit " + (i + 2) + " Baby look infantil",
              permalink: card.permalink + "-" + i
            })),
            card
          ]
        }
      })
    );
  const text = () => node.textContent!.replaceAll("\u00a0", " ");
  try {
    await act(async () => root.render(React.createElement(SalesMeeting)));
    const file = node.querySelector('input[accept=".json"]')!;
    Object.defineProperty(file, "files", { value: [new File([JSON.stringify(room)], "teste.json")] });
    await act(async () => {
      file.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click("Concorrência");
    const comparison = [...node.querySelectorAll("h2")].find((el) =>
      el.textContent?.includes("igualar o preço")
    )!.parentElement!;
    expect(comparison.querySelector('[role="status"]')?.textContent).toContain("Cotando");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 550));
    });
    expect(text()).toContain("10,25");
    await click("Importar anúncios");
    const msg = post.mock.calls.map((call) => call[0]).find((m) => m.type === "truth-vendas-search");
    expect(msg?.searchUrl).toEqual("https://lista.mercadolivre.com.br/Baby-look");
    await act(async () => {
      respond("anterior");
    });
    expect(text()).not.toContain("Baby look infantil");
    await act(async () => {
      respond(msg.requestId);
    });
    const results = () => node.querySelectorAll('[aria-label="Anúncios do Mercado Livre"] li');
    expect(results()).toHaveLength(6);
    expect(results()[0].textContent).toContain("Baby look infantil");
    expect(results()[0].textContent).not.toContain("Kit");
    expect(results()[0].querySelector("img")?.src).toBe(card.thumbnail);
    expect(text()).toContain("1–6 de 30");
    for (let i = 1; i < 5; i++)
      await act(async () => node.querySelector<HTMLButtonElement>('[aria-label="Próxima página"]')!.click());
    expect(text()).toContain("25–30 de 30");
    await act(async () => node.querySelector<HTMLButtonElement>('[aria-label="Mais parecidos"]')!.click());
    expect(results()).toHaveLength(1);
    await click("Incluir");
    expect(comparison.querySelector("img")?.src).toBe(card.thumbnail);
    expect(text()).toContain("Cotando");
    await act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(competitorTypes).toEqual(["gold_special", "gold_special"]);
    expect(text()).toContain("20,92%");
    expect(text()).toContain("6,26");
    expect(text()).toContain("Simular este preço");
    expect(comparison.textContent).toContain("Dá para igualar e atingir a meta de 15%");
    expect(comparison.textContent).toContain("64% mais unidades");
    expect(comparison.querySelectorAll("figure [data-goal]")).toHaveLength(2);
    await click("Sobra em R$");
    expect(comparison.querySelector("figure")?.textContent).toContain("10,25");
    expect(comparison.querySelector("figure")?.textContent).toContain("6,26");
    expect(comparison.querySelector("figure")?.textContent).toContain("4,49");
    await act(async () => node.querySelector<HTMLButtonElement>('[aria-label="Kits"]')!.click());
    await click("Incluir");
    const overview = () => node.querySelector('[aria-label="Comparação de mercado"]')!;
    const toggle = () => overview().querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().textContent).toBe("Ver os 2 concorrentes");
    expect(overview().textContent).toContain("Preço do concorrente");
    await click("Ver os 2 concorrentes");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(overview().textContent).toContain("1 de 2 na análise");
    expect(overview().querySelectorAll("li")).toHaveLength(2);
    await click("Usar todos");
    expect(overview().textContent).toContain("Mediana");
    expect(overview().textContent).toContain("2 de 2 na análise");
    expect(overview().textContent).toContain("1 dos 2 anúncios pode ser de outro produto");
    expect(overview().textContent).toContain("Média dos concorrentes");
    await act(async () => overview().querySelector<HTMLButtonElement>("li:last-child button")!.click());
    expect(text()).toContain("Confira se os produtos são equivalentes");
    await click("Voltar à visão geral");
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    await click("Retirar divergentes");
    expect(overview().textContent).not.toContain("pode ser de outro produto");
    await act(async () => overview().querySelector<HTMLInputElement>("input:checked")!.click());
    expect(overview().textContent).toContain("Selecione anúncios");
    expect(overview().textContent).not.toContain("Desconto possível");
    await act(async () => overview().querySelector<HTMLInputElement>("input")!.click());
    expect(overview().textContent).toContain("1 de 2 na análise");
  } finally {
    finish();
    await act(async () => root.unmount());
    node.remove();
    document.documentElement.removeAttribute("data-truth-vendas");
    post.mockRestore();
    vi.unstubAllGlobals();
  }
});

test("compara a margem à meta sem arredondar antes e diferencia perda, equilíbrio e volume", () => {
  const scenario = {
    ...emptyScenario,
    price: "100",
    cost: "68",
    commission: "0",
    freight: "0",
    tax: "0",
    goal: "15"
  };
  const base = compareAt(scenario)!;
  const impact = (price: string) => priceImpact(base, compareAt(scenario, price)!);
  expect(impact("80").state).toBe("meets");
  expect(impact("80").extraVolume).toBeCloseTo(166.67);
  expect(impact("79,99").state).toBe("below");
  expect(impact("68")).toMatchObject({ state: "even", extraVolume: null });
  expect(impact("60")).toMatchObject({ state: "loss", extraVolume: null });
  expect(impact("105")).toMatchObject({ state: "meets", extraVolume: null });
  expect(impact("100").extraVolume).toBeNull();
  const barely = compareAt({ ...scenario, cost: "8500,01", price: "10000" })!;
  expect(barely.margin.toFixed(2)).toBe("15.00");
  expect(priceImpact(base, barely).state).toBe("below");
});

test("barras de ganho e perda partem do mesmo zero e têm a mesma escala", () => {
  const { zero, at } = impactScale([-8, 24, 15]);
  expect(at(-8)).toBeLessThan(zero);
  expect(at(24) - zero).toBeCloseTo(3 * (zero - at(-8)));
  expect(at(15)).toBeLessThan(at(24));
  expect(impactScale([0, 0]).at(0)).toBe(0);
});

test("a visão geral usa a meta cotada, sinaliza perda e não promete desconto sem cotação", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { analyze } = await import("@/lib/meeting-project");
  const { CompetitorPrices } = await import("@/components/MeetingSimulation");
  vi.stubGlobal("React", React);
  try {
    const room = newMeeting();
    room.fiscal = { ...room.fiscal, mode: "simples", confirmed: true, amount: "400000" };
    const p = room.products[0];
    Object.assign(p.scenario, {
      name: "Baby look",
      price: "34,90",
      packing: "1,20",
      cost: "9,50",
      goal: "15"
    });
    p.offers = ["21,36", "29,90", "33,51", "38,90", "41,18", "44,90"].map((price, i) => ({
      price,
      inSample: true,
      title: i === 1 ? "Baby look" : "Kit 5 Baby look",
      url: "https://produto.mercadolivre.com.br/MLB-" + i
    }));
    const rows = Object.fromEntries(
      [...p.offers, p.scenario].map((item) => {
        const price = Number(item.price.replace(",", "."));
        return [
          price,
          {
            commission: 14,
            total: Math.round(price * 14) / 100,
            fee: 0,
            freight: 6.95,
            free: false,
            weight: 100
          }
        ];
      })
    );
    function render(target: number | null, pending = false) {
      const el = document.createElement("div");
      el.innerHTML = renderToStaticMarkup(
        React.createElement(CompetitorPrices, {
          analysis: analyze(p, room.fiscal, { rows, options: {} }),
          select: vi.fn(),
          checked: { target, pending, failed: !pending && target === null, floor: null, retry: vi.fn() }
        })
      );
      return el.textContent!.replaceAll("\u00a0", " ");
    }
    const text = render(27.17);
    for (const value of [
      "Há margem para competir",
      "29,38%",
      "R$ 7,73",
      "R$ 0,06 abaixo",
      "R$ 34,96",
      "R$ 27,17",
      "5 dos 6 anúncios",
      "Análise preliminar"
    ]) {
      expect(text).toContain(value);
    }
    expect(render(null, true)).toContain("Cotando…");
    expect(render(null, true)).not.toContain("Com esse desconto");
    expect(render(null)).toContain("Tentar novamente");
    p.scenario.cost = "32";
    const loss = render(61.83);
    expect(loss).toContain("Seu preço gera prejuízo");
    expect(loss).toContain("Aumento necessário");
    expect(loss).not.toContain("Desconto possível");
  } finally {
    vi.unstubAllGlobals();
  }
});
