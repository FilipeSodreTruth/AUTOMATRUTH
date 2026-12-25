import { test, expect } from "vitest";
import { compareAt, emptyScenario, type MeetingQuote } from "@/lib/sales-meeting";
import { emptyFiscal, fiscalRate, fiscalShare } from "@/lib/meeting-tax";
import {
  confirmedPrice,
  operationTotals,
  newMeeting,
  changeName,
  readMeeting,
  analyze,
  type Product
} from "@/lib/meeting-project";
import { createReport } from "@/lib/meeting-report";

const fiscal = { ...emptyFiscal, confirmed: true, mode: "simples", amount: "400.000" };
const kit = { ...emptyScenario, cost: "49,50", price: "78,90", tax: "6,04", packing: "1,50", ads: "5" };
const context = { share: fiscalShare(fiscal) };
const lookup = async (price: number): Promise<MeetingQuote> => ({
  free: price >= 79,
  required: price >= 79,
  weight: 1100,
  commission: 14,
  fee: 0,
  total: Math.round(price * 14) / 100,
  freight: price < 79 ? 8.65 : price < 100 ? 14.75 : 17.15
});
test("recota o kit em cada faixa antes de sugerir equilíbrio e meta", async () => {
  const start = compareAt(kit, kit.price, { ...context, quotes: { 78.9: await lookup(78.9) } })!;
  expect(start.floor).toBe(79.58);
  expect(await confirmedPrice(kit, context, start.floor, "floor", lookup)).toBe(87.71);
  expect(await confirmedPrice(kit, context, start.target, "target", lookup)).toBe(104.91);
  expect(await confirmedPrice(kit, context, start.floor, "floor", async () => null)).toBeNull();
  expect(
    await confirmedPrice(kit, context, 101.21, "target", async (p) => ({ ...(await lookup(p)), total: 9999 }))
  ).toBeNull();
});
test("média mensal sinalizada usa os mesmos centavos da receita anual", () => {
  const f = { ...fiscal, monthly: true, amount: "30.000,50" };
  const g = { ...fiscal, amount: "360.006" };
  expect(fiscalShare(f)).toEqual(fiscalShare(g));
  expect(fiscalRate(f, "")).toEqual(fiscalRate(g, ""));
  expect(fiscalRate({ ...f, amount: "350.000" }, "")).toBe("");
});
test("separa custos adicionais e usa toda a precisão no projeto", () => {
  const scenario = { ...kit, price: "39,90", cost: "R$ 16,50", commission: "14", freight: "6,95" };
  const result = compareAt(scenario, scenario.price, {
    ...context,
    quotes: { 39.9: { free: false, weight: 500, total: 5.59, commission: 14, fee: 0, freight: 6.95 } }
  })!;
  expect(result.contribution).toBeCloseTo(4.957035, 6);
  const op = { monthly: "1.500,00", fixed: "0", setup: "300" };
  const rows = [{ result, units: "300" }];
  const totals = operationTotals(rows, op)!;
  expect(totals.balance).toBeCloseTo(-12.8895);
  expect(totals.first).toBeCloseTo(-312.8895);
  expect(totals.breakEven).toBe(303);
  expect(operationTotals([...rows, { result: null, units: "1" }], op)).toBeNull();
  expect(operationTotals([{ result, units: "0" }], op)).toBeNull();
  expect(operationTotals([{ result, units: "1.2" }], op)).toBeNull();
  const adjusted = compareAt({ ...scenario, returns: "2", extraRate: "10" })!;
  expect(adjusted.contribution).toBeCloseTo(compareAt(scenario)!.contribution - 5.99);
});
test("troca de nome descarta categoria da árvore e referências, nova reunião é independente", () => {
  const p = newMeeting().products[0];
  const old: Product = {
    ...p,
    listing: {
      ...p.listing,
      categoryId: "MLB1",
      treeCategory: { categoryId: "MLB1", categoryName: "A", categoryPath: [], domainId: null, domainName: null }
    },
    offers: [{ title: "A", price: "5" }]
  };
  const next = changeName(old, "B");
  expect(next.listing.treeCategory).toBeNull();
  expect(next.listing.categoryId).toBe("");
  expect(next.offers).toEqual([]);
  expect(newMeeting().products[0].offers).toEqual([]);
});
test("arquivo reabre apenas entradas, rejeita links externos e gera PDF por cliente", async () => {
  const data = newMeeting();
  data.client = "Loja São João";
  data.fiscal = fiscal;
  const p = data.products[0];
  p.scenario = { ...kit, name: "Pijama", commission: "14", freight: "8,65" };
  p.listing.manual = true;
  const copy = readMeeting(JSON.stringify({ ...data, quotes: {} }));
  expect(copy).toEqual(data);
  p.offers.push({ url: "javascript:alert()", title: "Teste", price: "45" });
  expect(() => readMeeting(JSON.stringify(data))).toThrow();
  const pdf = await createReport(
    copy,
    copy.products.map((item) => analyze(item, copy.fiscal))
  );
  expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
});

test("compara anúncios com suas próprias tarifas e não inventa envio indisponível", async () => {
  const p = newMeeting().products[0];
  p.scenario = kit;
  p.listing.free = false;
  const standard = await lookup(78.9);
  const free = { ...standard, free: true, freight: 14.75 };
  const classic = { rows: { 78.9: standard }, options: { 78.9: { standard, free } } };
  const premium = {
    rows: { 78.9: { ...free, required: true } },
    options: { 78.9: { standard: null, free: { ...free, required: true, total: 14.99 } } }
  };
  const a = analyze(p, fiscal, classic, premium);
  const modes = a.variants(kit.price);
  expect(modes.map((m) => m.type)).toEqual(["gold_special", "gold_special", "gold_pro", "gold_pro"]);
  expect(modes[0].result?.contribution).toBeCloseTo(-0.51, 2);
  expect(modes[1].result?.contribution).toBeCloseTo(-6.61, 2);
  expect(modes[2]).toMatchObject({ blocked: true, result: null });
  expect(modes[3].result?.contribution).toBeCloseTo(-10.55, 2);
  expect(a.variants("10").every((v) => !v.result)).toBe(true);
});
test("equilíbrio do conjunto usa o mix e desconta custos de implantação só uma vez", () => {
  const positive = compareAt({
    ...emptyScenario,
    price: "50",
    cost: "30",
    commission: "0",
    freight: "0",
    tax: "0"
  });
  const negative = compareAt({
    ...emptyScenario,
    price: "10",
    cost: "15",
    commission: "0",
    freight: "0",
    tax: "0"
  });
  const op = { monthly: "1500", fixed: "500", setup: "300" };
  const totals = operationTotals(
    [
      { result: positive, units: "100" },
      { result: negative, units: "20" }
    ],
    op
  );
  expect(totals).toMatchObject({
    contribution: 1900,
    volume: 120,
    sales: 5200,
    balance: -100,
    first: -400,
    breakEven: 127
  });
  expect(operationTotals([{ result: negative, units: "3" }], op)?.breakEven).toBeNull();
});
