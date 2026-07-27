import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function productionFiles(path: string): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const child = join(path, entry.name);
    if (entry.isDirectory()) return productionFiles(child);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [child] : [];
  });
}

describe("remocao da politica local de envio", () => {
  it("nao mantem tabela, lookup ou limite local em nenhum caminho de producao", () => {
    const forbidden = [
      "@/lib/shipping-tables",
      "lookupShippingCost(",
      "FREE_SHIPPING_THRESHOLD",
      "resolveBuyerFreeShipping",
      "Frete gratis obrigatorio (≥R$79)",
      "tabela do ML por PESO"
    ];

    for (const file of ["app", "components", "lib"].flatMap(productionFiles)) {
      const source = readFileSync(file, "utf8");
      for (const token of forbidden) {
        expect(source, `${file} contem ${token}`).not.toContain(token);
      }
    }
  });

  it("nao reintroduz edicao ou reputacao verde implicita no painel de mercado", () => {
    const source = readFileSync("components/MarketIntelPanel.tsx", "utf8");

    expect(source).not.toContain("shippingInput");
    expect(source).not.toContain('type="checkbox"');
    expect(source).not.toContain('const reputation = "verde"');
    expect(source).not.toContain("tabela ML");
  });
});
