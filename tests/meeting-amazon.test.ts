import { describe, expect, test } from "vitest";
import { amazonContext, amazonFees, defaultAmazon, suggestAmazon } from "@/lib/amazon-dba";
import { analyze, changeName, newMeeting, readMeeting } from "@/lib/meeting-project";
import { compareMarkets } from "@/lib/meeting-comparison";
import { createReport } from "@/lib/meeting-report";
import { compareAt, localMinimum } from "@/lib/sales-meeting";

const parcel = { weightG: "230", heightCm: "4", widthCm: "10", lengthCm: "10" };
const context = amazonContext(defaultAmazon, "apparel", parcel);
const meeting = () => {
  const data = newMeeting();
  data.market = "amazon";
  data.fiscal = { mode: "simples", monthly: false, confirmed: true, amount: "400000", manual: "" };
  const p = data.products[0];
  Object.assign(p.scenario, {
    name: "Baby Look Viscolycra",
    price: "29,90",
    cost: "9,50",
    ads: "5",
    packing: "1,20",
    goal: "15",
    fee: "90",
    freight: "30",
    commission: "90"
  });
  return { p, data };
};
describe("Amazon Brasil · DBA", () => {
  test.each([
    [2999, 450],
    [3000, 650],
    [4999, 650],
    [5000, 675],
    [7899, 675],
    [7900, 1195],
    [9999, 1195],
    [10000, 1395],
    [11999, 1395],
    [12000, 1595],
    [14999, 1595],
    [15000, 1795],
    [19999, 1795],
    [20000, 2045]
  ])("tarifa de %i centavos", (price, expected) => {
    expect(amazonFees(price, context)?.shippingCents).toBe(expected);
  });
  test("peso cúbico, origem e quilo adicional", () => {
    const larger = amazonContext(defaultAmazon, "home", {
      ...parcel,
      heightCm: "10",
      widthCm: "30",
      lengthCm: "60"
    });
    expect(larger.grams).toBe(3020);
    expect(amazonFees(7900, larger)?.shippingCents).toBe(1615);
    expect(amazonFees(20000, { ...context, origin: "sp" })?.shippingCents).toBe(1995);
    expect(amazonFees(20000, { ...context, origin: "capital", grams: 5400 })?.shippingCents).toBe(3445);
    expect(amazonFees(18000, { ...context, grams: 10001 })?.shippingCents).toBe(6250);
  });
  test("mínimos, faixas progressivas, plano e programa", () => {
    expect(amazonFees(500, context)?.percentFeeCents).toBe(200);
    expect(amazonFees(500, { ...context, category: "food" })?.percentFeeCents).toBe(100);
    expect(amazonFees(15000, { ...context, category: "electronicAccessories" })?.percentFeeCents).toBe(2000);
    expect(amazonFees(30000, { ...context, category: "furniture" })?.percentFeeCents).toBe(4000);
    expect(amazonFees(3000, { ...context, plan: "individual", benefits: "both" })).toMatchObject({
      fixedFeeCents: 200,
      benefitCents: 75,
      percentFeeCents: 420,
      totalFeeCents: 695
    });
  });
  test("não estima produtos sem categoria ou fora dos limites", () => {
    for (const values of [{ weightG: "22000" }, { lengthCm: "101" }, { heightCm: "0" }, { widthCm: "-1" }]) {
      expect(amazonFees(2990, amazonContext(defaultAmazon, "apparel", { ...parcel, ...values }))).toBeNull();
    }
    expect(amazonFees(2000001, context)).toBeNull();
    expect(amazonFees(3000, amazonContext(defaultAmazon, undefined, parcel))).toBeNull();
    expect(suggestAmazon("Kit de Frascos para Viagem FWB")).toBe("travel");
    expect(suggestAmazon("SKU 123")).toBeUndefined();
  });
  test("salva categoria por produto e condições da reunião, importa versões anteriores", () => {
    const { p, data } = meeting();
    p.amazonCategory = "other";
    data.amazon = { plan: "individual", benefits: "pix", origin: "sp" };
    p.offers = [{ market: "amazon", title: "Outro anúncio", price: "30" }];
    expect(readMeeting(JSON.stringify(data))).toEqual(data);
    expect(changeName(p, "Perfume").amazonCategory).toBeUndefined();
    expect(readMeeting(JSON.stringify({ ...data, amazon: undefined })).amazon).toEqual(defaultAmazon);
  });
  test("recalcula meta em cada faixa e encontra o primeiro preço mesmo sem venda", () => {
    const { p, data } = meeting();
    p.scenario.price = "";
    for (const cost of ["1", "9,50", "13", "25", "46", "67", "83", "100", "140", "200", "1300"]) {
      p.scenario.cost = cost;
      const a = analyze(p, data.fiscal, undefined, undefined, data.market);
      const min = localMinimum(a.scenario, a.pricing, "target")!;
      expect(min).toBeGreaterThan(0);
      expect(compareAt(a.scenario, min.toFixed(2), a.pricing)!.margin).toBeGreaterThanOrEqual(15 - 1e-8);
      expect(compareAt(a.scenario, (min - 0.01).toFixed(2), a.pricing)!.margin).toBeLessThan(15);
    }
  });
  test("mantém os quatro resultados independentes, inclusive com ML pendente", async () => {
    const { p, data } = meeting();
    const pending = compareMarkets(data, p);
    expect(pending[0].result).toBeNull();
    const channels = compareMarkets(data, p, {
      options: {},
      rows: { "29.9": { total: 4.19, fee: 0, commission: 14, free: true, weight: 250, freight: 12.95 } }
    });
    expect(channels.map((x) => x.result?.contribution.toFixed(2))).toEqual(["-1.24", "5.42", "7.12", "7.21"]);
    expect(channels.map((x) => x.meets)).toEqual([false, true, true, true]);
    const a = channels[3].analysis;
    expect(a.pricing.local?.amazon?.grams).toBe(431);
    expect(compareAt(a.scenario, "30", a.pricing)?.contribution).toBeCloseTo(5.29);
    expect((await createReport(data, [a], { channels, product: p })).length).toBeGreaterThan(1000);
    p.scenario.name = "SKU 123";
    expect(compareMarkets(data, p)[3].result).toBeNull();
  });
});
