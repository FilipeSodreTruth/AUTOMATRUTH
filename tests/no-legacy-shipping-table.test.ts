import { readFileSync } from "node:fs";
import { it, expect } from "vitest";

it("nao importa tabela local em nenhum caminho de producao", () => {
  const files = [
    "lib/ml-pricing-scenarios.ts",
    "lib/pricing-engine.ts",
    "app/api/projects/[id]/generate-ml-prices/route.ts",
    "app/api/pricing/results/[id]/simulate/route.ts",
    "app/api/pricing/process/route.ts",
    "app/api/products/[id]/market/route.ts"
  ];

  for (const file of files) {
    expect(readFileSync(file, "utf8")).not.toContain("@/lib/shipping-tables");
    expect(readFileSync(file, "utf8")).not.toContain("lookupShippingCost(");
  }
});
