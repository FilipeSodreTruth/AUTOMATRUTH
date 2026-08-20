import { describe, it, expect } from "vitest";
import { parseAiJson } from "@/lib/ai-copy";

describe("parseAiJson", () => {
  it("parseia JSON puro", () => {
    expect(parseAiJson('{"a":1}')).toEqual({ a: 1 });
  });

  it("remove cerca de markdown (```json ... ```)", () => {
    expect(parseAiJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it("extrai o primeiro objeto JSON de um texto com lixo ao redor", () => {
    expect(parseAiJson('Aqui esta: {"a":1} - obrigado')).toEqual({ a: 1 });
  });

  it("sem JSON valido, lanca erro", () => {
    expect(() => parseAiJson("nada aqui")).toThrow();
  });
});
