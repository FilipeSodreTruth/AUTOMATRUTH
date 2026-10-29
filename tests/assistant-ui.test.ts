// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectAssistant } from "@/components/assistant/ProjectAssistant";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => vi.unstubAllGlobals());
it("carrega histórico no projeto explícito e escapa respostas", async () => {
  const provider = vi.fn(
    async (url: string) =>
      new Response(
        JSON.stringify(
          url.includes("/conversations/c?")
            ? {
                conversation: { id: "c" },
                messages: [
                  {
                    id: "m",
                    role: "assistant",
                    content: '<script>alert("x")</script>',
                    evidence: [],
                  },
                ],
                comparisons: [],
              }
            : {
                conversations: [
                  { id: "c", title: "Consulta", updatedAt: "2026-10-29" },
                ],
              },
        ),
      ),
  );
  vi.stubGlobal("fetch", provider);
  const container = document.createElement("div"),
    root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(ProjectAssistant, {
        projectId: "p",
        projectName: "Projeto",
        accountName: "Conta",
        connected: true,
      }),
    );
  });
  expect(provider.mock.calls[0][0]).toContain("projectId=p");
  const button = Array.from(container.querySelectorAll("button")).find((b) =>
    b.textContent?.includes("Consulta"),
  );
  await act(async () => button?.click());
  expect(container.textContent).toContain('<script>alert("x")</script>');
  expect(container.querySelector("script")).toBeNull();
  expect(container.textContent).toContain("Conta");
  await act(async () => root.unmount());
});
