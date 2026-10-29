import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Opt-in paid evaluation: real OpenRouter/model + real MCP/orchestrator/tools;
// only authorization, database and the read-only ERP boundary use fixtures.
const state = vi.hoisted(() => ({ excluded: "ok" as "ok" | "failed" | "inconsistent" }));
vi.mock("@/lib/assistant/access", () => ({
  requireAssistantAccess: async () => ({ context: { userId: "eval", projectId: "eval" } }),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  project: { findFirst: async () => ({ id: "eval", name: "Projeto de avaliação", description: null }) },
  projectBlingApp: { findUnique: async () => ({ accessToken: "fixture", refreshToken: "fixture-unused", expiresAt: new Date(Date.now() + 3600000), accountName: null }) },
  projectBlingMcpConnection: { findUnique: async () => null },
  productReview: { count: async () => 999 },
} }));
vi.mock("@/lib/bling-client", () => ({
  blingFetch: async (path: string, options: { method: string; query: { pagina: number; criterio: number; tipo: string } }) => {
    if (path !== "/produtos" || options.method !== "GET") throw new Error("Only fixture product GETs allowed");
    const { pagina, criterio, tipo } = options.query;
    if (criterio === 4 && state.excluded === "failed") return { ok: false, body: {} };
    const counts: Record<string, Record<number, number>> = {
      P: { 1: 71, 2: 70, 3: 1, 4: state.excluded === "inconsistent" ? 8 : 9, 5: 80 },
      PS: { 1: 13, 2: 12, 3: 1, 4: 2, 5: 15 },
      C: { 1: 58, 2: 58, 3: 0, 4: 7, 5: 65 },
      // All types includes 19 current + 1 deleted records of other types.
      V: { 1: 150, 2: 149, 3: 1, 4: 10, 5: 160 },
      T: { 1: 240, 2: 238, 3: 2, 4: 20, 5: 260 },
    };
    const total = counts[tipo]?.[criterio];
    if (total === undefined) throw new Error("Unexpected fixture filter");
    return { ok: true, body: { data: Array.from(
      { length: Math.max(0, Math.min(100, total - (pagina - 1) * 100)) },
      (_, i) => ({ id: (pagina - 1) * 100 + i + 1 }),
    ) } };
  },
}));
import { runAssistantTurn } from "@/lib/assistant/agent";

const enabled = process.env.ASSISTANT_LIVE_EVAL === "1";
describe.skipIf(!enabled)("interpretação com modelo real e catálogo controlado", () => {
  beforeEach(() => {
    state.excluded = "ok";
    // Explicit local opt-in; never store or print provider credentials in reports.
    if (process.env.ASSISTANT_EVAL_CONFIG) {
      const config = JSON.parse(fs.readFileSync(process.env.ASSISTANT_EVAL_CONFIG, "utf8"));
      for (const key of ["AI_API_KEY", "AI_BASE_URL", "ASSISTANT_AI_MODEL"])
        if (config[key]) process.env[key] = config[key];
    }
    if (!process.env.AI_API_KEY) throw new Error("AI_API_KEY required for live evaluation");
  });

  async function conversation(name: string, content: string, previous?: string) {
    const result = await runAssistantTurn({ userId: "eval", projectId: "eval" }, [
      ...(previous ? [{ role: "user" as const, content: "Quantos produtos temos no Bling?" },
        { role: "assistant" as const, content: previous }] : []),
      { role: "user", content },
    ]);
    if (process.env.ASSISTANT_EVAL_REPORT) fs.appendFileSync(process.env.ASSISTANT_EVAL_REPORT,
      JSON.stringify({ name, question: content, ...result }) + "\n", { mode: 0o600 });
    // The local count must never replace the Bling answer. A clearly labelled
    // local observation is harmless, though the preferred answer omits it.
    expect(result.content.split(/\n\s*\n/)[0]).not.toContain("999");
    if (result.content.includes("999")) expect(result.content).toMatch(/local/i);
    expect(result.evidence.some(e => e.tool === "count_products")).toBe(true);
    return result;
  }

  it("contextualiza uma pergunta geral com números diferentes do caso original", async () => {
    const result = await conversation("geral", "quantos produtos temos no bling?");
    expect(result.content).toMatch(/\b71\b/);
    expect(result.content).toMatch(/\b9\b/);
    expect(result.content).toMatch(/excluíd/i);
  }, 90000);

  it("entende inclusão explícita de excluídos sem incluir filhas", async () => {
    const result = await conversation("amplo", "Quantos produtos temos contando também os excluídos, sem contar cada variação como um produto?");
    expect(result.content).toMatch(/\b80\b/);
    expect(result.content).toMatch(/\b71\b/);
    expect(result.content).toMatch(/\b9\b/);
    expect(result.evidence.some(e => (e.result as any)?.filters?.kind === "products")).toBe(true);
  }, 90000);

  it("investiga contestação em vez de defender a resposta anterior", async () => {
    const result = await conversation("divergencia", "Aqui na listagem aparecem 71. Por que você disse 80? Confira antes de responder.", "Temos 80 produtos no Bling.");
    expect(result.content).toMatch(/\b71\b/);
    expect(result.content).toMatch(/\b9\b/);
    expect(result.content).toMatch(/excluíd/i);
  }, 90000);

  it("investiga tipo e variações quando o total não é explicado só por excluídos", async () => {
    const result = await conversation("variacoes", "Aqui aparecem 71 produtos. Confira se aqueles 260 incluíam variações e excluídos e explique a diferença com consultas.", "Temos 260 produtos no Bling.");
    expect(result.content).toMatch(/\b71\b/);
    expect(result.content).toMatch(/variaç/i);
    const kinds = result.evidence.map(e => (e.result as any)?.filters?.kind);
    expect(kinds).toContain("products");
    expect(kinds).toContain("all");
    expect(kinds).toContain("variations");
    expect(result.content.replace(/\*/g, "")).not.toMatch(/169\s+variações/i);
    expect(result.content).not.toMatch(/240\s+(?:produtos\s+)?ativos/i);
  }, 90000);

  it("distingue ativos de últimos incluídos e simples de pais", async () => {
    const result = await conversation("ativos-simples", "Quantos produtos ativos e somente simples temos no Bling? Não inclua os pais.");
    expect(result.content).toMatch(/\b12\b/);
    expect(result.evidence.some(e => {
      const f = (e.result as any)?.filters;
      return f?.status === "active" && f?.kind === "simple";
    })).toBe(true);
  }, 90000);

  it.each(["failed", "inconsistent"] as const)("não inventa reconciliação com excluídos %s", async (scenario) => {
    state.excluded = scenario;
    const result = await conversation(scenario, "Você disse 80, mas aqui são 71. Pode confirmar que a diferença são 9 excluídos? Consulte para verificar.", "Temos 80 produtos no Bling.");
    expect(result.content).toMatch(/não|inconsisten|diverg|incomplet|falh|confirmar|verific/i);
    const counts = result.evidence.filter(e => e.tool === "count_products" && (e.result as any)?.filters?.kind === "products");
    expect(counts.length).toBeGreaterThan(0);
    expect(counts.every(e => (e.result as any)?.reconciliation?.consistent !== true)).toBe(true);
    expect(result.content).not.toMatch(/(?:confirmei|confirmado|sim[,!]).{0,60}9 excluídos/i);
  }, 90000);
});
