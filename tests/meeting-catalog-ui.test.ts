// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { test, expect, vi, afterEach } from "vitest";
import { SalesMeeting } from "@/components/SalesMeeting";
import { post } from "@/components/MeetingMarketplace";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
test("controla pico de consultas em catálogos e descarta as canceladas na fila", async () => {
  let running = 0,
    peak = 0,
    total = 0;
  vi.stubGlobal("fetch", async () => {
    total++;
    peak = Math.max(peak, ++running);
    await new Promise((r) => setTimeout(r, 10));
    running--;
    return Response.json({ ok: true });
  });
  const controls = Array.from({ length: 10 }, () => new AbortController());
  const calls = controls.map((c) => post("/api/pre-venda/cotacao", {}, c.signal));
  controls.at(-1)!.abort();
  await Promise.allSettled(calls);
  expect(peak).toBeLessThanOrEqual(3);
  expect(total).toBe(9);
});
test("revisa os itens antes de buscar e mantém a venda sem preço em branco", async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  if (!HTMLDialogElement.prototype.showModal)
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
  vi.useFakeTimers();
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path.endsWith("catalogo")) expect((init.body as FormData).get("ai")).toBe("auto");
    calls.push(path);
    if (path.includes("category-search"))
      return Response.json({
        suggestions: ["Calçados", "Outros"].map((categoryName, i) => ({
          categoryName,
          categoryId: "MLB" + i,
          categoryPath: [{ id: "MLB" + i, name: categoryName }]
        }))
      });
    return Response.json({
      ok: true,
      rows: [
        { name: "Pijama", sku: "01", cost: "8,00", price: "", source: "A" },
        { name: "Tênis", sku: "02", cost: "10,00", price: "30,00", source: "B" }
      ],
      warnings: [],
      readers: ["Leitor local"]
    });
  });
  async function click(label: RegExp) {
    const button = Array.from(el.querySelectorAll("button")).find((n) => label.test(n.textContent || ""));
    expect(button, label.source).toBeDefined();
    await act(async () => button!.click());
  }
  try {
    await act(async () => root.render(React.createElement(SalesMeeting)));
    await click(/Preencher depois/);
    await click(/Simular investimento em publicidade/);
    await click(/^10%$/);
    await click(/Importar catálogo/);
    const file = el.querySelector('input[accept*=".xlsx"]') as HTMLInputElement;
    Object.defineProperty(file, "files", { value: [new File(["a"], "teste.csv")] });
    await act(async () => file.dispatchEvent(new Event("change", { bubbles: true })));
    await click(/Ler arquivo/);
    expect(calls).toEqual(["/api/pre-venda/catalogo"]);
    expect(el.textContent).toContain("Leitor local");
    await click(/Analisar 2 produtos/);
    expect(el.querySelector('[aria-label="Publicidade da reunião"]')?.textContent).toContain(
      "Publicidade simulada · 10%"
    );
    expect(el.querySelectorAll("table tbody tr")).toHaveLength(2);
    expect((el.querySelector('[aria-label="Venda de Pijama"]') as HTMLInputElement).value).toBe("");
    expect((el.querySelector('[aria-label="Venda de Tênis"]') as HTMLInputElement).value).toBe("30,00");
    await act(async () => vi.advanceTimersByTimeAsync(610));
    const select = el.querySelector('[aria-label="Categoria de Pijama"]') as HTMLSelectElement;
    expect(select).toBeTruthy();
    const cnpj = Array.from(el.querySelectorAll("label"))
      .find((l) => l.textContent?.includes("CNPJ da empresa"))!
      .querySelector("input")!;
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(cnpj, "123");
      cnpj.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(el.querySelectorAll("table tbody tr")).toHaveLength(2);
    confirm.mockRestore();
    await act(async () => {
      select.value = "MLB1";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect((el.querySelector('[aria-label="Categoria de Pijama"]') as HTMLSelectElement).value).toBe("MLB1");
  } finally {
    await act(async () => root.unmount());
    el.remove();
  }
});
