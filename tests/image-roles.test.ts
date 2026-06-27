import { describe, it, expect } from "vitest";
import { slotRole, requestedSlots, TEXT_SLOTS, PHOTOGRAPHIC_SLOTS } from "@/lib/image-roles";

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
});
