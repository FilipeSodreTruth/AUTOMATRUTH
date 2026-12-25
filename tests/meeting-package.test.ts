// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { analyze, changeName, newMeeting, newProduct, readMeeting } from "@/lib/meeting-project";
import { MeetingMarketplace, useMeetingQuotes } from "@/components/MeetingMarketplace";

const fiscal = newMeeting().fiscal;
const kit = changeName(newProduct(1), "Kit de Frascos para Viagem FWB");
const category = (categoryName: string) => ({
  categoryId: "MLB432026",
  categoryName,
  categoryPath: [],
  domainName: null,
  domainId: null
});
function simulate(name: string, leaf: string) {
  return analyze(changeName(newProduct(1), name), fiscal, {
    category: category(leaf),
    options: {},
    rows: {}
  });
}
test("usa o tipo do kit mesmo com categoria Outros e explicita a estimativa no relatório", () => {
  const result = simulate("KIT DE FRASCOS PARA VIAGEM FWB", "Outros");
  expect(+result.listing.weightG).toBeLessThan(300);
  expect(+result.listing.heightCm * +result.listing.widthCm * +result.listing.lengthCm).toBeLessThan(1800);
  expect(result.packageNote).toMatch(/estimada.*frascos/i);
});
test("código usa a categoria específica e sinaliza referência genérica se não reconhecer", () => {
  const clothes = simulate("SKU 428", "Camisetas");
  expect(clothes.packageNote).toMatch(/camiseta/i);
  expect(+simulate("SKU 428", "Tênis").listing.weightG).toBeGreaterThan(+clothes.listing.weightG);
  expect(simulate("SKU 428", "Outros").packageNote).toMatch(/genérica/i);
});
test("peso em kg altera o pacote de café, capacidade da balança e volume da garrafa não são peso", () => {
  expect(+simulate("Café torrado 1,5 kg", "Cafés").listing.weightG).toBeGreaterThan(1500);
  expect(+simulate("Balança digital 180 kg", "Balanças").listing.weightG).toBeLessThan(10000);
  expect(+simulate("Garrafa de água reutilizável 2L", "Garrafas").listing.weightG).toBeLessThan(2000);
});
test("reabre medidas legadas editadas sem sobrescrever e volta ao automático ao trocar de produto", () => {
  const old = {
    ...newMeeting(),
    products: [{ ...kit, listing: { ...kit.listing, packageMode: undefined, weightG: "870" } }]
  };
  const saved = readMeeting(JSON.stringify(old)).products[0];
  expect(analyze(saved, fiscal).listing.weightG).toBe("870");
  expect(analyze(saved, fiscal).packageNote).toMatch(/ajustada/i);
  expect(analyze(changeName(saved, "Camiseta"), fiscal).listing.weightG).not.toBe("870");
});
test("cota com o pacote exibido, aceita ajuste e restaura a estimativa no ML", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const sent: { weightG: number; widthCm: number }[] = [];
  vi.stubGlobal("fetch", async (_path: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json({
      free: { total: 5.7, commission: 19, fee: 0, freight: 12.95, weight: 160, free: true }
    });
  });
  function Tester() {
    const [listing, update] = React.useState({
      ...kit.listing,
      treeCategory: category("Outros") as typeof kit.listing.treeCategory
    });
    const quotes = useMeetingQuotes({ ...kit.scenario, price: "30" }, [], listing);
    return React.createElement(MeetingMarketplace, { listing, update, quotes, price: "30" });
  }
  const tick = async () => act(async () => vi.advanceTimersByTimeAsync(600));
  try {
    await act(async () => root.render(React.createElement(Tester)));
    await tick();
    expect(sent[0].weightG).toBeLessThan(300);
    expect(host.textContent).toContain(sent[0].weightG + " g");
    expect(host.textContent).toMatch(/estimada/i);
    const input = host.querySelector("details input") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "880");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await tick();
    expect(sent[1]).toMatchObject({ weightG: 880, widthCm: sent[0].widthCm });
    const reset = Array.from(host.querySelectorAll("button")).find((b) =>
      /usar estimativa/i.test(b.textContent || "")
    );
    await act(async () => reset!.click());
    await tick();
    expect(sent[2]).toEqual(sent[0]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

test("escalona kits de peças iguais sem confundir contagem de frascos com vários kits", () => {
  const single = simulate("Camiseta básica", "Outros");
  const trio = simulate("Kit com 3 camisetas básicas", "Outros");
  expect(+trio.listing.weightG).toBe(3 * +single.listing.weightG);
  expect(+trio.listing.lengthCm).toBeGreaterThan(+single.listing.lengthCm);
  expect(simulate("Kit 6 frascos viagem", "Outros").listing.weightG).toBe(
    analyze(kit, fiscal).listing.weightG
  );
});

test("evita cotar itens volumosos comuns como pacotes genéricos de meio quilo", () => {
  for (const name of ["Cadeira de escritório", "Micro-ondas 30L", "Mala de viagem 23 kg"]) {
    const item = simulate(name, "Outros");
    expect(+item.listing.weightG).toBeGreaterThan(2000);
    expect(item.packageNote).not.toMatch(/genérica/i);
  }
  expect(+simulate("Mala de viagem 23 kg", "Malas").listing.weightG).toBeLessThan(23000);
});
