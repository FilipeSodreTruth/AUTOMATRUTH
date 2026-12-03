import { describe, expect, it } from "vitest";
import { join } from "node:path";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo)
import { compareCodexVersions, pickNewestCodex, windowsCodexCandidates, CODEX_MIN_VERSION } from "../scripts/codex-image-lib.mjs";
import { classifyRobotError } from "@/lib/robot-error-report";

// INCIDENTE 2026-12-03: Windows com dois Codex; o robo usava o 0.154 (primeiro
// achado) e o terminal o 0.172. 409 tentativas, 0 fotos, HTTP 400.
describe("versão do Codex usada pelo robô", () => {
  it("compara versões numericamente", () => {
    expect(compareCodexVersions("codex-cli 0.154.0", "0.172.0")).toBeLessThan(0);
    expect(compareCodexVersions("codex-cli 0.172.0", CODEX_MIN_VERSION)).toBe(0);
    expect(compareCodexVersions("codex-cli 0.200.1", "0.172.0")).toBeGreaterThan(0);
    expect(compareCodexVersions("0.99.0", "0.100.0")).toBeLessThan(0);
  });

  it("escolhe o mais novo, mesmo que não seja o primeiro do PATH", () => {
    const versoes: Record<string, string | null> = { "C:/antigo/codex.exe": "codex-cli 0.154.0", "C:/npm/codex.js": "codex-cli 0.172.0", "C:/quebrado/codex.exe": null };
    const { melhor } = pickNewestCodex(Object.keys(versoes), (b: string) => versoes[b]);
    expect(melhor).toEqual({ bin: "C:/npm/codex.js", versao: "codex-cli 0.172.0" });
  });

  it("lista todos os candidatos do Windows, não só o primeiro", () => {
    const pastaA = join("/pc", "antigo"), pastaNpm = join("/pc", "Users", "x", "AppData", "Roaming", "npm"); // sem "C:" (":" separa o PATH fora do Windows)
    const existentes = new Set([
      join(pastaA, "codex.exe"),
      join(pastaNpm, "codex.cmd"),
      join(pastaNpm, "node_modules", "@openai", "codex", "bin", "codex.js"),
    ]);
    const lista = windowsCodexCandidates({ PATH: [pastaA, pastaNpm].join(process.platform === "win32" ? ";" : ":") }, (p: string) => existentes.has(p), () => []);
    expect(lista).toEqual([join(pastaA, "codex.exe"), join(pastaNpm, "node_modules", "@openai", "codex", "bin", "codex.js")]);
  });

  it("erro de Codex antigo aparece na tela como 'Codex desatualizado'", () => {
    expect(classifyRobotError("O Codex usado pelo robô está desatualizado (codex-cli 0.154.0) e não conhece este modelo. model_not_in_accessible_catalog")).toBe("codex_desatualizado");
  });
});
