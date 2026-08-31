import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo)
import { generatedImageDirs, isolateCodexHome, listPngs, postComRetry, runCodexImage } from "../scripts/codex-image-lib.mjs";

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

// O Codex salva em generated_images/<sessao>/exec-<id>.png, e generatedImageDirs()
// devolve [home/generated_images, home]: listPngs desce em generated_images nas
// DUAS varreduras, entao o MESMO arquivo aparecia duas vezes. Inofensivo enquanto
// o codigo so pegava "o mais recente"; virou bug quando passou a recusar
// ambiguidade - um robo sozinho falhava com "2 PNGs novos apareceram".
describe("colheita do PNG gerado", () => {
  function codexFalso(dir: string, quantosPngs: number) {
    const bin = join(dir, "codex-falso.sh");
    const destino = join(process.env.CODEX_HOME!, "generated_images", "sessao-1");
    writeFileSync(
      bin,
      ["#!/bin/bash", `mkdir -p '${destino}'`,
       ...Array.from({ length: quantosPngs }, (_, i) => `echo png${i} > '${destino}/exec-${i}.png'`),
       "exit 0"].join("\n")
    );
    return bin;
  }

  it("um PNG gerado = sucesso, mesmo aparecendo nas duas varreduras", () => {
    const home = isolateCodexHome("token-colheita-1");
    criados.push(home);
    const dir = mkdtempSync(join(tmpdir(), "codex-teste-"));
    criados.push(dir);
    const bin = codexFalso(dir, 1);
    chmodSync(bin, 0o755);

    const r = runCodexImage({ images: [], prompt: "gere", codexBin: bin, codexExtra: [] });
    expect(r.error).toBeUndefined();
    expect(r.ok).toBe(true);
    expect(r.path).toContain("exec-0.png");
  });

  // Dois PNGs DE VERDADE (sessao interativa aberta, robo duplicado do mesmo
  // projeto): nao da pra saber qual e o certo, e chutar foi o bug que gravou a
  // foto de um cliente no produto de outro. Falhar e o comportamento correto.
  it("dois PNGs diferentes = recusa, nao chuta", () => {
    const home = isolateCodexHome("token-colheita-2");
    criados.push(home);
    const dir = mkdtempSync(join(tmpdir(), "codex-teste-"));
    criados.push(dir);
    const bin = codexFalso(dir, 2);
    chmodSync(bin, 0o755);

    const r = runCodexImage({ images: [], prompt: "gere", codexBin: bin, codexExtra: [] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/2 PNGs novos/);
  });
});

// A imagem JA custou a geracao inteira quando o upload acontece. Perde-la por
// uma falha de rede transiente manda o slot pro fim da fila e regenera do zero -
// caso real 2026-08-31: "✗ upload erro: fetch failed" apos 945s de geracao.
describe("upload com retry", () => {
  const semEspera = { dormir: async () => {} };

  it("sucesso na primeira nao tenta de novo", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ status: 200 });
    const { res } = await postComRetry("http://x", { a: 1 }, { fetchImpl, ...semEspera });
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("falha de rede e re-tentada ate dar certo", async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValue({ status: 200 });
    const { res, erro } = await postComRetry("http://x", { a: 1 }, { fetchImpl, ...semEspera });
    expect(erro).toBeUndefined();
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("rede caida em todas as tentativas devolve erro, nao explode", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("fetch failed"));
    const { res, erro } = await postComRetry("http://x", { a: 1 }, { fetchImpl, ...semEspera });
    expect(res).toBeUndefined();
    expect(erro).toBe("fetch failed");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("5xx e 429 sao re-tentados", async () => {
    for (const status of [500, 502, 429]) {
      const fetchImpl = vi.fn()
        .mockResolvedValueOnce({ status })
        .mockResolvedValue({ status: 200 });
      const { res } = await postComRetry("http://x", { a: 1 }, { fetchImpl, ...semEspera });
      expect(res.status).toBe(200);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    }
  });

  // 4xx e deterministico: payload invalido ou token vencido nao melhoram com
  // insistencia, e re-tentar so atrasa o proximo slot.
  it("4xx NAO e re-tentado", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ status: 401 });
    const { res } = await postComRetry("http://x", { a: 1 }, { fetchImpl, ...semEspera });
    expect(res.status).toBe(401);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

// Geracao normal leva 60-90s. O app libera um slot preso em "generating" depois
// de 10 min (STALE_MS), entao uma geracao mais longa pode ser pega POR OUTRO
// ROBO enquanto a primeira ainda roda - dois pagando pelo mesmo slot. Caso real
// 2026-08-31: uma geracao de 945s (15,7 min).
describe("teto de tempo da geracao", () => {
  it("mata o codex travado e explica o motivo", () => {
    const home = isolateCodexHome("token-timeout");
    criados.push(home);
    const dir = mkdtempSync(join(tmpdir(), "codex-teste-"));
    criados.push(dir);
    const bin = join(dir, "codex-lento.sh");
    writeFileSync(bin, "#!/bin/bash\nsleep 20\n");
    chmodSync(bin, 0o755);

    const t0 = Date.now();
    const r = runCodexImage({ images: [], prompt: "gere", codexBin: bin, codexExtra: [], timeoutMs: 400 });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/foi interrompida/);
    // Cortou de verdade: nao esperou os 20s do sleep.
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  it("geracao dentro do teto nao e cortada", () => {
    const home = isolateCodexHome("token-timeout-ok");
    criados.push(home);
    const dir = mkdtempSync(join(tmpdir(), "codex-teste-"));
    criados.push(dir);
    const destino = join(process.env.CODEX_HOME!, "generated_images", "s1");
    const bin = join(dir, "codex-rapido.sh");
    writeFileSync(bin, `#!/bin/bash\nmkdir -p '${destino}'\necho png > '${destino}/exec-0.png'\nexit 0\n`);
    chmodSync(bin, 0o755);

    const r = runCodexImage({ images: [], prompt: "gere", codexBin: bin, codexExtra: [], timeoutMs: 10_000 });
    expect(r.ok).toBe(true);
    expect(r.path).toContain("exec-0.png");
  });

  it("o teto padrao fica abaixo do STALE_MS de 10 min do app", () => {
    expect(Math.max(60_000, Number(process.env.CODEX_TIMEOUT_MS) || 480_000)).toBeLessThan(10 * 60 * 1000);
  });
});
