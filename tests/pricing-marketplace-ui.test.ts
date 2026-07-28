// @vitest-environment happy-dom

import React, { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(() => false)
}));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() })
}));

const { pricingRunFindFirst, productReviewFindMany } = vi.hoisted(() => ({
  pricingRunFindFirst: vi.fn(),
  productReviewFindMany: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingRun: { findFirst: pricingRunFindFirst },
    productReview: { findMany: productReviewFindMany }
  }
}));

import PricingPage from "@/app/precificacao/page";
import { PricingMarketplaceTabs } from "@/components/PricingMarketplaceTabs";
import { ShopeePricingPanel } from "@/components/ShopeePricingPanel";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

function hasComponent(node: ReactNode, component: unknown): boolean {
  if (!React.isValidElement(node)) return false;
  if (node.type === component) return true;
  const props = node.props as { children?: ReactNode };
  return React.Children.toArray(props.children).some((child) =>
    hasComponent(child, component)
  );
}

describe("interface de precificacao por marketplace", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("React", React);
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    vi.mocked(getSessionUser).mockResolvedValue({
      id: "u1",
      email: "u@example.com",
      name: null,
      role: "operador",
      theme: null
    });
    vi.mocked(getCurrentProject).mockResolvedValue({ id: "project-1" } as never);
    pricingRunFindFirst.mockReset();
    pricingRunFindFirst.mockResolvedValue(null);
    productReviewFindMany.mockReset();
    productReviewFindMany.mockResolvedValue([]);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("oferece links para Mercado Livre e Shopee e marca a aba ativa", async () => {
    await act(async () => {
      root.render(createElement(PricingMarketplaceTabs, { active: "shopee" }));
    });

    const links = Array.from(container.querySelectorAll("a"));
    expect(links.map((link) => [link.textContent, link.getAttribute("href")]))
      .toEqual([
        ["Mercado Livre", "/precificacao?marketplace=mercado_livre"],
        ["Shopee", "/precificacao?marketplace=shopee"]
      ]);
    expect(links[1].getAttribute("aria-current")).toBe("page");
    expect(links[0].getAttribute("aria-current")).toBeNull();
  });

  it("carrega o tipo salvo, persiste sua mudanca e envia os encargos da rodada", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          configs: [{
            marketplace: "shopee",
            blingStoreId: "store-22",
            blingStoreName: "Shopee",
            sellerType: "cpf_under_450"
          }]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          priced: 7,
          skipped: 2,
          failed: 1
        })
      });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, { projectId: "project-1" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    const labels = Array.from(container.querySelectorAll("label"))
      .map((label) => label.textContent);
    expect(labels.some((label) => label?.includes("Tipo de vendedor"))).toBe(true);
    expect(labels.some((label) => label?.includes("Margem %"))).toBe(true);
    expect(labels.some((label) => label?.includes("Imposto %"))).toBe(true);

    const sellerType = container.querySelector("select") as HTMLSelectElement;
    expect(sellerType.value).toBe("cpf_under_450");
    await act(async () => {
      sellerType.value = "cpf_over_450";
      sellerType.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-1/marketplace-config/shopee",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({
          blingStoreId: "store-22",
          sellerType: "cpf_over_450"
        })
      })
    );

    const generate = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Gerar precificação Shopee"));
    expect(generate).toBeTruthy();
    await act(async () => {
      generate?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/projects/project-1/generate-shopee-prices",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          marginPercent: 20,
          taxPercent: 0,
          extraPercent: 0,
          extraFixedFee: 0
        })
      })
    );
    expect(container.textContent).toContain(
      "Sucesso: 7. Pulados: 2. Falhas: 1."
    );
  });

  it("normaliza marketplace desconhecido para ML sem renderizar o painel Shopee", async () => {
    const page = await PricingPage({
      searchParams: Promise.resolve({ marketplace: "amazon" })
    });

    expect(pricingRunFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { projectId: "project-1", marketplace: "mercado_livre" }
    }));
    expect(productReviewFindMany).toHaveBeenCalledTimes(1);
    expect(hasComponent(page, ShopeePricingPanel)).toBe(false);
  });

  it("consulta a rodada Shopee sem buscar nem renderizar recursos exclusivos do ML", async () => {
    const page = await PricingPage({
      searchParams: Promise.resolve({ marketplace: "shopee" })
    });

    expect(pricingRunFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { projectId: "project-1", marketplace: "shopee" }
    }));
    expect(productReviewFindMany).not.toHaveBeenCalled();
    expect(hasComponent(page, ShopeePricingPanel)).toBe(true);
  });
});
