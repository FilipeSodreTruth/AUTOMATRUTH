// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useProjectAssistant } from "@/components/assistant/useProjectAssistant";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let chat: ReturnType<typeof useProjectAssistant>;
function Harness() {
  chat = useProjectAssistant("p");
  return React.createElement("textarea", { value: chat.draft, readOnly: true });
}
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
async function setup() {
  const payloads: Array<{ content: string; requestId: string }> = [];
  let finish!: (response: Response) => void;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.includes("/messages")) {
      payloads.push(JSON.parse(String(init?.body)));
      return new Promise<Response>(resolve => { finish = resolve; });
    }
    if (init?.method === "POST") return Response.json({ conversation: { id: "c", title: "Nova conversa" } });
    if (url.includes("/conversations/c?")) return Response.json({
      conversation: { id: "c", title: "Vendas" },
      messages: [{ id: "u", role: "user", content: "Quantas vendas?" }, { id: "a", role: "assistant", content: "50 vendas." }],
      comparisons: [],
    });
    return Response.json({ conversations: [] });
  });
  const container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => chat.setDraft("Quantas vendas?"));
  let sending!: Promise<void>;
  await act(async () => { sending = chat.send(); });
  return { container, payloads, sending, finish: (response: Response) => finish(response) };
}
it("moves the sent text to the pending message immediately, before the provider returns", async () => {
  const run = await setup();
  expect(chat.pending).toBe("Quantas vendas?");
  expect(run.container.querySelector("textarea")!.value).toBe("");
  expect(chat.busy).toBe(true);
  await act(async () => { run.finish(Response.json({})); await run.sending; });
});
it("keeps a new draft typed while waiting when the answer arrives", async () => {
  const run = await setup();
  await act(async () => chat.setDraft("E a última venda?"));
  await act(async () => { run.finish(Response.json({})); await run.sending; });
  expect(chat.draft).toBe("E a última venda?");
  expect(chat.messages).toHaveLength(2);
  expect(chat.pending).toBeNull();
});
it("restores a failed message and reuses its request id on retry", async () => {
  const run = await setup();
  await act(async () => { run.finish(Response.json({ error: "Tente novamente." }, { status: 503 })); await run.sending; });
  expect(chat.draft).toBe("Quantas vendas?");
  expect(chat.error).toBeTruthy();
  let retry!: Promise<void>;
  await act(async () => { retry = chat.send(); });
  expect(run.payloads).toHaveLength(2);
  expect(run.payloads[1].requestId).toBe(run.payloads[0].requestId);
  await act(async () => { run.finish(Response.json({})); await retry; });
});
it("does not replace a newer draft when the previous send fails", async () => {
  const run = await setup();
  await act(async () => chat.setDraft("E a última venda?"));
  await act(async () => { run.finish(Response.json({ error: "Indisponível." }, { status: 503 })); await run.sending; });
  expect(chat.draft).toBe("E a última venda?");
  expect(chat.error).toBeTruthy();
  expect(chat.failed).toBe("Quantas vendas?");
  let retry!: Promise<void>;
  await act(async () => { retry = chat.retrySend(); });
  expect(chat.draft).toBe("E a última venda?");
  expect(run.payloads[1]).toEqual(run.payloads[0]);
  await act(async () => { run.finish(Response.json({})); await retry; });
  expect(chat.failed).toBeNull();
});
it("can retry even when creating the conversation failed before a message request existed", async () => {
  let creationAttempts = 0;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/messages')) return Response.json({});
    if (init?.method === 'POST') {
      creationAttempts++;
      return creationAttempts === 1 ? Response.json({}, {status:503}) : Response.json({conversation:{id:'c',title:'Nova conversa'}});
    }
    if (url.includes('/conversations/c?')) return Response.json({conversation:{id:'c',title:'Vendas'},messages:[{id:'a',role:'assistant',content:'50 vendas.'}],comparisons:[]});
    return Response.json({conversations:[]});
  });
  root=createRoot(document.createElement('div'));
  await act(async()=>root.render(React.createElement(Harness)));
  await act(async()=>chat.setDraft('Quantas vendas?'));
  await act(async()=>chat.send());
  expect(chat.failed).toBe('Quantas vendas?');
  await act(async()=>chat.retrySend());
  expect(chat.failed).toBeNull();
  expect(chat.messages[0].content).toBe('50 vendas.');
});
