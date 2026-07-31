import { beforeEach, describe, expect, it, vi } from "vitest";
import React, { type ReactNode } from "react";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(() => false),
  isCliente: (user: any) => user?.role === "cliente"
}));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const {
  pricingRunFindFirst,
  productReviewFindMany,
  productReviewGroupBy
} = vi.hoisted(() => ({
  pricingRunFindFirst: vi.fn(),
  productReviewFindMany: vi.fn(),
  productReviewGroupBy: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingRun: { findFirst: pricingRunFindFirst },
    productReview: {
      findMany: productReviewFindMany,
      groupBy: productReviewGroupBy
    }
  }
}));

import PricingPage from "@/app/precificacao/page";
import { MlPricingPanel } from "@/components/MlPricingPanel";
import { PricingCompetitorSetQueue } from "@/components/PricingCompetitorSetQueue";
import { PricingExtensionInstall } from "@/components/PricingExtensionInstall";
import { PricingImportForm } from "@/components/PricingImportForm";
import { PricingWorkspace } from "@/components/pricing/PricingWorkspace";
import { getCurrentProject } from "@/lib/project-context";
import { toCompetitorSummary } from "@/lib/pricing-competitor-view";
import { getSessionUser } from "@/lib/session";

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.mocked(getSessionUser).mockResolvedValue({
    id: "u1",
    email: "u@x",
    name: null,
    role: "operador",
    theme: null,
    clientAccountId: null
  });
  vi.mocked(getCurrentProject).mockResolvedValue({ id: "project-1" } as any);
  pricingRunFindFirst.mockResolvedValue(null);
  productReviewFindMany.mockResolvedValue([]);
  productReviewGroupBy.mockResolvedValue([]);
});

describe("fila de concorrentes da pagina de precificacao", () => {
  it("compoe as regras antes do workspace unico", async () => {
    pricingRunFindFirst.mockResolvedValue(latestRun());
    const page = await PricingPage({ searchParams: Promise.resolve({}) });
    const order = componentOrder(page);

    expect(order.indexOf(MlPricingPanel)).toBeLessThan(
      order.indexOf(PricingWorkspace)
    );
  });

  it("mantem importacao avulsa depois do workspace sem fila vertical", async () => {
    pricingRunFindFirst.mockResolvedValue(latestRun());
    const page = await PricingPage({ searchParams: Promise.resolve({}) });
    const order = componentOrder(page);

    expect(order.indexOf(PricingWorkspace)).toBeLessThan(
      order.indexOf(PricingImportForm)
    );
    expect(order).not.toContain(PricingCompetitorSetQueue);
  });

  it("exibe o acesso de instalacao da extensao apenas com projeto aberto", async () => {
    const withProject = await PricingPage({ searchParams: Promise.resolve({}) });
    expect(componentOrder(withProject)).toContain(PricingExtensionInstall);

    vi.mocked(getCurrentProject).mockResolvedValue(null);
    const withoutProject = await PricingPage({ searchParams: Promise.resolve({}) });
    expect(componentOrder(withoutProject)).not.toContain(PricingExtensionInstall);
  });

  it("consulta pais explicitos e relationType nulo, excluindo somente variation", async () => {
    await PricingPage({ searchParams: Promise.resolve({}) });

    expect(productReviewFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        projectId: "project-1",
        OR: [
          { relationType: null },
          { relationType: { not: "variation" } }
        ]
      }
    }));
  });

  it("monta a media SSR com a mesma elegibilidade do fluxo concluido", () => {
    const summary = toCompetitorSummary({
      id: "product-1",
      originalName: "Produto",
      sku: null,
      competitorSetAsRoot: {
        status: "active",
        refreshFlowId: "flow-new",
        refreshExpectedCount: 2,
        refreshCompletedCount: 2,
        lastRefreshedAt: new Date("2026-07-25T12:00:00.000Z"),
        updatedAt: new Date("2026-07-25T12:00:00.000Z"),
        selections: [
          {
            id: "current",
            mlItemId: "MLB1",
            sellerId: null,
            catalogProductId: null,
            title: "Atual",
            permalink: "https://produto.mercadolivre.com.br/MLB-1",
            imageUrl: null,
            isActive: true,
            lastCapturedPrice: 125,
            lastCapturedAt: new Date("2026-07-25T12:00:00.000Z"),
            lastCaptureStatus: "updated",
            refreshFlowId: "flow-new",
            lastRefreshFlowId: "flow-new",
            updatedAt: new Date("2026-07-25T12:00:00.000Z")
          },
          {
            id: "old",
            mlItemId: "MLB2",
            sellerId: null,
            catalogProductId: null,
            title: "Antigo",
            permalink: "https://produto.mercadolivre.com.br/MLB-2",
            imageUrl: null,
            isActive: true,
            lastCapturedPrice: 999,
            lastCapturedAt: new Date("2026-07-24T12:00:00.000Z"),
            lastCaptureStatus: "updated",
            refreshFlowId: "flow-new",
            lastRefreshFlowId: "flow-old",
            updatedAt: new Date("2026-07-25T12:00:00.000Z")
          }
        ]
      }
    } as any);

    expect(summary.competitorSet.capturedAverage).toBe(125);
    expect(summary.competitorSet.hasSuccessfulRefresh).toBe(true);
  });
});

function latestRun() {
  return {
    id: "run-1",
    name: "Rodada ML",
    createdAt: new Date("2026-07-28T12:00:00.000Z"),
    totalRows: 0,
    okRows: 0,
    errorRows: 0,
    sellerType: null,
    results: []
  };
}

function componentOrder(node: ReactNode): unknown[] {
  if (!React.isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode };
  return [
    node.type,
    ...React.Children.toArray(props.children).flatMap(componentOrder)
  ];
}
