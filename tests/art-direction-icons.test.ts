import { describe, it, expect } from "vitest";
import { buildArtDirectionPrompt } from "../lib/image-art-direction";
import { CURATED_ICONS } from "../lib/card-icons";

describe("art-direction: icones no prompt", () => {
  it("o prompt lista os ícones permitidos e o fallback", () => {
    const p = buildArtDirectionPrompt({ title: "Faca", desc: "aço" });
    expect(p).toContain("shield-check");
    expect(p).toContain("circle-check");
    // pelo menos metade da lista curada aparece
    const hits = CURATED_ICONS.filter((n) => p.includes(n)).length;
    expect(hits).toBeGreaterThanOrEqual(CURATED_ICONS.length / 2);
  });
});
