// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import {
  AssistantMessageContent,
  ChatMessage,
} from "@/components/assistant/AssistantMessageContent";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
it("formata Markdown e tabelas sem executar HTML ou carregar imagens externas", async () => {
  const container = document.createElement("div"),
    root = createRoot(container);
  await act(async () =>
    root.render(
      React.createElement(AssistantMessageContent, {
        content:
          "**Produto encontrado**\n\n| SKU | Nome |\n| --- | --- |\n| 001 | Teste |\n\n<script>alert(1)</script>\n\n![tracking](https://example.com/pixel.png)\n\n[perigoso](javascript:alert(1))",
      }),
    ),
  );
  expect(container.querySelector("strong")?.textContent).toBe(
    "Produto encontrado",
  );
  expect(container.querySelector("table td")?.textContent).toBe("001");
  expect(container.querySelector("script")).toBeNull();
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
  await act(async () => root.unmount());
});
it("mostra a contagem como fonte Bling sem confundir com o projeto local", async () => {
  const container = document.createElement("div"),
    root = createRoot(container);
  await act(async () =>
    root.render(
      React.createElement(ChatMessage, {
        message: {
          id: "count",
          role: "assistant",
          content: "Total consultado.",
          evidence: [
            {
              tool: "count_products",
              durationMs: 20,
              result: {
                source: "bling",
                total: 1275,
                complete: true,
                scope: "Todos os cadastros, incluindo variações.",
                checkedAt: "2026-10-29T18:00:00Z",
                statusBreakdown: {
                  current: { total: 71, complete: true },
                  excluded: { total: null, complete: false },
                  all: { total: 80, complete: true },
                },
              },
            },
          ],
        },
      }),
    ),
  );
  expect(container.querySelector("summary")?.textContent).toContain("Bling");
  expect(container.querySelector("details")?.textContent).toContain("1.275");
  expect(container.querySelector("details")?.textContent).toContain("Últimos incluídos: 71");
  expect(container.querySelector("details")?.textContent).toContain("Excluídos: não verificado");
  await act(async () => root.unmount());
});

it.each([
  ["count_products", { source: "bling", connection: "bling_official", total: 42, complete: true }],
  ["count_products", { source: "bling_official", complete: false, error: "Contagem indisponível no contrato oficial." }],
  ["search_products", { source: "bling_official", complete: false, error: "Consulta não suportada pelo contrato oficial." }],
])("identifica a origem oficial em %s mesmo quando a consulta falha", async (tool, result) => {
  const container = document.createElement("div"), root = createRoot(container);
  await act(async () => root.render(React.createElement(ChatMessage, { message: {
    id: "official", role: "assistant", content: "Resultado da consulta.",
    evidence: [{ tool, durationMs: 20, result }],
  } })));
  expect(container.querySelector("summary")?.textContent).toContain("Bling oficial");
  expect(container.querySelector("details")?.textContent).not.toContain("catálogo local");
  expect(container.querySelector("details")?.textContent).not.toContain("Catálogo do projeto");
  if ("total" in result) {
    expect(container.querySelector("summary")?.textContent).toContain("42");
    expect(container.querySelector("details")?.textContent).toContain("no catálogo da conta Bling");
  } else {
    expect(container.querySelector("details")?.textContent).toContain(result.error);
    expect(container.querySelector("details")?.textContent).toContain("Consulta parcial");
  }
  await act(async () => root.unmount());
});

it.each([
  ["bling_read_get_product", { data: { id: 259, codigo: "259", nome: "Produto consultado" } }],
  ["count_products", { connection: "bling_readonly", total: 1, complete: true }],
])("identifica a consulta própria %s como Bling mesmo sem source", async (tool, result) => {
  const container = document.createElement("div"), root = createRoot(container);
  await act(async () => root.render(React.createElement(ChatMessage, { message: {
    id: "readonly", role: "assistant", content: "Consulta concluída.",
    evidence: [{ tool, durationMs: 10, result }],
  } })));
  const summary = container.querySelector("summary")!;
  expect(summary.textContent).toContain("Bling");
  expect(summary.textContent).not.toContain("Catálogo do projeto");
  expect(summary.querySelector('.lucide-database')).not.toBeNull();
  expect(summary.textContent).not.toContain("Bling oficial");
  await act(async () => root.unmount());
});

it.each([
 [[{source:'bling',resource:'sales_orders'}],'Bling'],
 [[{source:'local',resource:'products'}],'Catálogo do projeto'],
 [[{source:'local',resource:'products'},{source:'bling',resource:'products'}],'Catálogo do projeto e Bling'],
 [[], 'Análise de dados'],
])('labels declarative analysis using actual source provenance',async(sources,label)=>{
 const container=document.createElement('div'),root=createRoot(container);
 await act(async()=>root.render(React.createElement(ChatMessage,{message:{id:'workspace',role:'assistant',content:'Análise concluída.',evidence:[{tool:'workspace_transform',durationMs:10,result:{verified:true,complete:true,sources,rowCount:3}}]}})));
 expect(container.querySelector('summary')?.textContent).toBe(label);
 await act(async()=>root.unmount());
});
it('labels discovery as capability metadata instead of a verified local catalog source',async()=>{
 const container=document.createElement('div'),root=createRoot(container);
 await act(async()=>root.render(React.createElement(ChatMessage,{message:{id:'describe',role:'assistant',content:'Descoberta.',evidence:[{tool:'workspace_describe',durationMs:10,result:{verified:false,capabilities:{resources:['products']}}}]}})));
 expect(container.querySelector('summary')?.textContent).toBe('Fontes disponíveis');
 expect(container.querySelector('details')?.textContent).toContain('não verifica registros');
 expect(container.querySelector('summary')?.textContent).not.toContain('Catálogo do projeto');
 await act(async()=>root.unmount());
});
