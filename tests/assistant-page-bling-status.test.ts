import React from "react";
import { expect, it, vi } from "vitest";
const dependencies = vi.hoisted(() => ({
  status: vi.fn(async (_context: unknown) => ({ connected: true, needsReconnect: false, connectedAt: "2026-10-29" })),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/components/AppShell", () => ({ AppShell: () => null }));
vi.mock("@/components/assistant/ProjectAssistant", () => ({ ProjectAssistant: () => null }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => ({ id: "u", role: "admin" }) }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: async () => ({ id: "p", name: "Projeto", erp: "bling" }) }));
vi.mock("@/lib/bling-client", () => ({ getBlingConnectionStatus: async () => ({ connected: false, accountName: "Conta antiga" }) }));
vi.mock("@/lib/assistant/bling-readonly/auth", () => ({ getReadonlyBlingStatus: dependencies.status }));
import AssistantPage from "@/app/assistente/page";
it("lê estado oficial no servidor com projeto e usuário e passa somente estado seguro ao cliente", async () => {
  vi.stubGlobal("React", React);
  const tree = await AssistantPage();
  const client = tree.props.children as React.ReactElement<{ officialBlingStatus: unknown; connected: boolean }>;
  expect(dependencies.status).toHaveBeenCalledWith({ projectId: "p", userId: "u" });
  expect(client.props.officialBlingStatus).toEqual({ connected: true, needsReconnect: false, connectedAt: "2026-10-29" });
  expect(client.props.connected).toBe(false);
  expect(Object.keys(client.props)).not.toContain("credentials");
  vi.unstubAllGlobals();
});
it("não anuncia conta antiga quando aplicativo próprio está configurado e desconectado", async () => {
 dependencies.status.mockResolvedValueOnce({ configured: true, connected: false, needsReconnect: false, connectedAt: null, grantedScopes: [] } as never);
 vi.stubGlobal('React', React);
 const tree = await AssistantPage();
 const client = tree.props.children as React.ReactElement<{connected: boolean; accountName: string | null}>;
 expect(client.props.accountName).toBeNull();
 expect(client.props.connected).toBe(false);
 vi.unstubAllGlobals();
});
