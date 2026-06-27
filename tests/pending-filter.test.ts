import { describe, it, expect } from "vitest";
import { requestedSlots } from "@/lib/image-roles";

// A rota intersecta os slots faltantes com requestedSlots(roles, slots).
function applyFilter(missing: string[], roles?: string | null): string[] {
  const allowed = new Set(requestedSlots(roles, null));
  return missing.filter((s) => allowed.has(s));
}

describe("pending roles filter", () => {
  it("roles=photographic mantem so 1/4", () => {
    expect(applyFilter(["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"], "photographic"))
      .toEqual(["1-fundo-branco", "4-ambientada"]);
  });
  it("sem roles mantem tudo (compat)", () => {
    expect(applyFilter(["2-especificacoes", "4-ambientada"], null)).toEqual(["2-especificacoes", "4-ambientada"]);
  });
});
