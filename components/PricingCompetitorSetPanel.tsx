"use client";

import {
  CircleMinus,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Chip, Panel } from "@/components/hud";
import { Button } from "@/components/ui";
import { money, shortDate } from "@/lib/utils";
import { subscribeToCompetitorWorkflowReturn } from "@/lib/pricing-competitor-panel-refresh";

export type PricingCompetitorSelectionData = {
  id: string;
  mlItemId: string;
  sellerId: string | null;
  catalogProductId: string | null;
  title: string | null;
  permalink: string | null;
  imageUrl: string | null;
  isActive: boolean;
  lastCapturedPrice: number | null;
  lastCapturedAt: string | null;
  lastCaptureStatus: string;
};

export type PricingCompetitorSetData = {
  rootProductId: string;
  rootProductName: string;
  status: string;
  lastRefreshedAt: string | null;
  version: string | null;
  hasSuccessfulRefresh: boolean;
  activeCount: number;
  capturedAverage: number | null;
  selections: PricingCompetitorSelectionData[];
};

type Props = {
  productId: string;
  productName: string;
  initialSet: PricingCompetitorSetData;
  onSetChange?: (competitorSet: PricingCompetitorSetData) => void;
  presentation?: "page" | "dialog";
};

export function PricingCompetitorSetPanel({
  productId,
  productName,
  initialSet,
  onSetChange,
  presentation = "page"
}: Props) {
  const [competitorSet, setCompetitorSet] = useState(initialSet);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [awaitingWorkflow, setAwaitingWorkflow] = useState<"select" | "refresh" | null>(null);
  const workflowVersion = useRef<string | null>(null);

  const applySet = useCallback((nextSet: PricingCompetitorSetData) => {
    setCompetitorSet(nextSet);
    onSetChange?.(nextSet);
  }, [onSetChange]);

  const reloadSet = useCallback(async () => {
    const response = await fetch(`/api/products/${encodeURIComponent(productId)}/ml-competitors`, {
      cache: "no-store"
    });
    const nextSet = await response.json();
    if (!response.ok) throw new Error(nextSet.error || "Nao foi possivel recarregar o conjunto.");
    applySet(nextSet);
    if (nextSet.version !== workflowVersion.current) setAwaitingWorkflow(null);
    return nextSet as PricingCompetitorSetData;
  }, [applySet, productId]);

  useEffect(() => {
    if (!awaitingWorkflow) return;
    return subscribeToCompetitorWorkflowReturn({
      windowTarget: window,
      documentTarget: document,
      getVisibilityState: () => document.visibilityState,
      onReturn: async () => {
        try {
          await reloadSet();
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : "Nao foi possivel recarregar o conjunto.");
        }
      }
    });
  }, [awaitingWorkflow, reloadSet]);

  async function openExtension(mode: "select" | "refresh") {
    setBusyAction(mode);
    setError("");
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(productId)}/ml-competitors/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode })
      });
      const data = await response.json();
      if (!response.ok || !data.searchUrl) {
        throw new Error(data.error || "Nao foi possivel abrir o Mercado Livre.");
      }
      workflowVersion.current = competitorSet.version;
      setAwaitingWorkflow(mode);
      window.open(data.searchUrl, "_blank", "noopener,noreferrer");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Nao foi possivel abrir o Mercado Livre.");
    } finally {
      setBusyAction(null);
    }
  }

  async function toggleSelection(selectionId: string, isActive: boolean) {
    setBusyAction(selectionId);
    setError("");
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(productId)}/ml-competitors`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ selectionId, isActive })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Nao foi possivel atualizar o concorrente.");

      await reloadSet();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Nao foi possivel atualizar o concorrente.");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <Panel className={
      presentation === "dialog"
        ? "overflow-visible rounded-none border-0"
        : "overflow-visible"
    }>
      <div className="flex flex-col gap-4 border-b p-4 lg:flex-row lg:items-center" style={{ borderColor: "var(--line)" }}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 text-base font-semibold" style={{ color: "var(--ink)" }}>{productName}</h3>
            <SetStatusChip status={competitorSet.status} activeCount={competitorSet.activeCount} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:flex sm:flex-wrap">
            <Metric label="Ativos" value={String(competitorSet.activeCount)} />
            <Metric label="Media capturada" value={money(competitorSet.capturedAverage)} />
            <Metric label="Ultima atualizacao" value={formatDate(competitorSet.lastRefreshedAt)} />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {competitorSet.activeCount > 0 && (
            <Button
              variant="secondary"
              className="min-w-[148px] flex-1 px-3 sm:flex-none"
              disabled={busyAction !== null}
              onClick={() => openExtension("refresh")}
            >
              {busyAction === "refresh" ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
              Atualizar cotações
            </Button>
          )}
          <Button
            className="min-w-[210px] flex-1 px-3 sm:flex-none"
            disabled={busyAction !== null}
            onClick={() => openExtension("select")}
          >
            {busyAction === "select" ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
            Vincular concorrentes no ML
          </Button>
        </div>
      </div>

      {error && (
        <p
          className="mx-4 mt-4 rounded-control px-3 py-2 text-sm font-medium"
          style={{
            background: "color-mix(in srgb, var(--danger) 12%, transparent)",
            color: "var(--danger)"
          }}
        >
          {error}
        </p>
      )}

      {competitorSet.selections.length ? (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs uppercase" style={{ color: "var(--muted)" }}>
                <tr>
                  <th className="w-[46%] px-4 py-3 font-medium">Anuncio</th>
                  <th className="w-[18%] px-4 py-3 font-medium">Preco</th>
                  <th className="w-[20%] px-4 py-3 font-medium">Captura</th>
                  <th className="w-[16%] px-4 py-3 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {competitorSet.selections.map((selection) => (
                  <SelectionRow
                    key={selection.id}
                    selection={selection}
                    busy={busyAction === selection.id}
                    onToggle={toggleSelection}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="divide-y md:hidden" style={{ borderColor: "var(--line)" }}>
            {competitorSet.selections.map((selection) => (
              <SelectionMobileRow
                key={selection.id}
                selection={selection}
                busy={busyAction === selection.id}
                onToggle={toggleSelection}
              />
            ))}
          </div>
        </>
      ) : (
        <p className="px-4 py-6 text-sm" style={{ color: "var(--muted)" }}>
          Nenhum concorrente vinculado.
        </p>
      )}
    </Panel>
  );
}

function SelectionRow({
  selection,
  busy,
  onToggle
}: {
  selection: PricingCompetitorSelectionData;
  busy: boolean;
  onToggle: (selectionId: string, isActive: boolean) => void;
}) {
  return (
    <tr className="border-t" style={{ borderColor: "var(--line)" }}>
      <td className="px-4 py-3">
        <ListingIdentity selection={selection} />
      </td>
      <td className="px-4 py-3 tabular-nums" style={{ color: "var(--ink)" }}>
        {money(selection.lastCapturedPrice)}
      </td>
      <td className="px-4 py-3 text-xs" style={{ color: "var(--muted)" }}>
        <div>{captureLabel(selection.lastCaptureStatus)}</div>
        <div className="mt-0.5">{formatDate(selection.lastCapturedAt)}</div>
      </td>
      <td className="px-4 py-3">
        <div className="flex items-center justify-end gap-2">
          <Chip tone={selection.isActive ? "ok" : "muted"}>
            {selection.isActive ? "Ativo" : "Inativo"}
          </Chip>
          <ToggleButton selection={selection} busy={busy} onToggle={onToggle} />
        </div>
      </td>
    </tr>
  );
}

function SelectionMobileRow({
  selection,
  busy,
  onToggle
}: {
  selection: PricingCompetitorSelectionData;
  busy: boolean;
  onToggle: (selectionId: string, isActive: boolean) => void;
}) {
  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <ListingIdentity selection={selection} />
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <Metric label="Preco" value={money(selection.lastCapturedPrice)} />
            <Metric label={captureLabel(selection.lastCaptureStatus)} value={formatDate(selection.lastCapturedAt)} />
          </div>
        </div>
        <ToggleButton selection={selection} busy={busy} onToggle={onToggle} />
      </div>
      <div className="mt-3">
        <Chip tone={selection.isActive ? "ok" : "muted"}>
          {selection.isActive ? "Ativo" : "Inativo"}
        </Chip>
      </div>
    </div>
  );
}

function ListingIdentity({ selection }: { selection: PricingCompetitorSelectionData }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {selection.imageUrl ? (
        <img
          src={selection.imageUrl}
          alt=""
          className="h-11 w-11 shrink-0 rounded-control border object-contain"
          style={{ borderColor: "var(--line)", background: "var(--panel-inset)" }}
        />
      ) : (
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control border text-[10px] font-bold"
          style={{ borderColor: "var(--line)", color: "var(--muted)", background: "var(--panel-inset)" }}
        >
          ML
        </div>
      )}
      <div className="min-w-0">
        <p className="line-clamp-2 font-medium leading-snug" style={{ color: "var(--ink)" }}>
          {selection.title || selection.mlItemId}
        </p>
        <div className="mt-1 flex items-center gap-2 text-xs" style={{ color: "var(--muted)" }}>
          <span className="truncate">{selection.mlItemId}</span>
          {selection.permalink && (
            <a
              href={selection.permalink}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-[color:var(--panel-inset)]"
              aria-label={`Abrir anuncio ${selection.mlItemId} no Mercado Livre`}
              title="Abrir anuncio no Mercado Livre"
            >
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function ToggleButton({
  selection,
  busy,
  onToggle
}: {
  selection: PricingCompetitorSelectionData;
  busy: boolean;
  onToggle: (selectionId: string, isActive: boolean) => void;
}) {
  const label = selection.isActive ? "Desativar concorrente" : "Reativar concorrente";
  return (
    <button
      type="button"
      className="focus-ring inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors hover:bg-[color:var(--panel-inset)] disabled:cursor-not-allowed disabled:opacity-60"
      style={{ borderColor: "var(--line)", color: selection.isActive ? "var(--danger)" : "var(--ok)" }}
      disabled={busy}
      onClick={() => onToggle(selection.id, !selection.isActive)}
      aria-label={label}
      title={label}
    >
      {busy ? <Loader2 size={16} className="animate-spin" /> : selection.isActive ? <CircleMinus size={16} /> : <RotateCcw size={16} />}
    </button>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <span style={{ color: "var(--muted)" }}>{label}</span>
      <strong className="ml-1 font-semibold tabular-nums" style={{ color: "var(--ink)" }}>{value}</strong>
    </div>
  );
}

function SetStatusChip({ status, activeCount }: { status: string; activeCount: number }) {
  if (!activeCount) return <Chip tone="warn">Sem concorrentes</Chip>;
  if (status === "stale") return <Chip tone="danger">Precisa revisar</Chip>;
  return <Chip tone="ok">Conjunto ativo</Chip>;
}

function captureLabel(status: string) {
  if (status === "unavailable") return "Indisponivel";
  if (status === "updated") return "Atualizado";
  if (status === "captured") return "Capturado";
  return "Sem atualizacao";
}

function formatDate(value: string | null) {
  return value ? shortDate(new Date(value)) : "Nunca";
}
