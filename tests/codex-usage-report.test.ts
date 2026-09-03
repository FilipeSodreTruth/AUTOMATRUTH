import { describe, it, expect } from "vitest";
import { buildCodexUsageRows, buildDailyVolume } from "@/lib/codex-usage-report";

describe("buildCodexUsageRows", () => {
  it("classifica estado por percentual e ordena do mais critico pro mais folgado", () => {
    const rows = buildCodexUsageRows(
      [
        { id: "u-ok", planType: "plus", primaryPercent: 10, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
        { id: "u-critico", planType: "prolite", primaryPercent: 90, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
        { id: "u-atencao", planType: "prolite", primaryPercent: 70, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
      ],
      new Map([
        ["u-ok", { name: "Ok", email: "ok@x.com" }],
        ["u-critico", { name: "Critico", email: "critico@x.com" }],
        ["u-atencao", { name: "Atencao", email: "atencao@x.com" }],
      ])
    );
    expect(rows.map((r) => r.id)).toEqual(["u-critico", "u-atencao", "u-ok"]);
    expect(rows.map((r) => r.estado)).toEqual(["critico", "atencao", "ok"]);
  });

  it("usuario sem cadastro (deletado) ainda aparece, so sem nome/email", () => {
    const rows = buildCodexUsageRows(
      [{ id: "u-orfao", planType: null, primaryPercent: 5, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() }],
      new Map()
    );
    expect(rows[0]).toMatchObject({ id: "u-orfao", name: null, email: null, estado: "ok", identidadeReal: false });
  });

  // Achado real (2026-09-03): tentamos AGRUPAR linhas que coincidiam no
  // resetsAt (mesma janela = provavel mesma assinatura) e o dono confirmou que
  // deu ERRADO - agrupou gente que nao compartilha conta e nao agrupou quem
  // compartilha de verdade. Substituido por identidade REAL (email da conta
  // Codex, lido pelo robo em auth.json - ver readCodexAccountIdentity em
  // scripts/codex-image-lib.mjs): quando o id JA e esse email, a linha e
  // marcada identidadeReal=true e mostra so o email, sem depender de
  // coincidencia nenhuma.
  it("id em formato de email = identidade REAL (veio do robo atualizado), sem agrupar nada", () => {
    const rows = buildCodexUsageRows(
      [
        { id: "suporte@truthcommerce.com.br", planType: "prolite", primaryPercent: 33, primaryWindowMin: 10080, primaryResetsAt: new Date(), updatedAt: new Date() },
        { id: "u-app-login-antigo", planType: "prolite", primaryPercent: 89, primaryWindowMin: 10080, primaryResetsAt: new Date(), updatedAt: new Date() },
      ],
      new Map([["u-app-login-antigo", { name: "João Larcerda", email: "lacerda.truthcommerce@gmail.com" }]])
    );
    const real = rows.find((r) => r.id === "suporte@truthcommerce.com.br")!;
    expect(real.identidadeReal).toBe(true);
    expect(real.email).toBe("suporte@truthcommerce.com.br");

    const palpite = rows.find((r) => r.id === "u-app-login-antigo")!;
    expect(palpite.identidadeReal).toBe(false);
    expect(palpite.name).toBe("João Larcerda");
  });
});

describe("buildDailyVolume", () => {
  it("agrupa por dia (UTC) e soma imagens/tokens", () => {
    const volume = buildDailyVolume([
      { updatedAt: new Date("2026-09-02T10:00:00Z"), tokensTotal: 100 },
      { updatedAt: new Date("2026-09-02T20:00:00Z"), tokensTotal: 200 },
      { updatedAt: new Date("2026-09-03T01:00:00Z"), tokensTotal: null },
    ]);
    expect(volume).toEqual([
      { day: "2026-09-02", imagens: 2, tokens: 300 },
      { day: "2026-09-03", imagens: 1, tokens: 0 },
    ]);
  });
});
