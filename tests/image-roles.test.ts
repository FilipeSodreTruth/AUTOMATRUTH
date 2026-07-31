import { describe, it, expect } from "vitest";
import { slotRole, requestedSlots, modelForSlot, TEXT_SLOTS, PHOTOGRAPHIC_SLOTS } from "@/lib/image-roles";

describe("image-roles", () => {
  it("mapeia cada slot ao papel certo", () => {
    expect(slotRole("1-fundo-branco")).toBe("photographic");
    expect(slotRole("4-ambientada")).toBe("photographic");
    expect(slotRole("2-especificacoes")).toBe("text");
    expect(slotRole("3-avaliacoes")).toBe("text");
    expect(slotRole("inexistente")).toBeNull();
  });

  it("agrupa os slots por papel", () => {
    expect(PHOTOGRAPHIC_SLOTS).toEqual(["1-fundo-branco", "4-ambientada"]);
    expect(TEXT_SLOTS).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("requestedSlots resolve por papel", () => {
    expect(requestedSlots("photographic")).toEqual(["1-fundo-branco", "4-ambientada"]);
    expect(requestedSlots("text")).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("requestedSlots sem filtro devolve os 4 na ordem canonica", () => {
    expect(requestedSlots()).toEqual(["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"]);
  });

  it("requestedSlots aceita slots explicitos e ignora invalidos", () => {
    expect(requestedSlots(null, "2-especificacoes,xxx")).toEqual(["2-especificacoes"]);
  });

  it("modelForSlot: fotografico usa default gpt-image-2/medium; texto respeita env", () => {
    delete process.env.OPENAI_IMAGE_MODEL_PHOTO;
    delete process.env.OPENAI_IMAGE_QUALITY_PHOTO;
    expect(modelForSlot("1-fundo-branco")).toEqual({ model: "gpt-image-2", quality: "medium" });
    expect(modelForSlot("4-ambientada")).toEqual({ model: "gpt-image-2", quality: "medium" });
    process.env.OPENAI_IMAGE_MODEL_TEXT = "modelo-x";
    expect(modelForSlot("2-especificacoes").model).toBe("modelo-x");
    delete process.env.OPENAI_IMAGE_MODEL_TEXT;
    expect(modelForSlot("3-avaliacoes")).toEqual({ model: "gpt-image-1.5", quality: "medium" });
  });

  it("buildPrompt gera prompt nao-vazio para os 4 slots com target openai", async () => {
    const mod = await import(
      // @ts-expect-error -- .mjs sem .d.mts no escopo do tsc; resolvido em runtime pelo vitest
      "../scripts/image-prompt.mjs"
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { buildPrompt, IMAGE_SET } = mod as { buildPrompt: (...a: any[]) => string; IMAGE_SET: { key: string }[] };
    for (const img of IMAGE_SET) {
      const prompt = buildPrompt(img, {
        title: "Produto",
        desc: "Descricao",
        imageCount: 1,
        artDirection: null,
        correction: "",
        target: "openai",
        sceneOnly: false,
      });
      expect(String(prompt).length, `slot ${img.key}`).toBeGreaterThan(50);
    }
  });
});
