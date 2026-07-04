import { describe, it, expect } from "vitest";
import { scoreTone, sparklinePoints, productStatusTone, confidenceTone } from "@/lib/hud";

describe("scoreTone", () => {
  it("faixas padrao: >=85 ok, >=65 warn, senao danger", () => {
    expect(scoreTone(94)).toBe("ok");
    expect(scoreTone(85)).toBe("ok");
    expect(scoreTone(67)).toBe("warn");
    expect(scoreTone(65)).toBe("warn");
    expect(scoreTone(38)).toBe("danger");
  });
  it("respeita thresholds custom", () => {
    expect(scoreTone(70, 90, 60)).toBe("warn");
    expect(scoreTone(95, 90, 60)).toBe("ok");
    expect(scoreTone(50, 90, 60)).toBe("danger");
  });
});

describe("sparklinePoints", () => {
  it("lista vazia -> string vazia", () => {
    expect(sparklinePoints([])).toBe("");
  });
  it("mapeia valores para pontos x,y dentro de w x h; maior valor no topo (y menor)", () => {
    const pts = sparklinePoints([0, 10], 100, 20).split(" ");
    expect(pts).toHaveLength(2);
    const [x0, y0] = pts[0].split(",").map(Number);
    const [x1, y1] = pts[1].split(",").map(Number);
    expect(x0).toBe(0);
    expect(x1).toBe(100);
    expect(y0).toBe(20);   // menor valor -> base
    expect(y1).toBe(0);    // maior valor -> topo
  });
  it("valores iguais nao geram divisao por zero (y no meio)", () => {
    const pts = sparklinePoints([5, 5], 100, 20).split(" ");
    expect(pts[0].split(",")[1]).toBe("10");
    expect(pts[1].split(",")[1]).toBe("10");
  });
});

describe("productStatusTone", () => {
  it("ai_generated -> warn (acao pendente)", () => {
    expect(productStatusTone("ai_generated")).toBe("warn");
  });
  it("confirmed -> info (settled/neutral)", () => {
    expect(productStatusTone("confirmed")).toBe("info");
  });
  it("export_error -> danger", () => {
    expect(productStatusTone("export_error")).toBe("danger");
  });
  it("ai_approved -> ok", () => {
    expect(productStatusTone("ai_approved")).toBe("ok");
  });
  it("status desconhecido -> muted (default)", () => {
    expect(productStatusTone("quinoa")).toBe("muted");
  });
});

describe("confidenceTone", () => {
  it("alta (pt-BR) -> ok (alta confianca)", () => {
    expect(confidenceTone("alta")).toBe("ok");
  });
  it("high (en) -> ok (alta confianca)", () => {
    expect(confidenceTone("high")).toBe("ok");
  });
  it("media (pt-BR) -> warn (media confianca)", () => {
    expect(confidenceTone("media")).toBe("warn");
  });
  it("medium (en) -> warn (media confianca)", () => {
    expect(confidenceTone("medium")).toBe("warn");
  });
  it("baixa (pt-BR) -> danger (baixa confianca)", () => {
    expect(confidenceTone("baixa")).toBe("danger");
  });
  it("low (en) -> danger (baixa confianca)", () => {
    expect(confidenceTone("low")).toBe("danger");
  });
  it("null/undefined -> muted (default)", () => {
    expect(confidenceTone(null)).toBe("muted");
    expect(confidenceTone(undefined)).toBe("muted");
  });
  it("valor desconhecido -> muted (default)", () => {
    expect(confidenceTone("xyz")).toBe("muted");
  });
});
