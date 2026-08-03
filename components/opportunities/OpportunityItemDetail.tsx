"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent, type Ref } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { Chip, Kicker, Panel } from "@/components/hud";
import { PdfPhotoCropper } from "./PdfPhotoCropper";
import { parseCurrentOpportunityDecisionAudit } from "@/lib/opportunities/decision-audit";
import type { ApparelOpportunityProfile, ProfileFeature } from "@/lib/opportunities/profile";
import { opportunityReasonLabel, parseOpportunityReasonCodes } from "@/lib/opportunities/reason-labels";

type Comparable = {
  id: string;
  permalink: string;
  title: string;
  price: number | null;
  included: boolean | null;
  inclusionReasons: string | null;
  exclusionReasons: string | null;
  comparisonConfidence: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  capturedAt: string;
  autoDecision?: {
    included: boolean | null;
    comparisonConfidence: string;
    primaryReason: string;
    reasons: Array<{ code: string; message: string }>;
  };
  manualDecision?: {
    included: boolean;
    reason: string | null;
    reviewedByEmail: string;
    reviewedAt: string;
  } | null;
};

type OpportunityDetail = {
  id: string;
  batchId: string;
  batchName: string;
  batchStatus: string;
  product: string;
  sourceCode: string | null;
  sourcePage: number | null;
  photoStatus: string | null;
  currentPhotoEvidenceHash: string | null;
  catalogProfile: ApparelOpportunityProfile;
  profile: ApparelOpportunityProfile;
  profileConfirmationHash: string | null;
  categoryId: string | null;
  categoryStatus: string | null;
  demandLevel: string | null;
  competitionLevel: string | null;
  priceEvidenceJson: string | null;
  evidenceConfidence: string | null;
  conclusion: string | null;
  conclusionReasons: string | null;
  researchStatus: string | null;
  researchError: string | null;
  analyzedAt: string | null;
  queries: Array<{ id: string; queryText: string; purpose: string; status: string; error: string | null }>;
  comparables: Comparable[];
  evidences: Array<{ id: string; source: string; evidenceKey: string; capturedAt: string; staleAt: string | null }>;
};

type EvidenceDetailState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | {
    status: "loaded";
    detail: {
      source: string;
      url: string | null;
      capturedAt: string;
      staleAt: string | null;
      contentHash: string;
      payload: unknown;
    };
  };

const conclusionLabels: Record<string, string> = {
  investigate_first: "Investigar primeiro",
  small_batch_test: "Testar lote pequeno",
  request_information: "Pedir mais informações",
  do_not_prioritize: "Não priorizar agora",
  inconclusive: "Análise inconclusiva"
};
const valueLabels: Record<string, string> = {
  strong: "Forte", moderate: "Moderada", insufficient: "Insuficiente",
  low: "Baixa", medium: "Média", high: "Alta", unavailable: "Ausente",
  confirmed: "Confirmada", ambiguous: "Ambígua", pending: "Pendente",
  running: "Em andamento", review: "Em revisão", completed: "Concluída",
  retryable: "Nova tentativa necessária", error: "Erro"
};

function display(value: string | null) {
  return value ? valueLabels[value] ?? value : "Pendente";
}

function translatedReasons(raw: string | null): string[] {
  return parseOpportunityReasonCodes(raw).map(opportunityReasonLabel);
}

function decisionLabel(included: boolean | null) {
  return included === true ? "Incluir" : included === false ? "Excluir" : "Revisão necessária";
}

function evidenceSourceLabel(source: string) {
  const labels: Readonly<Record<string, string>> = {
    ml_official: "Mercado Livre oficial",
    public_page: "Página pública capturada",
    catalog: "Catálogo",
    photo_observation: "Observação da foto",
    human_decision: "Decisão humana",
    human_correction: "Correção humana"
  };
  return labels[source] ?? `Fonte registrada: ${source}`;
}

function priceSummary(raw: string | null) {
  try {
    const parsed = JSON.parse(raw ?? "null") as { min?: number | null; median?: number | null; max?: number | null } | null;
    if (!parsed) return "Ausente";
    const money = (value: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
    const entries = [["Mín.", parsed.min], ["Mediana", parsed.median], ["Máx.", parsed.max]].flatMap(([label, value]) => typeof value === "number" && Number.isFinite(value) ? [`${label} ${money(value)}`] : []);
    return entries.length ? entries.join(" · ") : "Ausente";
  } catch {
    return "Ausente";
  }
}

function nextAction(item: OpportunityDetail) {
  if (item.photoStatus !== "confirmed") return "Confirmar o recorte da foto do catálogo.";
  if (!item.profileConfirmationHash) return "Revisar e confirmar o perfil pesquisado.";
  if (!item.researchStatus || ["pending", "retryable", "error"].includes(item.researchStatus)) return "Executar a pesquisa oficial.";
  if (item.researchStatus === "running") return "Aguardar o término da pesquisa.";
  if (item.comparables.some((row) => row.included === null)) return "Revisar os comparáveis pendentes.";
  if (!item.conclusion) return "Revisar a evidência antes de concluir.";
  return "Decisão documentada; validar a ação comercial fora deste piloto.";
}

function Facts({ profile }: { profile: ApparelOpportunityProfile }) {
  const values = [
    ["Código", profile.productCode], ["Marca", profile.brand], ["Peça", profile.garmentType],
    ["Público", profile.audience], ["Tecido / linha", profile.fabricLine],
    ["Tamanhos", profile.sizes.join(", ")], ["Cores", profile.colors.join(", ")]
  ];
  return <dl className="grid gap-3 sm:grid-cols-2">{values.map(([label, value]) => <div key={label}><dt className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--muted)" }}>{label}</dt><dd className="mt-1 text-sm">{value || "Ausente"}</dd></div>)}</dl>;
}

function ComparableColumn({
  title,
  rows,
  tone,
  busy,
  reasons,
  rawData,
  editable,
  firstRowRef,
  emptyLabel = "Nenhum comparável.",
  onReason,
  onReview
}: {
  title: string;
  rows: Comparable[];
  tone: "ok" | "danger" | "muted";
  busy: string | null;
  reasons: Record<string, string>;
  rawData: Record<string, unknown> | null;
  editable: boolean;
  firstRowRef?: Ref<HTMLElement>;
  emptyLabel?: string;
  onReason: (id: string, reason: string) => void;
  onReview: (id: string, included: boolean) => void;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="font-semibold">{title}</h3>
        <Chip tone={tone}>{rows.length}</Chip>
      </div>
      <div className="space-y-3">
        {rows.length === 0 && <p className="text-sm" style={{ color: "var(--muted)" }}>{emptyLabel}</p>}
        {rows.map((row, index) => (
          <article key={row.id} ref={index === 0 ? firstRowRef : undefined} tabIndex={index === 0 && firstRowRef ? -1 : undefined} className="focus-ring rounded-control border p-3" style={{ borderColor: "var(--line)", background: "var(--panel-inset)" }}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <a href={row.permalink} target="_blank" rel="noreferrer" className="focus-ring rounded font-medium hover:underline">
                  {row.title} <ExternalLink size={13} className="inline" aria-hidden />
                </a>
                <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
                  {row.price == null ? "Preço ausente" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(row.price)} · Capturado em {new Date(row.capturedAt).toLocaleString("pt-BR")}
                </p>
              </div>
              <Chip tone={tone}>{row.included === true ? "Incluído" : row.included === false ? "Excluído" : "Pendente"}</Chip>
            </div>
            <div className="mt-3 space-y-2 rounded-control border p-2 text-xs" style={{ borderColor: "var(--line)" }}>
              <p><strong>Decisão automática:</strong> {row.autoDecision ? decisionLabel(row.autoDecision.included) : "Indisponível"}</p>
              {row.autoDecision?.reasons.map((reason) => <p key={reason.code} style={{ color: "var(--muted)" }}>{reason.message}</p>)}
              <p><strong>Decisão manual:</strong> {row.manualDecision ? decisionLabel(row.manualDecision.included) : "Não registrada"}</p>
              {row.manualDecision && (
                <p style={{ color: "var(--muted)" }}>
                  {row.manualDecision.reason ?? "Motivo ausente"} · Revisado por {row.manualDecision.reviewedByEmail} em {new Date(row.manualDecision.reviewedAt).toLocaleString("pt-BR")}
                </p>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Input aria-label={`Motivo da revisão de ${row.title}`} value={reasons[row.id] ?? ""} disabled={!editable} onChange={(event) => onReason(row.id, event.target.value)} placeholder="Motivo da inclusão ou exclusão" className="min-w-64 flex-1" />
              <Button type="button" variant="secondary" disabled={!editable || busy === row.id} onClick={() => onReview(row.id, true)}>Incluir</Button>
              <Button type="button" variant="ghost" disabled={!editable || busy === row.id} onClick={() => onReview(row.id, false)}>Excluir</Button>
            </div>
            {rawData && (
              <details className="mt-3">
                <summary className="focus-ring cursor-pointer rounded text-xs font-semibold">Dados brutos sanitizados</summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-xs" style={{ color: "var(--muted)" }}>{JSON.stringify(rawData[row.id] ?? null, null, 2)}</pre>
              </details>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function OpportunityItemDetail({ item }: { item: OpportunityDetail }) {
  const router = useRouter();
  const firstPendingRef = useRef<HTMLElement>(null);
  const finalistOperationIdRef = useRef<string | null>(null);
  const [profile, setProfile] = useState(item.profile);
  const [photoConfirmed, setPhotoConfirmed] = useState(item.photoStatus === "confirmed");
  const [replacingPhoto, setReplacingPhoto] = useState(false);
  const [photoEvidenceHash, setPhotoEvidenceHash] = useState(item.currentPhotoEvidenceHash);
  const [comparables, setComparables] = useState(item.comparables);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [rawData, setRawData] = useState<Record<string, unknown> | null>(null);
  const [evidenceDetails, setEvidenceDetails] = useState<Record<string, EvidenceDetailState>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [finalistError, setFinalistError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState(item.categoryId);
  const [categoryStatus, setCategoryStatus] = useState(item.categoryStatus);
  const [categoryCorrection, setCategoryCorrection] = useState("");
  const editable = item.batchStatus !== "completed";
  const hasProfileConfirmation = Boolean(item.profileConfirmationHash);
  const currentDecision = parseCurrentOpportunityDecisionAudit(item.conclusion, item.conclusionReasons);
  const finalistReady = item.batchStatus === "completed" && hasProfileConfirmation && Boolean(currentDecision);
  const finalistDisabled = busy !== null || !finalistReady;
  const catalogFacts = profile.features.filter((feature) => feature.source === "catalog");
  const photoObservations = profile.features.filter((feature): feature is ProfileFeature => feature.source === "photo_observation");
  const grouped = useMemo(() => ({
    included: comparables.filter((row) => row.included === true),
    excluded: comparables.filter((row) => row.included === false),
    pending: comparables.filter((row) => row.included === null)
  }), [comparables]);

  async function request(path: string, init: RequestInit) {
    const response = await fetch(path, init);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "A operação não pôde ser concluída.");
    return body;
  }

  async function suggestProfile() {
    setBusy("suggest"); setMessage(null);
    try {
      const body = await request(`/api/opportunities/items/${item.id}/profile`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "suggest" }) });
      setProfile(body.profile);
      setPhotoEvidenceHash(body.photoEvidenceHash);
      setMessage("Observações visuais sugeridas; revise antes de confirmar.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha na sugestão."); }
    finally { setBusy(null); }
  }

  async function confirmProfile() {
    setBusy("profile"); setMessage(null);
    try {
      const hasObservations = profile.features.some((feature) => feature.source === "photo_observation");
      const body = { action: "confirm", profile, ...(hasObservations ? { photoEvidenceHash } : {}) };
      await request(`/api/opportunities/items/${item.id}/profile`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      setMessage("Perfil confirmado e consultas de pesquisa registradas.");
      router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao confirmar perfil."); }
    finally { setBusy(null); }
  }

  function updatePhotoObservation(index: number, patch: Partial<ProfileFeature>) {
    setProfile((current) => {
      const catalog = current.features.filter((feature) => feature.source === "catalog");
      const observations = current.features.filter((feature): feature is ProfileFeature => feature.source === "photo_observation");
      observations[index] = { ...observations[index], ...patch };
      return { ...current, features: [...catalog, ...observations] };
    });
  }

  function removePhotoObservation(index: number) {
    setProfile((current) => {
      const catalog = current.features.filter((feature) => feature.source === "catalog");
      const observations = current.features.filter((feature): feature is ProfileFeature => feature.source === "photo_observation");
      return { ...current, features: [...catalog, ...observations.filter((_, candidate) => candidate !== index)] };
    });
  }

  function addPhotoObservation() {
    setProfile((current) => ({
      ...current,
      features: [...current.features, {
        key: "visible_detail",
        value: "",
        source: "photo_observation",
        confidence: "low"
      }]
    }));
  }

  async function submitCategory(action: "confirm" | "correct") {
    const nextCategoryId = action === "confirm" ? categoryId : categoryCorrection.trim();
    if (!nextCategoryId || !/^MLB\d+$/.test(nextCategoryId)) {
      setMessage("Informe uma categoria no formato MLB seguido de dígitos.");
      return;
    }
    setBusy("category"); setMessage(null);
    try {
      const body = await request(`/api/opportunities/items/${item.id}/category`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, categoryId: nextCategoryId })
      });
      setCategoryId(body.categoryId);
      setCategoryStatus(body.categoryStatus);
      setCategoryCorrection("");
      setMessage(action === "confirm" ? "Categoria atual confirmada na trilha de evidências." : "Categoria corrigida; execute uma nova pesquisa.");
      router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao registrar categoria."); }
    finally { setBusy(null); }
  }

  async function runResearch() {
    setBusy("run"); setMessage(null);
    try {
      await request(`/api/opportunities/studies/${item.batchId}/run`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itemId: item.id }) });
      setMessage("Pesquisa oficial concluída ou encaminhada para revisão.");
      router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha na pesquisa."); }
    finally { setBusy(null); }
  }

  async function openCapture() {
    setBusy("capture"); setMessage(null);
    try {
      const body = await request(`/api/opportunities/items/${item.id}/browser-session`, { method: "POST" });
      window.open(body.searchUrl, "_blank", "noopener,noreferrer");
      setMessage("Captura aberta em uma nova aba; mantenha a extensão administrativa ativa.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao abrir captura."); }
    finally { setBusy(null); }
  }

  async function review(comparableId: string, included: boolean) {
    const reason = reasons[comparableId]?.trim();
    if (!reason) { setMessage("Escreva um motivo significativo antes de revisar o comparável."); return; }
    setBusy(comparableId); setMessage(null);
    try {
      const body = await request(`/api/opportunities/items/${item.id}/comparables`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ comparableId, included, reason }) });
      setComparables((rows) => rows.map((row) => row.id === comparableId ? {
        ...row,
        included,
        inclusionReasons: included ? reason : null,
        exclusionReasons: included ? null : reason,
        reviewedByEmail: body.comparable.reviewedByEmail,
        reviewedAt: body.comparable.reviewedAt,
        manualDecision: {
          included,
          reason,
          reviewedByEmail: body.comparable.reviewedByEmail,
          reviewedAt: body.comparable.reviewedAt
        }
      } : row));
      setMessage("Revisão registrada na trilha de evidências.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao revisar comparável."); }
    finally { setBusy(null); }
  }

  async function loadRawData() {
    setBusy("raw"); setMessage(null);
    try {
      const body = await request(`/api/opportunities/items/${item.id}/comparables?includeRawData=true`, { method: "GET" });
      setRawData(Object.fromEntries((body.comparables ?? []).map((row: { id: string; rawData?: unknown }) => [row.id, row.rawData ?? null])));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao carregar dados brutos."); }
    finally { setBusy(null); }
  }

  async function loadEvidenceDetail(evidenceId: string) {
    setEvidenceDetails((current) => ({ ...current, [evidenceId]: { status: "loading" } }));
    try {
      const body = await request(`/api/opportunities/items/${item.id}/evidence/${evidenceId}`, { method: "GET" });
      setEvidenceDetails((current) => ({
        ...current,
        [evidenceId]: { status: "loaded", detail: body.evidence }
      }));
    } catch (error) {
      setEvidenceDetails((current) => ({
        ...current,
        [evidenceId]: {
          status: "error",
          error: error instanceof Error ? error.message : "Falha ao carregar os dados brutos sanitizados."
        }
      }));
    }
  }

  async function promoteFinalist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!finalistReady) {
      setFinalistError(hasProfileConfirmation
        ? "Conclua o estudo com uma decisão pilot-v1 atual antes de promover o produto."
        : "Confirme o perfil antes de promover o produto.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    const cost = Number(value("cost"));
    const minimumPrice = value("minimumPrice");
    const initialStock = Number(value("initialStock"));
    const weight = value("weight");
    const manualReason = value("manualReason").replace(/\s+/gu, " ");
    const manualSelection = item.conclusion !== "investigate_first";
    if (manualSelection && (manualReason.length < 10 || manualReason.length > 500)) {
      setFinalistError("Explique a escolha manual em um motivo entre 10 e 500 caracteres.");
      return;
    }
    const dimensionValues = {
      height: value("height"),
      width: value("width"),
      length: value("length")
    };
    const hasAnyDimension = Object.values(dimensionValues).some(Boolean);
    const hasEveryDimension = Object.values(dimensionValues).every(Boolean);
    if (hasAnyDimension && !hasEveryDimension) {
      setFinalistError("Preencha as três dimensões da embalagem ou deixe todas vazias.");
      return;
    }
    const operationId = finalistOperationIdRef.current ?? crypto.randomUUID();
    finalistOperationIdRef.current = operationId;
    const payload = {
      cost,
      operationId,
      ...(manualSelection ? { manualReason } : {}),
      ...(minimumPrice ? { minimumPrice: Number(minimumPrice) } : {}),
      initialStock,
      ...(weight ? { weight: Number(weight) } : {}),
      ...(hasEveryDimension ? {
        dimensions: {
          height: Number(dimensionValues.height),
          width: Number(dimensionValues.width),
          length: Number(dimensionValues.length)
        }
      } : {})
    };
    setBusy("finalist");
    setFinalistError(null);
    try {
      const body = await request(`/api/opportunities/items/${item.id}/finalist`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (typeof body.pricingUrl !== "string" || !body.pricingUrl.startsWith("/precificacao?")) {
        throw new Error("A promoção não retornou o destino oficial de precificação.");
      }
      router.push(body.pricingUrl);
    } catch (error) {
      setFinalistError(error instanceof Error ? error.message : "Falha ao promover o finalista.");
    } finally {
      setBusy(null);
    }
  }

  function focusFirstPending() {
    const firstPending = firstPendingRef.current;
    if (!firstPending) {
      setMessage("Nenhum comparável pendente para revisar.");
      return;
    }
    firstPending.scrollIntoView({ behavior: "smooth", block: "center" });
    firstPending.focus({ preventScroll: true });
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4"><div><Link href="/oportunidades" className="focus-ring rounded text-sm hover:underline" style={{ color: "var(--green-text)" }}>← Voltar para oportunidades</Link><Kicker className="mt-4">{item.batchName}</Kicker><h1 className="mt-1 font-serif text-3xl">{item.product}</h1><p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{item.sourceCode ? `Código ${item.sourceCode}` : "Código ausente"} · {item.sourcePage ? `Página ${item.sourcePage}` : "Página ausente"}</p></div><div className="flex flex-wrap gap-2"><Chip tone="info">Pesquisa {display(item.researchStatus)}</Chip><Chip tone={item.evidenceConfidence === "high" ? "ok" : item.evidenceConfidence === "medium" ? "warn" : "muted"}>Confiança {display(item.evidenceConfidence)}</Chip></div></header>

      {message && <Panel className="p-3"><p role="status" className="text-sm">{message}</p></Panel>}

      <div className="grid gap-6 xl:grid-cols-[minmax(300px,.8fr)_minmax(0,1.2fr)]">
        <Panel className="p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Foto do produto</h2>{photoConfirmed && editable && <Button type="button" variant="secondary" onClick={() => setReplacingPhoto((value) => !value)}>{replacingPhoto ? "Cancelar substituição" : "Substituir recorte"}</Button>}</div>{photoConfirmed && !replacingPhoto ? <img src={`/api/opportunities/items/${item.id}/photo`} alt={`Recorte confirmado de ${item.product}`} className="mt-4 max-h-[520px] w-full rounded-control object-contain" style={{ background: "var(--panel-inset)" }} /> : editable ? <div className="mt-4"><PdfPhotoCropper studyId={item.batchId} itemId={item.id} sourcePage={item.sourcePage ?? 1} initialPhotoUrl={photoConfirmed ? `/api/opportunities/items/${item.id}/photo` : null} onConfirmed={() => { setPhotoConfirmed(true); setReplacingPhoto(false); setProfile(item.catalogProfile); setPhotoEvidenceHash(null); router.refresh(); }} /></div> : null}<p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>Status da foto: {photoConfirmed ? "Confirmada" : display(item.photoStatus)}. A imagem é servida por rota privada e não expõe o caminho do armazenamento.</p></Panel>
        <div className="space-y-6"><Panel className="p-5"><h2 className="text-lg font-semibold">Fatos do catálogo</h2><div className="mt-4"><Facts profile={item.catalogProfile} /></div><div className="mt-4 space-y-1">{catalogFacts.length ? catalogFacts.map((feature, index) => <p key={`${feature.value}-${index}`} className="text-sm">• {feature.value}</p>) : <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum fato adicional informado.</p>}</div></Panel><Panel className="p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Observações da foto</h2><div className="flex gap-2"><Button type="button" variant="ghost" onClick={addPhotoObservation} disabled={busy !== null || !editable}>Adicionar observação</Button><Button type="button" variant="secondary" onClick={() => void suggestProfile()} disabled={busy !== null || item.photoStatus !== "confirmed" || !editable}>Sugerir observações</Button></div></div><div className="mt-3 space-y-3">{photoObservations.length ? photoObservations.map((feature, index) => <div key={`${index}-${feature.key}`} className="grid gap-2 rounded-control border p-3 sm:grid-cols-[minmax(130px,.7fr)_minmax(180px,1.5fr)_minmax(120px,.6fr)_auto]" style={{ borderColor: "var(--line)" }}><Select aria-label={`Tipo da observação ${index + 1}`} value={feature.key} disabled={!editable} onChange={(event) => updatePhotoObservation(index, { key: event.target.value as ProfileFeature["key"] })}><option value="silhouette">Modelagem</option><option value="length">Comprimento</option><option value="neckline">Decote</option><option value="waist">Cintura</option><option value="pocket">Bolso</option><option value="visible_detail">Detalhe visível</option></Select><Input aria-label={`Valor da observação ${index + 1}`} value={feature.value} maxLength={120} disabled={!editable} onChange={(event) => updatePhotoObservation(index, { value: event.target.value })} /><Select aria-label={`Confiança da observação ${index + 1}`} value={feature.confidence} disabled={!editable} onChange={(event) => updatePhotoObservation(index, { confidence: event.target.value as ProfileFeature["confidence"] })}><option value="high">Alta</option><option value="medium">Média</option><option value="low">Baixa</option></Select><Button type="button" variant="ghost" disabled={!editable} onClick={() => removePhotoObservation(index)}>Remover</Button></div>) : <p className="text-sm" style={{ color: "var(--muted)" }}>Ausente — nenhuma observação visual confirmada.</p>}</div></Panel></div>
      </div>

      <Panel className="p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Perfil pesquisado</h2><p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Fatos do catálogo são imutáveis; observações visuais permanecem identificadas pela fonte.</p></div><Button type="button" onClick={() => void confirmProfile()} disabled={busy !== null || !editable}>Confirmar perfil</Button></div><div className="mt-4"><Facts profile={profile} /></div><div className="mt-4"><p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--muted)" }}>Consultas</p>{item.queries.length ? <ul className="mt-2 space-y-2">{item.queries.map((query) => <li key={query.id} className="text-sm"><Chip tone={query.status === "completed" ? "ok" : query.status === "error" ? "danger" : "muted"}>{display(query.status)}</Chip> <span className="ml-2">{query.queryText}</span><span className="ml-2 text-xs" style={{ color: "var(--muted)" }}>({query.purpose})</span>{query.error && <span className="ml-2 text-xs" style={{ color: "var(--danger)" }}>{query.error}</span>}</li>)}</ul> : <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>Pendente — confirme o perfil para gerar de 3 a 5 consultas.</p>}</div></Panel>

      <Panel className="p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">Categoria Mercado Livre</h2><p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Sugestão atual: <strong>{categoryId ?? "Ausente"}</strong> · {display(categoryStatus)}</p><p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Correções são aceitas somente após validação no endpoint oficial de categorias e exigem nova pesquisa.</p></div><Button type="button" variant="secondary" disabled={busy !== null || !editable || !categoryId} onClick={() => void submitCategory("confirm")}>Confirmar categoria atual</Button></div><div className="mt-4 flex flex-wrap items-end gap-3"><label className="min-w-64 flex-1 text-sm font-semibold">ID corrigido<Input name="categoryId" className="mt-1" pattern="MLB[0-9]+" placeholder="MLB123456" value={categoryCorrection} disabled={!editable} onChange={(event) => setCategoryCorrection(event.target.value.toUpperCase())} /></label><Button type="button" disabled={busy !== null || !editable} onClick={() => void submitCategory("correct")}>Corrigir categoria</Button></div></Panel>

      <Panel className="p-5"><div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4"><div><p className="text-xs font-bold uppercase" style={{ color: "var(--muted)" }}>Demanda</p><p className="mt-1 font-semibold">{display(item.demandLevel)}</p></div><div><p className="text-xs font-bold uppercase" style={{ color: "var(--muted)" }}>Concorrência</p><p className="mt-1 font-semibold">{display(item.competitionLevel)}</p></div><div><p className="text-xs font-bold uppercase" style={{ color: "var(--muted)" }}>Preço observado</p><p className="mt-1 font-semibold">{priceSummary(item.priceEvidenceJson)}</p></div><div><p className="text-xs font-bold uppercase" style={{ color: "var(--muted)" }}>Decisão</p><p className="mt-1 font-semibold">{item.conclusion ? conclusionLabels[item.conclusion] ?? item.conclusion : "Análise inconclusiva"}</p></div></div><div className="mt-5"><h2 className="text-lg font-semibold">Justificativas</h2>{translatedReasons(item.conclusionReasons).length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{translatedReasons(item.conclusionReasons).map((reason) => <li key={reason}>{reason}</li>)}</ul> : <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>Pendente — a pesquisa ainda não registrou justificativas.</p>}</div></Panel>

      <Panel className="p-5">
        <div>
          <h2 className="text-lg font-semibold">Promover para precificação oficial</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Esta promoção registra o produto como finalista, mas não é uma aprovação financeira. Custos, frete, taxas e preço final serão revisados na etapa oficial de precificação.
          </p>
        </div>
        <form className="mt-5 space-y-4" onSubmit={(event) => void promoteFinalist(event)} aria-busy={busy === "finalist"}>
          {!hasProfileConfirmation && <p role="status" className="text-sm" style={{ color: "var(--warn)" }}>Confirme o perfil antes de promover o produto.</p>}
          {hasProfileConfirmation && !finalistReady && <p role="status" className="text-sm" style={{ color: "var(--warn)" }}>Conclua o estudo com uma decisão pilot-v1 atual antes de promover o produto.</p>}
          {item.conclusion && item.conclusion !== "investigate_first" && (
            <label className="block text-sm font-semibold">
              Motivo da escolha manual
              <Textarea className="mt-1" name="manualReason" minLength={10} maxLength={500} required disabled={finalistDisabled} />
            </label>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-semibold">Custo (R$)<Input className="mt-1" name="cost" type="number" min="0.01" max="100000000" step="0.01" required disabled={finalistDisabled} /></label>
            <label className="text-sm font-semibold">Preço mínimo (R$), opcional<Input className="mt-1" name="minimumPrice" type="number" min="0.01" max="100000000" step="0.01" disabled={finalistDisabled} /></label>
            <label className="text-sm font-semibold">Estoque inicial<Input className="mt-1" name="initialStock" type="number" min="1" max="1000000" step="1" required disabled={finalistDisabled} /></label>
            <label className="text-sm font-semibold">Peso bruto (kg), opcional<Input className="mt-1" name="weight" type="number" min="0.001" max="1000" step="0.001" disabled={finalistDisabled} /></label>
          </div>
          <fieldset>
            <legend className="text-sm font-semibold">Dimensões da embalagem em cm (opcionais; preencha as três)</legend>
            <div className="mt-2 grid gap-4 sm:grid-cols-3">
              <label className="text-sm">Altura<Input className="mt-1" name="height" type="number" min="0.01" max="1000" step="0.01" disabled={finalistDisabled} /></label>
              <label className="text-sm">Largura<Input className="mt-1" name="width" type="number" min="0.01" max="1000" step="0.01" disabled={finalistDisabled} /></label>
              <label className="text-sm">Comprimento<Input className="mt-1" name="length" type="number" min="0.01" max="1000" step="0.01" disabled={finalistDisabled} /></label>
            </div>
          </fieldset>
          {busy === "finalist" && <p role="status" className="text-sm" style={{ color: "var(--muted)" }}>Promovendo finalista…</p>}
          {finalistError && <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>{finalistError}</p>}
          <Button type="submit" disabled={finalistDisabled}>{busy === "finalist" ? "Promovendo…" : "Promover para precificação"}</Button>
        </form>
      </Panel>

      <Panel className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-semibold">Evidência oficial e capturas</h2><p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Metadados de proveniência; payloads brutos não são carregados por padrão.</p></div>
          <div className="flex flex-wrap gap-2"><Button type="button" onClick={() => void runResearch()} disabled={busy !== null || !editable}>Executar pesquisa</Button><Button type="button" variant="secondary" onClick={() => void openCapture()} disabled={busy !== null || !editable}>Abrir captura</Button></div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead style={{ color: "var(--muted)" }}><tr><th className="pb-2">Fonte</th><th className="pb-2">Evidência</th><th className="pb-2">Capturada em</th><th className="pb-2">Validade</th><th className="pb-2">Inspeção</th></tr></thead>
            <tbody>{item.evidences.map((evidence) => {
              const detail = evidenceDetails[evidence.id];
              const panelId = `evidence-detail-${evidence.id}`;
              return <tr key={evidence.id} className="border-t align-top" style={{ borderColor: "var(--line)" }}>
                <td className="py-2">{evidenceSourceLabel(evidence.source)}</td>
                <td className="py-2">{evidence.evidenceKey}</td>
                <td className="py-2">{new Date(evidence.capturedAt).toLocaleString("pt-BR")}</td>
                <td className="py-2">{evidence.staleAt ? `Expira em ${new Date(evidence.staleAt).toLocaleString("pt-BR")}` : "Sem expiração informada"}</td>
                <td className="py-2">
                  <Button type="button" variant="ghost" aria-label={`Dados brutos de ${evidence.evidenceKey}`} aria-expanded={detail?.status === "loaded"} aria-controls={panelId} disabled={detail?.status === "loading"} onClick={() => void loadEvidenceDetail(evidence.id)}>{detail?.status === "loading" ? "Carregando…" : "Dados brutos"}</Button>
                  <div id={panelId} className="mt-2 max-w-xl">
                    {detail?.status === "loading" && <p role="status" className="text-xs">Carregando dados sanitizados…</p>}
                    {detail?.status === "error" && <p role="alert" className="text-xs" style={{ color: "var(--danger)" }}>{detail.error}</p>}
                    {detail?.status === "loaded" && <div className="space-y-2">
                      {detail.detail.url && <a href={detail.detail.url} target="_blank" rel="noreferrer" className="focus-ring rounded text-xs hover:underline">Abrir fonte canônica <ExternalLink size={12} className="inline" aria-hidden /></a>}
                      <pre className="max-h-72 overflow-auto whitespace-pre-wrap text-xs" style={{ color: "var(--muted)" }}>{JSON.stringify(detail.detail.payload, null, 2)}</pre>
                    </div>}
                  </div>
                </td>
              </tr>;
            })}</tbody>
          </table>
          {item.evidences.length === 0 && <p className="py-5 text-sm" style={{ color: "var(--muted)" }}>Pendente — nenhuma evidência oficial ou captura registrada.</p>}
        </div>
      </Panel>

      <Panel className="p-5" id="comparaveis"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Revisar comparáveis</h2><p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Inclua ou exclua anúncios com um motivo auditável.</p></div><div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={focusFirstPending}>Revisar comparáveis</Button><Button type="button" variant="ghost" onClick={() => void loadRawData()} disabled={busy !== null}>Dados brutos</Button></div></div><div className="mt-5 grid gap-6 xl:grid-cols-3">
        <ComparableColumn title="Incluídos" rows={grouped.included} tone="ok" busy={busy} reasons={reasons} rawData={rawData} editable={editable} onReason={(id, reason) => setReasons((current) => ({ ...current, [id]: reason }))} onReview={(id, included) => void review(id, included)} />
        <ComparableColumn title="Excluídos" rows={grouped.excluded} tone="danger" busy={busy} reasons={reasons} rawData={rawData} editable={editable} onReason={(id, reason) => setReasons((current) => ({ ...current, [id]: reason }))} onReview={(id, included) => void review(id, included)} />
        <ComparableColumn title="Pendentes" rows={grouped.pending} tone="muted" busy={busy} reasons={reasons} rawData={rawData} editable={editable} firstRowRef={firstPendingRef} emptyLabel="Nenhum comparável pendente." onReason={(id, reason) => setReasons((current) => ({ ...current, [id]: reason }))} onReview={(id, included) => void review(id, included)} />
      </div></Panel>

      <Panel variant="showcase" className="p-5"><Kicker>Próxima ação</Kicker><p className="mt-2 text-lg font-semibold">{nextAction(item)}</p>{item.researchError && <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>Pendência técnica: {item.researchError}</p>}<p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>{item.analyzedAt ? `Snapshot analisado em ${new Date(item.analyzedAt).toLocaleString("pt-BR")}.` : "Snapshot ainda não analisado."}</p></Panel>
    </div>
  );
}
