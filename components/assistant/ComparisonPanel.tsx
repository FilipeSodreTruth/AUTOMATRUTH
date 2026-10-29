"use client";
import React, { useEffect, useRef, useState } from "react";
import {
  mapAssistantSheet,
  type SheetPreview,
} from "@/lib/assistant/sheet-mapping";
import type {
  ComparisonInput,
  ComparisonResult,
} from "@/lib/assistant/comparison";
import { assistantApi, assistantUrl } from "./client";
export type AssistantComparisonView = {
  id: string;
  state: string;
  inputs: ComparisonInput[];
  results: ComparisonResult[];
  createdAt: string;
};
type Props = {
  projectId: string;
  conversationId: string;
  comparisons: AssistantComparisonView[];
};
export function ComparisonPanel({
  projectId,
  conversationId,
  comparisons,
}: Props) {
  const [runs, setRuns] = useState(comparisons),
    [selected, setSelected] = useState(comparisons[0]?.id ?? ""),
    [preview, setPreview] = useState<SheetPreview | null>(null),
    [sheetIndex, setSheetIndex] = useState(0),
    [mapping, setMapping] = useState<{
      sku?: number;
      gtin?: number;
      name?: number;
    }>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const operation = useRef<{
      controller: AbortController;
      generation: number;
    } | null>(null),
    generation = useRef(0);
  const stop = () => {
    generation.current++;
    operation.current?.controller.abort();
    operation.current = null;
    setBusy(false);
  };
  useEffect(() => {
    setRuns(comparisons);
    setSelected(comparisons[0]?.id ?? "");
    setPreview(null);
    setError("");
    setBusy(false);
    return () => {
      generation.current++;
      operation.current?.controller.abort();
      operation.current = null;
    };
  }, [projectId, conversationId]); // A scope switch discards all prior in-flight work.
  useEffect(() => {
    setRuns((old) => [
      ...comparisons,
      ...old.filter((run) => !comparisons.some((value) => value.id === run.id)),
    ]);
  }, [comparisons]);
  const active = runs.find((run) => run.id === selected),
    sheet = preview?.sheets[sheetIndex];
  function begin() {
    if (operation.current) return null;
    const current = {
      controller: new AbortController(),
      generation: ++generation.current,
    };
    operation.current = current;
    setBusy(true);
    setError("");
    return current;
  }
  function current(op: NonNullable<typeof operation.current>) {
    return (
      generation.current === op.generation && !op.controller.signal.aborted
    );
  }
  function finish(op: NonNullable<typeof operation.current>) {
    if (current(op)) {
      operation.current = null;
      setBusy(false);
    }
  }
  function failure(op: NonNullable<typeof operation.current>, reason: unknown) {
    if (current(op))
      setError(
        reason instanceof Error ? reason.message : "Não foi possível concluir.",
      );
  }
  function remember(run: AssistantComparisonView) {
    setRuns((old) => [run, ...old.filter((value) => value.id !== run.id)]);
    setSelected(run.id);
  }
  async function upload(file: File) {
    const op = begin();
    if (!op) return;
    try {
      if (file.size > 5 * 1024 * 1024)
        throw Error("Arquivo acima do limite de 5 MB.");
      const body = new FormData();
      body.set("file", file);
      const value = await assistantApi<SheetPreview>(
        projectId,
        "/spreadsheet",
        { method: "POST", body, signal: op.controller.signal },
      );
      if (current(op)) {
        setPreview(value);
        setSheetIndex(0);
        setMapping({});
      }
    } catch (reason) {
      failure(op, reason);
    } finally {
      finish(op);
    }
  }
  async function create() {
    const op = begin();
    if (!op || !sheet) return;
    try {
      const rows = mapAssistantSheet(sheet, mapping);
      const value = await assistantApi<{ comparison: AssistantComparisonView }>(
        projectId,
        `/conversations/${encodeURIComponent(conversationId)}/comparisons`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rows, requestId: crypto.randomUUID() }),
          signal: op.controller.signal,
        },
      );
      if (current(op)) {
        remember(value.comparison);
        setPreview(null);
      }
    } catch (reason) {
      failure(op, reason);
    } finally {
      finish(op);
    }
  }
  async function resume() {
    const op = begin();
    if (!op || !active) return;
    try {
      let run = active;
      while (current(op) && run.state === "pending") {
        const value = await assistantApi<{
          comparison: AssistantComparisonView;
        }>(projectId, `/comparisons/${encodeURIComponent(run.id)}/step`, {
          method: "POST",
          signal: op.controller.signal,
        });
        if (!current(op)) break;
        run = value.comparison;
        remember(run);
      }
    } catch (reason) {
      failure(op, reason);
    } finally {
      finish(op);
    }
  }
  async function cancel() {
    const op = begin();
    if (!op || !active) return;
    try {
      await assistantApi(
        projectId,
        `/comparisons/${encodeURIComponent(active.id)}`,
        { method: "DELETE", signal: op.controller.signal },
      );
      if (current(op)) {
        setRuns((old) => old.filter((run) => run.id !== active.id));
        setSelected("");
      }
    } catch (reason) {
      failure(op, reason);
    } finally {
      finish(op);
    }
  }
  const totals =
    active?.results.reduce<Record<string, number>>(
      (counts, row) => ({
        ...counts,
        [row.status]: (counts[row.status] ?? 0) + 1,
      }),
      {},
    ) ?? {};
  return (
    <section
      className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
      aria-label="Conferência de planilha"
    >
      <div>
        <h2 className="font-semibold">Conferir planilha no Bling</h2>
        <p className="text-sm text-[var(--text-muted)]">
          CSV ou XLSX, até 5 MB e 2.000 linhas. A conferência apenas consulta a
          conta Bling conectada.
        </p>
      </div>
      <label className="block text-sm">
        Enviar planilha{" "}
        <input
          aria-label="Enviar planilha"
          type="file"
          accept=".csv,.xlsx"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
            event.target.value = "";
          }}
        />
      </label>
      {error && (
        <p role="alert" className="text-red-500">
          {error}
        </p>
      )}
      {sheet && (
        <div className="space-y-3">
          <label>
            Aba{" "}
            <select
              aria-label="Aba"
              value={sheetIndex}
              disabled={busy}
              onChange={(event) => {
                setSheetIndex(Number(event.target.value));
                setMapping({});
              }}
            >
              {preview?.sheets.map((value, index) => (
                <option key={index} value={index}>
                  {value.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-3">
            {(["sku", "gtin", "name"] as const).map((key) => (
              <label key={key}>
                {key === "name" ? "Nome" : key.toUpperCase()}{" "}
                <select
                  aria-label={`Coluna ${key}`}
                  disabled={busy}
                  value={mapping[key] ?? ""}
                  onChange={(event) =>
                    setMapping((old) => ({
                      ...old,
                      [key]:
                        event.target.value === ""
                          ? undefined
                          : Number(event.target.value),
                    }))
                  }
                >
                  <option value="">Não mapear</option>
                  {sheet.headers.map((header, index) => (
                    <option key={index} value={index}>
                      {header || `Coluna ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="text-sm">
            {sheet.rows.length} linhas. Mapeie pelo menos SKU ou GTIN;
            identificadores numéricos do XLSX exigem revisão como texto.
          </p>
          <div className="overflow-auto">
            <table>
              <thead>
                <tr>
                  {sheet.headers.map((header, i) => (
                    <th key={i}>{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sheet.rows.slice(0, 5).map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td className="px-2" key={j}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            disabled={
              busy || (mapping.sku === undefined && mapping.gtin === undefined)
            }
            onClick={() => void create()}
          >
            Criar conferência
          </button>
        </div>
      )}
      {runs.length > 0 && (
        <label className="block">
          Histórico de conferências{" "}
          <select
            aria-label="Conferência"
            value={selected}
            onChange={(event) => {
              stop();
              setSelected(event.target.value);
              setError("");
            }}
          >
            <option value="">Selecione</option>
            {runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.createdAt} — {run.results.length}/{run.inputs.length}
              </option>
            ))}
          </select>
        </label>
      )}
      {active && (
        <div className="space-y-3">
          <p>
            {active.results.length} de {active.inputs.length} linhas
            verificadas.{" "}
            {active.state === "complete"
              ? "Concluída."
              : "Pendente; pode retomar depois."}
          </p>
          <p className="text-sm">
            {Object.entries(totals)
              .map(([status, count]) => `${status}: ${count}`)
              .join(" · ")}
          </p>
          <div className="flex gap-4">
            {active.state === "pending" && !busy && (
              <button onClick={() => void resume()}>Retomar conferência</button>
            )}
            {busy && <button onClick={stop}>Pausar</button>}
            <button disabled={busy} onClick={() => void cancel()}>
              Cancelar conferência
            </button>
            <a
              href={assistantUrl(
                projectId,
                `/comparisons/${encodeURIComponent(active.id)}/export`,
              )}
            >
              Baixar CSV
            </a>
          </div>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {[
                    "Linha",
                    "SKU",
                    "GTIN",
                    "Nome",
                    "Situação",
                    "Duplicado",
                    "Produtos",
                    "Motivo",
                    "Consulta",
                  ].map((label) => (
                    <th key={label} className="p-2">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {active.results.map((row, index) => (
                  <tr key={index}>
                    <td>{row.row}</td>
                    <td>{row.sku}</td>
                    <td>{row.gtin}</td>
                    <td>{row.name}</td>
                    <td>{row.status}</td>
                    <td>{row.duplicate ? "Sim" : "Não"}</td>
                    <td>
                      {row.matches
                        .map(
                          (product) =>
                            `${product.sku ?? product.id} (${product.source})`,
                        )
                        .join(", ")}
                    </td>
                    <td>{row.reason}</td>
                    <td>{row.checkedAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export default ComparisonPanel;
