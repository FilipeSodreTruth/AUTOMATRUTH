import { describe, it, expect } from "vitest";
import { CURATED_ICONS, resolveIconSvg } from "../lib/card-icons";

describe("card-icons", () => {
  it("CURATED_ICONS inclui o fallback circle-check", () => {
    expect(CURATED_ICONS).toContain("circle-check");
  });
  it("resolve um ícone conhecido recolorido", () => {
    const svg = resolveIconSvg("shield-check", "#ff0000");
    expect(svg).toContain("<svg");
    expect(svg.toLowerCase()).toContain("#ff0000");
    expect(svg).not.toContain("currentColor");
  });
  it("nome desconhecido cai no fallback circle-check", () => {
    const unknown = resolveIconSvg("nao-existe-xyz", "#123456");
    const fallback = resolveIconSvg("circle-check", "#123456");
    expect(unknown).toBe(fallback);
  });
});
