import { describe, expect, it } from "vitest";
import {
  extrairTelemetria, extrairTitulos, decodificarHtml, urlDeBusca
} from "../scripts/ml-search-parse.mjs";

// Estrutura real observada em 2026-08-21 na busca "kit blusa termica".
const TELEMETRIA = JSON.stringify([
  { item_id: "MLB4544597912", type: "ORGANIC", has_free_shipping: true, sold_quantity: 10000,
    position: 4, first_shipping_logistic_type: "fulfillment", discount_pct: 28, price: 64.99, price_base: 89.99 },
  { item_id: "MLB1886834300", type: "ORGANIC", has_free_shipping: true, sold_quantity: 100000,
    position: 7, first_shipping_logistic_type: "cross_docking", price: 75.9 },
  { item_id: "MLB3452078510", type: "PAD", sold_quantity: 100, price: 276.35 }
]);

const ancora = (id, titulo) =>
  `<h3 class="poly-component__title-wrapper"><a href="https://produto.mercadolivre.com.br/MLB-${id}-x-_JM?searchVariation=1#polycard" class="poly-component__title">${titulo}</a></h3>`;

const html = (telemetria = TELEMETRIA) =>
  `<html><body><script id="__NORDIC_RENDERING_CTX__">_n.ctx.r={"event_data":{"printed_result":${telemetria}}};</script>` +
  ancora("4544597912", "Conjunto Segunda Pele T&#233;rmica") +
  ancora("1886834300", "Kit 3 Camisetas Térmicas &amp; Meias") +
  "</body></html>";

describe("extrairTelemetria", () => {
  it("recorta o payload do meio de 2 MB de script que não é JSON puro", () => {
    const mapa = extrairTelemetria(html());
    expect(mapa.size).toBe(3);
    expect(mapa.get("MLB4544597912")).toMatchObject({
      price: 64.99, sold_quantity: 10000, first_shipping_logistic_type: "fulfillment"
    });
  });

  it("devolve mapa vazio quando a variante da página não traz o payload", () => {
    // Acontece de verdade: a MESMA URL serve ora um script de 1,37 MB com o
    // payload, ora um de 3 KB sem nada. Por isso a base da captura é o DOM.
    expect(extrairTelemetria("<html>sem payload</html>").size).toBe(0);
    expect(extrairTelemetria('<script>{"printed_result":[ quebrado</script>').size).toBe(0);
  });

  it("mantém a primeira ocorrência quando o anúncio aparece orgânico e patrocinado", () => {
    const duplicado = JSON.stringify([
      { item_id: "MLB1", type: "ORGANIC", price: 64.99 },
      { item_id: "MLB1", type: "PAD", price: 99.99 }
    ]);
    expect(extrairTelemetria(html(duplicado)).get("MLB1")).toMatchObject({ type: "ORGANIC", price: 64.99 });
  });
});

describe("extrairTitulos", () => {
  it("lê a âncora do card — a classe fica no h3 wrapper, não no link", () => {
    // Mirar a ancora (que foi a primeira tentativa) devolve zero.
    const mapa = extrairTitulos(html());
    expect(mapa.get("MLB4544597912")).toBe("Conjunto Segunda Pele Térmica");
    expect(mapa.get("MLB1886834300")).toBe("Kit 3 Camisetas Térmicas & Meias");
  });
});

describe("decodificarHtml", () => {
  it("decodifica as entidades que o ML manda (numérica e &amp;)", () => {
    // Acento vem em UTF-8 direto; o que aparece escapado e `&amp;` e a forma
    // numerica. Testar `&eacute;` seria testar comportamento inventado.
    expect(decodificarHtml("a &amp; b &#233; c")).toBe("a & b é c");
    expect(decodificarHtml("  espaco   colapsado  ")).toBe("espaco colapsado");
  });
});

describe("urlDeBusca", () => {
  it("monta a URL SEM a grade de fornecedor", () => {
    // O "10-12-14" e a grade da planilha e o ML le como tamanho infantil: com
    // ele, 43 de 48 anuncios voltavam infantis para um vestido adulto.
    expect(urlDeBusca("BABY LOOK VISCOLYCRA 10-12-14"))
      .toBe("https://lista.mercadolivre.com.br/baby-look-viscolycra");
    expect(urlDeBusca("Camiseta Térmica Masculina"))
      .toBe("https://lista.mercadolivre.com.br/camiseta-termica-masculina");
  });
});
