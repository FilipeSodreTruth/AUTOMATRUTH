import { describe, it, expect } from "vitest";
import { ROBOT_RUNTIME_FILES, buildLauncherCmd, buildStartupCmd, buildReadme, buildReadmeMac } from "../lib/robot-launcher";

describe("ROBOT_RUNTIME_FILES", () => {
  it("inclui os 3 scripts .mjs do robo", () => {
    for (const f of ["codex-image-robot.mjs", "codex-image-lib.mjs", "image-prompt.mjs"]) {
      expect(ROBOT_RUNTIME_FILES).toContain(f);
    }
  });
  it("inclui a base de conhecimento que image-prompt.mjs le", () => {
    for (const f of ["modelos-json.md", "base-conhecimento-resumo.md", "arquivo-6-copy-visual.md"]) {
      expect(ROBOT_RUNTIME_FILES).toContain(f);
    }
  });
});

describe("buildLauncherCmd", () => {
  const cmd = buildLauncherCmd({ baseUrl: "https://app.example.com", token: "abc.def" });

  it("embute base-url e token e roda SO as fotograficas em modo vigia", () => {
    expect(cmd).toContain("--base-url https://app.example.com");
    expect(cmd).toContain("--token abc.def");
    expect(cmd).toContain("--roles photographic");
    expect(cmd).toContain("--watch");
    expect(cmd).toContain("node scripts\\codex-image-robot.mjs");
  });

  it("checa Node antes de rodar e usa CRLF (Windows)", () => {
    expect(cmd).toContain("where node");
    expect(cmd).toContain("\r\n");
  });

  it("nao gera os cards pagos 2/3 (sem 'text' nem todos os papeis)", () => {
    expect(cmd).not.toContain("--roles text");
    expect(cmd.match(/--roles/g) ?? []).toHaveLength(1);
  });
});

describe("buildStartupCmd / buildReadme", () => {
  it("startup cria atalho na pasta Startup", () => {
    const s = buildStartupCmd();
    expect(s).toContain("Startup");
    expect(s).toContain("iniciar.cmd");
  });
  it("readme cita o projeto e o duplo-clique", () => {
    const r = buildReadme({ projectName: "Loja X" });
    expect(r).toContain("Loja X");
    expect(r).toContain("iniciar.cmd");
    expect(r).toContain("codex login");
  });
});

describe("buildReadmeMac", () => {
  const r = buildReadmeMac({ projectName: "Loja X", token: "abc.def", baseUrl: "https://app.exemplo" });

  it("embute o token na linha de instalacao de uma linha", () => {
    expect(r).toContain('AUTOMATRUTH_TOKEN="abc.def" /bin/bash -c');
    // Instalador vem do proprio app (repo privado -> raw.githubusercontent da 404).
    expect(r).toContain("https://app.exemplo/api/images/robot-installer?token=abc.def");
    expect(r).not.toContain("raw.githubusercontent.com");
  });

  it("cita o projeto e a renovacao baixando o zip de novo", () => {
    expect(r).toContain("Loja X");
    expect(r).toContain("90 dias");
    expect(r).toContain("PARTE 1");
  });

  it("usa LF puro (sem CRLF) para copia limpa no Terminal", () => {
    expect(r).not.toContain("\r\n");
  });

  it("dia a dia nao pede token (ja vem embutido)", () => {
    expect(r).toContain("JA VEM EMBUTIDO");
  });
});

describe("buildReadme aponta o guia do Mac", () => {
  it("cita o LEIA-ME-MAC.txt do zip", () => {
    const r = buildReadme({ projectName: "Loja X" });
    expect(r).toContain("LEIA-ME-MAC.txt");
  });
});
