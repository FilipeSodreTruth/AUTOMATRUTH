import { describe, it, expect } from "vitest";
import { IMAGE_SET, buildPrompt } from "../scripts/image-prompt.mjs";

// A regra vive em COMMON_RULES_BASE (as 4 imagens), mas commonRules() filtra/reescreve
// linhas em sceneOnly/grade/comModelo - o teste garante que ela sobrevive a todos.
describe("proibicao de marca d'agua", () => {
  for (const img of IMAGE_SET) {
    for (const sceneOnly of [false, true]) {
      it(`${img.key} sceneOnly=${sceneOnly}: proibe marca d'agua`, () => {
        const p = buildPrompt(img, { title: "X", desc: "y", target: "openai", sceneOnly });
        expect(p).toContain("PROIBIDO marca d'agua");
      });
    }
  }
});
