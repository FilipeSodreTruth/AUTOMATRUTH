// @vitest-environment happy-dom

import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const routerRefresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: routerRefresh }) }));

import { OpportunityItemDetail } from "@/components/opportunities/OpportunityItemDetail";
import {
  OpportunityResultsTable,
  type OpportunityResultRow
} from "@/components/opportunities/OpportunityResultsTable";

function row(
  id: string,
  competitionLevel: string | null,
  confidence: string | null
): OpportunityResultRow {
  return {
    id,
    batchId: "batch-1",
    product: `Produto ${id}`,
    sourceCode: id,
    demandLevel: null,
    competitionLevel,
    priceObserved: null,
    confidence,
    conclusion: null,
    researchStatus: null,
    photoStatus: "confirmed",
    hasProfile: true
  };
}

function detailItem(comparables: Array<Record<string, unknown>>) {
  const profile = {
    productCode: "P-1",
    brand: "Marca",
    brandDemandSelected: false,
    garmentType: "legging",
    audience: "adulto",
    fabricLine: "suplex",
    sizes: ["M"],
    colors: ["preto"],
    features: []
  };
  return {
    id: "item-1",
    batchId: "batch-1",
    batchName: "Piloto",
    product: "Produto em revisão",
    sourceCode: "P-1",
    sourcePage: 1,
    photoStatus: "confirmed",
    currentPhotoEvidenceHash: "a".repeat(64),
    catalogProfile: profile,
    profile,
    profileConfirmed: true,
    categoryId: "MLB123",
    categoryStatus: "confirmed",
    demandLevel: "moderate",
    competitionLevel: "medium",
    priceEvidenceJson: null,
    evidenceConfidence: "medium",
    conclusion: "small_batch_test",
    conclusionReasons: null,
    researchStatus: "review",
    researchError: null,
    analyzedAt: null,
    queries: [],
    comparables,
    evidences: []
  };
}

describe("interações da interface de oportunidades", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn()
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    routerRefresh.mockReset();
  });

  it("renderiza concorrência e confiança com tones próprios da métrica", async () => {
    await act(async () => root.render(createElement(OpportunityResultsTable, {
      rows: [
        row("high", "high", "high"),
        row("medium", "medium", "medium"),
        row("low", "low", "low"),
        row("neutral", "unavailable", "unknown")
      ]
    })));

    const tableRows = Array.from(container.querySelectorAll("tbody tr"));
    const colors = tableRows.map((tableRow) => {
      const cells = tableRow.querySelectorAll("td");
      return {
        competition: cells[2].querySelector("span")?.style.color,
        confidence: cells[4].querySelector("span")?.style.color
      };
    });

    expect(colors).toEqual([
      { competition: "var(--danger)", confidence: "var(--ok)" },
      { competition: "var(--warn)", confidence: "var(--warn)" },
      { competition: "var(--ok)", confidence: "var(--danger)" },
      { competition: "var(--muted)", confidence: "var(--muted)" }
    ]);
  });

  it("agrupa os filtros em fieldset com legenda acessível", async () => {
    await act(async () => root.render(createElement(OpportunityResultsTable, { rows: [] })));

    const fieldset = container.querySelector("fieldset");
    expect(fieldset).not.toBeNull();
    expect(fieldset?.querySelector("legend")?.textContent).toBe("Filtrar por decisão");
  });

  it("leva o foco ao primeiro comparável pendente", async () => {
    await act(async () => root.render(createElement(OpportunityItemDetail, {
      item: detailItem([{
        id: "pending-1",
        permalink: "https://produto.mercadolivre.com.br/MLB-1",
        title: "Comparável pendente",
        price: 99.9,
        included: null,
        inclusionReasons: null,
        exclusionReasons: null,
        comparisonConfidence: "low",
        reviewedByEmail: null,
        reviewedAt: null,
        capturedAt: "2026-08-02T12:00:00.000Z"
      }]) as never
    })));
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === "Revisar comparáveis");
    const pendingCard = Array.from(container.querySelectorAll("article"))
      .find((card) => card.textContent?.includes("Comparável pendente"));

    await act(async () => button?.click());

    expect(pendingCard).toBeDefined();
    expect(document.activeElement).toBe(pendingCard);
  });

  it("informa claramente quando não há comparável pendente", async () => {
    await act(async () => root.render(createElement(OpportunityItemDetail, {
      item: detailItem([]) as never
    })));
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === "Revisar comparáveis");

    await act(async () => button?.click());

    expect(container.textContent).toContain("Nenhum comparável pendente para revisar.");
  });
});
