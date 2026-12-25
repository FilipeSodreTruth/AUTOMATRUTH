// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { SalesMeeting } from "@/components/SalesMeeting";
import { newMeeting, newProduct } from "@/lib/meeting-project";

afterEach(() => vi.unstubAllGlobals());

async function room(rates?: string[]) {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  const click = async (label: string, scope: Element = el) => {
    const button = [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  };
  await act(async () => root.render(React.createElement(SalesMeeting)));
  if (rates) {
    const m = newMeeting();
    m.market = "amazon";
    m.fiscal = { ...m.fiscal, mode: "manual", manual: "6" };
    m.products = rates.map((ads, i) => {
      const p = newProduct(i + 1);
      p.catalog = { simulated: false, sku: String(i) };
      p.listing.manual = true;
      Object.assign(p.scenario, {
        ads,
        name: "Camiseta " + i,
        cost: "10",
        price: i ? "60" : "30",
        packing: "1",
        commission: "14",
        freight: "5",
        fee: "0",
        extraRate: "2"
      });
      return p;
    });
    const input = el.querySelector('input[accept=".json"]')!;
    Object.defineProperty(input, "files", { value: [new File([JSON.stringify(m)], "reuniao.json")] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  } else await click("Preencher depois");
  const panel = () => el.querySelector<HTMLElement>('[aria-label="Publicidade da reunião"]')!;
  const open = async () => {
    expect(panel()).toBeTruthy();
    await act(async () => panel().querySelector<HTMLButtonElement>("button[aria-expanded]")!.click());
  };
  const close = async () => {
    await act(async () => root.unmount());
    el.remove();
  };
  return { el, click, open, panel, close };
}

test("inicia sem publicidade e aplica o cenário também a produtos novos", async () => {
  const { el, open, panel, click, close } = await room();
  try {
    await open();
    expect(
      panel().querySelector('[aria-label="Percentual do faturamento"] [aria-pressed=true]')?.textContent
    ).toBe("0%");
    await click("15%", panel());
    await click("Novo produto");
    expect(
      panel().querySelector('[aria-label="Percentual do faturamento"] [aria-pressed=true]')?.textContent
    ).toBe("15%");
    expect(el.querySelector('[aria-label="Publicidade (%)"]')).toBeNull();
  } finally {
    await close();
  }
});

test("um único cenário altera a margem de todos os produtos e canais, sem mudar preços ou duplicar descontos", async () => {
  const { el, open, panel, click, close } = await room(["0", "0"]);
  try {
    await click("Comparar canais");
    await click("Ver todos os produtos (2)");
    const margins = () =>
      [...el.querySelectorAll("table tbody tr")]
        .filter((row) => !row.closest("dialog,[hidden]"))
        .flatMap((row) =>
          [...row.querySelectorAll("strong")].map((cell) =>
            Number(cell.textContent!.replace(",", ".").replace("%", ""))
          )
        );
    const base = margins();
    expect(base).toHaveLength(8);
    expect(base[0]).toBeCloseTo(24.67);
    await open();
    for (const rate of [5, 10, 15, 0]) {
      await click(rate + "%", panel());
      expect(margins()).toEqual(base.map((value) => expect.closeTo(value - rate, 2)));
    }
    await click("Personalizado", panel());
    const input = panel().querySelector("input")!;
    for (const v of ["-2", "100,01", "7,123", "7,25"]) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const apply = [...panel().querySelectorAll("button")].find((b) => b.textContent === "Aplicar")!;
      expect(apply.disabled).toBe(v !== "7,25");
      expect(margins()).toEqual(base);
    }
    await click("Aplicar", panel());
    expect(margins()).toEqual(base.map((value) => expect.closeTo(value - 7.25, 2)));
    expect(el.querySelector("dialog[aria-label='Comparação de preços e margem']")?.textContent).toContain(
      "7,25%"
    );
  } finally {
    await close();
  }
});

test("preserva publicidade de reuniões anteriores até escolher um percentual para todos", async () => {
  const { open, panel, click, close } = await room(["5", "10"]);
  try {
    await open();
    expect(panel().textContent).toContain("por produto");
    expect(panel().querySelector('[aria-label="Percentual do faturamento"] [aria-pressed=true]')).toBeNull();
    await click("0%", panel());
    expect(
      panel().querySelector('[aria-label="Percentual do faturamento"] [aria-pressed=true]')?.textContent
    ).toBe("0%");
  } finally {
    await close();
  }
});

test("um cenário de publicidade de 100% com comissão adicional mostra o prejuízo em vez de apagar o resultado", async () => {
  const { el, open, panel, click, close } = await room(["0"]);
  try {
    await click("Simulação");
    await open();
    await click("Personalizado", panel());
    const input = panel().querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "100");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Aplicar", panel());
    expect(el.textContent).toContain("Déficit por venda");
    // R$ 10 de produto, 1 de embalagem, 10,70 de tarifas, 1,80 de imposto e 0,60 de comissão extra.
    expect(el.textContent).toContain("-80,33% de margem");
  } finally {
    await close();
  }
});
