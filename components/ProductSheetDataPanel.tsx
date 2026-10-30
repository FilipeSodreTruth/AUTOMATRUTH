"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ProductReview } from "@prisma/client";
import { ExternalLink, Link as LinkIcon, Loader2, Pencil, ScanBarcode, ShoppingBag, X } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { Button, Input, Textarea } from "@/components/ui";
import { EnrichMissingPanel } from "@/components/EnrichMissingPanel";
import { fromJsonString } from "@/lib/json";
import { readProductCost } from "@/lib/product-cost";
import { normalizeRelationType, relationTypeLabels } from "@/lib/relation-type";
import { isShopeeUrl, money } from "@/lib/utils";

export function ProductSheetDataPanel({ product, isCliente = false, barcodeFromPool = false }: { product: ProductReview; isCliente?: boolean; barcodeFromPool?: boolean }) {
  const router = useRouter();
  const raw = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  const linkParse = fromJsonString<Record<string, unknown>>(product.linkParse, {});
  // Peso/medidas podem estar na chave curta OU na canonica longa (o enrich grava
  // ambas; dados antigos podem estar so numa). Le com fallback.
  const sheetVal = (...keys: string[]) => {
    for (const k of keys) {
      const v = String(raw[k] ?? "").trim();
      if (v) return v;
    }
    return "";
  };
  const pesoLiquido = sheetVal("PesoLiquido", "Peso líquido (Kg)");
  const pesoBruto = sheetVal("PesoBruto", "Peso bruto (Kg)");
  const largura = sheetVal("Largura", "Largura do Produto Embalado(cm)");
  const altura = sheetVal("Altura", "Altura do Produto Embalado(cm)");
  const profundidade = sheetVal("Profundidade", "Profundidade do produto Embalado(cm)");
  const informedLink = String(raw.LinkAnuncio ?? raw["Link do Anuncio"] ?? raw.product_link ?? raw.Link ?? "").trim();
  // Mesma fonte de verdade do botao "Usar descricao da planilha" (app/products/[id]/page.tsx):
  // coluna principal primeiro, com fallback pra DescricaoCliente de imports antigos - um
  // produto importado do Bling so preenche a coluna principal, nunca DescricaoCliente.
  const sentDescription = String(
    raw["Principais informações do produto"] ??
      raw["Principais informacoes do produto"] ??
      raw.DescricaoCliente ??
      ""
  ).trim();
  const linkInfo = formatLinkInfo(linkParse);
  const isShopee = isShopeeUrl(informedLink);
  const initialRelationType = normalizeRelationType(product.relationType)
    ?? normalizeRelationType(raw["Tipo de Produto"])
    ?? normalizeRelationType(product.productType)
    ?? (product.parentSku ? "variation" : "simple");

  const [editing, setEditing] = useState(false);
  const [relationFieldsChanged, setRelationFieldsChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assigningBarcode, setAssigningBarcode] = useState(false);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [removingBarcode, setRemovingBarcode] = useState(false);
  const [form, setForm] = useState(() => ({
    originalName: product.originalName ?? "",
    sku: product.sku ?? "",
    gtin: product.gtin ?? "",
    brand: product.brand ?? "",
    price: product.price != null ? String(product.price) : "",
    cost: product.cost != null
      ? String(product.cost).replace(".", ",")
      : (readProductCost(raw) != null ? String(readProductCost(raw)).replace(".", ",") : ""),
    stock: product.stock != null ? String(product.stock) : "",
    ncm: product.ncm ?? "",
    pesoLiquido,
    pesoBruto,
    largura,
    altura,
    profundidade,
    grupo: String(raw.Grupo ?? ""),
    descricaoCliente: String(raw.DescricaoCliente ?? ""),
    relationType: initialRelationType,
    parentSku: product.parentSku ?? ""
  }));

  function set(field: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function cancelEdit() {
    setForm((prev) => ({ ...prev, relationType: initialRelationType, parentSku: product.parentSku ?? "" }));
    setRelationFieldsChanged(false);
    setEditing(false);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, string> = { ...form };
      if (!relationFieldsChanged) {
        delete payload.relationType;
        delete payload.parentSku;
      }
      const response = await fetch(`/api/products/${product.id}/sheet-data`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao salvar.");
      setRelationFieldsChanged(false);
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  async function assignBarcode() {
    setAssigningBarcode(true);
    setBarcodeError(null);
    try {
      const response = await fetch(`/api/products/${product.id}/barcode/assign`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao atribuir codigo.");
      setForm((prev) => ({ ...prev, gtin: data.code }));
      router.refresh();
    } catch (err) {
      setBarcodeError(err instanceof Error ? err.message : "Falha ao atribuir codigo.");
    } finally {
      setAssigningBarcode(false);
    }
  }

  async function removeBarcode() {
    if (!window.confirm("Remover o código deste produto e liberar pra outro produto usar?")) return;
    setRemovingBarcode(true);
    setBarcodeError(null);
    try {
      const response = await fetch(`/api/products/${product.id}/barcode/unassign`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao remover codigo.");
      setForm((prev) => ({ ...prev, gtin: "" }));
      router.refresh();
    } catch (err) {
      setBarcodeError(err instanceof Error ? err.message : "Falha ao remover codigo.");
    } finally {
      setRemovingBarcode(false);
    }
  }

  if (editing) {
    const isVariation = form.relationType === "variation";
    return (
      <Panel variant="flat" className="p-5">
        <div className="mb-4 flex items-center gap-2">
          <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Editar dados da planilha</h2>
          <button
            className="rounded-full p-1 hover:bg-[color:var(--line)]"
            style={{ color: "var(--muted)" }}
            onClick={cancelEdit}
            aria-label="Cancelar"
          >
            <X size={18} />
          </button>
        </div>
        <div className="grid gap-3 text-sm">
          <Field label="Nome do produto"><Input value={form.originalName} onChange={(e) => set("originalName", e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo de produto">
              <select
                className="h-10 w-full rounded-control border px-3 text-sm"
                style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
                value={form.relationType}
                onChange={(event) => {
                  set("relationType", normalizeRelationType(event.target.value) ?? "simple");
                  setRelationFieldsChanged(true);
                }}
              >
                <option value="simple">{relationTypeLabels()[0]}</option>
                <option value="parent">{relationTypeLabels()[1]}</option>
                <option value="variation">{relationTypeLabels()[2]}</option>
              </select>
            </Field>
            {isVariation && (
              <Field label="SKU do produto principal">
                <Input
                  value={form.parentSku}
                  onChange={(e) => {
                    set("parentSku", e.target.value);
                    setRelationFieldsChanged(true);
                  }}
                  placeholder="SKU do pai"
                />
              </Field>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Código/SKU"><Input value={form.sku} onChange={(e) => set("sku", e.target.value)} /></Field>
            <Field label="GTIN/EAN"><Input className="tabular-nums" value={form.gtin} onChange={(e) => set("gtin", e.target.value)} /></Field>
            <Field label="Marca"><Input value={form.brand} onChange={(e) => set("brand", e.target.value)} /></Field>
            <Field label="NCM"><Input className="tabular-nums" value={form.ncm} onChange={(e) => set("ncm", e.target.value)} /></Field>
            <Field label="Preço (R$)"><Input className="tabular-nums" value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="99,90" /></Field>
            <Field label="Custo (R$)"><Input className="tabular-nums" value={form.cost} onChange={(e) => set("cost", e.target.value)} placeholder="59,90" /></Field>
            <Field label="Estoque"><Input className="tabular-nums" value={form.stock} onChange={(e) => set("stock", e.target.value)} /></Field>
            <Field label="Peso líquido (Kg)"><Input value={form.pesoLiquido} onChange={(e) => set("pesoLiquido", e.target.value)} /></Field>
            <Field label="Peso bruto (Kg)"><Input value={form.pesoBruto} onChange={(e) => set("pesoBruto", e.target.value)} /></Field>
            <Field label="Largura (cm)"><Input value={form.largura} onChange={(e) => set("largura", e.target.value)} /></Field>
            <Field label="Altura (cm)"><Input value={form.altura} onChange={(e) => set("altura", e.target.value)} /></Field>
            <Field label="Profundidade (cm)"><Input value={form.profundidade} onChange={(e) => set("profundidade", e.target.value)} /></Field>
            <Field label="Grupo/Família"><Input value={form.grupo} onChange={(e) => set("grupo", e.target.value)} /></Field>
          </div>
          <Field label="Descrição enviada (cliente)">
            <Textarea className="min-h-28" value={form.descricaoCliente} onChange={(e) => set("descricaoCliente", e.target.value)} />
          </Field>
        </div>
        {error && <p className="mt-3 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
        <div className="mt-4 flex gap-2">
          <Button onClick={save} disabled={saving}>{saving ? <Loader2 size={16} className="animate-spin" /> : null}{saving ? "Salvando..." : "Salvar"}</Button>
          <Button variant="secondary" onClick={cancelEdit} disabled={saving}>Cancelar</Button>
        </div>
        <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>Ao marcar como variação, informe o SKU de um produto principal existente neste projeto.</p>
      </Panel>
    );
  }

  const fields: Array<[string, unknown, boolean?]> = [
    ["Nome original", product.originalName],
    ["Código/SKU", product.sku, true],
    ["GTIN", product.gtin, true],
    ["Marca", product.brand],
    ["Preço", money(product.price)],
    ["Custo", money(product.cost)],
    ["Estoque", product.stock],
    ["NCM", product.ncm, true],
    ["Peso líquido", pesoLiquido],
    ["Peso bruto", pesoBruto],
    ["Largura", largura],
    ["Altura", altura],
    ["Profundidade", profundidade],
    ["Tipo", product.relationType ?? product.productType],
    ["Grupo/Família", raw.Grupo],
    ["SKU pai", product.parentSku, true]
  ];

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Produto da planilha</h2>
        {linkInfo ? (
          <Chip tone="ok">
            <span className="inline-flex items-center gap-1"><LinkIcon size={11} /> {linkInfo}</span>
          </Chip>
        ) : isShopee ? (
          <Chip tone="warn">
            <span className="inline-flex items-center gap-1"><ShoppingBag size={11} /> Link Shopee</span>
          </Chip>
        ) : (
          <Chip tone="muted">Sem link ML</Chip>
        )}
        <Button variant="secondary" className="h-8 px-3 text-xs" onClick={() => setEditing(true)}><Pencil size={13} /> Editar</Button>
      </div>
      <dl className="grid gap-1.5 text-[13px] leading-5">
        {fields.map(([label, value, mono]) => (
          <div key={String(label)} className="grid grid-cols-[120px_1fr] gap-2">
            <dt style={{ color: "var(--muted)" }}>{label}</dt>
            <dd className="font-medium" style={{ color: "var(--ink)" }}>{mono ? <code className="font-mono">{value ? String(value) : "-"}</code> : value ? String(value) : "-"}</dd>
          </div>
        ))}
      </dl>
      {!product.gtin && !isCliente && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-card px-3 py-2" style={{ background: "var(--bg)" }}>
          <span className="text-sm" style={{ color: "var(--muted)" }}>Sem GTIN.</span>
          <Button variant="secondary" className="h-7 px-3 text-xs" onClick={assignBarcode} disabled={assigningBarcode}>
            {assigningBarcode ? <Loader2 size={13} className="animate-spin" /> : <ScanBarcode size={13} />}
            {assigningBarcode ? "Atribuindo..." : "Atribuir código interno"}
          </Button>
        </div>
      )}
      {product.gtin && barcodeFromPool && !isCliente && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-card px-3 py-2" style={{ background: "var(--bg)" }}>
          <span className="text-sm" style={{ color: "var(--muted)" }}>Código interno do nosso pool.</span>
          <Button variant="secondary" className="h-7 px-3 text-xs" onClick={removeBarcode} disabled={removingBarcode}>
            {removingBarcode ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />}
            {removingBarcode ? "Removendo..." : "Remover código"}
          </Button>
        </div>
      )}
      {barcodeError && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{barcodeError}</p>}
      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <p className="mb-2 text-sm font-medium" style={{ color: "var(--ink)" }}>Descrição enviada</p>
        <p className="whitespace-pre-line text-sm leading-6" style={{ color: "var(--muted)" }}>{sentDescription || "Sem descricao do cliente."}</p>
      </div>
      <div className="mt-4 flex flex-wrap items-start gap-2">
        {Boolean(informedLink) && (
          <a
            className="inline-flex max-w-full items-center gap-2 truncate rounded-full border px-3 py-2 text-sm font-medium hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)", color: "var(--info)" }}
            href={informedLink}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={15} /> {isShopee ? "Abrir link Shopee" : "Abrir link informado"}
          </a>
        )}
        <EnrichMissingPanel productId={product.id} compact />
      </div>
    </Panel>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>{label}</span>
      {children}
    </label>
  );
}

function formatLinkInfo(linkParse: Record<string, unknown>) {
  const productId = linkParse.extracted_product_id || linkParse.extracted_universal_product_id;
  const itemId = linkParse.extracted_item_id;
  return [productId, itemId].filter(Boolean).join(" / ");
}
