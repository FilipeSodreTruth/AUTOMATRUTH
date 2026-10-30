"use client";
import { useEffect, useRef, useState } from "react";
import type { AssistantComparisonView } from "./ComparisonPanel";
import { assistantApi } from "./client";
export type Conversation = { id: string; title: string; updatedAt: string };
export type Evidence = { tool: string; result: unknown; durationMs: number };
export type Message = {
  id: string;
  role: string;
  content: string;
  evidence?: Evidence[];
};
export function useProjectAssistant(projectId: string) {
  const [conversations, setConversations] = useState<Conversation[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [messages, setMessages] = useState<Message[]>([]),
    [comparisons, setComparisons] = useState<AssistantComparisonView[]>([]),
    [draft, setDraft] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [failed, setFailed] = useState<string | null>(null),
    [pending, setPending] = useState<string | null>(null);
  const version = useRef(0),
    inFlight = useRef(false),
    creation = useRef<Promise<string> | null>(null),
    retry = useRef<{ id: string; content: string; requestId: string } | null>(
      null,
    ),
    controller = useRef<AbortController | null>(null);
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
    if (inFlight.current) return;
    const epoch = ++version.current;
    controller.current?.abort();
    controller.current = new AbortController();
    setSelected(id);
    setMessages([]);
    setComparisons([]);
    setPending(null);
    setFailed(null);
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
  function startNew() {
    if (inFlight.current) return;
    version.current++;
    controller.current?.abort();
    retry.current = null;
    setSelected(null);
    setMessages([]);
    setComparisons([]);
    setPending(null);
    setFailed(null);
    setDraft("");
    setError("");
    setLoading(false);
  }
  async function ensureConversation(): Promise<string> {
    if (selected) return selected;
    if (creation.current) return creation.current;
    const epoch = version.current;
    creation.current = assistantApi(projectId, "/conversations", {
      method: "POST",
      body: "{}",
    })
      .then(({ conversation }) => {
        if (epoch !== version.current)
          throw Error("A conversa mudou. Tente novamente.");
        setSelected(conversation.id);
        setConversations((current) => [conversation, ...current]);
        return conversation.id as string;
      })
      .finally(() => {
        creation.current = null;
      });
    return creation.current;
  }
  async function remove() {
    if (
      !selected ||
      inFlight.current ||
      !window.confirm("Excluir esta conversa e suas conferências?")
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
      setDraft("");
      setFailed(null);
      retry.current = null;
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
  async function sendContent(content: string, retrying = false) {
    if (!content || inFlight.current || loading) return;
    inFlight.current = true;
    setBusy(true);
    setPending(content);
    setFailed(null);
    if (!retrying || draft.trim() === content) setDraft("");
    setError("");
    const epoch = version.current;
    controller.current = new AbortController();
    try {
      const id = await ensureConversation();
      const operation =
        retry.current?.id === id && retry.current.content === content
          ? retry.current
          : { id, content, requestId: crypto.randomUUID() };
      retry.current = operation;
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
        retry.current = null;
        setConversations((current) =>
          current.map((c) =>
            c.id === id
              ? {
                  ...c,
                  title:
                    data.conversation.title &&
                    data.conversation.title !== "Nova conversa"
                      ? data.conversation.title
                      : content.slice(0, 80),
                  updatedAt: new Date().toISOString(),
                }
              : c,
          ),
        );
      }
    } catch (err) {
      if (epoch === version.current) {
        setFailed(content);
        setDraft((current) => current || content);
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível concluir. Tente novamente.",
        );
      }
    } finally {
      inFlight.current = false;
      if (epoch === version.current) {
        setBusy(false);
        setPending(null);
      }
    }
  }
  return {
    conversations,
    selected,
    messages,
    comparisons,
    draft,
    setDraft,
    error,
    setError,
    busy,
    loading,
    pending,
    failed,
    load,
    startNew,
    ensureConversation,
    remove,
    send: () => sendContent(draft.trim()),
    retrySend: () => failed ? sendContent(failed, true) : Promise.resolve(),
  };
}
