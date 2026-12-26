"use client";

import { MarketplacePriceTools } from "@/components/pricing/MarketplacePriceTools";
import { BatchShortcut, MultiPublisher } from "@/components/pricing/MultiPublisher";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, ImageOff, Loader2, SlidersHorizontal } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { TikTokSimulateProductModal } from "@/components/TikTokSimulateProductModal";
import {
  BlingPricePublisher,
  type BlingPublisherSelection
} from "@/components/BlingPricePublisher";
import { PricingCardGrid, PricingCardShell } from "@/components/pricing/PricingCardShell";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
import { fromJsonString } from "@/lib/json";
import { money } from "@/lib/utils";
import {
  buildPricingCardItems,
  parseBrazilianCost,
  resolveManualPricesPayload,
  type AguardandoCardProduct
} from "@/lib/pricing-cards";
import {
  affiliateMarginBps,
  affiliateNetReceivableCents,
  affiliateProfitCentsFor,
  approvalsFromResults,
  approvalSituation,
  percentToBps,
  persistedPresentation,
  presentationFor,
  type Presentation,
  type TikTokApproval,
  type TikTokPricingTableResult
} from "@/components/TikTokPricingTable";

type CardFilter = "aguardando" | "todos" | "ajustes";
type ApprovalAction = "approve" | "revoke";

function parsePercentValue(value: string): number {
  const compact = value.trim().replace(/\s/g, "").replace(/[^\d,.-]/g, "");
  if (!compact) return 0;
  const normalized = compact.includes(",") ? compact.replace(/\./g, "").replace(",", ".") : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function moneyFromCents(value: number) {
  return money(value / 100);
}

function percentFromBps(value: number) {
  return new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 10_000);
}

export function TikTokPricingPanel({
  projectId,
  manualPricingProducts,
  decidedResults,
  configuredStoreId,
  multiMode = "off"
}: {
  projectId: string;
  manualPricingProducts: AguardandoCardProduct[];
  decidedResults: TikTokPricingTableResult[];
  configuredStoreId?: string | null;
  multiMode?: "off" | "read" | "write";
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"margin" | "manual">("margin");
  const [marginPercent, setMarginPercent] = useState("20");
  const [manualPrices, setManualPrices] = useState<Record<string, string>>({});
  const [taxPercent, setTaxPercent] = useState("0");
  const [extraPercent, setExtraPercent] = useState("0");
  const [extraFixedFee, setExtraFixedFee] = useState("0");
  const [generationLoading, setGenerationLoading] = useState(false);
  const [generationMessage, setGenerationMessage] = useState("");
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [affiliatePercent, setAffiliatePercent] = useState("0");
  const affiliateBps = percentToBps(parsePercentValue(affiliatePercent));
  const generationEpochRef = useRef(0);

  const [query, setQuery] = useState("");
  const requests = manualPricingProducts.filter(p => p.priceRequest);
  const [filter, setFilter] = useState<CardFilter>(() =>
    requests.some(p => p.priceRequest?.focus) ? "ajustes" : "aguardando");
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [editedPrices, setEditedPrices] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<Record<string, TikTokApproval>>(() => approvalsFromResults(decidedResults));
  const selectionStorageKey = `automatruth:selecao:precificacao-tiktok:${projectId}`;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(loadSelectionIds(selectionStorageKey)));
  const range = useShiftClickRange<string>();
  const [actions, setActions] = useState<Record<string, ApprovalAction>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const operationsRef = useRef(new Map<string, { token: number; controller: AbortController }>());
  const operationTokenRef = useRef(0);

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedIds]);
  }, [selectionStorageKey, selectedIds]);

  useEffect(() => {
    // Aborta operacoes de aprovacao/retirada em andamento sempre que
    // decidedResults muda (nova rodada, refresh do router apos outra acao,
    // ou troca real de projeto sem remount) - sem isso, o finally de uma
    // requisicao antiga pode aplicar um resultado obsoleto por cima do
    // estado novo (mesmo padrao usado no MlPricingPanel/ShopeePricingPanel).
    for (const operation of operationsRef.current.values()) operation.controller.abort();
    operationsRef.current.clear();
    setApprovals(approvalsFromResults(decidedResults));
    setActions({});
    setErrors({});
    // Poda ids obsoletos da selecao - sem isso, um id que nao corresponde
    // mais a nenhum produto/decisao atual (produto que saiu da lista,
    // rodada reprocessada etc.) fica preso no sessionStorage e pode voltar
    // sem querer num POST de geracao futuro.
    const knownIds = new Set([
      ...manualPricingProducts.map((product) => product.id),
      ...decidedResults.flatMap((result) => result.productReviewId ? [result.productReviewId] : [])
    ]);
    setSelectedIds((current) => {
      const next = new Set([...current].filter((id) => knownIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [decidedResults, manualPricingProducts]);

  // productId e a chave de destino do PUT (sempre productReviewId pro card
  // decidido, id do proprio produto pro aguardando) - raw vem de quem chama,
  // NUNCA relido de editedCosts[productId] aqui dentro: o estado de edicao
  // fica sempre chaveado por resultId (ver DecidedTikTokCard), que e
  // diferente de productReviewId - reler internamente por productId dava
  // sempre undefined pro card decidido e o PUT nunca saia (mesmo achado da
  // revisao da Tarefa 6/Shopee - risco identico aqui).
  async function saveCost(productId: string, raw: string | undefined) {
    if (raw === undefined) return;
    const cost = parseBrazilianCost(raw);
    if (cost == null || cost <= 0) return;
    try {
      const response = await fetch(`/api/products/${productId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost })
      });
      if (response.ok) router.refresh();
    } catch {
      /* silencioso - o campo mantem o valor digitado */
    }
  }

  // Recebe os ids ja selecionados pra geracao: o payload nunca pode incluir
  // produto que o operador nao marcou, nem valor que ele nao viu na tela
  // (ver resolveManualPricesPayload).
  function buildManualPricesPayload(ids: string[]): Record<string, number> | null {
    const resolution = resolveManualPricesPayload({
      selectedIds: ids,
      products: manualPricingProducts,
      decidedResults,
      manualPrices
    });
    if (!resolution.ok) {
      setGenerationMessage(resolution.error);
      return null;
    }
    return resolution.payload;
  }

  // So aguardando ou decidido-nao-aprovado entram no payload de geracao - um
  // card ja aprovado, quando marcado, serve pra selecao de envio ao Bling
  // (ver publisherSelections), nao pra regeracao. `approvals` e indexado por
  // PricingProductResult.id (result.id), mas `selectedIds` guarda
  // ProductReview.id (productReviewId) - precisa passar por decidedResults
  // pra traduzir entre os dois espacos de chave antes de comparar, senao
  // `approvals[productReviewId]` da sempre undefined e o filtro nunca
  // exclui nada (mesmo bug pego na revisao da Tarefa 5/ML e 6/Shopee - risco
  // identico aqui).
  function generationSelectedIds(): string[] {
    const approvedProductReviewIds = new Set(
      decidedResults
        .filter((result) => approvals[result.id]?.status === "approved")
        .map((result) => result.productReviewId)
        .filter((id): id is string => Boolean(id))
    );
    return [...selectedIds].filter((id) => !approvedProductReviewIds.has(id));
  }

  async function generate() {
    if (generationLoading) return;
    const ids = generationSelectedIds();
    if (ids.length === 0) {
      setGenerationMessage("Selecione pelo menos um produto para gerar a precificação.");
      return;
    }
    const body: Record<string, unknown> = {
      productReviewIds: ids,
      taxPercent: percentInput(taxPercent),
      extraPercent: percentInput(extraPercent),
      extraFixedFee: percentInput(extraFixedFee)
    };
    if (mode === "manual") {
      const manualPricesPayload = buildManualPricesPayload(ids);
      if (!manualPricesPayload) return;
      body.mode = "manual";
      body.manualPrices = manualPricesPayload;
    } else {
      body.marginPercent = percentInput(marginPercent);
    }
    const generationEpoch = ++generationEpochRef.current;
    setGenerationLoading(true);
    setGenerationMessage("Gerando preços TikTok Shop...");
    try {
      const response = await fetch(`/api/projects/${projectId}/generate-tiktok-prices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar preços TikTok Shop.");
      if (generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(`Sucesso: ${data.priced}. Pulados: ${data.skipped}. Falhas: ${data.failed}.`);
      router.refresh();
    } catch (error) {
      if (generationEpoch !== generationEpochRef.current) return;
      setGenerationMessage(error instanceof Error ? error.message : "Falha ao gerar preços TikTok Shop.");
    } finally {
      if (generationEpoch === generationEpochRef.current) setGenerationLoading(false);
    }
  }

  async function runApprovalAction(resultId: string, action: ApprovalAction, request: (signal: AbortSignal) => Promise<void>) {
    if (operationsRef.current.has(resultId)) return;
    const controller = new AbortController();
    const token = ++operationTokenRef.current;
    operationsRef.current.set(resultId, { token, controller });
    setActions((current) => ({ ...current, [resultId]: action }));
    setErrors((current) => ({ ...current, [resultId]: "" }));
    try {
      await request(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted && operationsRef.current.get(resultId)?.token === token) {
        setErrors((current) => ({ ...current, [resultId]: error instanceof Error ? error.message : "Não foi possível atualizar a aprovação." }));
      }
    } finally {
      if (operationsRef.current.get(resultId)?.token === token) {
        operationsRef.current.delete(resultId);
        setActions((current) => {
          const next = { ...current };
          delete next[resultId];
          return next;
        });
      }
    }
  }

  async function approve(result: TikTokPricingTableResult) {
    const presentation = presentationFor(result, editedPrices[result.id], editedCosts[result.id]);
    if (!presentation) return;
    await runApprovalAction(result.id, "approve", async (signal) => {
      const response = await fetch("/api/pricing/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pricingProductResultId: result.id, approvedPriceCents: presentation.priceCents, pricingListingScenarioId: null }),
        signal
      });
      const data = await response.json();
      if (!response.ok || !data.ok || !data.approval || data.approval.status !== "approved") {
        throw new Error(data.error || "Não foi possível aprovar o preço.");
      }
      if (signal.aborted) return;
      setApprovals((current) => ({ ...current, [result.id]: { id: data.approval.id, status: "approved", approvedPriceCents: data.approval.approvedPriceCents } }));
      router.refresh();
    });
  }

  async function revoke(resultId: string, approval: TikTokApproval, productReviewId: string | null | undefined) {
    await runApprovalAction(resultId, "revoke", async (signal) => {
      const response = await fetch(`/api/pricing/approvals/${approval.id}`, { method: "DELETE", signal });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Não foi possível retirar a aprovação.");
      if (signal.aborted) return;
      setApprovals((current) => {
        const next = { ...current };
        delete next[resultId];
        return next;
      });
      // O checkbox desse produto estava marcado com o sentido "selecionar
      // pra envio ao Bling" (aprovado) - ao retirar a aprovacao ele muda de
      // sentido pra "selecionar pra gerar precificacao", entao desmarca em
      // vez de deixar a selecao antiga ser reaproveitada silenciosamente
      // pra um proposito que o operador nao escolheu.
      if (productReviewId) {
        setSelectedIds((current) => {
          if (!current.has(productReviewId)) return current;
          const next = new Set(current);
          next.delete(productReviewId);
          return next;
        });
      }
      router.refresh();
    });
  }

  const cardItems = useMemo(() => buildPricingCardItems(manualPricingProducts, decidedResults), [manualPricingProducts, decidedResults]);

  const visibleItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const matches = (name: string, sku: string | null) => !normalizedQuery || `${name} ${sku || ""}`.toLocaleLowerCase().includes(normalizedQuery);
    return cardItems.filter((item) => {
      if (filter === "ajustes" && !(item.kind === "aguardando" ? item.product : item.result).priceRequest) return false;
      if (filter === "aguardando" && item.kind !== "aguardando") return false;
      return item.kind === "aguardando" ? matches(item.product.name, item.product.sku) : matches(item.result.productName, item.result.sku);
    });
  }, [cardItems, filter, query]);

  function toggleSelection(id: string, checked: boolean) {
    const visibleIds = visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id));
    const ids = range.resolveRangeIds(id, visibleIds);
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const rangeId of ids) {
        if (checked) next.add(rangeId);
        else next.delete(rangeId);
      }
      return next;
    });
  }

  const publisherSelections = useMemo(
    () => decidedResults.flatMap((result): BlingPublisherSelection[] => {
      const approval = approvals[result.id];
      if (!result.productReviewId || approval?.status !== "approved" || !selectedIds.has(result.productReviewId)) return [];
      return [{ approvalId: approval.id, productReviewId: result.productReviewId }];
    }),
    [approvals, decidedResults, selectedIds]
  );

  return (
    <section className="border-y py-4" style={{ borderColor: "var(--line)" }} aria-labelledby="tiktok-pricing-rules-title">
      <div className="flex flex-wrap items-center gap-2">
        <SlidersHorizontal size={18} style={{ color: "var(--muted)" }} />
        <h2 id="tiktok-pricing-rules-title" className="text-base font-semibold" style={{ color: "var(--ink)" }}>Regras desta rodada</h2>
        <p className="text-sm" style={{ color: "var(--muted)" }}>Aplique a margem e os encargos do TikTok Shop.</p>
      </div>
      <div className="mt-4 flex h-10 w-full max-w-xs rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
        <button type="button" onClick={() => setMode("margin")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "margin" ? "var(--ink)" : "transparent", color: mode === "margin" ? "var(--panel)" : "var(--muted)" }}>
          Por margem
        </button>
        <button type="button" onClick={() => setMode("manual")} className="flex-1 rounded px-3 text-sm font-semibold"
          style={{ background: mode === "manual" ? "var(--ink)" : "transparent", color: mode === "manual" ? "var(--panel)" : "var(--muted)" }}>
          Por valor desejado
        </button>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        {mode === "margin" && <NumberField label="Margem %" value={marginPercent} onChange={setMarginPercent} />}
        <NumberField label="Imposto %" value={taxPercent} onChange={setTaxPercent} />
        <NumberField label="Encargo extra %" value={extraPercent} onChange={setExtraPercent} />
        <NumberField label="Encargo extra R$" value={extraFixedFee} onChange={setExtraFixedFee} />
        <NumberField label="Comissão de afiliado %" value={affiliatePercent} onChange={setAffiliatePercent} />
        <Button onClick={generate} disabled={generationLoading || generationSelectedIds().length === 0}>
          <SlidersHorizontal size={16} /> {generationLoading ? "Gerando..." : "Gerar precificação TikTok Shop"}
        </Button>
        <Button variant="secondary" onClick={() => setSimulatorOpen(true)}>Simular produto</Button>
        <a className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }} href={`/api/projects/${projectId}/pricing-sheet`}>
          <Download size={16} /> Baixar planilha
        </a>
      </div>
      <p className="mt-2 max-w-sm text-xs" style={{ color: "var(--muted)" }}>
        Comissão de afiliado é simulação ao vivo — mostra quanto sobra e qual margem fica se a venda vier de um afiliado que cobra essa comissão. Não afeta o preço gerado nem é salva.
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex gap-2" aria-label="Filtros">
          {([["aguardando", "Aguardando"], ["todos", "Todos"], ...(requests.length ? [["ajustes", `Ajustes do cliente (${requests.length})`] as const] : [])] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setFilter(value)} className="h-8 shrink-0 rounded-md border px-3 text-sm font-medium transition-colors"
              style={{
                borderColor: filter === value ? "var(--ink)" : "var(--line)",
                background: filter === value ? "var(--ink)" : "transparent",
                color: filter === value ? "var(--panel)" : "var(--muted)"
              }}>
              {label}
            </button>
          ))}
        </div>
        <Input aria-label="Buscar produto ou SKU" className="h-9 w-64" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto ou SKU" />
        <Button variant="secondary" className="h-9" onClick={() => setSelectedIds(new Set(visibleItems.map((item) => item.kind === "aguardando" ? item.product.id : (item.result.productReviewId ?? item.result.id))))}>Selecionar todos</Button>
        <Button variant="secondary" className="h-9" onClick={() => setSelectedIds(new Set())}>Limpar seleção</Button>
        {multiMode !== "off" && <BatchShortcut count={selectedIds.size} />}
      </div>

      <PricingCardGrid>
        {visibleItems.length === 0 ? (
          <p className="px-2 py-10 text-center text-sm" style={{ color: "var(--muted)" }}>{filter === "ajustes" ? "Nenhum ajuste de preço neste filtro. Selecione Todos para ver os produtos." : "Nenhum produto encontrado neste filtro."}</p>
        ) : visibleItems.map((item) =>
          item.kind === "aguardando" ? (
            <AguardandoTikTokCard key={item.product.id} product={item.product}
              checked={selectedIds.has(item.product.id)}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => toggleSelection(item.product.id, checked)}
              editedCost={editedCosts[item.product.id]}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.product.id]: value }))}
              onCommitCost={() => void saveCost(item.product.id, editedCosts[item.product.id])}
              showDesiredPrice={mode === "manual"}
              desiredPrice={manualPrices[item.product.id] ?? (item.product.defaultPrice != null ? String(item.product.defaultPrice) : "")}
              onDesiredPriceChange={(value) => setManualPrices((current) => ({ ...current, [item.product.id]: value }))}
            />
          ) : (
            <DecidedTikTokCard key={item.result.id} result={item.result}
              affiliateBps={affiliateBps}
              editedPrice={editedPrices[item.result.id]}
              editedCost={editedCosts[item.result.id]}
              approval={approvals[item.result.id]}
              action={actions[item.result.id]}
              error={errors[item.result.id]}
              checked={Boolean(item.result.productReviewId && selectedIds.has(item.result.productReviewId))}
              onCheckboxClick={range.onCheckboxClick}
              onToggle={(checked) => item.result.productReviewId && toggleSelection(item.result.productReviewId, checked)}
              onEditPrice={(value) => {
                setEditedPrices((current) => ({ ...current, [item.result.id]: value }));
                setErrors((current) => ({ ...current, [item.result.id]: "" }));
              }}
              onEditCost={(value) => setEditedCosts((current) => ({ ...current, [item.result.id]: value }))}
              onCommitCost={() => void saveCost(item.result.productReviewId ?? item.result.id, editedCosts[item.result.id])}
              onApprove={() => void approve(item.result)}
              onRevoke={() => {
                const approval = approvals[item.result.id];
                if (approval) void revoke(item.result.id, approval, item.result.productReviewId);
              }}
            />
          )
        )}
      </PricingCardGrid>

      {generationMessage && <p className="mt-3 text-sm font-medium" role="status" style={{ color: "var(--ink)" }}>{generationMessage}</p>}
      {simulatorOpen && <TikTokSimulateProductModal projectId={projectId} onClose={() => setSimulatorOpen(false)} />}

      {multiMode !== "off" && (
        <MultiPublisher projectId={projectId} market="tiktok" enabled={multiMode === "write"}
          products={manualPricingProducts.filter(p => selectedIds.has(p.id))} />
      )}
      {(multiMode === "off" || !configuredStoreId) && (
        <BlingPricePublisher
          configureOnly={multiMode !== "off"}
          projectId={projectId}
          marketplace="tiktok"
          selections={publisherSelections}
          configuredStoreId={configuredStoreId}
          contextToken={projectId}
          onRetainSelections={(approvalIds) => {
            const productReviewIds = approvalIds
              .map((approvalId) => decidedResults.find((r) => approvals[r.id]?.id === approvalId)?.productReviewId)
              .filter((id): id is string => Boolean(id));
            setSelectedIds(new Set(productReviewIds));
          }}
        />
      )}
    </section>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
      {label}
      <Input className="mt-1 h-9 w-24 tabular-nums" value={value} onChange={(event) => onChange(event.target.value)} inputMode="decimal" />
    </label>
  );
}

function AguardandoTikTokCard({
  product, checked, onCheckboxClick, onToggle, editedCost, onEditCost, onCommitCost, showDesiredPrice, desiredPrice, onDesiredPriceChange
}: {
  product: AguardandoCardProduct;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  editedCost: string | undefined;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  showDesiredPrice: boolean;
  desiredPrice: string;
  onDesiredPriceChange: (value: string) => void;
}) {
  return (
    <PricingCardShell priceRequest={product.priceRequest} checked={checked} onCheckboxClick={onCheckboxClick} onToggle={() => onToggle(!checked)}
      checkboxLabel={`Selecionar ${product.name} para gerar precificação`} thumbnail={product.thumbnail}
      title={product.name} subtitle={product.sku ? `SKU ${product.sku}` : "Sem SKU"}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input aria-label={`Custo de ${product.name}`} className="mt-1 h-9 w-28 tabular-nums" inputMode="decimal"
            value={editedCost ?? (product.cost != null ? String(product.cost) : "")} onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} />
        </label>
        {showDesiredPrice && (
          <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
            Valor desejado (líquido)
            <Input aria-label={`Valor desejado de ${product.name}`} className="mt-1 h-9 w-32 tabular-nums" inputMode="decimal"
              value={desiredPrice} onChange={(event) => onDesiredPriceChange(event.target.value)} />
          </label>
        )}
      </div>
    </PricingCardShell>
  );
}

function DecidedTikTokCard({
  result, affiliateBps, editedPrice, editedCost, approval, action, error, checked, onCheckboxClick, onToggle,
  onEditPrice, onEditCost, onCommitCost, onApprove, onRevoke
}: {
  result: TikTokPricingTableResult;
  affiliateBps: number;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: TikTokApproval | undefined;
  action: ApprovalAction | undefined;
  error: string | undefined;
  checked: boolean;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggle: (checked: boolean) => void;
  onEditPrice: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: () => void;
}) {
  const presentation = useMemo(() => presentationFor(result, editedPrice, editedCost), [editedPrice, editedCost, result]);
  const approved = approval?.status === "approved";
  const situation = approvalSituation({ approval, selected: checked, linked: Boolean(result.productReview?.blingProductId) });
  const initialPrice = result.suggestedPrice == null ? "" : String(result.suggestedPrice);
  const initialCost = result.cost == null ? "" : String(result.cost);
  const thumbnail = fromJsonString<string[]>(result.productReview?.ownImages ?? null, [])[0] ?? null;
  const affiliateProfit = presentation ? affiliateProfitCentsFor(presentation, affiliateBps) : null;
  const affiliateMargin = presentation ? affiliateMarginBps(presentation, affiliateBps) : null;

  return (
    <PricingCardShell priceRequest={result.priceRequest} checked={checked} onCheckboxClick={onCheckboxClick} onToggle={() => onToggle(!checked)}
      checkboxLabel={approved ? `Selecionar ${result.productName} para envio ao Bling` : `Selecionar ${result.productName} para gerar precificação`}
      thumbnail={thumbnail} title={result.productName} subtitle={`Produto-pai · ${result.sku || "Sem SKU"}`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Custo
          <Input className="mt-1 h-9 w-28 tabular-nums" aria-label={`Custo de ${result.productName}`} value={editedCost ?? initialCost}
            onChange={(event) => onEditCost(event.target.value)} onBlur={onCommitCost} inputMode="decimal" disabled={Boolean(action)} />
        </label>
        <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
          Preço
          <Input className="mt-1 h-9 w-32 tabular-nums" aria-label={`Preço de ${result.productName}`} value={editedPrice ?? initialPrice}
            onChange={(event) => onEditPrice(event.target.value)} inputMode="decimal" disabled={Boolean(action)} />
        </label>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        <Field label="Taxas">{presentation ? moneyFromCents(presentation.totalFeeCents) : "Preço inválido"}</Field>
        <Field label="Você recebe">{presentation ? moneyFromCents(presentation.netReceivableCents) : "—"}</Field>
        <Field label="Lucro">{presentation?.profitCents != null ? moneyFromCents(presentation.profitCents) : "—"}</Field>
        <Field label="Margem">{presentation?.marginBps != null ? percentFromBps(presentation.marginBps) : "—"}</Field>
        <Field label="Você recebe (afiliado)">{presentation ? moneyFromCents(affiliateNetReceivableCents(presentation, affiliateBps)) : "—"}</Field>
        <Field label="Lucro (afiliado)">{affiliateProfit != null ? moneyFromCents(affiliateProfit) : "—"}</Field>
        <Field label="Margem (afiliado)">{affiliateMargin != null ? percentFromBps(affiliateMargin) : "—"}</Field>
        <Field label="Situação">
          <span style={{ color: situation.color }}>{situation.label}</span>
          {error && <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">{error}</p>}
        </Field>
      </div>
      <MarketplacePriceTools result={result} presentation={presentation}
        market="tiktok" affiliateBps={affiliateBps}>
        {approved ? (
          <Button variant="secondary" className="h-9 whitespace-nowrap px-3" disabled={Boolean(action)} onClick={onRevoke}>
            {action === "revoke" && <Loader2 size={15} className="animate-spin" />}
            {action === "revoke" ? "Retirando..." : "Retirar aprovação"}
          </Button>
        ) : (
          <Button className="h-9 whitespace-nowrap px-3" disabled={!presentation || Boolean(action)} onClick={onApprove}>
            {action === "approve" && <Loader2 size={15} className="animate-spin" />}
            {action === "approve" ? "Aprovando..." : "Aprovar preço"}
          </Button>
        )}
      </MarketplacePriceTools>
    </PricingCardShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs" style={{ color: "var(--muted)" }}>{label}</p>
      {/* div, nao p: "children" as vezes inclui outro <p> (ex. mensagem de
          erro do card "Situação") - um <p> como wrapper gerava <p> aninhado
          em <p>, HTML invalido (achado pre-existente das revisoes de ML e
          Shopee, corrigido junto com a Tarefa 7). */}
      <div className="mt-0.5 tabular-nums" style={{ color: "var(--ink)" }}>{children}</div>
    </div>
  );
}

// Campo digitado em pt-BR ("9,5"): Number("9,5") da NaN, que vira null no
// JSON e a API recusa com "Parametros financeiros invalidos".
function percentInput(value: string) {
  return parseBrazilianCost(value) ?? 0;
}
