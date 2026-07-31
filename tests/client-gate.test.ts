import { describe, it, expect, vi, beforeEach } from "vitest";

const { accountIdForProject, getAccountUsage } = vi.hoisted(() => ({
  accountIdForProject: vi.fn(), getAccountUsage: vi.fn(),
}));
vi.mock("@/lib/client-account-db", () => ({ accountIdForProject, getAccountUsage }));
import { gateProjectMutation, loginBlockMessage } from "@/lib/client-gate";

beforeEach(() => { vi.clearAllMocks(); });

it("gateProjectMutation: projeto interno (sem conta) -> null", async () => {
  accountIdForProject.mockResolvedValue(null);
  expect(await gateProjectMutation("proj1")).toBeNull();
});
it("gateProjectMutation: conta ativa -> null", async () => {
  accountIdForProject.mockResolvedValue("acc1");
  getAccountUsage.mockResolvedValue({ state: "ativa" });
  expect(await gateProjectMutation("proj1")).toBeNull();
});
it("gateProjectMutation: conta em grace -> 403 com mensagem de renovacao", async () => {
  accountIdForProject.mockResolvedValue("acc1");
  getAccountUsage.mockResolvedValue({ state: "grace" });
  const res = await gateProjectMutation("proj1");
  expect(res?.status).toBe(403);
  expect((await res!.json()).error).toContain("renove");
});
it("gateProjectMutation: conta bloqueada -> 403", async () => {
  accountIdForProject.mockResolvedValue("acc1");
  getAccountUsage.mockResolvedValue({ state: "bloqueada" });
  expect((await gateProjectMutation("proj1"))?.status).toBe(403);
});
it("loginBlockMessage: sem conta -> null; grace ainda loga", async () => {
  expect(await loginBlockMessage(null)).toBeNull();
  getAccountUsage.mockResolvedValue({ state: "grace" });
  expect(await loginBlockMessage("acc1")).toBeNull();
});
it("loginBlockMessage: conta bloqueada -> mensagem", async () => {
  getAccountUsage.mockResolvedValue({ state: "bloqueada" });
  expect(await loginBlockMessage("acc1")).toContain("renovar");
});
