import { catalogTerms, type CatalogComparison, type MarketRows } from "./meeting-comparison";
import { amazonAccountLabel, amazonFees } from "./amazon-dba";
import { markets } from "./meeting-market";
import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { commonAdvertising, type Analysis, type Meeting, typeName } from "./meeting-project";
import { priceInReais } from "./sales-meeting";
import { benchmark } from "./meeting-benchmark";
import { money } from "./utils";

const pct = (n: number) => n.toFixed(2).replace(".", ",") + "%";
const ink = rgb(0.07, 0.17, 0.17),
  muted = rgb(0.29, 0.38, 0.38),
  green = rgb(0.03, 0.4, 0.29),
  negative = rgb(0.7, 0.19, 0.1);
const paper = rgb(0.92, 0.97, 0.95);
export async function createReport(
  data: Meeting,
  rows: Analysis[],
  comparison?: {
    channels: MarketRows;
    product: Meeting["products"][number];
    catalog?: CatalogComparison;
  }
) {
  const doc = await PDFDocument.create();
  doc.setTitle("Diagnóstico de margem · " + (data.client || "Pré-venda"));
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());
  const date = new Date().toLocaleDateString("pt-BR");
  const ads = commonAdvertising(comparison && !comparison.catalog ? [comparison.product] : data.products);
  const advertising =
    ads === null
      ? "Publicidade simulada por produto"
      : ads === "0"
        ? "Sem publicidade"
        : "Publicidade simulada de " + ads + "% do faturamento";
  let page: PDFPage;
  let y = 0;
  function text(
    raw: string,
    x: number,
    top: number,
    size = 11,
    strong = false,
    color = ink,
    width = 510,
    right = false
  ) {
    const font = strong ? bold : regular;
    let value = Array.from(raw.normalize("NFC").replace(/\s+/g, " "))
      .map((c) => (supported.has(c.codePointAt(0)!) ? c : "?"))
      .join("");
    if (font.widthOfTextAtSize(value, size) > width) {
      while (value && font.widthOfTextAtSize(value + "...", size) > width) value = value.slice(0, -1);
      value += "...";
    }
    page.drawText(value, {
      font,
      color,
      x: right ? x - font.widthOfTextAtSize(value, size) : x,
      y: 842 - top,
      size
    });
  }
  function start() {
    page = doc.addPage([595, 842]);
    text("TRUTH    /    PRÉ-VENDA", 40, 42, 10, true, green);
    text(date + "    ·    " + doc.getPageCount(), 555, 42, 10, false, muted, 160, true);
    text(data.client || "Diagnóstico de margem", 40, 77, 22, true);
    text([data.cnpj, rows[0]?.method].filter(Boolean).join("   ·   "), 40, 97, 10, false, muted);
    text(advertising, 40, 111, 10, true, green);
    text(
      data.market === "mercado_livre"
        ? "Simulação com os custos informados. Confirme os impostos e as condições de envio antes de definir preços."
        : "Simulação com os custos informados. Confirme os impostos antes de definir preços.",
      40,
      793,
      9,
      false,
      muted
    );
    text(
      comparison
        ? "Estimativas por unidade. Custos fixos e condições comerciais da conta podem alterar o resultado."
        : data.market === "mercado_livre"
          ? "Cotações automáticas pela conta de referência da Truth, reputação verde e postagem em agência."
          : markets[data.market] +
            " · Tarifas estimadas pela tabela do AutomaTruth. Confira as condições da conta.",
      40,
      808,
      9,
      false,
      muted
    );
    y = 135;
  }
  function space(h: number) {
    if (y + h > 773) start();
  }
  function title(label: string) {
    space(55);
    text(label, 40, y, 15, true);
    y += 24;
  }
  function line(label: string, value: string, highlight = false) {
    space(21);
    text(label, 44, y, 11, highlight, highlight ? green : ink, 320);
    text(value, 551, y, 11, true, value.startsWith("-") ? negative : ink, 180, true);
    y += 21;
  }
  function table(header: string[], values: string[][]) {
    const labels = () => {
      page.drawRectangle({ x: 40, y: 842 - y - 6, width: 515, height: 22, color: paper });
      draw(header, true);
    };
    function draw(cols: string[], head = false) {
      const positions = [46, 316, 395, 477, 550];
      cols.forEach((v, i) =>
        text(
          v,
          positions[i],
          y,
          10,
          head || i === 4,
          head ? green : ink,
          i === 0 ? 184 : i === 1 ? 83 : 72,
          i > 0
        )
      );
      y += 22;
    }
    space(52);
    labels();
    for (const row of values) {
      if (y > 756) {
        start();
        labels();
      }
      draw(row);
    }
    y += 10;
  }
  start();
  if (comparison?.catalog?.length) {
    const terms = catalogTerms(comparison.catalog);
    function heading() {
      title("Margem por produto e canal");
      text(
        "Mesma venda por linha. Valores por unidade antes das despesas fixas. * Preço simulado.",
        42,
        y,
        10,
        false,
        muted
      );
      y += 17;
      for (const term of terms) {
        text(term, 42, y, 9, false, muted);
        y += 14;
      }
      text(
        "Tarifas estimadas. Confira as categorias, medidas e condições de cada conta.",
        42,
        y,
        9,
        false,
        muted
      );
      y += 26;
      page.drawRectangle({ x: 40, y: 842 - y - 6, width: 515, height: 22, color: paper });
      text("Produto e preço", 45, y, 10, true, green);
      comparison!.channels.forEach(({ market }, i) =>
        text(markets[market], 287 + i * 87, y, 9, true, green, 83, true)
      );
      y += 27;
    }
    heading();
    for (const { simulated, rows: channels } of comparison.catalog) {
      const first = channels[0].analysis;
      const price = priceInReais(first.scenario.price);
      const names = [""];
      for (const word of first.name.split(/\s+/)) {
        const next = (names[names.length - 1] + " " + word).trim();
        const safe = Array.from(next)
          .map((c) => (supported.has(c.codePointAt(0)!) ? c : "?"))
          .join("");
        if (names[names.length - 1] && bold.widthOfTextAtSize(safe, 9) > 155 && names.length < 3)
          names.push(word);
        else names[names.length - 1] = next;
      }
      const height = 29 + names.length * 11 + (ads === null ? 11 : 0);
      if (y + height > 779) {
        start();
        heading();
      }
      names.forEach((name, k) => text(name, 45, y + 11 * k, 9, true, ink, 155));
      text(
        (simulated ? "* " : "") +
          (price ? money(price) : "Sem preço") +
          " · Meta " +
          first.scenario.goal +
          "%",
        45,
        y + 3 + names.length * 11,
        9,
        false,
        muted,
        156
      );
      if (ads === null)
        text("Publicidade " + first.scenario.ads + "%", 45, y + 14 + names.length * 11, 9, false, muted, 156);
      channels.forEach(({ result, meets }, i) => {
        const x = 287 + i * 87;
        text(
          result ? pct(result.margin) : "Pendente",
          x,
          y,
          10,
          true,
          !result ? muted : result.margin < 0 ? negative : meets ? green : ink,
          83,
          true
        );
        if (result) text(money(result.contribution), x, y + 14, 9, false, muted, 83, true);
      });
      y += height;
    }
    return doc.save();
  }
  if (comparison) {
    const { channels, product } = comparison;
    const base = channels.find((c) => c.result)?.result;
    if (!base) throw new Error("Complete a simulação.");
    title("Comparação de canais · " + channels[0].analysis.name);
    line(product.catalog?.simulated ? "Preço simulado" : "Preço de venda", money(base.price));
    line("Custo do produto", money(base.parts[0].amount));
    line("Impostos estimados · " + pct(base.taxRate), money(base.parts[3].amount));
    for (const part of base.parts.slice(4)) if (part.amount) line(part.label, money(part.amount));
    line("Meta de contribuição", product.scenario.goal + "%", true);
    y += 18;
    table(
      ["Canal", "Tarifas¹", "Sobra / un.", "Margem", "Meta"],
      channels.map(({ market, result, total, meets }) => [
        markets[market],
        result ? money(total) : "—",
        result ? money(result.contribution) : "—",
        result ? pct(result.margin) : "—",
        !result ? "Pendente" : meets ? "Atingida" : "Abaixo"
      ])
    );
    text(
      "¹ Inclui a logística de cada canal. A sobra ainda precisa cobrir os custos fixos.",
      42,
      y,
      10,
      false,
      muted
    );
    y += 38;
    title("Condições da simulação");
    for (const { market, analysis: a, result, detail, reason } of channels) {
      text(markets[market], 42, y, 11, true);
      y += 16;
      text(
        result
          ? detail + (market === "amazon" && data.amazon.benefits === "none" ? " · Sem Amazon Vantagens" : "")
          : reason,
        42,
        y,
        10,
        false,
        muted
      );
      y += 18;
      if (result && a.packageNote && (market !== "amazon" || result.price >= 79)) {
        text(a.packageNote, 42, y, 10, false, muted);
        y += 16;
      }
      if (market === "amazon" && result?.price && result.price >= 200 && data.amazon.origin === "unknown") {
        text("Origem não informada. Foi usada a maior tarifa regional.", 42, y, 10, false, muted);
        y += 16;
      }
      y += 7;
    }
    return doc.save();
  }
  title("Comparação de produtos · " + markets[data.market]);
  if (data.products.some((p) => p.catalog?.simulated)) {
    text(
      "* Preço simulado pela calculadora. Não representa um preço observado no mercado.",
      42,
      y,
      10,
      false,
      muted
    );
    y += 20;
  }
  if (rows.some((a) => !a.pricing.local && !a.listing.manual && a.listing.packageMode === "auto")) {
    text(
      "Há embalagens estimadas. O frete e a margem podem mudar com as medidas reais.",
      42,
      y,
      10,
      false,
      muted
    );
    y += 21;
  }
  table(
    ["Produto", "Preço", "Sobra / un.", "Margem", "Meta"],
    rows.map((a, i) => [
      (data.products[i].catalog?.simulated ? "* " : "") + a.name,
      money(a.result!.price),
      money(a.result!.contribution),
      pct(a.result!.margin),
      a.scenario.goal + "%"
    ])
  );
  for (const [i, a] of rows.entries()) {
    const r = a.result!;
    const { stats, selected } = benchmark(a);
    const amazon = a.pricing.local?.amazon;
    const fees = amazonFees(Math.round(r.price * 100), amazon);
    const parts = r.parts.filter((p) => p.amount || (!a.pricing.local && p.label === "Custo de envio"));
    space(
      145 +
        (fees ? 90 : 0) +
        parts.length * 21 +
        (a.pricing.local || a.listing.manual ? 0 : 193) +
        (stats ? 124 : 0)
    );
    const origin = data.products[i].catalog;
    title((origin?.simulated ? "* " : "") + (origin?.sku ? origin.sku + " · " : "") + a.name);
    text(a.summary, 42, y, 10, false, muted);
    if (amazon && fees) {
      y += 17;
      text(
        amazonAccountLabel(amazon) +
          " · Comissão " +
          money(fees.percentFeeCents / 100) +
          " · DBA " +
          money(fees.shippingCents / 100) +
          " · Plano e programas " +
          money((fees.fixedFeeCents + fees.benefitCents) / 100),
        42,
        y,
        10,
        false,
        muted
      );
      if (r.price >= 200 && amazon.origin === "unknown") {
        y += 17;
        text("Origem não informada. Foi usada a maior tarifa regional.", 42, y, 10, false, muted);
      }
    }
    if (a.packageNote) {
      y += 17;
      text(a.packageNote, 42, y, 10, false, muted);
    }
    y += 17;
    text(
      a.shipping +
        "   ·   Impostos estimados de " +
        pct(r.taxRate) +
        "   ·   Meta de " +
        a.scenario.goal +
        "%",
      42,
      y,
      10,
      false,
      muted
    );
    y += 24;
    line("Venda por unidade", money(r.price));
    parts.forEach((p) => line(p.label, money(p.amount)));
    line("Margem de contribuição", money(r.contribution) + "   /   " + pct(r.margin), true);
    if (r.maxCost !== null) line("Custo máximo do produto para a meta", money(r.maxCost));
    y += 12;
    if (!a.pricing.local && !a.listing.manual) {
      space(178);
      title("Anúncios e fretes · " + a.name);
      table(
        ["Modalidade", "Comissão¹", "Envio", "Sobra", "Margem"],
        a
          .variants(a.scenario.price)
          .map((v) => [
            typeName(v.type) + (v.free ? " · Grátis pelo vendedor" : " · Padrão"),
            v.option ? money(v.option.total) : v.blocked ? "N/A" : "Pendente",
            v.result ? money(v.result.shipping) : "—",
            v.result ? money(v.result.contribution) : "—",
            v.result ? pct(v.result.margin) : "—"
          ])
      );
      text(
        "¹ Inclui tarifa fixa. No padrão, o ML pode cobrir o frete do comprador. N/A significa indisponível.",
        42,
        y,
        9,
        false,
        muted
      );
      y += 30;
    }
    const zero = r.parts
      .filter((p) => p.amount === 0 && p.label !== "Custo de envio" && p.label !== "Publicidade")
      .map((p) => p.label.toLowerCase());
    if (zero.length) {
      space(24);
      text("Custos zerados nesta simulação · " + zero.join(", "), 42, y, 9, false, muted);
      y += 24;
    }
    if (stats) {
      space(124);
      title("Preços observados · " + a.name);
      if (stats.count > 1) {
        text(
          "Média " +
            money(stats.mean) +
            "   ·   Mediana " +
            money(stats.median) +
            "   ·   De " +
            money(stats.min) +
            " a " +
            money(stats.max),
          42,
          y,
          10,
          true
        );
        y += 16;
        text(
          "Com seus custos, " +
            stats.meets +
            " de " +
            stats.count +
            " preços " +
            (stats.meets === 1 ? "atingiria" : "atingiriam") +
            " a meta de " +
            a.scenario.goal +
            "%.",
          42,
          y,
          10,
          false,
          muted
        );
        y += 16;
      }
      if (stats.warnings) {
        text(
          "Há referências com possíveis diferenças de modelo, tecido ou quantidade.",
          42,
          y,
          9,
          false,
          muted
        );
        y += 16;
      }
      table(
        ["Referência", "Preço", a.pricing.local ? "Tarifas" : "Envio", "Sobra", "Margem"],
        selected.map(({ card, price, result: other }) => {
          return [
            card.title,
            money(price),
            other ? money(a.pricing.local ? other.channel : other.shipping) : "—",
            other ? money(other.contribution) : "—",
            other ? pct(other.margin) : "—"
          ];
        })
      );
    }
  }
  return doc.save();
}
