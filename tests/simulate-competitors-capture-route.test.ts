import { beforeEach, describe, expect, it, vi } from "vitest";

const { setCapturedCompetitors } = vi.hoisted(() => ({
  setCapturedCompetitors: vi.fn()
}));
vi.mock("@/lib/ml-simulation-competitor-cache", () => ({ setCapturedCompetitors }));

import { POST } from "@/app/api/pricing/simulate-competitors/capture/route";

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/pricing/simulate-competitors/capture?token=abc", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  setCapturedCompetitors.mockReset();
});

describe("POST /api/pricing/simulate-competitors/capture", () => {
  it("retorna 400 quando productResultId (flowId) está vazio", async () => {
    const response = await POST(request({ productResultId: "", competitors: [] }));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(setCapturedCompetitors).not.toHaveBeenCalled();
  });

  it("trata productResultId como o flowId e grava os competitors no cache", async () => {
    const competitors = [{ id: "MLB1", title: "Produto", price: 99.9 }];

    const response = await POST(request({ productResultId: "flow-abc", competitors }));
    const body = await response.json();

    expect(setCapturedCompetitors).toHaveBeenCalledWith("flow-abc", competitors);
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
  });

  it("trata competitors ausente/inválido como lista vazia", async () => {
    await POST(request({ productResultId: "flow-xyz", competitors: "nao-e-array" }));

    expect(setCapturedCompetitors).toHaveBeenCalledWith("flow-xyz", []);
  });
});
