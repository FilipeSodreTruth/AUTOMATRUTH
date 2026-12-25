// @vitest-environment happy-dom
import React, {act} from "react";
import {createRoot} from "react-dom/client";
import {test, expect, vi} from "vitest";
import { SalesMeeting } from "@/components/SalesMeeting";

test("orienta a migração da Capture e mostra a versão de vendas detectada sem sair da reunião",async()=>{
  vi.stubGlobal("React",React);
  vi.stubGlobal("fetch", async () => Response.json({version:"3.1.0"}));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const node=document.createElement("div");
  document.body.append(node);
  const root=createRoot(node);
  const data=document.documentElement.dataset;
  try {
    data.truthCapture="2.4.3";
    await act(async()=>root.render(React.createElement(SalesMeeting)));
    const panel=node.querySelector("details#extensao-vendas");
    expect(panel).toBeTruthy();
    expect(panel?.textContent).toContain("Truth Capture");
    expect(panel?.textContent).toContain("chrome://extensions");
    expect(panel?.textContent).toContain("Carregar sem compactação");
    expect(panel?.querySelector('a[href="/api/extension/download"]')).toBeTruthy();
    await act(async()=>{data.truthVendas="3.0.0"; await new Promise(r=>setTimeout(r,15))});
    expect(panel?.querySelector("summary")?.textContent).toContain("3.0.0");
  } finally {
    delete data.truthCapture;
    delete data.truthVendas;
    await act(async()=>root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});
