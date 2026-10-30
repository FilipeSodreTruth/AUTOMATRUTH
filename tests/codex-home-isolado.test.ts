import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo)
import { generatedImageDirs, isolateCodexHome, listPngs, readCodexAccountIdentity, runCodexImage } from "../scripts/codex-image-lib.mjs";

// JWT falso so pra teste: header/assinatura sao lixo, so o payload (base64url)
// importa - readCodexAccountIdentity nao valida assinatura, so decodifica.
function jwtFalso(claims: Record<string, unknown>) {
  const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64(claims)}.assinatura-fake`;
}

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

// 2026-09-14: sem modelo na linha de comando o robo herdava o config.toml do PC -
// e sem linha `model` ali, o Codex abre no gpt-6-astra (suspeito de gastar ~10x
// mais cota por foto). O modelo tem que ir explicito em todo `codex exec`.
describe("modelo do Codex no robo", () => {
  const modeloOriginal = process.env.CODEX_MODEL;
  afterEach(() => {
    if (modeloOriginal === undefined) delete process.env.CODEX_MODEL;
    else process.env.CODEX_MODEL = modeloOriginal;
  });

  function argsDoCodex() {
    isolateCodexHome("token-modelo");
    criados.push(process.env.CODEX_HOME!);
    const dir = mkdtempSync(join(tmpdir(), "codex-teste-"));
    criados.push(dir);
    const bin = join(dir, "codex-args.sh");
    writeFileSync(bin, ["#!/bin/bash", `printf '%s\\n' "$@" > '${dir}/args.txt'`, "exit 0"].join("\n"));
    chmodSync(bin, 0o755);
    runCodexImage({ images: [], prompt: "gere", codexBin: bin });
    return readFileSync(join(dir, "args.txt"), "utf8").split("\n");
  }

  it("envia explicitamente o modelo exigido pelo robo, sem herdar a configuração do PC", () => {
    delete process.env.CODEX_MODEL;
    expect(argsDoCodex()).toContain('model="gpt-6-luna"');
  });

  it("não permite que CODEX_MODEL substitua o modelo exigido pelo robo", () => {
    process.env.CODEX_MODEL = "gpt-5.6-sol";
    const args = argsDoCodex();
    expect(args).toContain('model="gpt-6-luna"');
    expect(args).not.toContain('model="gpt-5.6-sol"');
  });
});

// Achado 2026-09-03: tentar ADIVINHAR quais logins do app compartilham a mesma
// conta Codex (por coincidencia de resetsAt) deu resultado ERRADO na producao
// real. A identidade certa e a que o proprio Codex CLI ja grava em auth.json.
//
// PERIGO CONFIRMADO: isolateCodexHome faz SYMLINK do auth.json real (pra
// preservar rotacao de refresh token entre robos). Um teste anterior aqui
// escreveu direto em cima do auth.json isolado com writeFileSync, que segue
// symlink - isso REESCREVEU o auth.json REAL desta maquina com lixo de teste e
// derrubou o login do Codex (incidente 2026-09-03, corrigido chamando
// `codex login` de novo). Por isso estes testes NUNCA usam isolateCodexHome:
// so apontam CODEX_HOME pra uma pasta tmp vazia e escrevem o auth.json ali,
// sem nenhum symlink no caminho.
describe("readCodexAccountIdentity", () => {
  function homeTmpLimpo() {
    const dir = mkdtempSync(join(tmpdir(), "codex-identidade-"));
    criados.push(dir);
    process.env.CODEX_HOME = dir;
    return dir;
  }

  it("le o email da claim do id_token", () => {
    const dir = homeTmpLimpo();
    const idToken = jwtFalso({ email: "Suporte@TruthCommerce.com.br", sub: "google-oauth2|123" });
    writeFileSync(join(dir, "auth.json"), JSON.stringify({ tokens: { id_token: idToken } }));
    expect(readCodexAccountIdentity()).toEqual({ email: "suporte@truthcommerce.com.br" });
  });

  it("sem auth.json, devolve null (nao quebra o robo)", () => {
    homeTmpLimpo();
    expect(readCodexAccountIdentity()).toBeNull();
  });

  it("id_token sem claim de email, devolve null", () => {
    const dir = homeTmpLimpo();
    const idToken = jwtFalso({ sub: "google-oauth2|123" });
    writeFileSync(join(dir, "auth.json"), JSON.stringify({ tokens: { id_token: idToken } }));
    expect(readCodexAccountIdentity()).toBeNull();
  });

  it("auth.json corrompido, devolve null (nao quebra o robo)", () => {
    const dir = homeTmpLimpo();
    writeFileSync(join(dir, "auth.json"), "{ isso nao e json");
    expect(readCodexAccountIdentity()).toBeNull();
  });
});
