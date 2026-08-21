import { describe, expect, it } from "vitest";
import {
  parseBuscaMl, extrairTelemetria, extrairTitulos, decodificarHtml, urlDeBusca
} from "../scripts/ml-search-parse.mjs";

// Fixture com a ESTRUTURA real observada em 2026-08-21 (busca "kit blusa
// termica"): o payload de telemetria do ML e a ancora do card. O enchimento so
// existe pra passar do piso de 50 KB que separa pagina real de tela de bloqueio.
const TELEMETRIA = JSON.stringify([
  { item_id: "MLB4544597912", type: "ORGANIC", has_free_shipping: true, sold_quantity: 10000,
    position: 4, first_shipping_logistic_type: "fulfillment", discount_pct: 28, price: 64.99, price_base: 89.99 },
  { item_id: "MLB1886834300", type: "ORGANIC", has_free_shipping: true, sold_quantity: 100000,
    position: 7, first_shipping_logistic_type: "cross_docking", price: 75.9, price_base: 122.9 },
  { item_id: "MLB3452078510", type: "PAD", has_free_shipping: true, sold_quantity: 100,
    position: 0, first_shipping_logistic_type: "cross_docking", price: 276.35, price_base: 299.9 }
]);

const ancora = (id, titulo) =>
  `<h3 class="poly-component__title-wrapper"><a href="https://produto.mercadolivre.com.br/MLB-${id}-x-_JM?searchVariation=1#polycard" class="poly-component__title">${titulo}</a></h3>`;

function html({ telemetria = TELEMETRIA, ancoras = true, tamanho = 60_000 } = {}) {
  return [
    "<html><body>",
    `<script id="__NORDIC_RENDERING_CTX__">_n.ctx.r={"event_data":{"printed_result":${telemetria}}};</script>`,
    ancoras ? ancora("4544597912", "Conjunto Segunda Pele T&#233;rmica") : "",
    ancoras ? ancora("1886834300", "Kit 3 Camisetas Térmicas &amp; Meias") : "",
    "<!--", "x".repeat(tamanho), "-->",
    "</body></html>"
  ].join("");
}

describe("extração da busca do Mercado Livre", () => {
  it("lê o payload de telemetria e casa com o título da âncora", () => {
    const cards = parseBuscaMl(html());
    expect(cards).toHaveLength(2); // o patrocinado nao tem ancora nesta amostra
    expect(cards[0]).toMatchObject({
      id: "MLB4544597912", price: 64.99, soldQuantity: 10000,
      logisticType: "fulfillment", fullShipping: true, sponsored: false, source: "telemetry"
    });
    expect(cards[0].permalink).toBe("https://produto.mercadolivre.com.br/MLB-4544597912");
  });

  it("decodifica as entidades que o ML realmente manda", () => {
    // Acento vem em UTF-8 direto no HTML do ML; o que aparece escapado e `&amp;`
    // (comum em titulo com "&") e a forma numerica. Testar `&eacute;` seria
    // testar comportamento inventado.
    const cards = parseBuscaMl(html());
    expect(cards[0].title).toBe("Conjunto Segunda Pele Térmica");
    expect(cards[1].title).toBe("Kit 3 Camisetas Térmicas & Meias");
    expect(decodificarHtml("a &amp; b &#233; c")).toBe("a & b é c");
  });

  it("marca patrocinado pelo rótulo do próprio ML (type PAD)", () => {
    const comAncoraDoAd = html().replace("</body>", ancora("3452078510", "Kit Roupas Termicas") + "</body>");
    const cards = parseBuscaMl(comAncoraDoAd);
    expect(cards.find((c) => c.id === "MLB3452078510")?.sponsored).toBe(true);
  });

  it("reconhece a tela de verificação de conta como bloqueio, não como página vazia", () => {
    // Foi o que aconteceu de verdade: o ML redireciona pra /gz/account-verification
    // com loginType=negative_traffic depois de N buscas anonimas.
    expect(() => parseBuscaMl("<html>/gz/account-verification loginType=negative_traffic</html>"))
      .toThrow(/verificacao de conta/i);
  });

  it("página curta demais é bloqueio, não mercado vazio", () => {
    expect(() => parseBuscaMl("<html><body>oi</body></html>")).toThrow(/verificacao de conta/i);
  });

  it("distingue telemetria ausente de título que não casou", () => {
    // Dois modos de quebra diferentes: o ML mudou o payload, ou mudou o card.
    expect(() => parseBuscaMl(html({ telemetria: "[]" }))).toThrow(/telemetria ausente/i);
    expect(() => parseBuscaMl(html({ ancoras: false }))).toThrow(/nenhum titulo casou/i);
  });

  it("ignora item repetido, mantendo a primeira ocorrência (a orgânica)", () => {
    const duplicado = JSON.stringify([
      { item_id: "MLB4544597912", type: "ORGANIC", price: 64.99, sold_quantity: 10000 },
      { item_id: "MLB4544597912", type: "PAD", price: 99.99, sold_quantity: 10000 }
    ]);
    const cards = parseBuscaMl(html({ telemetria: duplicado }));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ price: 64.99, sponsored: false });
  });

  it("monta a URL de busca a partir do nome do produto", () => {
    expect(urlDeBusca("BABY LOOK VISCOLYCRA 10-12-14"))
      .toBe("https://lista.mercadolivre.com.br/baby-look-viscolycra-10-12-14");
    expect(urlDeBusca("Camiseta Térmica Masculina"))
      .toBe("https://lista.mercadolivre.com.br/camiseta-termica-masculina");
  });

  it("extrairTelemetria e extrairTitulos funcionam isoladamente", () => {
    expect(extrairTelemetria(html()).size).toBe(3);
    expect(extrairTitulos(html()).size).toBe(2);
    expect(extrairTelemetria("<html>sem payload</html>").size).toBe(0);
  });
});
