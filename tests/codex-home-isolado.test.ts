import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo)
import { generatedImageDirs, isolateCodexHome, listPngs } from "../scripts/codex-image-lib.mjs";

// INCIDENTE 2026-08-31: dois robos no mesmo PC dividiam ~/.codex/generated_images
// e runCodexImage pegava "o PNG mais recente" - a foto de uma bucha automotiva
// (Mecanica Forte) foi salva como foto principal de um pijama infantil (Shop do
// Pijama), com o MESMO sha256. 11 pares de clientes diferentes num dia.

const criados: string[] = [];
let codexHomeOriginal: string | undefined;

beforeEach(() => { codexHomeOriginal = process.env.CODEX_HOME; });
afterEach(() => {
  if (codexHomeOriginal === undefined) delete process.env.CODEX_HOME;
  else process.env.CODEX_HOME = codexHomeOriginal;
  for (const d of criados.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("CODEX_HOME isolado por robo", () => {
  it("tokens diferentes gastam pastas diferentes", () => {
    const a = isolateCodexHome("token-projeto-pijama");
    criados.push(a);
    const b = isolateCodexHome("token-projeto-mecanica");
    criados.push(b);
    expect(a).not.toBe(b);
  });

  it("o mesmo token sempre cai na mesma pasta (sobrevive a reinicio do robo)", () => {
    const a = isolateCodexHome("token-estavel");
    criados.push(a);
    expect(isolateCodexHome("token-estavel")).toBe(a);
  });

  it("cria generated_images e aponta o CODEX_HOME do processo pra ela", () => {
    const dir = isolateCodexHome("token-com-pasta");
    criados.push(dir);
    expect(process.env.CODEX_HOME).toBe(dir);
    expect(existsSync(join(dir, "generated_images"))).toBe(true);
    expect(generatedImageDirs()[0]).toBe(join(dir, "generated_images"));
  });

  // A pasta isolada e o que garante que um robo nunca ENXERGUE o PNG do outro.
  it("um robo nao lista o PNG gerado na pasta do outro", () => {
    const a = isolateCodexHome("token-a");
    criados.push(a);
    writeFileSync(join(a, "generated_images", "bucha.png"), "png-da-mecanica");

    const b = isolateCodexHome("token-b");
    criados.push(b);
    const vistosPorB = generatedImageDirs().flatMap((d: string) => listPngs(d, 0));
    expect(vistosPorB.map((f: { path: string }) => f.path)).not.toContain(join(a, "generated_images", "bucha.png"));
  });
});
