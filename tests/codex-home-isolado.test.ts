import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs sem .d.mts pareada (convencao do repo)
import { codexHomeMode, generatedImageDirs, isolateCodexHome, latestSessionUsage, listPngs, parseCodexSessionId, readCodexAccountIdentity, runCodexImage } from "../scripts/codex-image-lib.mjs";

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

// Perfil "normal" FALSO por teste: nunca symlinkar o ~/.codex real da maquina
// (ver incidente 2026-09-03 mais abaixo).
let perfilNormal: string;
beforeEach(() => {
  codexHomeOriginal = process.env.CODEX_HOME;
  perfilNormal = mkdtempSync(join(tmpdir(), "codex-perfil-normal-"));
  criados.push(perfilNormal);
  writeFileSync(join(perfilNormal, "auth.json"), JSON.stringify({ tokens: { id_token: jwtFalso({ email: "atual@exemplo.com" }) } }));
  process.env.CODEX_HOME = perfilNormal;
});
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
    process.env.CODEX_HOME = perfilNormal;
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
    criados.push(isolateCodexHome("token-modelo"));
    const dir = mkdtempSync(join(tmpdir(), "codex-teste-"));
    criados.push(dir);
    const bin = join(dir, "codex-args.sh");
    writeFileSync(bin, ["#!/bin/bash", `printf '%s\\n' "$@" > '${dir}/args.txt'`, "exit 0"].join("\n"));
    chmodSync(bin, 0o755);
    runCodexImage({ images: [], prompt: "gere", codexBin: bin });
    return readFileSync(join(dir, "args.txt"), "utf8").split("\n");
  }

  it("fixa gpt-6.1-terra por padrao", () => {
    delete process.env.CODEX_MODEL;
    expect(argsDoCodex()).toContain('model="gpt-6.1-terra"');
  });

  it("CODEX_MODEL troca o modelo", () => {
    process.env.CODEX_MODEL = "gpt-5.6-sol";
    expect(argsDoCodex()).toContain('model="gpt-5.6-sol"');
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

// INCIDENTE 2026-11/12: Windows sem modo desenvolvedor nao cria symlink; a versao
// antiga copiava o auth.json UMA vez e nunca mais sincronizava. O robo ficava na
// conta do primeiro uso enquanto o Codex interativo usava o login atual - HTTP 400
// model_not_in_accessible_catalog so no robo. Copia nao serve: o Codex 0.172
// troca o auth.json por rename e rotaciona o refresh token.
describe("perfil do Codex sem symlink (Windows)", () => {
  const semSymlink = () => { throw Object.assign(new Error("EPERM: symlink"), { code: "EPERM" }); };
  const unixOnly = process.platform === "win32" ? it.skip : it;

  it("symlink negado: usa o perfil normal, sem copiar auth.json", () => {
    const home = isolateCodexHome("token-win-sem-symlink", { criarSymlink: semSymlink });
    expect(home).toBe(perfilNormal);
    expect(process.env.CODEX_HOME).toBe(perfilNormal);
    expect(codexHomeMode()).toBe("compartilhado");
    expect(readCodexAccountIdentity()).toEqual({ email: "atual@exemplo.com" });
  });

  it("copia velha de outra conta na pasta isolada nao e mais usada", () => {
    const isoladoAntigo = isolateCodexHome("token-copia-velha", { criarSymlink: semSymlink });
    expect(isoladoAntigo).toBe(perfilNormal);
    // Simula a versao antiga: copia regular, da conta do primeiro uso.
    process.env.CODEX_HOME = perfilNormal;
    const pasta = join(homedir(), ".codex-automatruth-" + createHash("sha256").update("token-copia-velha").digest("hex").slice(0, 10));
    criados.push(pasta);
    rmSync(join(pasta, "auth.json"), { force: true }); // sobra de execucao anterior
    writeFileSync(join(pasta, "auth.json"), JSON.stringify({ tokens: { id_token: jwtFalso({ email: "antiga@exemplo.com" }) } }));

    // Mesmo onde o symlink funciona, uma copia regular ja existente nao vira perfil.
    const home = isolateCodexHome("token-copia-velha");
    expect(home).toBe(perfilNormal);
    expect(codexHomeMode()).toBe("compartilhado");
    expect(readCodexAccountIdentity()).toEqual({ email: "atual@exemplo.com" });
    expect(readFileSync(join(pasta, "auth.json"), "utf8")).toContain("eyJ"); // nao apagamos a copia
  });

  unixOnly("com symlink, o login novo no perfil normal vale na hora para o robo", () => {
    const home = isolateCodexHome("token-relogin");
    criados.push(home);
    expect(codexHomeMode()).toBe("isolado");
    expect(lstatSync(join(home, "auth.json")).isSymbolicLink()).toBe(true);
    writeFileSync(join(perfilNormal, "auth.json"), JSON.stringify({ tokens: { id_token: jwtFalso({ email: "nova@exemplo.com" }) } }));
    expect(readCodexAccountIdentity()).toEqual({ email: "nova@exemplo.com" });
  });

  it("sem auth.json no perfil normal (cofre do sistema): usa o perfil normal", () => {
    rmSync(join(perfilNormal, "auth.json"));
    expect(isolateCodexHome("token-cofre")).toBe(perfilNormal);
    expect(codexHomeMode()).toBe("compartilhado");
  });

  it("le o session id do cabecalho do codex exec", () => {
    const saida = "OpenAI Codex v0.172.0\n--------\nworkdir: C:\\x\nmodel: gpt-6.1-terra\nsession id: 01A232DC-cbf0-78a1-8146-835733e92cf2\n--------";
    expect(parseCodexSessionId(saida)).toBe("01a232dc-cbf0-78a1-8146-835733e92cf2");
    expect(parseCodexSessionId("sem cabecalho")).toBeNull();
  });

  // Perfil compartilhado = mesma generated_images do Codex interativo. O PNG
  // certo e o da pasta da sessao desta execucao, nunca "o mais novo".
  function codexComSessao(dir: string, sessao: string, outraSessao?: string) {
    const base = join(process.env.CODEX_HOME!, "generated_images");
    const linhas = ["#!/bin/bash", `echo 'session id: ${sessao}' >&2`, `mkdir -p '${base}/${sessao}'`, `echo meu > '${base}/${sessao}/exec-1.png'`];
    if (outraSessao) linhas.push(`mkdir -p '${base}/${outraSessao}'`, `echo outro > '${base}/${outraSessao}/exec-9.png'`);
    linhas.push("exit 0");
    const bin = join(dir, "codex-sessao.sh");
    writeFileSync(bin, linhas.join("\n"));
    chmodSync(bin, 0o755);
    return bin;
  }

  unixOnly("perfil compartilhado: pega o PNG da propria sessao mesmo com outro PNG novo", () => {
    isolateCodexHome("token-sessao", { criarSymlink: semSymlink });
    const dir = mkdtempSync(join(tmpdir(), "codex-teste-"));
    criados.push(dir);
    const bin = codexComSessao(dir, "01a232dc-0000-7000-8000-00000000aaaa", "01a232dc-0000-7000-8000-00000000bbbb");
    const r = runCodexImage({ images: [], prompt: "gere", codexBin: bin, codexExtra: [] });
    expect(r.ok).toBe(true);
    expect(r.path).toBe(join(perfilNormal, "generated_images", "01a232dc-0000-7000-8000-00000000aaaa", "exec-1.png"));
  });

  unixOnly("perfil compartilhado sem session id na saida: recusa em vez de chutar", () => {
    isolateCodexHome("token-sem-sessao", { criarSymlink: semSymlink });
    const dir = mkdtempSync(join(tmpdir(), "codex-teste-"));
    criados.push(dir);
    const bin = join(dir, "codex-mudo.sh");
    writeFileSync(bin, ["#!/bin/bash", `mkdir -p '${perfilNormal}/generated_images/s'`, `echo x > '${perfilNormal}/generated_images/s/exec.png'`, "exit 0"].join("\n"));
    chmodSync(bin, 0o755);
    const r = runCodexImage({ images: [], prompt: "gere", codexBin: bin, codexExtra: [] });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/session id/);
  });

  it("uso de tokens vem da sessao desta execucao, nao da interativa", () => {
    const dia = join(perfilNormal, "sessions", "2026", "12", "01");
    mkdirSync(dia, { recursive: true });
    const ev = (total: number) => JSON.stringify({ payload: { type: "token_count", info: { total_token_usage: { total_tokens: total, input_tokens: 1, output_tokens: 1 } } } });
    writeFileSync(join(dia, "rollout-2026-12-01T10-00-00-aaaa.jsonl"), ev(111) + "\n");
    writeFileSync(join(dia, "rollout-2026-12-01T10-00-01-bbbb.jsonl"), ev(999) + "\n");
    expect(latestSessionUsage(0, "aaaa")?.tokens.total).toBe(111);
  });
});
