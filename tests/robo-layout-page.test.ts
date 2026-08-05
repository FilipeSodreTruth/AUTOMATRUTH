import React, { type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  })
}));
vi.mock("next/navigation", () => ({ redirect }));

const { getSessionUser, isCliente } = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  isCliente: vi.fn((user: { role?: string } | null) => user?.role === "cliente")
}));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente }));

import RoboLayoutPage from "@/app/robo-layout/page";
import { LayoutRoboInstallPanel } from "@/components/LayoutRoboInstallPanel";

function hasComponent(node: ReactNode, component: unknown): boolean {
  if (!React.isValidElement(node)) return false;
  if (node.type === component) return true;
  const props = node.props as { children?: ReactNode };
  return React.Children.toArray(props.children).some((child) =>
    hasComponent(child, component)
  );
}

describe("RoboLayoutPage", () => {
  beforeEach(() => {
    // Vite compila o JSX deste repo para o runtime classico
    // (React.createElement) sem injetar o import de "react" automaticamente.
    // O mesmo ajuste ja existe nos testes precedentes (tests/clientes-manager-ui.test.ts
    // e tests/opportunity-ui-interactions.test.ts) que montam arvore React em teste.
    vi.stubGlobal("React", React);
    redirect.mockClear();
    getSessionUser.mockReset();
    isCliente.mockClear();
  });

  it("redireciona para /login sem sessao", async () => {
    getSessionUser.mockResolvedValue(null);
    await expect(RoboLayoutPage()).rejects.toThrow("REDIRECT:/login");
  });

  it("redireciona cliente para /dashboard", async () => {
    getSessionUser.mockResolvedValue({ id: "u1", role: "cliente" });
    await expect(RoboLayoutPage()).rejects.toThrow("REDIRECT:/dashboard");
  });

  it("admin ve o painel de instalacao, sem redirecionar", async () => {
    getSessionUser.mockResolvedValue({ id: "u1", role: "admin" });
    const page = await RoboLayoutPage();
    expect(hasComponent(page, LayoutRoboInstallPanel)).toBe(true);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("operador ve o painel de instalacao", async () => {
    getSessionUser.mockResolvedValue({ id: "u2", role: "operador" });
    const page = await RoboLayoutPage();
    expect(hasComponent(page, LayoutRoboInstallPanel)).toBe(true);
  });
});
