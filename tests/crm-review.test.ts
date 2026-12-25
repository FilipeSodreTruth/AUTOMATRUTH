import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import { reviewPhase, type ReviewState } from "../lib/review-phase";
import { POST } from "../app/api/crm/route";

const t = (n: number) => new Date(n * 1000);
const base: ReviewState = { total: 30, finalized: 30, openNotes: 0, stage: null, stageAt: null, lastFinalizedAt: t(10) };

it("segue o cadastro da importação até a aprovação do cliente", () => {
  expect(reviewPhase({ ...base, total: 0, finalized: 0 })).toBe("vazio");
  expect(reviewPhase({ ...base, finalized: 29 })).toBe("cadastro");
  expect(reviewPhase(base)).toBe("revisao");
  // Gestor apontando, ainda sem devolver: o analista não é chamado no meio.
  expect(reviewPhase({ ...base, openNotes: 2 })).toBe("revisao");
  const returned = { ...base, stage: "ajustes", stageAt: t(20) };
  expect(reviewPhase({ ...returned, openNotes: 1 })).toBe("ajustes");
  expect(reviewPhase({ ...returned, finalized: 29 })).toBe("ajustes");
  expect(reviewPhase(returned)).toBe("revisao");
  const approved = { ...base, stage: "aprovado", stageAt: t(20) };
  expect(reviewPhase(approved)).toBe("aprovado");
  expect(reviewPhase({ ...approved, lastFinalizedAt: t(21) })).toBe("revisao");
  expect(reviewPhase({ ...approved, stage: "cliente_ajustes" })).toBe("revisao");
  expect(reviewPhase({ ...approved, stage: "cliente_aprovado" })).toBe("cliente_aprovado");
});

afterEach(() => vi.unstubAllEnvs());
const call = (authorization: string) => POST(new Request("http://x/api/crm", {
  method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify({ action: "status", ids: [] })
}));

it("a porta do CRM recusa tudo sem segredo configurado ou com segredo errado", async () => {
  vi.stubEnv("CRM_API_SECRET", "");
  expect((await call("Bearer ")).status).toBe(401);
  vi.stubEnv("CRM_API_SECRET", "certo");
  expect((await call("Bearer errado")).status).toBe(401);
  expect((await call("Bearer certo")).status).toBe(200);
});

it("o middleware só libera os endereços exatos da revisão e do CRM", async () => {
  const status = async (path: string) => (await middleware(new NextRequest("http://localhost" + path))).status;
  for (const path of ["/api/crm", "/revisao/abc", "/revisao/abc/entrar", "/revisao/abc/acoes"]) expect(await status(path)).toBe(200);
  expect(await status("/api/crm/x")).toBe(401);
  expect(await status("/revisao/abc/outra")).toBe(307);
});
