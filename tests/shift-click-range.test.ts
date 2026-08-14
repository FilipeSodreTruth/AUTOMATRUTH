import { describe, expect, it } from "vitest";
import { computeRangeIds } from "@/components/useShiftClickRange";

describe("computeRangeIds", () => {
  it("sem ultimo clicado -> so o id atual", () => {
    expect(computeRangeIds(null, "b", ["a", "b", "c"])).toEqual(["b"]);
  });

  it("intervalo pra frente (ultimo clicado antes do atual)", () => {
    expect(computeRangeIds("a", "c", ["a", "b", "c", "d"])).toEqual(["a", "b", "c"]);
  });

  it("intervalo pra tras (ultimo clicado depois do atual)", () => {
    expect(computeRangeIds("d", "b", ["a", "b", "c", "d"])).toEqual(["b", "c", "d"]);
  });

  it("ultimo clicado igual ao id atual -> so ele mesmo", () => {
    expect(computeRangeIds("b", "b", ["a", "b", "c"])).toEqual(["b"]);
  });

  it("ultimo clicado nao esta mais na lista visivel (ex.: filtrado) -> so o id atual", () => {
    expect(computeRangeIds("x", "b", ["a", "b", "c"])).toEqual(["b"]);
  });

  it("lista com um unico id", () => {
    expect(computeRangeIds("a", "a", ["a"])).toEqual(["a"]);
  });

  it("intervalo cobrindo a lista inteira", () => {
    expect(computeRangeIds("a", "d", ["a", "b", "c", "d"])).toEqual(["a", "b", "c", "d"]);
  });

  it("id clicado nao esta na lista visivel -> so o id atual, sem quebrar", () => {
    expect(computeRangeIds("a", "z", ["a", "b", "c"])).toEqual(["z"]);
  });
});
