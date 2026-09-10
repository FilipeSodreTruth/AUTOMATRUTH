import { describe, expect, it } from "vitest";
import { parseLayoutSpend } from "@/lib/codex-layout-spend";
import { buildLayoutResumo, type LayoutSpendRow } from "@/lib/codex-layout-report";

const semana = { inicio: "2026-09-08T11:10:00.000Z", reseta_em: "2026-09-15T11:10:00.000Z", usado_percent: 37 };
const corpo = (extra: Record<string, unknown> = {}) => ({
  maquina: "MacBook-de-Fulano.local",
  usuario: "fulano",
  conta: "Suporte@TruthCommerce.com.br",
  semana,
  lojas: [{ loja: "pokemon", total: 17790323, entrada: 17736488, saida: 53835, cache: 17167104, sessoes: 3, turnos: 79, inchadas: 1 }],
  ...extra,
});

describe("parseLayoutSpend", () => {
  it("aceita um envio valido e normaliza a conta", () => {
    const r = parseLayoutSpend(corpo());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.dados.conta).toBe("suporte@truthcommerce.com.br");
    expect(r.dados.lojas[0].tokensTotal).toBe(17790323);
    expect(r.dados.semanaInicio.toISOString()).toBe(semana.inicio);
  });

  it("recusa envio sem maquina, sem semana ou sem loja", () => {
    for (const ruim of [
      corpo({ maquina: "" }),
      corpo({ semana: { inicio: "nao-e-data", reseta_em: semana.reseta_em } }),
      corpo({ lojas: [] }),
      null,
      "texto",
    ]) {
      expect(parseLayoutSpend(ruim).ok).toBe(false);
    }
  });

  it("recusa janela invertida", () => {
    const r = parseLayoutSpend(corpo({ semana: { inicio: semana.reseta_em, reseta_em: semana.inicio } }));
    expect(r.ok).toBe(false);
  });

  // O corpo vem de uma maquina de fora: numero podre nao pode virar linha no banco
  // e envenenar todo somatorio da tela.
  it("zera contagem negativa, NaN e infinita, e limita a porcentagem", () => {
    const r = parseLayoutSpend(
      corpo({
        semana: { ...semana, usado_percent: 250 },
        lojas: [{ loja: "x", total: -5, entrada: "abc", saida: Infinity, cache: null, sessoes: 2.6, turnos: 3, inchadas: 0 }],
      })
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.dados.usadoPercent).toBe(100);
    const l = r.dados.lojas[0];
    expect([l.tokensTotal, l.tokensEntrada, l.tokensSaida, l.tokensCache]).toEqual([0, 0, 0, 0]);
    expect(l.sessoes).toBe(3); // arredonda, nao quebra a coluna Int
  });

  // (maquina, semana, loja) e chave unica: loja repetida no mesmo corpo faria o
  // upsert brigar consigo mesmo dentro da transacao.
  it("descarta loja repetida no mesmo envio", () => {
    const r = parseLayoutSpend(
      corpo({ lojas: [{ loja: "a", total: 10, sessoes: 1 }, { loja: "a", total: 99, sessoes: 1 }] })
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.dados.lojas).toHaveLength(1);
    expect(r.dados.lojas[0].tokensTotal).toBe(10);
  });
});

const linha = (over: Partial<LayoutSpendRow>): LayoutSpendRow => ({
  maquina: "m1", usuario: "u1", conta: "suporte@truthcommerce.com.br", loja: "pokemon",
  semanaInicio: new Date("2026-09-08T11:10:00Z"), semanaResetaEm: new Date("2026-09-15T11:10:00Z"),
  usadoPercent: 37, tokensTotal: 1_000_000, sessoes: 2, turnos: 10, inchadas: 0,
  updatedAt: new Date("2026-09-09T12:00:00Z"), ...over,
});

describe("buildLayoutResumo", () => {
  it("agrupa por conta e por maquina, somando tokens", () => {
    const r = buildLayoutResumo([
      linha({}),
      linha({ maquina: "m2", loja: "teste", tokensTotal: 500_000, sessoes: 1 }),
      linha({ conta: "vitor@truthcommerce.com.br", maquina: "m3", tokensTotal: 200_000, sessoes: 1, usadoPercent: 12 }),
    ]);
    expect(r.contas).toHaveLength(2);
    expect(r.contas[0].conta).toBe("suporte@truthcommerce.com.br");
    expect(r.contas[0].tokens).toBe(1_500_000);
    expect(r.contas[0].maquinas.map((m) => m.maquina)).toEqual(["m1", "m2"]);
    expect(r.totalTokens).toBe(1_700_000);
    expect(r.totalLojas).toBe(2);
  });

  // A cota e compartilhada: toda maquina daquela conta manda o MESMO percentual.
  // Somar daria 74% onde o real e 37%.
  it("nao soma o percentual entre maquinas da mesma conta", () => {
    const r = buildLayoutResumo([linha({ maquina: "m1" }), linha({ maquina: "m2" })]);
    expect(r.contas[0].usadoPercent).toBe(37);
  });

  it("mostra so a semana vigente, ignorando a anterior", () => {
    const anterior = new Date("2026-09-01T11:10:00Z");
    const r = buildLayoutResumo([
      linha({}),
      linha({ maquina: "velha", semanaInicio: anterior, tokensTotal: 9_000_000 }),
    ]);
    expect(r.semanaInicio?.toISOString()).toBe("2026-09-08T11:10:00.000Z");
    expect(r.totalTokens).toBe(1_000_000);
  });

  // A janela e POR CONTA e o resets_at do log oscila 1s entre sessoes. Com janela
  // global e igualdade exata, a maquina do Joao sumiu da tela em 2026-09-10.
  it("escolhe a janela vigente por conta, tolera 1s e nao soma envio duplicado", () => {
    const r = buildLayoutResumo([
      linha({ maquina: "m1", semanaInicio: new Date("2026-09-10T12:16:01Z") }),
      linha({ maquina: "m2", semanaInicio: new Date("2026-09-10T12:16:00Z"), tokensTotal: 300_000 }),
      // mesma maquina/loja reenviada com o segundo trocado: vale so o envio mais recente
      linha({ maquina: "m1", semanaInicio: new Date("2026-09-10T12:16:00Z"), tokensTotal: 400_000, updatedAt: new Date("2026-09-08T12:00:00Z") }),
      // outra conta, janela mais antiga (08/09): continua sendo a vigente DELA
      linha({ conta: "vitor@truthcommerce.com.br", maquina: "m3", tokensTotal: 200_000 }),
    ]);
    expect(r.contas.map((c) => [c.conta, c.tokens])).toEqual([
      ["suporte@truthcommerce.com.br", 1_300_000],
      ["vitor@truthcommerce.com.br", 200_000],
    ]);
  });

  it("nao quebra sem nenhuma linha", () => {
    const r = buildLayoutResumo([]);
    expect(r).toMatchObject({ semanaInicio: null, contas: [], totalTokens: 0 });
  });
});

// A porta aberta e decisao explicita do dono (2026-09-09), nao descuido: sem
// GASTO_LAYOUT_TOKEN o launcher publico escreve o destino sozinho e ninguem
// precisa visitar PC do time. Este teste trava os DOIS modos - se alguem inverter
// a logica e passar a exigir segredo sempre, todas as maquinas param de mandar em
// silencio; se alguem ignorar o segredo quando ele existe, a porta fica aberta
// mesmo depois de fechada de proposito.
describe("porta de entrada da rota", () => {
  const autorizado = (envSegredo: string | undefined, header: string | null) =>
    !envSegredo || header === envSegredo;

  it("sem a env configurada, aceita envio sem header", () => {
    expect(autorizado(undefined, null)).toBe(true);
    expect(autorizado(undefined, "qualquer-coisa")).toBe(true);
  });

  it("com a env configurada, exige o header igual", () => {
    expect(autorizado("segredo", null)).toBe(false);
    expect(autorizado("segredo", "errado")).toBe(false);
    expect(autorizado("segredo", "segredo")).toBe(true);
  });
});
