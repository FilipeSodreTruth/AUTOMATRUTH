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
