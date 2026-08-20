"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "@/components/ui";
import { Chip, Kicker, LaneBar, Panel } from "@/components/hud";
import { OpportunityResultsTable, type OpportunityResultRow } from "./OpportunityResultsTable";
import { CompetitivenessPanel } from "./CompetitivenessPanel";

export type OpportunityStudyView = {
  id: string;
  name: string;
  status: string;
  sourceFileName: string | null;
  createdAt: string;
  targetCount: number;
  manifest: Array<{ sourceCode: string; sampleOrder: number; stratum: string; sampleReason: string }>;
  items: OpportunityResultRow[];
};

function reasonLabel(value: string) {
  const labels: Record<string, string> = {
    "guaranteed brand and segment coverage": "Cobertura garantida de marca e segmento",
    "guaranteed brand coverage": "Cobertura garantida de marca",
    "guaranteed segment coverage": "Cobertura garantida de segmento",
    "proportional stratum allocation": "Alocação proporcional do estrato"
  };
  return labels[value] ?? value;
}

export function OpportunityWorkbench({ studies }: { studies: OpportunityStudyView[] }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(studies[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showReopen, setShowReopen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [reopenConfirmed, setReopenConfirmed] = useState(false);
  const [reopenOperationId, setReopenOperationId] = useState<string | null>(null);
  const selected = studies.find((study) => study.id === selectedId) ?? studies[0] ?? null;
  const confirmedPhotos = selected?.items.filter((item) => item.photoStatus === "confirmed").length ?? 0;
  const nextRunnable = useMemo(() => selected?.items.find((item) =>
    item.photoStatus === "confirmed" && item.hasProfile && (!item.researchStatus || ["pending", "retryable", "error"].includes(item.researchStatus))
  ) ?? null, [selected]);

  async function upload(form: FormData) {
    setBusy(true);
    setMessage(null);
    setError(null);
    form.set("targetCount", "30");
    try {
      const response = await fetch("/api/opportunities/studies", { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Falha ao criar estudo.");
      if (typeof body.batchId === "string") setSelectedId(body.batchId);
      setMessage("Estudo criado com amostra fixa de 30 produtos.");
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Falha ao criar estudo.");
    } finally {
      setBusy(false);
    }
  }

  async function runNext() {
    if (!selected || !nextRunnable) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const response = await fetch(`/api/opportunities/studies/${selected.id}/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemId: nextRunnable.id })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Falha ao executar pesquisa.");
      setMessage(`Pesquisa de ${nextRunnable.product} enviada para revisão.`);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Falha ao executar pesquisa.");
    } finally {
      setBusy(false);
    }
  }

  async function completeStudy() {
    if (!selected || selected.status !== "review") return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const response = await fetch(`/api/opportunities/studies/${selected.id}/report`, { method: "POST" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const issues = Array.isArray(body.issues)
          ? body.issues.filter((issue: unknown): issue is string => typeof issue === "string").slice(0, 30)
          : [];
        throw new Error([body.error || "Falha ao concluir análise.", ...issues].join(" "));
      }
      setMessage("Análise concluída. O relatório CSV está disponível para download.");
      router.refresh();
    } catch (completionError) {
      setError(completionError instanceof Error ? completionError.message : "Falha ao concluir análise.");
    } finally {
      setBusy(false);
    }
  }

  async function reopenStudy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = reopenReason.trim().replace(/\s+/g, " ");
    if (!selected || selected.status !== "completed" || !reopenConfirmed || !reopenOperationId ||
      reason.length < 10 || reason.length > 500) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const response = await fetch(`/api/opportunities/studies/${selected.id}/reopen`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason, operationId: reopenOperationId })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Falha ao reabrir análise.");
      setMessage("Análise reaberta. As decisões derivadas foram invalidadas para nova revisão.");
      setShowReopen(false);
      setReopenReason("");
      setReopenConfirmed(false);
      setReopenOperationId(null);
      router.refresh();
    } catch (reopenError) {
      setError(reopenError instanceof Error ? reopenError.message : "Falha ao reabrir análise.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Panel variant="showcase" className="p-5">
        <Kicker>Novo estudo</Kicker>
        <form className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end" onSubmit={(event) => { event.preventDefault(); void upload(new FormData(event.currentTarget)); }}>
          <label className="text-sm font-medium">Nome do estudo<Input name="name" className="mt-1" placeholder="Ex.: Catálogo verão" /></label>
          <label className="text-sm font-medium">Catálogo CSV<Input name="csv" type="file" required accept=".csv,text/csv" className="mt-1 file:mr-3" /></label>
          <label className="text-sm font-medium">Catálogo PDF<Input name="pdf" type="file" required accept="application/pdf,.pdf" className="mt-1 file:mr-3" /></label>
          <Button type="submit" disabled={busy}>{busy ? "Processando…" : "Criar amostra de 30"}</Button>
        </form>
        <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>Os arquivos são enviados ao armazenamento privado; a interface mostra somente dados derivados e evidências autorizadas.</p>
        {message && <p role="status" className="mt-3 text-sm" style={{ color: "var(--green-text)" }}>{message}</p>}
        {error && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--danger)" }}>{error}</p>}
      </Panel>

      {selected ? <>
        <Panel className="p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <label className="min-w-64 text-sm font-medium">Estudo<Select value={selected.id} onChange={(event) => { setSelectedId(event.target.value); setShowReopen(false); setReopenOperationId(null); }} className="mt-1">{studies.map((study) => <option key={study.id} value={study.id}>{study.name} · {new Date(study.createdAt).toLocaleDateString("pt-BR")}</option>)}</Select></label>
            <div className="flex flex-wrap items-center gap-2"><Chip tone="info">{selected.status}</Chip><Chip tone="muted">{selected.sourceFileName ?? "Arquivo ausente"}</Chip><Button type="button" onClick={() => void runNext()} disabled={busy || !nextRunnable || selected.status === "completed"}>Executar pesquisa</Button>{selected.status === "review" && <Button type="button" variant="secondary" onClick={() => void completeStudy()} disabled={busy}>Concluir análise</Button>}{selected.status === "completed" && <Button type="button" variant="secondary" onClick={() => { setShowReopen((visible) => { const next = !visible; setReopenOperationId(next ? crypto.randomUUID() : null); return next; }); }} disabled={busy}>{showReopen ? "Cancelar reabertura" : "Reabrir análise"}</Button>}</div>
          </div>
          {selected.status === "completed" && showReopen && (
            <form className="mt-4 space-y-3 rounded-control border p-4" style={{ borderColor: "var(--line)" }} onSubmit={(event) => void reopenStudy(event)}>
              <label className="block text-sm font-semibold">Motivo da reabertura
                <textarea name="reopenReason" minLength={10} maxLength={500} required value={reopenReason} onChange={(event) => setReopenReason(event.target.value)} className="focus-ring mt-1 min-h-24 w-full rounded-control border px-3 py-2 text-sm" style={{ borderColor: "var(--line)", background: "var(--panel-inset)" }} />
              </label>
              <label className="flex items-start gap-2 text-sm"><input name="reopenConfirmed" type="checkbox" checked={reopenConfirmed} onChange={(event) => setReopenConfirmed(event.target.checked)} /> <span>Confirmo que a reabertura revoga o CSV atual e limpa as decisões derivadas.</span></label>
              <Button type="submit" disabled={busy || !reopenConfirmed || reopenReason.trim().length < 10 || reopenReason.trim().length > 500}>Confirmar reabertura</Button>
            </form>
          )}
          <div className="mt-4"><LaneBar label="Fotos" pct={Math.round((confirmedPhotos / Math.max(selected.targetCount, 1)) * 100)} /><p className="mt-2 text-xs" style={{ color: "var(--muted)" }}><strong style={{ color: "var(--ink)" }}>Fotos confirmadas:</strong> {confirmedPhotos} de {selected.targetCount}. {nextRunnable ? `Próximo item pronto: ${nextRunnable.product}.` : "Nenhum item pronto para pesquisa; confira as pendências abaixo."}</p></div>
        </Panel>

        <Panel className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><Kicker>Amostragem</Kicker><h2 className="mt-1 text-lg font-semibold">Manifesto da amostra de 30</h2></div><Chip tone={selected.manifest.length === 30 ? "ok" : "warn"}>{selected.manifest.length} de 30</Chip></div>
          <div className="mt-4 max-h-72 overflow-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead style={{ color: "var(--muted)" }}><tr><th className="pb-2">Ordem</th><th className="pb-2">Código</th><th className="pb-2">Estrato</th><th className="pb-2">Motivo</th></tr></thead><tbody>{selected.manifest.map((entry) => <tr key={`${entry.sampleOrder}-${entry.sourceCode}`} className="border-t" style={{ borderColor: "var(--line)" }}><td className="py-2 tabular-nums">{entry.sampleOrder}</td><td className="py-2 font-medium">{entry.sourceCode || "Ausente"}</td><td className="py-2">{entry.stratum || "Ausente"}</td><td className="py-2">{reasonLabel(entry.sampleReason) || "Ausente"}</td></tr>)}</tbody></table></div>
        </Panel>

        <OpportunityResultsTable rows={selected.items} studyId={selected.id} studyStatus={selected.status} />

        <CompetitivenessPanel studyId={selected.id} />
      </> : <Panel className="p-8 text-center"><p className="font-medium">Nenhum estudo de oportunidades neste projeto.</p><p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Envie o CSV e o PDF para criar a primeira amostra de 30.</p></Panel>}
    </div>
  );
}
