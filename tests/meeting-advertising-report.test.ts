import { test, expect } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { newMeeting, analyze } from "@/lib/meeting-project";
import { compareMarkets } from "@/lib/meeting-comparison";
import { createReport } from "@/lib/meeting-report";

test.each(["0", "7,25"])("identifica a publicidade de %s%% no PDF da comparação do catálogo", async (ads) => {
  const m = newMeeting();
  m.market = "amazon";
  m.fiscal = { ...m.fiscal, mode: "manual", manual: "6" };
  const product = m.products[0];
  Object.assign(product.scenario, { name: "Camiseta", cost: "10", price: "100", ads });
  const channels = compareMarkets(m, product);
  const data = await createReport(m, [analyze(product, m.fiscal, undefined, undefined, m.market)], {
    product,
    channels,
    catalog: [{ id: 1, simulated: false, rows: channels }]
  });
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  try {
    const page = await doc.getPage(1);
    const content = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
    expect(content).toContain(
      ads === "0" ? "Sem publicidade" : "Publicidade simulada de 7,25% do faturamento"
    );
  } finally {
    await doc.destroy();
  }
});
