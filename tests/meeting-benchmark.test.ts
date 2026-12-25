import { expect, test } from "vitest";
import { newMeeting, readMeeting, analyze } from "@/lib/meeting-project";
import { benchmark } from "@/lib/meeting-benchmark";
import type { Offer } from "@/lib/sales-meeting";

function setup() {
  const meeting = newMeeting();
  meeting.fiscal = { ...meeting.fiscal, mode: "manual", manual: "6" };
  const product = meeting.products[0];
  product.listing.manual = true;
  Object.assign(product.scenario, {
    name: "Camiseta infantil feminina baby look viscolycra",
    price: "34,90",
    cost: "9,50",
    packing: "1,20",
    goal: "15",
    freight: "6,95",
    commission: "14"
  });
  product.offers = ["29,90", "44,90", "41,18", "38,90", "21,36", "33,51"].map((price, i) => ({
    title: "Loja " + i,
    price
  }));
  const view = () => benchmark(analyze(product, meeting.fiscal));
  return { meeting, product, view };
}

test("seis concorrentes, sem o preço próprio na amostra e sem arredondar a média antes de comparar", () => {
  const { view, product } = setup();
  product.offers.push({ market: "shopee", title: "Outro canal", price: "700" });
  const b = view();
  expect(b.rows.map((r) => r.price)).toEqual([21.36, 29.9, 33.51, 38.9, 41.18, 44.9]);
  expect(b.stats).toMatchObject({
    mean: 34.96,
    median: 36.21,
    min: 21.36,
    max: 44.9,
    meets: 5,
    pending: 0,
    count: 6
  });
  expect(b.stats?.gap).toBeCloseTo(-0.16686, 4);
});

test("valores manuais e títulos semelhantes entram por padrão, kits e divergências exigem seleção", () => {
  const { product, view, meeting } = setup();
  const offer = (title: string, price: string): Offer => ({
    title,
    price,
    url: "https://produto.mercadolivre.com.br/MLB-" + price
  });
  product.offers = [
    offer("Baby Look Feminina Infantil Viscolycra", "29"),
    offer("Kit 5 camisetas baby look", "180"),
    offer("Camiseta infantil algodão", "34"),
    { title: "Manual", price: "42" }
  ];
  expect(view().stats).toMatchObject({ count: 2, mean: 35.5, warnings: 0 });
  product.offers[2].inSample = true;
  expect(view().stats).toMatchObject({ count: 3, median: 34, warnings: 1 });
  product.offers[0].inSample = false;
  expect(readMeeting(JSON.stringify(meeting)).products[0].offers).toEqual(product.offers);
  product.offers.forEach((o) => (o.inSample = false));
  expect(view().stats).toBeNull();
});

test("não transforma cotação pendente em margem zero nem preço inválido em referência", () => {
  const { product, meeting } = setup();
  product.listing.manual = false;
  product.offers.push({ title: "inválido", price: "0" });
  const quote = { commission: 14, fee: 0, total: 4.19, freight: 6.95, free: false, weight: 100 };
  const b = benchmark(analyze(product, meeting.fiscal, { rows: { 29.9: quote }, options: {} }));
  expect(b.stats).toMatchObject({ count: 6, pending: 5, meets: 1, mean: 34.96 });
  expect(b.rows.find((item) => item.price === 29.9)?.result?.margin).toBeCloseTo(
    ((29.9 - 9.5 - 1.2 - 4.19 - 6.95 - 29.9 * 0.06) * 100) / 29.9
  );
});

test("o PDF inclui só as referências marcadas e resume os preços simulados", async () => {
  const { meeting, product } = setup();
  product.offers[4].inSample = false;
  const { createReport } = await import("@/lib/meeting-report");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = await createReport(meeting, [analyze(product, meeting.fiscal)]);
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  try {
    let text = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      text += (await page.getTextContent()).items.map((item) => ("str" in item ? item.str : "")).join(" ");
    }
    expect(text).not.toContain("Loja 4");
    expect(text).toContain("Loja 5");
    expect(text).toContain("Média R$ 37,68");
    expect(text).toContain("Mediana R$ 38,90");
    expect(text).toContain("5 de 5 preços");
  } finally {
    await doc.destroy();
  }
});
