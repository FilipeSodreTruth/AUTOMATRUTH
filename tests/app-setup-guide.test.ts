import { describe, it, expect } from "vitest";
import { APP_SETUP_GUIDES } from "@/lib/app-setup-guide";

describe("APP_SETUP_GUIDES", () => {
  it("tem os guias de Bling e Olist com passos", () => {
    const ids = APP_SETUP_GUIDES.map((g) => g.id);
    expect(ids).toContain("bling");
    expect(ids).toContain("olist");
    for (const g of APP_SETUP_GUIDES) {
      expect(g.title.length).toBeGreaterThan(0);
      expect(g.intro.length).toBeGreaterThan(0);
      expect(g.steps.length).toBeGreaterThanOrEqual(5);
    }
  });
});
