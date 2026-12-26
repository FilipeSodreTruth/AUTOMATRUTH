import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/projects/[id]/bling-prices/multi/route";

const { session, project, action } = vi.hoisted(() => ({
  session: vi.fn(), project: vi.fn(), action: vi.fn()
}));
vi.mock("@/lib/session", () => ({ getSessionUser: session, isCliente: (user: { role: string }) => user.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: project }));
vi.mock("@/lib/bling-multi-service", () => ({ multiAction: action, MultiError: class extends Error {} }));

const body = { action: "preview", market: "shopee", productId: "p1" };
const call = () => POST(new Request("http://localhost/", {
  method: "POST", body: JSON.stringify(body)
}), { params: Promise.resolve({ id: "p" }) });

beforeEach(() => {
  vi.clearAllMocks();
  session.mockResolvedValue({ id: "u", role: "operador" });
  project.mockResolvedValue({ id: "p", erp: "bling" });
});

it("não inicia conferência sem permissão interna no projeto Bling selecionado", async () => {
  session.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "c", role: "cliente" });
  expect((await call()).status).toBe(401);
  expect((await call()).status).toBe(403);
  project.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "other", erp: "bling" }).mockResolvedValueOnce({ id: "p", erp: "olist" });
  for (let i = 0; i < 3; i++) expect((await call()).status).toBe(403);
  expect(action).not.toHaveBeenCalled();
});

it("envia o operador da sessão ao serviço e não revela erros internos", async () => {
  action.mockResolvedValueOnce({ planId: "mock-1" }).mockRejectedValueOnce(new Error("interno"));
  expect(await (await call()).json()).toEqual({ ok: true, planId: "mock-1" });
  expect(action).toHaveBeenCalledWith("p", "u", body, false);
  const failed = await call();
  expect(failed.status).toBe(503);
  expect(await failed.text()).not.toContain("interno");
});
