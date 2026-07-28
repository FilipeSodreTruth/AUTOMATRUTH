import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(() => false)
}));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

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
    theme: null
  });
  vi.mocked(getCurrentProject).mockResolvedValue({ id: "project-1" } as any);
  pricingRunFindFirst.mockResolvedValue(null);
  productReviewFindMany.mockResolvedValue([]);
});

describe("fila de concorrentes da pagina de precificacao", () => {
  it("compoe a area de regras antes da tabela de decisao", () => {
    const source = readFileSync(path.join(process.cwd(), "app/precificacao/page.tsx"), "utf8");

    expect(source.indexOf("<MlPricingPanel")).toBeLessThan(source.indexOf("<PricingDecisionTable"));
  });

  it("mantem importacao avulsa fechada no projeto e concorrentes apos a tabela", () => {
    const source = readFileSync(path.join(process.cwd(), "app/precificacao/page.tsx"), "utf8");

    expect(source).toContain("<details");
    expect(source.indexOf("<PricingDecisionTable")).toBeLessThan(source.indexOf("<PricingCompetitorSetQueue"));
    expect(source.indexOf("<PricingCompetitorSetQueue")).toBeLessThan(source.indexOf("<PricingImportForm"));
  });

  it("exibe o acesso de instalacao da extensao apenas com projeto aberto", () => {
    const source = readFileSync(path.join(process.cwd(), "app/precificacao/page.tsx"), "utf8");

    expect(source).toContain('import { PricingExtensionInstall } from "@/components/PricingExtensionInstall"');
    expect(source).toContain("{currentProject && <PricingExtensionInstall />}");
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
