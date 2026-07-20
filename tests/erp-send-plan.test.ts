import { describe, it, expect } from "vitest";
import { buildSendPlan } from "@/lib/erp-send-plan";

const PRODUTOS = [
  { id: "pai-ok", status: "ai_approved", relationType: "parent", sku: "100" },
  { id: "pai-sem-texto", status: "pending_review", relationType: "parent", sku: "200" },
  { id: "simples-ok", status: "ai_generated", relationType: "simple", sku: "300" },
  { id: "var-do-ok", status: "variation_no_ml", relationType: "variation", sku: "100-A", parentSku: "100" },
  { id: "var-orfa", status: "variation_no_ml", relationType: "variation", sku: "900-A", parentSku: "900" },
  { id: "proibido", status: "prohibited", relationType: "parent", sku: "400" }
];

// Elegiveis = o que o GET /api/export/<erp>-api devolve (tem descricao gerada).
const ELEGIVEIS = new Set(["pai-ok", "simples-ok"]);

describe("buildSendPlan", () => {
  it("separa completos, incompletos, variacoes e proibidos", () => {
    const plan = buildSendPlan(PRODUTOS.map((p) => p.id), PRODUTOS, ELEGIVEIS);
    expect(plan.completos).toEqual(["pai-ok", "simples-ok"]);
    expect(plan.incompletos).toEqual(["pai-sem-texto"]);
    expect(plan.variacoes).toEqual(["var-do-ok"]);
    expect(plan.bloqueados).toEqual(["proibido"]);
  });

  it("variacao NAO conta como incompleta (ela viaja dentro do pai)", () => {
    const plan = buildSendPlan(["pai-ok", "var-do-ok"], PRODUTOS, ELEGIVEIS);
    expect(plan.incompletos).toEqual([]);
    expect(plan.variacoes).toEqual(["var-do-ok"]);
  });

  it("variacao sem o pai no lote nao e contada (nao viaja)", () => {
    const plan = buildSendPlan(["pai-ok", "var-orfa"], PRODUTOS, ELEGIVEIS);
    expect(plan.variacoes).toEqual([]);
  });

  it("proibido fica de fora ate no 'publicar mesmo assim'", () => {
    const plan = buildSendPlan(["proibido", "pai-sem-texto"], PRODUTOS, ELEGIVEIS);
    const todos = [...plan.completos, ...plan.incompletos];
    expect(todos).toEqual(["pai-sem-texto"]);
    expect(todos).not.toContain("proibido");
  });

  it("id desconhecido e tratado como pai (nunca some do lote em silencio)", () => {
    const plan = buildSendPlan(["fantasma"], PRODUTOS, ELEGIVEIS);
    expect(plan.incompletos).toEqual(["fantasma"]);
  });
});
