// @vitest-environment happy-dom

import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const routerRefresh = vi.fn();
const routerPush = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: routerRefresh, push: routerPush }) }));

import { OpportunityItemDetail } from "@/components/opportunities/OpportunityItemDetail";
import {
  OpportunityResultsTable,
  type OpportunityResultRow
} from "@/components/opportunities/OpportunityResultsTable";
import {
  OpportunityWorkbench,
  type OpportunityStudyView
} from "@/components/opportunities/OpportunityWorkbench";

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

function studyView(status = "review"): OpportunityStudyView {
  return {
    id: "study-1",
    name: "Piloto",
    status,
    sourceFileName: "catalogo.csv",
    createdAt: "2026-08-01T12:00:00.000Z",
    targetCount: 30,
    manifest: [],
    items: []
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
    routerPush.mockReset();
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

  it("conclui explicitamente o estudo em review e mostra pré-requisitos retornados", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: false,
      code: "comparables_pending",
      error: "Todos os comparáveis precisam ser revisados.",
      issues: ["P-001: há comparáveis pendentes."]
    }), { status: 409, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(createElement(OpportunityWorkbench, { studies: [studyView()] })));
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === "Concluir análise");

    await act(async () => {
      button?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(button).toBeDefined();
    expect(fetchMock).toHaveBeenCalledWith("/api/opportunities/studies/study-1/report", { method: "POST" });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Todos os comparáveis precisam ser revisados.");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("P-001: há comparáveis pendentes.");
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("recarrega a UI somente depois da conclusão autoritativa", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      status: "completed",
      idempotent: false,
      updatedItems: 30
    }), { status: 200, headers: { "content-type": "application/json" } })));
    await act(async () => root.render(createElement(OpportunityWorkbench, { studies: [studyView()] })));
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === "Concluir análise");

    await act(async () => {
      button?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector('[role="status"]')?.textContent).toContain("Análise concluída");
    expect(routerRefresh).toHaveBeenCalledTimes(1);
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

  it("explica o handoff financeiro e envia os campos de promocao", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      productReviewId: "review-1",
      pricingUrl: "/precificacao?project=project-1&product=review-1"
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(createElement(OpportunityItemDetail, { item: detailItem([]) as never })));

    expect(container.textContent).toContain("não é uma aprovação financeira");
    const field = (name: string) => container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    await act(async () => {
      field("cost").value = "42.50";
      field("cost").dispatchEvent(new Event("input", { bubbles: true }));
      field("minimumPrice").value = "79.90";
      field("minimumPrice").dispatchEvent(new Event("input", { bubbles: true }));
      field("initialStock").value = "6";
      field("initialStock").dispatchEvent(new Event("input", { bubbles: true }));
      field("weight").value = "0.45";
      field("weight").dispatchEvent(new Event("input", { bubbles: true }));
      field("height").value = "8";
      field("height").dispatchEvent(new Event("input", { bubbles: true }));
      field("width").value = "18";
      field("width").dispatchEvent(new Event("input", { bubbles: true }));
      field("length").value = "24";
      field("length").dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = container.querySelector<HTMLFormElement>('form[aria-busy="false"]')!;

    await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    expect(fetchMock).toHaveBeenCalledWith("/api/opportunities/items/item-1/finalist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cost: 42.5,
        minimumPrice: 79.9,
        initialStock: 6,
        weight: 0.45,
        dimensions: { height: 8, width: 18, length: 24 }
      })
    });
    expect(routerPush).toHaveBeenCalledWith("/precificacao?project=project-1&product=review-1");
  });

  it("mantem erro da promocao acessivel e nao navega", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: false,
      error: "Dados financeiros ou de embalagem invalidos."
    }), { status: 400, headers: { "content-type": "application/json" } })));
    await act(async () => root.render(createElement(OpportunityItemDetail, { item: detailItem([]) as never })));
    const field = (name: string) => container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    await act(async () => {
      field("cost").value = "42";
      field("cost").dispatchEvent(new Event("input", { bubbles: true }));
      field("initialStock").value = "1";
      field("initialStock").dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = container.querySelector<HTMLFormElement>('form[aria-busy="false"]')!;

    await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Dados financeiros ou de embalagem invalidos.");
    expect(routerPush).not.toHaveBeenCalled();
  });

  it("explica e bloqueia promocao antes da confirmacao do perfil", async () => {
    await act(async () => root.render(createElement(OpportunityItemDetail, {
      item: { ...detailItem([]), profileConfirmed: false } as never
    })));

    expect(container.textContent).toContain("Confirme o perfil antes de promover");
    const submit = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((candidate) => candidate.textContent === "Promover para precificação");
    expect(submit?.disabled).toBe(true);
  });
});
