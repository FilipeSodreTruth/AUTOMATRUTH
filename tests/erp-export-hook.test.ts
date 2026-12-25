// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useErpApiExport, type ErpExportApi } from "@/components/products/useErpApiExport";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
let api: ErpExportApi;
let root: Root;
let container: HTMLDivElement;
function Harness() {
  api = useErpApiExport([{ id: "p1", sku: "SKU1", originalName: "Luva", status: "ai_generated", relationType: "simple" }, {id:"p2",sku:"SKU2",originalName:"Segunda",status:"ai_generated",relationType:"simple"}], { endpoint: "/api/export/bling-api", erpName: "Bling" });
  return null;
}
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("React", React);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(createElement(Harness)));
});
afterEach(async () => { await act(async () => root.unmount()); vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each(["produto", "historico", "resposta incerta"])("sai de Enviando quando a requisicao de %s fica pendente", async stage => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, connected: true, products: [{ id: "p1" }] })))
    .mockImplementation((_url, init) => stage === "resposta incerta"
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, unconfirmed: true, error: "Tempo limite da confirmacao no Bling" })))
      : stage === "historico" && JSON.parse(init.body).productId
        ? Promise.resolve(new Response(JSON.stringify({ ok: true, action: "created", name: "Luva" })))
        : new Promise(() => {})));
  let pending: Promise<void>;
  await act(async () => { pending = api.sendToErp(["p1"], { confirm: async () => "todos", onNotConnected: () => {} }); });
  if (stage !== "resposta incerta") expect(api.exporting).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(240_000); });
  expect(api.exporting).toBe(false);
  await pending!;
  expect(api.exportProgress).toEqual({ done: 1, total: 1 });
  if (stage !== "historico") {
    expect(api.exportLog[0]).toMatchObject({ ok: false, error: expect.stringMatching(/confirm/i) });
    expect(api.exportedNow.has("p1")).toBe(false);
    expect(api.bulkMsg).toMatch(/sem confirma|confirmad/i);
    expect(api.bulkMsg).not.toContain("Nada enviado");
  } else {
    expect(api.exportLog[0]).toMatchObject({ ok: true, action: "created" });
    expect(api.exportedNow.has("p1")).toBe(true);
    expect(api.bulkMsg).toMatch(/hist[oó]rico/i);
  }
});

it.each([504,200])("não anuncia sucesso ou falha definitiva quando a resposta HTTP %i está ilegível", async status => {
  const f = vi.fn().mockResolvedValueOnce(Response.json({ok:true,connected:true,products:[{id:"p1"}]}))
    .mockResolvedValueOnce(new Response("gateway",{status}));
  vi.stubGlobal("fetch",f);
  await act(async()=>api.sendToErp(["p1"], {confirm:async()=>"todos",onNotConnected:()=>{}}));
  expect(f).toHaveBeenCalledTimes(2);
  expect(api.bulkMsg).toMatch(/sem confirma/i);
  expect(api.exportedNow.has("p1")).toBe(false);
});

it("continua com o próximo item e registra no histórico apenas o confirmado", async () => {
  const f = vi.fn()
    .mockResolvedValueOnce(Response.json({ok:true,connected:true,products:[{id:"p1"},{id:"p2"}]}))
    .mockImplementationOnce(()=>new Promise(()=>{}))
    .mockResolvedValueOnce(Response.json({ok:true,action:"created",name:"Segunda"}))
    .mockResolvedValueOnce(Response.json({ok:true}));
  vi.stubGlobal("fetch",f);
  let done:Promise<void>;
  await act(async()=>{done=api.sendToErp(["p1","p2"],{confirm:async()=>"todos",onNotConnected:()=>{}});});
  await act(async()=>{ await vi.advanceTimersByTimeAsync(180_001);await done; });
  expect(f.mock.calls.slice(1).map(args=>JSON.parse(args[1].body))).toEqual([
    {productId:"p1",mode:"update"},{productId:"p2",mode:"update"},{finalize:true,applied:1}
  ]);
  expect([...api.exportedNow]).toEqual(["p2"]);
});
