"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ProductReview } from "@prisma/client";
import { ExternalLink, Link as LinkIcon, Loader2, Pencil, X } from "lucide-react";
import { Button, Card, Input, Textarea } from "@/components/ui";
import { EnrichMissingPanel } from "@/components/EnrichMissingPanel";
import { fromJsonString } from "@/lib/json";
import { money } from "@/lib/utils";

export function ProductSheetDataPanel({ product }: { product: ProductReview }) {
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
  const linkInfo = formatLinkInfo(linkParse);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(() => ({
    originalName: product.originalName ?? "",
    sku: product.sku ?? "",
    gtin: product.gtin ?? "",
    brand: product.brand ?? "",
    price: product.price != null ? String(product.price) : "",
    stock: product.stock != null ? String(product.stock) : "",
    ncm: product.ncm ?? "",
    pesoLiquido,
    pesoBruto,
    largura,
    altura,
    profundidade,
    grupo: String(raw.Grupo ?? ""),
    descricaoCliente: String(raw.DescricaoCliente ?? "")
  }));

  function set(field: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/products/${product.id}/sheet-data`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao salvar.");
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <Card className="p-5">
        <div className="mb-4 flex items-center gap-2">
          <h2 className="mr-auto text-base font-semibold">Editar dados da planilha</h2>
          <button className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => setEditing(false)} aria-label="Cancelar">
            <X size={18} />
          </button>
        </div>
        <div className="grid gap-3 text-sm">
          <Field label="Nome do produto"><Input value={form.originalName} onChange={(e) => set("originalName", e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Codigo/SKU"><Input value={form.sku} onChange={(e) => set("sku", e.target.value)} /></Field>
            <Field label="GTIN/EAN"><Input value={form.gtin} onChange={(e) => set("gtin", e.target.value)} /></Field>
            <Field label="Marca"><Input value={form.brand} onChange={(e) => set("brand", e.target.value)} /></Field>
            <Field label="NCM"><Input value={form.ncm} onChange={(e) => set("ncm", e.target.value)} /></Field>
            <Field label="Preco (R$)"><Input value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="99,90" /></Field>
            <Field label="Estoque"><Input value={form.stock} onChange={(e) => set("stock", e.target.value)} /></Field>
            <Field label="Peso liquido (Kg)"><Input value={form.pesoLiquido} onChange={(e) => set("pesoLiquido", e.target.value)} /></Field>
            <Field label="Peso bruto (Kg)"><Input value={form.pesoBruto} onChange={(e) => set("pesoBruto", e.target.value)} /></Field>
            <Field label="Largura (cm)"><Input value={form.largura} onChange={(e) => set("largura", e.target.value)} /></Field>
            <Field label="Altura (cm)"><Input value={form.altura} onChange={(e) => set("altura", e.target.value)} /></Field>
            <Field label="Profundidade (cm)"><Input value={form.profundidade} onChange={(e) => set("profundidade", e.target.value)} /></Field>
            <Field label="Grupo/Familia"><Input value={form.grupo} onChange={(e) => set("grupo", e.target.value)} /></Field>
          </div>
          <Field label="Descricao enviada (cliente)">
            <Textarea className="min-h-28" value={form.descricaoCliente} onChange={(e) => set("descricaoCliente", e.target.value)} />
          </Field>
        </div>
        {error && <p className="mt-3 text-sm font-medium text-red-700">{error}</p>}
        <div className="mt-4 flex gap-2">
          <Button onClick={save} disabled={saving}>{saving ? <Loader2 size={16} className="animate-spin" /> : null}{saving ? "Salvando..." : "Salvar"}</Button>
          <Button variant="secondary" onClick={() => setEditing(false)} disabled={saving}>Cancelar</Button>
        </div>
        <p className="mt-3 text-xs text-slate-500">Tipo e SKU pai nao sao editaveis aqui (definem a estrutura de variacoes na importacao).</p>
      </Card>
    );
  }

  const fields: Array<[string, unknown]> = [
    ["Nome original", product.originalName],
    ["Codigo/SKU", product.sku],
    ["GTIN", product.gtin],
    ["Marca", product.brand],
    ["Preco", money(product.price)],
    ["Estoque", product.stock],
    ["NCM", product.ncm],
    ["Peso liquido", pesoLiquido],
    ["Peso bruto", pesoBruto],
    ["Largura", largura],
    ["Altura", altura],
    ["Profundidade", profundidade],
    ["Tipo", product.relationType ?? product.productType],
    ["Grupo/Familia", raw.Grupo],
    ["SKU pai", product.parentSku]
  ];

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold">Produto da planilha</h2>
        {linkInfo ? (
          <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
            <LinkIcon size={13} />
            <span className="truncate">{linkInfo}</span>
          </span>
        ) : (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">Sem link ML</span>
        )}
        <Button variant="secondary" className="h-8 px-3 text-xs" onClick={() => setEditing(true)}><Pencil size={13} /> Editar</Button>
      </div>
      <dl className="grid gap-3 text-sm">
        {fields.map(([label, value]) => (
          <div key={String(label)} className="grid grid-cols-[130px_1fr] gap-3">
            <dt className="text-slate-500">{label}</dt>
            <dd className="font-medium text-slate-900">{value ? String(value) : "-"}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 border-t border-slate-100 pt-4">
        <p className="mb-2 text-sm font-medium">Descricao enviada</p>
        <p className="whitespace-pre-line text-sm leading-6 text-slate-700">{String(raw.DescricaoCliente ?? "Sem descricao do cliente.")}</p>
      </div>
      <div className="mt-4 flex flex-wrap items-start gap-2">
        {Boolean(informedLink) && (
          <a className="inline-flex max-w-full items-center gap-2 truncate rounded-md border border-slate-200 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-slate-50" href={informedLink} target="_blank" rel="noreferrer">
            <ExternalLink size={15} /> Abrir link informado
          </a>
        )}
        <EnrichMissingPanel productId={product.id} compact />
      </div>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function formatLinkInfo(linkParse: Record<string, unknown>) {
  const productId = linkParse.extracted_product_id || linkParse.extracted_universal_product_id;
  const itemId = linkParse.extracted_item_id;
  return [productId, itemId].filter(Boolean).join(" / ");
}
