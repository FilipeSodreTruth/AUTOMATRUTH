// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { test, expect, vi, afterEach } from "vitest";
import { SalesMeeting } from "@/components/SalesMeeting";
import { analyze, newMeeting, newProduct, readMeeting } from "@/lib/meeting-project";
import { marketOutcome, mergeCapture, marketSample } from "@/lib/meeting-research";
import { MeetingHistory } from "@/components/MeetingHistory";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-truth-vendas");
  localStorage.clear();
});
const name = "Baby look infantil feminina viscolycra";
const at = "2026-12-24T18:00:00.000Z";
const ad = (id: number, price: number, title = name) => ({
  title,
  price,
  permalink: "https://produto.mercadolivre.com.br/MLB-" + id
});
const cards = [
  ad(1, 30),
  ad(2, 40),
  ad(3, 100, "Kit 5 " + name),
  { ...ad(1, 30), permalink: ad(1, 30).permalink + "?ref=1" }
];
function sample() {
  const m = newMeeting();
  m.fiscal = { ...m.fiscal, mode: "manual", manual: "5" };
  m.client = "Loja piloto";
  const p = m.products[0];
  p.catalog = { sku: "ABC", simulated: false };
  Object.assign(p.scenario, { name, cost: "10", price: "", goal: "15" });
  p.listing.treeCategory = {
    categoryId: "MLB123",
    categoryName: "Camisetas",
    categoryPath: [],
    domainId: null,
    domainName: null
  };
  return { m, p };
}
test("agrupa apenas anúncios distintos e semelhantes, mantém manuais e respeita exclusões", () => {
  const { p, m } = sample();
  p.offers = [
    { title: "Referência", price: "200" },
    { market: "amazon", title: name, price: "150" },
    { title: "Kit 5 " + name, url: ad(3, 100).permalink, price: "100", inSample: true }
  ];
  const updated = mergeCapture(p, cards, at);
  expect(updated.offers).toHaveLength(5);
  expect(marketSample(name, updated.offers)).toEqual({ count: 2, mean: 35 });
  updated.offers[3].inSample = false;
  const again = mergeCapture(updated, cards, at);
  expect(marketSample(name, again.offers)).toEqual({ count: 1, mean: null });
  expect(again.offers.slice(0, 3)).toEqual(p.offers);
  m.products = [again];
  expect(readMeeting(JSON.stringify(m)).products[0]).toMatchObject({
    researchedAt: at,
    offers: again.offers
  });
  expect(
    mergeCapture(
      p,
      Array.from({ length: 20 }, (_, i) => ad(100 + i, 10)),
      at
    ).offers
  ).toHaveLength(9);
});
test("exige a cotação da média e diferencia meta, ajuste e prejuízo mesmo sem venda informada", () => {
  const { p, m } = sample();
  const item = mergeCapture(p, cards, at);
  const quote = { commission: 10, fee: 0, total: 3.5, freight: 7, weight: 100, free: true };
  const get = (cost: string, rows: Record<number, typeof quote>) =>
    marketOutcome(
      analyze({ ...item, scenario: { ...item.scenario, cost } }, m.fiscal, { rows, options: {} })
    );
  expect(get("10", { 30: quote, 40: quote })).toMatchObject({ mean: 35, group: "missing", result: null });
  expect(get("10", { 35: quote })).toMatchObject({
    group: "met",
    result: { price: 35, contribution: 12.75 }
  });
  expect(get("20", { 35: quote }).group).toBe("adjust");
  expect(get("30", { 35: quote }).group).toBe("loss");
  expect(item.scenario.price).toBe("");
});
function mount() {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  const click = async (label: string) => {
    const btn = Array.from(node.querySelectorAll("button")).find((b) => b.textContent?.trim() === label);
    expect(btn, label).toBeDefined();
    await act(async () => btn!.click());
  };
  return {
    node,
    root,
    click,
    dispose: async () => {
      await act(async () => root.unmount());
      node.remove();
    }
  };
}
test("pesquisa em lote por nome e atualiza a tabela após a cotação sem preencher preços", async () => {
  const { m, p } = sample();
  const p2 = newProduct(2);
  p2.catalog = { sku: "B", simulated: false };
  p2.scenario = { ...p.scenario, name: "Copo térmico" };
  p2.listing.manual = true;
  m.products.push(p2);
  document.documentElement.dataset.truthVendas = "3.0.0";
  const { node, root, click, dispose } = mount();
  const post = vi.spyOn(window, "postMessage").mockImplementation(() => {});
  const prices: number[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const { price } = JSON.parse(String(init.body));
    prices.push(price);
    const quote = { commission: 10, fee: 0, total: price / 10, freight: 7, weight: 100, free: true };
    return Response.json({ quote, free: quote, standard: { ...quote, free: false } });
  });
  try {
    await act(async () => root.render(React.createElement(SalesMeeting)));
    const file = node.querySelector('input[accept=".json"]')!;
    Object.defineProperty(file, "files", { value: [new File([JSON.stringify(m)], "demo.json")] });
    await act(async () => {
      file.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click("Pesquisar concorrentes");
    const msg = post.mock.calls.map((c) => c[0]).find((d) => d.type === "truth-vendas-lote-search");
    expect(msg.urls).toEqual([
      "https://lista.mercadolivre.com.br/Baby-look-infantil-feminina-viscolycra",
      "https://lista.mercadolivre.com.br/Copo-t%C3%A9rmico"
    ]);
    const send = (data: object) =>
      window.dispatchEvent(
        new MessageEvent("message", {
          source: window,
          origin: location.origin,
          data: { requestId: msg.requestId, type: "truth-vendas-lote-result", ok: true, cards, ...data }
        })
      );
    await act(async () => {
      send({ index: 0, requestId: "antigo", cards: [] });
      send({ index: 0 });
      send({ index: 1, ok: false });
      send({ type: "truth-vendas-lote-end" });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 650));
    });
    expect(prices).toContain(35);
    expect(node.textContent).toContain("36,43%");
    expect(node.textContent).toContain("Retomar pendentes (1)");
    await click("Retomar pendentes (1)");
    expect(post.mock.calls.at(-1)?.[0].urls).toEqual([msg.urls[1]]);
    await click("Parar pesquisa");
    expect(post.mock.calls.at(-1)?.[0].type).toBe("truth-vendas-lote-stop");
  } finally {
    await dispose();
  }
});
test("histórico separado por usuário, com retomada da reunião salva", async () => {
  const { m } = sample();
  const { node, root, click, dispose } = mount();
  const resume = vi.fn(() => true);
  const render = async (owner: string) =>
    act(async () => root.render(React.createElement(MeetingHistory, { owner, key: owner, data: m, resume })));
  try {
    await render("A");
    await click("Histórico");
    await click("Salvar simulação atual");
    await render("B");
    await click("Histórico");
    expect(node.querySelector("li")?.textContent).toContain("Nenhuma reunião");
    await render("A");
    await click("Histórico");
    await act(async () => node.querySelector<HTMLButtonElement>("li button")!.click());
    expect(resume).toHaveBeenCalledWith(expect.objectContaining({ client: "Loja piloto" }));
  } finally {
    await dispose();
  }
});

test("histórico só envia uma cópia à equipe por ação explícita e retoma sem sobrescrever", async()=>{
  const {m}=sample();
  const {node,root,click,dispose}=mount();
  const resume=vi.fn(()=>true);
  const api=vi.fn(async (url:string,opts?:RequestInit)=>Response.json(url.includes("?id=")
    ? {ok:true,meeting:m} : opts?.method==="POST" ? {ok:true,id:"a"} :
      {ok:true,team:"Comercial",entries:[{key:"a",name:"Cliente compartilhado",cnpj:"",at:1,total:1,author:"Ana",mine:false}]}));
  vi.stubGlobal("fetch",api);
  try{
    await act(async()=>root.render(React.createElement(MeetingHistory,{owner:"A",data:m,resume})));
    await click("Histórico");
    expect(api).not.toHaveBeenCalled();
    await click("Minha equipe");
    expect(node.textContent).toContain("Comercial");
    expect(node.querySelector('[aria-label^="Excluir reunião"]')).toBeNull();
    await click("Compartilhar cópia");
    expect(api.mock.calls.filter(([,o])=>o?.method==="POST")).toHaveLength(1);
    await act(async()=>node.querySelector<HTMLButtonElement>("li button")!.click());
    expect(resume).toHaveBeenCalledWith(expect.objectContaining({client:"Loja piloto"}));
    expect(localStorage.length).toBe(0);
  } finally {await dispose();}
});
