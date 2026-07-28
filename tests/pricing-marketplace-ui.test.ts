// @vitest-environment happy-dom

import React, { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  pricingRunFindFirst,
  productReviewFindMany,
  routerRefresh
} = vi.hoisted(() => ({
  pricingRunFindFirst: vi.fn(),
  productReviewFindMany: vi.fn(),
  routerRefresh: vi.fn()
}));

vi.mock("@/lib/session", () => ({
  getSessionUser: vi.fn(),
  isAdmin: vi.fn(() => false)
}));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ refresh: routerRefresh })
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    pricingRun: { findFirst: pricingRunFindFirst },
    productReview: { findMany: productReviewFindMany }
  }
}));

import PricingPage from "@/app/precificacao/page";
import { MlPricingPanel } from "@/components/MlPricingPanel";
import { PricingCompetitorSetQueue } from "@/components/PricingCompetitorSetQueue";
import { PricingExtensionInstall } from "@/components/PricingExtensionInstall";
import { PricingMarketplaceTabs } from "@/components/PricingMarketplaceTabs";
import { ShopeePricingPanel } from "@/components/ShopeePricingPanel";
import {
  ShopeePricingTable,
  type ShopeePricingTableResult
} from "@/components/ShopeePricingTable";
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

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function jsonResponse(
  data: Record<string, unknown>,
  ok = true
): Pick<Response, "ok" | "json"> {
  return {
    ok,
    json: async () => data
  };
}

function generateButton(container: HTMLElement): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button"))
    .find((candidate) =>
      candidate.textContent?.includes("Gerar precificação Shopee")
    );
  if (!button) throw new Error("Botão de geração Shopee não encontrado.");
  return button;
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function changeInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function shopeeResult(
  patch: Partial<ShopeePricingTableResult> = {}
): ShopeePricingTableResult {
  return {
    id: "result-1",
    productReviewId: "product-1",
    productName: "Produto Shopee",
    sku: "SKU-1",
    cost: 50,
    suggestedPrice: 100,
    marketplaceFeeAmount: 14,
    fixedFeeAmount: 20,
    shippingCostAmount: 0,
    taxPercent: 5,
    extraPercent: 1,
    extraFixedFee: 2,
    rawMarketplaceFee: JSON.stringify({
      percentBps: 1400,
      percentFeeCents: 1400,
      fixedFeeCents: 2000,
      cpfExtraCents: 100,
      totalFeeCents: 3500,
      pixSubsidyBps: 500
    }),
    productReview: {
      blingProductId: "bling-1",
      marketplacePriceApprovals: []
    },
    ...patch
  };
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
    routerRefresh.mockReset();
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

  it("nao permite gerar com o tipo padrao antes de carregar o CPF salvo", async () => {
    const config = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn(() => config.promise);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, { projectId: "project-1" }));
      await flushPromises();
    });

    const generate = generateButton(container);
    expect(generate.disabled).toBe(true);
    generate.click();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      config.resolve(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-22",
          sellerType: "cpf_over_450"
        }]
      }));
      await flushPromises();
    });

    expect((container.querySelector("select") as HTMLSelectElement).value)
      .toBe("cpf_over_450");
    expect(generate.disabled).toBe(false);
  });

  it("mantem o tipo efetivo e bloqueia a geracao enquanto o PUT esta pendente", async () => {
    const saving = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-22",
          sellerType: "cnpj"
        }]
      }))
      .mockImplementationOnce(() => saving.promise);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, { projectId: "project-1" }));
      await flushPromises();
    });

    const select = container.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      select.value = "cpf_under_450";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });

    const generate = generateButton(container);
    expect(select.value).toBe("cnpj");
    expect(generate.disabled).toBe(true);
    generate.click();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("bloqueia a troca do tipo enquanto a geracao esta pendente", async () => {
    const generation = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-22",
          sellerType: "cnpj"
        }]
      }))
      .mockImplementationOnce(() => generation.promise);
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, { projectId: "project-1" }));
      await flushPromises();
    });

    const select = container.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      generateButton(container).click();
      await flushPromises();
    });

    expect(select.disabled).toBe(true);
    select.value = "cpf_under_450";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("mantem o tipo salvo e a falha de configuracao visivel apos erro do PUT", async () => {
    const saving = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-22",
          sellerType: "cpf_under_450"
        }]
      }))
      .mockImplementationOnce(() => saving.promise)
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        priced: 3,
        skipped: 0,
        failed: 0
      }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, { projectId: "project-1" }));
      await flushPromises();
    });

    const select = container.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      select.value = "cpf_over_450";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });
    await act(async () => {
      saving.resolve(jsonResponse({
        ok: false,
        error: "Não foi possível salvar o tipo."
      }, false));
      await flushPromises();
    });

    expect(select.value).toBe("cpf_under_450");
    expect(container.textContent).toContain("Não foi possível salvar o tipo.");

    await act(async () => {
      generateButton(container).click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Não foi possível salvar o tipo.");
    expect(container.textContent).toContain(
      "Sucesso: 3. Pulados: 0. Falhas: 0."
    );
  });

  it("reseta a configuracao ao trocar projeto e ignora a resposta antiga tardia", async () => {
    const projectA = deferred<Pick<Response, "ok" | "json">>();
    const projectB = deferred<Pick<Response, "ok" | "json">>();
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("/project-a/")) return projectA.promise;
      if (url.includes("/project-b/")) return projectB.promise;
      throw new Error(`URL inesperada: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingPanel, { projectId: "project-a" }));
      await flushPromises();
    });
    await act(async () => {
      root.render(createElement(ShopeePricingPanel, { projectId: "project-b" }));
      await flushPromises();
    });

    const select = container.querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe("cnpj");
    expect(generateButton(container).disabled).toBe(true);

    await act(async () => {
      projectB.resolve(jsonResponse({ ok: true, configs: [] }));
      await flushPromises();
    });
    expect(select.value).toBe("cnpj");
    expect(generateButton(container).disabled).toBe(false);

    await act(async () => {
      projectA.resolve(jsonResponse({
        ok: true,
        configs: [{
          marketplace: "shopee",
          blingStoreId: "store-a",
          sellerType: "cpf_over_450"
        }]
      }));
      await flushPromises();
    });
    expect(select.value).toBe("cnpj");

    await act(async () => {
      select.value = "cpf_under_450";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(
      "Configure a loja Shopee do projeto antes de salvar o tipo de vendedor."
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
    expect(hasComponent(page, MlPricingPanel)).toBe(false);
    expect(hasComponent(page, PricingExtensionInstall)).toBe(false);
    expect(hasComponent(page, PricingCompetitorSetQueue)).toBe(false);
  });

  it("mostra o breakdown Shopee persistido e recalcula a simulacao ao editar o preco", async () => {
    await act(async () => {
      root.render(createElement(ShopeePricingTable, {
        projectId: "project-1",
        runId: "run-1",
        sellerType: "cnpj",
        results: [shopeeResult()]
      }));
    });

    const headers = Array.from(container.querySelectorAll("th"))
      .map((header) => header.textContent);
    expect(headers).toEqual(expect.arrayContaining([
      "Custo",
      "Preço recomendado",
      "Taxas",
      "Você recebe",
      "Lucro",
      "Margem",
      "Situação"
    ]));
    expect(container.textContent).toContain("R$ 43,00");
    expect(container.textContent).toContain("R$ 57,00");
    expect(container.textContent).toContain("R$ 7,00");
    expect(container.textContent).toContain("7,00%");

    const price = container.querySelector(
      'input[aria-label="Preço de Produto Shopee"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(price, "120,00");
    });

    expect(container.textContent).toContain("R$ 46,00");
    expect(container.textContent).toContain("R$ 74,00");
    expect(container.textContent).toContain("R$ 24,00");
    expect(container.textContent).toContain("20,00%");
  });

  it("aprova o preco simulado no servidor e permite retirar a aprovacao", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        approval: {
          id: "approval-1",
          status: "approved",
          approvedPriceCents: 12000
        }
      }))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        approval: {
          id: "approval-1",
          status: "revoked",
          approvedPriceCents: 12000
        }
      }));
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(createElement(ShopeePricingTable, {
        projectId: "project-1",
        runId: "run-1",
        sellerType: "cnpj",
        results: [shopeeResult()]
      }));
    });
    const price = container.querySelector(
      'input[aria-label="Preço de Produto Shopee"]'
    ) as HTMLInputElement;
    await act(async () => {
      changeInput(price, "120,00");
      await Promise.resolve();
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/pricing/approvals",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          pricingProductResultId: "result-1",
          approvedPriceCents: 12000,
          pricingListingScenarioId: null
        })
      })
    );
    const revoke = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Retirar aprovação");
    expect(revoke).toBeTruthy();

    await act(async () => {
      revoke?.click();
      await flushPromises();
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/pricing/approvals/approval-1",
      expect.objectContaining({ method: "DELETE" })
    );
    expect(container.textContent).toContain("Aprovar preço");
  });

  it("seleciona somente aprovados atuais e apresenta todos os estados Shopee", async () => {
    const approved = {
      id: "approval-approved",
      status: "approved",
      approvedPriceCents: 10000
    };
    await act(async () => {
      root.render(createElement(ShopeePricingTable, {
        projectId: "project-1",
        runId: "run-1",
        sellerType: "cnpj",
        results: [
          shopeeResult(),
          shopeeResult({
            id: "result-approved",
            productName: "Produto aprovado",
            productReview: {
              blingProductId: "bling-2",
              marketplacePriceApprovals: [approved]
            }
          }),
          shopeeResult({
            id: "result-stale",
            productName: "Produto stale",
            productReview: {
              blingProductId: "bling-3",
              marketplacePriceApprovals: [{
                ...approved,
                id: "approval-stale",
                status: "stale"
              }]
            }
          }),
          shopeeResult({
            id: "result-unlinked",
            productName: "Produto sem vínculo",
            productReview: {
              blingProductId: null,
              marketplacePriceApprovals: [{
                ...approved,
                id: "approval-unlinked"
              }]
            }
          })
        ]
      }));
    });

    expect(container.textContent).toContain("Aguardando aprovação");
    expect(container.textContent).toContain("Aprovado");
    expect(container.textContent).toContain("Aprovação desatualizada");
    expect(container.textContent).toContain("Não vinculado no Bling");

    const selections = Array.from(
      container.querySelectorAll('input[type="checkbox"]')
    ) as HTMLInputElement[];
    expect(selections.filter((selection) => !selection.disabled)).toHaveLength(2);
    expect(selections.filter((selection) => selection.disabled)).toHaveLength(2);

    await act(async () => {
      selections.find((selection) => !selection.disabled)?.click();
    });
    expect(container.textContent).toContain("Pronto para enviar");
  });

  it("ignora aprovacao tardia ao trocar projeto e rodada", async () => {
    const oldApproval = deferred<Pick<Response, "ok" | "json">>();
    vi.stubGlobal("fetch", vi.fn(() => oldApproval.promise));
    const resultA = shopeeResult({ productName: "Produto antigo" });
    const resultB = shopeeResult({
      id: "result-2",
      productName: "Produto novo"
    });

    await act(async () => {
      root.render(createElement(ShopeePricingTable, {
        projectId: "project-a",
        runId: "run-a",
        sellerType: "cnpj",
        results: [resultA]
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });
    expect(container.textContent).toContain("Aprovando...");

    await act(async () => {
      root.render(createElement(ShopeePricingTable, {
        projectId: "project-b",
        runId: "run-b",
        sellerType: "cnpj",
        results: [resultB]
      }));
      await flushPromises();
    });
    expect(container.textContent).toContain("Produto novo");
    expect(container.textContent).not.toContain("Aprovando...");

    await act(async () => {
      oldApproval.resolve(jsonResponse({
        ok: true,
        approval: {
          id: "approval-old",
          status: "approved",
          approvedPriceCents: 10000
        }
      }));
      await flushPromises();
    });
    expect(container.textContent).toContain("Aguardando aprovação");
    expect(container.textContent).not.toContain("Retirar aprovação");
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("mostra erro do servidor e libera uma nova tentativa de aprovacao", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({
      ok: false,
      error: "Os dados do produto mudaram."
    }, false)));

    await act(async () => {
      root.render(createElement(ShopeePricingTable, {
        projectId: "project-1",
        runId: "run-1",
        sellerType: "cnpj",
        results: [shopeeResult()]
      }));
      await flushPromises();
    });
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent === "Aprovar preço")
        ?.click();
      await flushPromises();
    });

    expect(container.textContent).toContain("Os dados do produto mudaram.");
    const approve = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Aprovar preço");
    expect(approve?.disabled).toBe(false);
  });
});
