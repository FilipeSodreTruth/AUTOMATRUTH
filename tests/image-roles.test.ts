import { describe, it, expect, vi, afterEach } from "vitest";
import { slotRole, complexityForSlot, requestedSlots, modelForSlot, ALL_SLOTS, REFERENCE_SLOTS, TEXT_SLOTS, PHOTOGRAPHIC_SLOTS } from "@/lib/image-roles";

afterEach(() => vi.unstubAllEnvs());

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

  it("usa GPT Image 2.6 Sunburst em todos os slots quando não há configuração explícita", () => {
    for (const key of ["OPENAI_IMAGE_MODEL_PHOTO", "OPENAI_IMAGE_QUALITY_PHOTO", "OPENAI_IMAGE_MODEL_TEXT", "OPENAI_IMAGE_QUALITY_TEXT"]) vi.stubEnv(key, "");
    for (const slot of [...ALL_SLOTS, ...REFERENCE_SLOTS]) expect(modelForSlot(slot)).toEqual({model:"gpt-image-2.6-sunburst",quality:"medium"});
  });

  it("respeita configurações explícitas de modelo e qualidade por papel", () => {
    vi.stubEnv("OPENAI_IMAGE_MODEL_TEXT", "modelo-texto");
    vi.stubEnv("OPENAI_IMAGE_QUALITY_TEXT", "high");
    vi.stubEnv("OPENAI_IMAGE_MODEL_PHOTO", "modelo-foto");
    vi.stubEnv("OPENAI_IMAGE_QUALITY_PHOTO", "low");
    expect(modelForSlot("2-especificacoes")).toEqual({model:"modelo-texto",quality:"high"});
    expect(modelForSlot("4-ambientada")).toEqual({model:"modelo-foto",quality:"low"});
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


it("complexity por papel e opcional, validada e independente da qualidade", () => {
  vi.stubEnv("OPENAI_IMAGE_COMPLEXITY_TEXT", ""); vi.stubEnv("OPENAI_IMAGE_COMPLEXITY_PHOTO", "");
  expect(complexityForSlot("1-fundo-branco")).toBeUndefined();
  vi.stubEnv("OPENAI_IMAGE_COMPLEXITY_TEXT", " HIGH "); vi.stubEnv("OPENAI_IMAGE_COMPLEXITY_PHOTO", "low");
  expect(complexityForSlot("2-especificacoes")).toBe("high");
  expect(complexityForSlot("4-ambientada")).toBe("low");
  vi.stubEnv("OPENAI_IMAGE_COMPLEXITY_TEXT", "ultra");
  expect(() => complexityForSlot("2-especificacoes")).toThrow(/complexity/i);
});
