import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Dockerfile", () => {
  it("declara health check para a rota publica do app", () => {
    const dockerfile = readFileSync("Dockerfile", "utf8");

    expect(dockerfile).toContain("HEALTHCHECK");
    expect(dockerfile).toContain("http://127.0.0.1:3000/api/health");
  });

  // Em producao (2026-09-01) o container entrou em crash loop: a lista com
  // centenas de miniaturas ocupava o event loop, /api/health nao respondia em
  // 10s, 3 strikes e reinicio - que apagava o cache de imagem e fazia a proxima
  // abertura repetir tudo. Container morto RECUSA a conexao na hora e nao
  // consome o timeout, entao dar mais folga nao atrasa a deteccao real.
  it("da folga suficiente para nao confundir servidor ocupado com servidor morto", () => {
    const dockerfile = readFileSync("Dockerfile", "utf8");
    const linha = dockerfile.split("\n").find((l) => l.startsWith("HEALTHCHECK"))!;

    const segundos = (flag: string) => Number(linha.match(new RegExp(`--${flag}=(\\d+)s`))![1]);
    expect(segundos("timeout")).toBeGreaterThanOrEqual(30);
    expect(Number(linha.match(/--retries=(\d+)/)![1])).toBeGreaterThanOrEqual(5);
  });
});
