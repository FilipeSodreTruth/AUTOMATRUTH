// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi } from "vitest";
import ComparisonPanel from "@/components/assistant/ComparisonPanel";
import { assistantApi, assistantUrl } from "@/components/assistant/client";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
describe("comparison panel", () => {
  it("renders escaped results and an authenticated scoped download", async () => {
    const container = document.createElement("div"),
      root = createRoot(container);
    await act(async () =>
      root.render(
        React.createElement(ComparisonPanel, {
          projectId: "p",
          conversationId: "c",
          comparisons: [
            {
              id: "run",
              state: "complete",
              createdAt: "today",
              inputs: [
                { row: 2, sku: "001", gtin: "", name: "<script>bad</script>" },
              ],
              results: [
                {
                  row: 2,
                  sku: "001",
                  gtin: "",
                  name: "<script>bad</script>",
                  status: "ausente",
                  duplicate: false,
                  matches: [],
                  reason: "consulta completa",
                  checkedAt: "today",
                },
              ],
            },
          ],
        }),
      ),
    );
    expect(container.textContent).toContain("001");
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("a")?.href).toContain(
      "/comparisons/run/export?projectId=p",
    );
    await act(async () => root.unmount());
  });
  it("encodes project ids and hides server internals", async () => {
    expect(assistantUrl("p x", "/conversations")).toBe(
      "/api/assistant/conversations?projectId=p%20x",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "password=secret" }), {
            status: 500,
          }),
      ),
    );
    await expect(assistantApi("p", "/conversations")).rejects.toThrow(
      "Não foi possível concluir",
    );
    vi.unstubAllGlobals();
  });
});

describe("comparison pause lifecycle", () => {
  it("aborts an active batch and never sends another after pause", async () => {
    let signal: AbortSignal | undefined,
      resolveFetch: (value: Response) => void = () => {};
    const fetchMock = vi.fn((_url, options) => {
      signal = options.signal;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const container = document.createElement("div"),
      root = createRoot(container);
    await act(async () =>
      root.render(
        React.createElement(ComparisonPanel, {
          projectId: "p",
          conversationId: "c",
          comparisons: [
            {
              id: "r",
              state: "pending",
              createdAt: "today",
              inputs: [{ row: 2, sku: "001", gtin: "", name: "" }],
              results: [],
            },
          ],
        }),
      ),
    );
    const resume = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Retomar conferência",
    )!;
    await act(async () => resume.click());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const pause = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Pausar",
    )!;
    await act(async () => pause.click());
    expect(signal?.aborted).toBe(true);
    await act(async () =>
      resolveFetch(
        new Response(
          JSON.stringify({
            comparison: {
              id: "r",
              state: "pending",
              createdAt: "today",
              inputs: [{ row: 2, sku: "001", gtin: "", name: "" }],
              results: [],
            },
          }),
        ),
      ),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("0 de 1");
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });
});

it('consumes a composer attachment exactly once across rerenders',async()=>{
 const file=new File(['sku\n001'],'produtos.csv',{type:'text/csv'}),consumed=vi.fn();
 const fetchMock=vi.fn(async()=>new Response(JSON.stringify({sheets:[{name:'CSV',headers:['sku'],rows:[['001']],rowNumbers:[2]}]})));vi.stubGlobal('fetch',fetchMock);
 const container=document.createElement('div'),root=createRoot(container);
 const props={projectId:'p',conversationId:'c',comparisons:[],initialFile:file,onFileConsumed:consumed};
 await act(async()=>root.render(React.createElement(React.StrictMode,null,React.createElement(ComparisonPanel,props))));
 expect(fetchMock).toHaveBeenCalledTimes(1);expect(consumed).toHaveBeenCalledTimes(1);
 await act(async()=>root.render(React.createElement(React.StrictMode,null,React.createElement(ComparisonPanel,{...props}))));
 expect(fetchMock).toHaveBeenCalledTimes(1);expect(container.textContent).toContain('produtos.csv');
 await act(async()=>root.unmount());vi.unstubAllGlobals();
});
