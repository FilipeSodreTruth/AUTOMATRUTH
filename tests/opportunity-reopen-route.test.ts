import { beforeEach, describe, expect, it, vi } from "vitest";

const { reopenOpportunityStudy } = vi.hoisted(() => ({ reopenOpportunityStudy: vi.fn() }));

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/opportunities/reopen-study", () => ({ reopenOpportunityStudy }));

import { POST } from "@/app/api/opportunities/studies/[id]/reopen/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const admin = { id: "admin-1", email: "admin@example.com", role: "admin" };
const operator = { ...admin, id: "operator-1", role: "operador" };
const project = { id: "project-1" };
const context = { params: Promise.resolve({ id: "study-1" }) };
const operationId = "550e8400-e29b-41d4-a716-446655440000";

function request(body: unknown, contentType = "application/json") {
  return new Request("http://localhost/api/opportunities/studies/study-1/reopen", {
    method: "POST",
    headers: { "content-type": contentType },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  reopenOpportunityStudy.mockResolvedValue({
    ok: true,
    status: "review",
    resetItems: 30,
    evidenceKey: "study-reopen:study-1:0123456789abcdef"
  });
});

describe("POST /api/opportunities/studies/:id/reopen", () => {
  it("é admin-only e não chama o helper sem projeto atual", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    const anonymous = await POST(request({ reason: "Corrigir categoria", operationId }), context);
    vi.mocked(getSessionUser).mockResolvedValueOnce(operator as never);
    const forbidden = await POST(request({ reason: "Corrigir categoria", operationId }), context);
    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    const noProject = await POST(request({ reason: "Corrigir categoria", operationId }), context);

    expect([anonymous.status, forbidden.status, noProject.status]).toEqual([401, 403, 400]);
    expect(reopenOpportunityStudy).not.toHaveBeenCalled();
  });

  it.each([
    [{}, "application/json"],
    [{ reason: "Corrigir categoria", operationId, extra: true }, "application/json"],
    [{ reason: "curto", operationId }, "application/json"],
    [{ reason: "Corrigir categoria", operationId: "curto" }, "application/json"],
    [{ reason: "Corrigir categoria", operationId }, "text/plain"]
  ])("aceita somente body exato, JSON e motivo bounded", async (body, contentType) => {
    const response = await POST(request(body, contentType), context);

    expect(response.status).toBe(400);
    expect(reopenOpportunityStudy).not.toHaveBeenCalled();
  });

  it("passa escopo e ator desnormalizado e retorna a evidência", async () => {
    const response = await POST(request({ reason: "  Corrigir   categoria confirmada  ", operationId }), context);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, status: "review", evidenceKey: expect.stringMatching(/^study-reopen:/) });
    expect(reopenOpportunityStudy).toHaveBeenCalledWith({
      batchId: "study-1",
      projectId: "project-1",
      userId: "admin-1",
      actor: { id: "admin-1", email: "admin@example.com" },
      operationId,
      reason: "Corrigir categoria confirmada"
    });
  });

  it.each([
    ["study_not_found", 404],
    ["study_not_completed", 409],
    ["finalist_link_conflict", 409],
    ["concurrent_change", 409]
  ])("mapeia %s sem expor detalhes", async (code, status) => {
    reopenOpportunityStudy.mockResolvedValueOnce({ ok: false, code, error: "Estado inválido." });

    const response = await POST(request({ reason: "Corrigir categoria", operationId }), context);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ ok: false, code, error: "Estado inválido." });
  });
});
