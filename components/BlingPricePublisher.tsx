"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Panel } from "@/components/hud";
import { Button } from "@/components/ui";

export type BlingPublisherSelection = {
  approvalId: string;
  productReviewId: string;
};

type Marketplace = "mercado_livre" | "shopee" | "tiktok";
type PreviewStatus =
  | "ready"
  | "already_updated"
  | "missing_link"
  | "missing_product_id"
  | "error";
type ResultStatus =
  | "sent"
  | "already_updated"
  | "missing_link"
  | "conflict"
  | "error";

type PreviewItem = {
  listingCode?: string;
  id: string;
  parentProductReviewId: string;
  productReviewId: string;
  sku: string | null;
  oldPriceCents: number | null;
  oldPromotionalPriceCents: number | null;
  newPriceCents: number;
  newPromotionalPriceCents: 0;
  status: PreviewStatus;
  message: string | null;
};

type Preview = {
  batchId: string;
  expiresAt: string;
  items: PreviewItem[];
};

type PushResult = {
  batchId: string;
  status: "success" | "partial" | "failed";
  items: Array<{
    id: string;
    status: ResultStatus;
    message: string | null;
  }>;
};

type Store = {
  id: string;
  descricao: string;
};

type Props = {
  projectId: string;
  marketplace: Marketplace;
  selections: BlingPublisherSelection[];
  configuredStoreId?: string | null;
  sellerType?: string | null;
  contextToken?: string;
  onRetainSelections?: (approvalIds: string[]) => void;
  configureOnly?: boolean;
  presentation?: "panel" | "sticky-bar";
  approvedCount?: number;
};

type Operation = "sku" | "stores" | "save-store" | "preview" | "push";

export function BlingPricePublisher({
  projectId,
  marketplace,
  selections,
  configuredStoreId,
  sellerType,
  contextToken,
  onRetainSelections,
  configureOnly = false,
  presentation = "panel",
  approvedCount = selections.length
}: Props) {
  const router = useRouter();
  const contextKey =
    `${projectId}:${marketplace}:${configuredStoreId ?? ""}:${sellerType ?? ""}:${contextToken ?? ""}`;
  const contextRef = useRef(contextKey);
  contextRef.current = contextKey;
  const selectionKey = selectionIdentity(selections);
  const selectionKeyRef = useRef(selectionKey);
  selectionKeyRef.current = selectionKey;
  const activeRef = useRef<{
    token: number;
    controller: AbortController;
  } | null>(null);
  const tokenRef = useRef(0);
  const lockedRef = useRef(false);
  const preserveResultForSelectionRef = useRef<string | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<PushResult | null>(null);
  const [match, setMatch] = useState<{
    itemId: string; productId: string; bindingId: string; code: string;
  } | null>(null);
  const [error, setError] = useState("");
  const [stores, setStores] = useState<Store[] | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const [storeSavedMessage, setStoreSavedMessage] = useState("");

  useEffect(() => {
    activeRef.current?.controller.abort();
    activeRef.current = null;
    lockedRef.current = false;
    setOperation(null);
    setMatch(null);
    setPreview(null);
    setResult(null);
    setError("");
    setStores(null);
    setSelectedStoreId("");
    setStoreSavedMessage("");
    preserveResultForSelectionRef.current = null;
  }, [contextKey]);

  useEffect(() => {
    if (preserveResultForSelectionRef.current === selectionKey) {
      preserveResultForSelectionRef.current = null;
      return;
    }
    preserveResultForSelectionRef.current = null;
    activeRef.current?.controller.abort();
    activeRef.current = null;
    lockedRef.current = false;
    setOperation(null);
    setMatch(null);
    setPreview(null);
    setResult(null);
    setError("");
  }, [selectionKey]);

  async function start() {
    if (lockedRef.current || (!configureOnly && selections.length === 0)) return;
    if (configureOnly || !configuredStoreId) {
      await loadStores();
      return;
    }
    await createPreview();
  }

  async function loadStores() {
    await runOperation("stores", async ({ signal, isCurrent }) => {
      const response = await fetch(
        `/api/projects/${projectId}/bling-stores`,
        { signal }
      );
      const data = await readJson(response);
      if (!response.ok || !data?.ok || !Array.isArray(data.stores)) {
        throw new Error(data?.error || "Não foi possível listar os canais do Bling.");
      }
      if (!isCurrent()) return;
      const nextStores = data.stores.filter(isStore);
      setStores(nextStores);
      setSelectedStoreId(nextStores[0]?.id ?? "");
    });
  }

  async function saveStore() {
    if (!selectedStoreId || lockedRef.current) return;
    await runOperation("save-store", async ({ signal, isCurrent }) => {
      const response = await fetch(
        `/api/projects/${projectId}/marketplace-config/${marketplace}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            blingStoreId: selectedStoreId,
            sellerType: marketplace === "shopee"
              ? sellerType || "cnpj"
              : null
          }),
          signal
        }
      );
      const data = await readJson(response);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível salvar o canal.");
      }
      if (!isCurrent()) return;
      setStores(null);
      setStoreSavedMessage(
        "Canal salvo. A configuração mudou. Aprove novamente os preços antes de continuar."
      );
      onRetainSelections?.([]);
      router.refresh();
    });
  }

  async function createPreview() {
    const requestedSelections = [...selections];
    await runOperation("preview", async ({ signal, isCurrent }) => {
      const response = await fetch(
        `/api/projects/${projectId}/bling-prices/preview`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            marketplace,
            approvalIds: requestedSelections.map(({ approvalId }) => approvalId)
          }),
          signal
        }
      );
      const data = await readJson(response);
      if (!response.ok || !data?.ok || !isPreview(data.preview)) {
        if (isCurrent()) router.refresh();
        if (response.status === 409) {
          throw new Error("Os dados mudaram. Refaça a prévia antes de enviar.");
        }
        throw new Error(data?.error || "Não foi possível gerar a prévia.");
      }
      if (!isCurrent()) return;
      setMatch(null);
      setPreview(data.preview);
      setResult(null);
    });
  }

  async function checkSku(item: PreviewItem) {
    const confirm = match?.itemId === item.id ? match : undefined;
    await runOperation("sku", async ({ signal, isCurrent }) => {
      setMatch(null);
      const response = await fetch(`/api/projects/${projectId}/bling-prices/sku`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemId: item.id, sku: item.sku, confirm }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)])
      });
      const data = await readJson(response);
      if (!isCurrent()) return;
      if (!response.ok || !data?.ok) throw new Error(data?.error || "Falha na conferência do SKU.");
      if (data.linked) {
        setPreview(null);
        setStoreSavedMessage("Vínculo salvo no AutomaTruth. Confira a aprovação e gere uma nova prévia. Nenhum preço foi enviado.");
        router.refresh();
      } else if (data.match?.code) {
        setMatch({ ...data.match, itemId: item.id });
      }
    });
  }

  async function push() {
    if (!preview || lockedRef.current) return;
    const submittedPreview = preview;
    const submittedSelections = [...selections];
    await runOperation("push", async ({ signal, isCurrent }) => {
      const response = await fetch(
        `/api/projects/${projectId}/bling-prices/push`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ batchId: submittedPreview.batchId }),
          signal
        }
      );
      const data = await readJson(response);
      if (response.status === 409 && !isPushResult(data?.result)) {
        throw new Error("A prévia expirou ou entrou em conflito. Refaça a prévia.");
      }
      if (!isPushResult(data?.result)) {
        throw new Error(
          data?.error ||
          (response.status === 502 || response.status === 503
            ? "Bling indisponível. Nenhum sucesso foi confirmado."
            : "Não foi possível enviar os preços.")
        );
      }
      if (!isCurrent()) return;

      setResult(data.result);
      setPreview(submittedPreview);
      if (!response.ok) {
        setError(data?.error || "O lote não foi concluído integralmente.");
      }
      const retainedIds = retryApprovalIds(
        submittedSelections,
        submittedPreview,
        data.result
      );
      const retainedIdSet = new Set(retainedIds);
      preserveResultForSelectionRef.current = selectionIdentity(
        submittedSelections.filter(({ approvalId }) =>
          retainedIdSet.has(approvalId)
        )
      );
      onRetainSelections?.(retainedIds);
      router.refresh();
    });
  }

  async function runOperation(
    nextOperation: Operation,
    request: (state: {
      signal: AbortSignal;
      isCurrent: () => boolean;
    }) => Promise<void>
  ) {
    if (lockedRef.current) return;
    lockedRef.current = true;
    activeRef.current?.controller.abort();
    const controller = new AbortController();
    const token = ++tokenRef.current;
    const requestContext = contextKey;
    const requestSelection = selectionKey;
    activeRef.current = { token, controller };
    setOperation(nextOperation);
    setError("");
    setStoreSavedMessage("");
    const isCurrent = () =>
      !controller.signal.aborted &&
      contextRef.current === requestContext &&
      selectionKeyRef.current === requestSelection &&
      activeRef.current?.token === token;
    try {
      await request({ signal: controller.signal, isCurrent });
    } catch (caught) {
      if (isCurrent()) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Não foi possível concluir a operação."
        );
      }
    } finally {
      if (
        contextRef.current === requestContext &&
        activeRef.current?.token === token
      ) {
        activeRef.current = null;
        lockedRef.current = false;
        setOperation(null);
      }
    }
  }

  const groups = useMemo(
    () => groupPreviewItems(preview?.items ?? []),
    [preview]
  );
  const resultById = useMemo(
    () => new Map(result?.items.map((item) => [item.id, item]) ?? []),
    [result]
  );

  return (
    <Panel
      variant="flat"
      data-presentation={presentation}
      className={presentation === "sticky-bar"
        ? "mt-4 max-h-[calc(100vh-5rem)] overflow-auto p-4 shadow-lg"
        : "mt-4 p-4"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold" style={{ color: "var(--ink)" }}>
            {configureOnly ? "Loja desta plataforma" : "Publicar preços aprovados"}
          </p>
          <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
            {marketplace === "mercado_livre"
              ? "A Gestão de Anúncios pode sincronizar o preço automaticamente com o Mercado Livre."
              : "Confira a sincronização do preço na loja pelo Bling."}
          </p>
          {presentation === "sticky-bar" && (
            <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
              {countLabel(approvedCount, "aprovado", "aprovados")}
              {" · "}
              {countLabel(selections.length, "selecionado", "selecionados")}
              {" · "}
              {configuredStoreId ? "Canal configurado" : "Canal não configurado"}
            </p>
          )}
        </div>
        <Button
          disabled={(!configureOnly && selections.length === 0) || operation !== null}
          onClick={() => void start()}
        >
          {operation === "stores" || operation === "preview"
            ? <Loader2 size={15} className="animate-spin" />
            : null}
          {configureOnly ? "Configurar loja" : "Enviar preços ao Bling"}
        </Button>
      </div>

      {stores && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium" style={{ color: "var(--muted)" }}>
            Canal habilitado no Bling
            <select
              className="mt-1 block h-10 min-w-64 rounded-md border bg-transparent px-3"
              style={{ borderColor: "var(--line)", color: "var(--ink)" }}
              value={selectedStoreId}
              onChange={(event) => setSelectedStoreId(event.target.value)}
            >
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.descricao}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="secondary"
            disabled={!selectedStoreId || operation !== null}
            onClick={() => void saveStore()}
          >
            {operation === "save-store"
              ? <Loader2 size={15} className="animate-spin" />
              : null}
            Salvar canal
          </Button>
        </div>
      )}

      {storeSavedMessage && (
        <p className="mt-3 text-sm" role="status" style={{ color: "var(--warn)" }}>
          {storeSavedMessage}
        </p>
      )}
      {error && (
        <p className="mt-3 text-sm text-[color:var(--danger)]" role="alert">
          {error}
        </p>
      )}

      {preview && (
        <div className="mt-5 space-y-4">
          {groups.map(([parentId, items]) => (
            <div
              key={parentId}
              className="overflow-x-auto rounded-md border"
              style={{ borderColor: "var(--line)" }}
            >
              <p
                className="border-b px-3 py-2 text-sm font-semibold"
                style={{ borderColor: "var(--line)", color: "var(--ink)" }}
              >
                Produto-pai · {items[0]?.sku || parentId}
              </p>
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead style={{ background: "var(--panel-inset)" }}>
                  <tr>
                    <PublisherHeader>Produto / SKU</PublisherHeader>
                    <PublisherHeader>Preço atual</PublisherHeader>
                    <PublisherHeader>Promocional atual</PublisherHeader>
                    <PublisherHeader>Novo preço</PublisherHeader>
                    <PublisherHeader>Novo promocional</PublisherHeader>
                    <PublisherHeader>Resultado</PublisherHeader>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const pushed = resultById.get(item.id);
                    return (
                      <tr
                        key={item.id}
                        className="border-t"
                        style={{ borderColor: "var(--line)" }}
                      >
                        <PublisherCell>
                          {item.productReviewId === item.parentProductReviewId
                            ? "Pai"
                            : "Variação"} · {item.sku || "Sem SKU"}
                        </PublisherCell>
                        <PublisherCell>{moneyFromCents(item.oldPriceCents)}</PublisherCell>
                        <PublisherCell>{moneyFromCents(item.oldPromotionalPriceCents)}</PublisherCell>
                        <PublisherCell>{moneyFromCents(item.newPriceCents)}</PublisherCell>
                        <PublisherCell>{moneyFromCents(item.newPromotionalPriceCents)}</PublisherCell>
                        <PublisherCell>
                          <span style={{ color: statusColor(pushed?.status ?? item.status) }}>
                            {pushed
                              ? pushStatusLabel(pushed.status)
                              : previewStatusLabel(item.status)}
                          </span>
                          {item.listingCode && (
                            <span className="block text-xs">Código na loja · {item.listingCode}</span>
                          )}
                          {(pushed?.message || item.message) && (
                            <span className="mt-1 block text-xs" style={{ color: "var(--muted)" }}>
                              {pushed?.message || item.message}
                            </span>
                          )}
                          {!result && marketplace === "mercado_livre" && item.status === "missing_product_id" && item.sku && (
                            <div className="mt-2 space-y-1">
                              {match?.itemId === item.id && (
                                <p className="text-xs">Bling {match.productId} · {match.code}. A associação é só neste projeto.</p>
                              )}
                              <Button variant="secondary" disabled={operation !== null} onClick={() => void checkSku(item)}>
                                {match?.itemId === item.id ? "Confirmar vínculo" : "Conferir SKU no Bling"}
                              </Button>
                            </div>
                          )}
                        </PublisherCell>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}

          {result ? (
            <p className="font-semibold" role="status" style={{ color: statusColor(result.status) }}>
              {batchStatusLabel(result.status)}
            </p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Revise pai e variações. O envio altera o preço na loja do Bling e zera o preço promocional.
              </p>
              <Button
                disabled={operation !== null}
                onClick={() => void push()}
              >
                {operation === "push"
                  ? <Loader2 size={15} className="animate-spin" />
                  : null}
                Confirmar envio ao Bling
              </Button>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

function countLabel(
  count: number,
  singular: string,
  plural: string
) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function selectionIdentity(selections: BlingPublisherSelection[]) {
  return selections
    .map(({ approvalId, productReviewId }) => `${approvalId}:${productReviewId}`)
    .sort()
    .join("|");
}

function groupPreviewItems(items: PreviewItem[]) {
  const groups = new Map<string, PreviewItem[]>();
  for (const item of items) {
    const group = groups.get(item.parentProductReviewId) ?? [];
    group.push(item);
    groups.set(item.parentProductReviewId, group);
  }
  return [...groups.entries()];
}

function retryApprovalIds(
  selections: BlingPublisherSelection[],
  preview: Preview,
  result: PushResult
) {
  const resultById = new Map(result.items.map((item) => [item.id, item]));
  const successfulParents = new Set<string>();
  for (const [parentId, items] of groupPreviewItems(preview.items)) {
    if (
      items.every((item) => {
        const status = resultById.get(item.id)?.status;
        return status === "sent" || status === "already_updated";
      })
    ) {
      successfulParents.add(parentId);
    }
  }
  return selections
    .filter(({ productReviewId }) => !successfulParents.has(productReviewId))
    .map(({ approvalId }) => approvalId);
}

function isStore(value: unknown): value is Store {
  if (!value || typeof value !== "object") return false;
  const store = value as Record<string, unknown>;
  return typeof store.id === "string" && typeof store.descricao === "string";
}

function isPreview(value: unknown): value is Preview {
  if (!value || typeof value !== "object") return false;
  const preview = value as Record<string, unknown>;
  return (
    typeof preview.batchId === "string" &&
    typeof preview.expiresAt === "string" &&
    Array.isArray(preview.items)
  );
}

function isPushResult(value: unknown): value is PushResult {
  if (!value || typeof value !== "object") return false;
  const result = value as Record<string, unknown>;
  return (
    typeof result.batchId === "string" &&
    (result.status === "success" ||
      result.status === "partial" ||
      result.status === "failed") &&
    Array.isArray(result.items)
  );
}

async function readJson(response: Response): Promise<Record<string, any> | null> {
  return response.json().catch(() => null);
}

function moneyFromCents(value: number | null) {
  if (value === null) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL"
  }).format(value / 100);
}

function previewStatusLabel(status: PreviewStatus) {
  if (status === "ready") return "Pronto";
  if (status === "already_updated") return "Já atualizado";
  if (status === "missing_link") return "Não vinculado";
  if (status === "missing_product_id") return "Sem ID no Bling";
  return "Falha";
}

function pushStatusLabel(status: ResultStatus) {
  if (status === "sent") return "Enviado";
  if (status === "already_updated") return "Já atualizado";
  if (status === "missing_link") return "Não vinculado";
  if (status === "conflict") return "Conflito";
  return "Falha";
}

function batchStatusLabel(status: PushResult["status"]) {
  if (status === "success") return "Enviado";
  if (status === "partial") return "Enviado parcialmente";
  return "Falha no envio";
}

function statusColor(status: PreviewStatus | ResultStatus | PushResult["status"]) {
  if (
    status === "sent" ||
    status === "already_updated" ||
    status === "success" ||
    status === "ready"
  ) {
    return "var(--ok)";
  }
  if (status === "partial" || status === "missing_link") return "var(--warn)";
  return "var(--danger)";
}

function PublisherHeader({ children }: { children: React.ReactNode }) {
  return <th className="px-3 py-2 text-xs font-medium uppercase">{children}</th>;
}

function PublisherCell({ children }: { children: React.ReactNode }) {
  return <td className="px-3 py-3 align-top tabular-nums">{children}</td>;
}
