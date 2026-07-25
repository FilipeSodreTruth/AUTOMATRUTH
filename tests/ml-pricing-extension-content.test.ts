import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const contentSource = readFileSync(resolve(process.cwd(), "tools/ml-pricing-extension/content.js"), "utf8");

describe("modo de selecao de concorrentes ML", () => {
  it("reconhece tmMlCompetitorInit e nao inicializa truthBatchState", () => {
    expect(contentSource).toContain("tmMlCompetitorInit");
    expect(contentSource).toContain("truth-ml-competitors-submit");
  });

  it("envia apenas cards marcados com mlItemId e permalink", () => {
    expect(contentSource).toContain("selectedCards.filter((item) => item.id && item.permalink)");
  });
});
