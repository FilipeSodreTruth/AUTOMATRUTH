"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ComparisonPanel,
  type AssistantComparisonView,
} from "./ComparisonPanel";
import { assistantApi } from "./client";

type Conversation = { id: string; title: string; updatedAt: string };
type Evidence = { tool: string; result: unknown; durationMs: number };
type Message = {
  id: string;
  role: string;
  content: string;
  evidence?: Evidence[];
};
const inputClass = "w-full rounded-xl border p-3 text-sm bg-transparent";
const buttonClass = "rounded-full border px-4 py-2 text-sm disabled:opacity-50";
const toolLabels: Record<string, string> = {
  project_summary: "Contexto do projeto",
  search_products: "Busca de produtos",
  get_product: "Detalhes do produto",
  get_product_errors: "Registros de erro",
  get_comparison_result: "Resultado da conferência",
};

function EvidenceDetails({ item }: { item: Evidence }) {
  const data =
    item.result && typeof item.result === "object"
      ? (item.result as Record<string, unknown>)
      : {};
  const products = Array.isArray(data.products)
    ? data.products
    : data.product
      ? [data.product]
      : [];
  return (
    <details className="mt-2 rounded-lg border p-3 text-xs">
      <summary className="cursor-pointer font-medium">
        {toolLabels[item.tool] || "Consulta"} · {item.durationMs} ms
      </summary>
      {typeof data.checkedAt === "string" && (
        <p className="mt-2">
          Consulta: {new Date(data.checkedAt).toLocaleString("pt-BR")}
        </p>
      )}
      {products.map((product: any, index) => (
        <div key={index} className="mt-2 rounded border p-2">
          <p>
            {product.source === "bling" ? "Bling" : "Automatruth"}:{" "}
            {String(product.name || "Produto")}
          </p>
          <p>
            SKU: {String(product.sku || "—")} · GTIN:{" "}
            {String(product.gtin || "—")}
          </p>
          {typeof product.url === "string" &&
            /^\/products\/[a-zA-Z0-9_-]+$/.test(product.url) && (
              <a className="underline" href={product.url}>
                Abrir produto
              </a>
            )}
        </div>
      ))}
      <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words">
        {JSON.stringify(item.result, null, 2)}
      </pre>
    </details>
  );
}

export function ProjectAssistant({
  projectId,
  projectName,
  accountName,
  connected,
}: {
  projectId: string;
  projectName: string;
  accountName: string | null;
  connected: boolean;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [comparisons, setComparisons] = useState<AssistantComparisonView[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const version = useRef(0);
  const inFlight = useRef(false);
  const retry = useRef<{
    id: string;
    content: string;
    requestId: string;
  } | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    const abort = new AbortController();
    assistantApi(projectId, "/conversations", { signal: abort.signal })
      .then((data) => {
        if (alive) setConversations(data.conversations);
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      version.current++;
      abort.abort();
      controller.current?.abort();
    };
  }, [projectId]);

  async function load(id: string) {
    const epoch = ++version.current;
    controller.current?.abort();
    controller.current = new AbortController();
    setSelected(id);
    setMessages([]);
    setComparisons([]);
    setDraft("");
    retry.current = null;
    setError("");
    setLoading(true);
    try {
      const data = await assistantApi(
        projectId,
        `/conversations/${encodeURIComponent(id)}`,
        { signal: controller.current.signal },
      );
      if (epoch === version.current) {
        setMessages(data.messages);
        setComparisons(data.comparisons);
      }
    } catch (err) {
      if (epoch === version.current)
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível abrir a conversa.",
        );
    } finally {
      if (epoch === version.current) setLoading(false);
    }
  }
  async function create() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const { conversation } = await assistantApi(projectId, "/conversations", {
        method: "POST",
        body: "{}",
      });
      setConversations((current) => [conversation, ...current]);
      await load(conversation.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível criar a conversa.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function remove() {
    if (
      !selected ||
      inFlight.current ||
      !window.confirm(
        "Excluir esta conversa e suas conferências? Os produtos não serão alterados.",
      )
    )
      return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const id = selected;
    try {
      await assistantApi(
        projectId,
        `/conversations/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      version.current++;
      setSelected(null);
      setMessages([]);
      setComparisons([]);
      retry.current = null;
      setDraft("");
      setConversations((current) => current.filter((c) => c.id !== id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Não foi possível excluir.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || !draft.trim() || inFlight.current || loading) return;
    const id = selected,
      content = draft.trim(),
      epoch = version.current;
    const operation =
      retry.current?.id === id && retry.current.content === content
        ? retry.current
        : { id, content, requestId: crypto.randomUUID() };
    retry.current = operation;
    inFlight.current = true;
    setBusy(true);
    setError("");
    controller.current = new AbortController();
    try {
      await assistantApi(
        projectId,
        `/conversations/${encodeURIComponent(id)}/messages`,
        {
          method: "POST",
          body: JSON.stringify(operation),
          signal: controller.current.signal,
        },
      );
      const data = await assistantApi(
        projectId,
        `/conversations/${encodeURIComponent(id)}`,
        { signal: controller.current.signal },
      );
      if (epoch === version.current) {
        setMessages(data.messages);
        setComparisons(data.comparisons);
        setDraft("");
        retry.current = null;
      }
    } catch (err) {
      if (epoch === version.current)
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível concluir. Tente novamente.",
        );
    } finally {
      inFlight.current = false;
      if (epoch === version.current) setBusy(false);
    }
  }

  return (
    <div className="space-y-5" style={{ color: "var(--ink)" }}>
      <div
        className="rounded-2xl border p-4"
        style={{ background: "var(--surface)" }}
      >
        <p className="font-medium">{projectName}</p>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          Bling:{" "}
          {connected
            ? accountName || "Conta conectada"
            : "Desconectado — consultas locais continuam disponíveis"}
        </p>
        <p className="mt-2 text-sm">
          Consulte produtos, confira planilhas e investigue erros. Cadastros e
          correções são feitos manualmente nas telas do sistema.
        </p>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-400 p-3 text-sm"
        >
          {error}
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[230px_1fr]">
        <aside className="space-y-2">
          <button
            className={buttonClass + " w-full"}
            disabled={busy || loading}
            onClick={create}
          >
            Nova conversa
          </button>
          <p className="px-2 py-2 text-xs" style={{ color: "var(--muted)" }}>
            Seu histórico neste projeto
          </p>
          {conversations.map((c) => (
            <button
              key={c.id}
              className={
                "w-full rounded-xl border p-3 text-left text-sm " +
                (selected === c.id ? "font-semibold" : "")
              }
              aria-pressed={selected === c.id}
              disabled={busy}
              onClick={() => load(c.id)}
            >
              {c.title || "Consulta do projeto"}
            </button>
          ))}
        </aside>
        <section className="min-w-0 space-y-4">
          {loading && (
            <p role="status" className="p-4">
              Carregando histórico…
            </p>
          )}
          {!loading && !selected && (
            <div className="rounded-2xl border p-6">
              <p>Crie uma conversa para consultar o projeto.</p>
              <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>
                Exemplos: “O SKU 00123 está no Bling?”, “Quais erros foram
                registrados neste produto?”
              </p>
            </div>
          )}
          {selected && !loading && (
            <>
              <div className="flex justify-end">
                <button
                  onClick={remove}
                  disabled={busy}
                  className={buttonClass}
                >
                  Excluir conversa
                </button>
              </div>
              <div aria-live="polite" className="space-y-4">
                {messages.map((m) => (
                  <article key={m.id} className="rounded-2xl border p-4">
                    <p className="mb-2 text-xs font-semibold">
                      {m.role === "user" ? "Você" : "Assistente"}
                    </p>
                    <p className="whitespace-pre-wrap break-words text-sm">
                      {m.content}
                    </p>
                    {Array.isArray(m.evidence) &&
                      m.evidence.map((item, index) => (
                        <EvidenceDetails key={index} item={item} />
                      ))}
                  </article>
                ))}
              </div>
              <form onSubmit={send} className="space-y-2">
                <label htmlFor="assistant-question" className="text-sm">
                  Pergunta sobre este projeto
                </label>
                <textarea
                  id="assistant-question"
                  className={inputClass}
                  rows={3}
                  maxLength={4000}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="Informe o SKU ou o produto que deseja conferir…"
                  disabled={busy}
                />
                <button
                  type="submit"
                  className={buttonClass}
                  disabled={busy || !draft.trim()}
                >
                  {busy ? "Consultando…" : "Enviar pergunta"}
                </button>
                {busy && (
                  <p role="status" className="text-xs">
                    Consultando as fontes disponíveis. A resposta pode levar até
                    um minuto.
                  </p>
                )}
              </form>
              <ComparisonPanel
                key={selected}
                projectId={projectId}
                conversationId={selected}
                comparisons={comparisons}
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
