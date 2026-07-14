import { describe, it, expect } from "vitest";
import { resolveInitialTheme, normalizeThemeInput } from "@/lib/theme";

describe("resolveInitialTheme", () => {
  it("prioriza o cookie quando presente", () => {
    expect(resolveInitialTheme("light", "dark")).toBe("light");
    expect(resolveInitialTheme("dark", "light")).toBe("dark");
  });
  it("cai no stored quando nao ha cookie", () => {
    expect(resolveInitialTheme(null, "light")).toBe("light");
    expect(resolveInitialTheme(undefined, "dark")).toBe("dark");
  });
  it("padrao escuro sem cookie nem stored, e valor invalido vira dark", () => {
    expect(resolveInitialTheme(null, null)).toBe("dark");
    expect(resolveInitialTheme("roxo", null)).toBe("dark");
    expect(resolveInitialTheme("", "")).toBe("dark");
  });
});

describe("normalizeThemeInput", () => {
  it("aceita 'dark' e 'light'", () => {
    expect(normalizeThemeInput("dark")).toBe("dark");
    expect(normalizeThemeInput("light")).toBe("light");
  });
  it("rejeita qualquer outra coisa com null", () => {
    expect(normalizeThemeInput("roxo")).toBeNull();
    expect(normalizeThemeInput("")).toBeNull();
    expect(normalizeThemeInput(undefined)).toBeNull();
    expect(normalizeThemeInput(null)).toBeNull();
    expect(normalizeThemeInput(123)).toBeNull();
  });
});
