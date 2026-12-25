import { describe, expect, test } from "vitest";
import { analyze, newMeeting, readMeeting } from "@/lib/meeting-project";
import { localMinimum, compareAt } from "@/lib/sales-meeting";
import { evaluateShopeePrice } from "@/lib/shopee-pricing";
import { evaluateTikTokPrice } from "@/lib/tiktok-pricing";
import { createReport } from "@/lib/meeting-report";

function fixture() {
  const meeting = newMeeting();
  meeting.fiscal = { ...meeting.fiscal, mode: "manual", manual: "6" };
  const p = meeting.products[0];
  p.scenario = { ...p.scenario, price: "30", cost: "8", commission: "99", fee: "100", freight: "70" };
  p.offers = [
    { title: "ML", price: "40" },
    { title: "Loja 1", price: "50", market: "shopee" }
  ];
  return { meeting, p };
}

test("reabre arquivos antigos no Mercado Livre e preserva referências por canal", () => {
  const { meeting, p } = fixture();
  expect(readMeeting(JSON.stringify({ ...meeting, market: undefined })).market).toBe("mercado_livre");
  meeting.market = "shopee";
  const saved = readMeeting(JSON.stringify(meeting));
  expect(saved).toEqual(meeting);
  expect(analyze(p, meeting.fiscal).offers.map((o) => o.title)).toEqual(["ML"]);
  expect(analyze(p, meeting.fiscal, undefined, undefined, "shopee").offers.map((o) => o.title)).toEqual([
    "Loja 1"
  ]);
  expect(analyze(p, meeting.fiscal, undefined, undefined, "tiktok").offers).toEqual([]);
});

describe.each(["shopee", "tiktok"] as const)("%s", (market) => {
  test("recalcula preço observado em cada faixa sem usar as tarifas manuais do ML", async () => {
    const { meeting, p } = fixture();
    meeting.market = market;
    p.listing.manual = true;
    const a = analyze(p, meeting.fiscal, undefined, undefined, market);
    expect(a.variants("30")).toEqual([]);
    expect(a.packageNote).toBe("");
    for (const priceCents of [
      799, 800, 2995, 4999, 5000, 7999, 8000, 9999, 10000, 19999, 20000, 83341, 83342, 99000
    ]) {
      const actual = compareAt(a.scenario, (priceCents / 100).toFixed(2), a.pricing)!;
      const input = { priceCents, costCents: 800, taxBps: 600 };
      const expected =
        market === "shopee"
          ? evaluateShopeePrice(input)
          : evaluateTikTokPrice(input);
      expect(actual.shipping).toBe(0);
      expect(actual.parts[1].amount).toBe((expected.totalDeductionsCents - expected.taxCents) / 100);
      expect(Math.abs(actual.contribution - expected.profitCents / 100)).toBeLessThan(0.005001);
    }
    const bytes = await createReport(meeting, [a]);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });

  test("encontra preços de equilíbrio e meta em centavos inclusive no catálogo sem venda", () => {
    const { meeting, p } = fixture();
    p.scenario.price = "";
    for (const cost of ["3", "27", "48", "58", "130", "800"]) {
      p.scenario.cost = cost;
      const a = analyze(p, meeting.fiscal, undefined, undefined, market);
      for (const kind of ["floor", "target"] as const) {
        const amount = localMinimum(a.scenario, a.pricing, kind)!;
        const goal = kind === "floor" ? 0 : 10;
        const result = compareAt(a.scenario, amount.toFixed(2), a.pricing)!;
        expect(result.margin).toBeGreaterThanOrEqual(goal - 1e-8);
        expect(compareAt(a.scenario, (amount - 0.01).toFixed(2), a.pricing)!.margin).toBeLessThan(goal);
        expect(result[kind]).toBe(amount);
      }
    }
  });
  test("remove frete adicional de arquivos antigos e avisa ao importar", () => {
    const { meeting, p } = fixture();
    const legacy = { ...p, shippingCosts: { [market]: "2,50" } };
    let warnings = 0;
    const saved = readMeeting(JSON.stringify({ ...meeting, products: [legacy] }), () => warnings++);
    expect(warnings).toBe(1);
    expect(saved.products[0]).toEqual(p);
    expect(saved.products[0].scenario.freight).toBe("70");
    const previous = analyze(legacy, meeting.fiscal, undefined, undefined, market);
    const fresh = analyze(p, meeting.fiscal, undefined, undefined, market);
    expect(previous.result).toEqual(fresh.result);
    expect(fresh.result?.shipping).toBe(0);
  });

  test("não mostra estimativa fora da tabela", () => {
    const { meeting, p } = fixture();
    p.scenario.price = "1000000,01";
    expect(analyze(p, meeting.fiscal, undefined, undefined, market).result).toBeNull();
  });
});
