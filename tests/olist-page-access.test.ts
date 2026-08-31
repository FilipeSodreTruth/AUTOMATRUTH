import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getCurrentProject: vi.fn(),
  PanelMarker: vi.fn(() => null)
}));

vi.mock("@/lib/session", () => ({
  getSessionUser: mocks.getSessionUser,
  isAdmin: (user: { role?: string } | null) => user?.role === "admin"
}));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: mocks.getCurrentProject }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/components/OlistProjectPanel", () => ({ OlistProjectPanel: mocks.PanelMarker }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: unknown }) => children }));
vi.mock("@/components/HelpLink", () => ({ HelpLink: () => null }));
vi.mock("@/components/hud", () => ({ Kicker: ({ children }: { children: unknown }) => children }));

function findPanel(node: any): any {
  if (!node || typeof node !== "object") return null;
  if (node.type === mocks.PanelMarker) return node;
  const children = Array.isArray(node.props?.children) ? node.props.children : [node.props?.children];
  for (const child of children) {
    const found = findPanel(child);
    if (found) return found;
  }
  return null;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
});

async function renderPage() {
  const { default: OlistPage } = await import("@/app/olist/page");
  return OlistPage();
}

describe("permissao do painel na pagina Olist", () => {
  it("operador com projeto atual recebe o painel com credenciais visiveis", async () => {
    mocks.getSessionUser.mockResolvedValue({ id: "operator-1", role: "operador" });
    mocks.getCurrentProject.mockResolvedValue({ id: "p1", ownerId: "owner-1", name: "Loja" });

    const tree = await renderPage();

    expect(findPanel(tree).props.showCredentials).toBe(true);
  });

  it("cliente nao proprietario recebe o painel somente de status", async () => {
    mocks.getSessionUser.mockResolvedValue({ id: "cliente-1", role: "cliente" });
    mocks.getCurrentProject.mockResolvedValue({ id: "p1", ownerId: "owner-1", name: "Loja" });

    const tree = await renderPage();

    expect(findPanel(tree).props.showCredentials).toBe(false);
  });

  it("cliente proprietario recebe o painel com credenciais visiveis", async () => {
    mocks.getSessionUser.mockResolvedValue({ id: "owner-1", role: "cliente" });
    mocks.getCurrentProject.mockResolvedValue({ id: "p1", ownerId: "owner-1", name: "Loja" });

    const tree = await renderPage();

    expect(findPanel(tree).props.showCredentials).toBe(true);
  });
});
