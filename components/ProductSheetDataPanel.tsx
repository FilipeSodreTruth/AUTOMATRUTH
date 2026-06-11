import { ProductReview } from "@prisma/client";
import { ExternalLink, Link as LinkIcon } from "lucide-react";
import { Card } from "@/components/ui";
import { fromJsonString } from "@/lib/json";
import { money } from "@/lib/utils";

export function ProductSheetDataPanel({ product }: { product: ProductReview }) {
  const raw = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
  const linkParse = fromJsonString<Record<string, unknown>>(product.linkParse, {});
  const informedLink = String(raw.LinkAnuncio ?? raw["Link do Anuncio"] ?? raw.product_link ?? raw.Link ?? "").trim();
  const linkInfo = formatLinkInfo(linkParse);
  const fields: Array<[string, unknown]> = [
    ["Nome original", product.originalName],
    ["Codigo/SKU", product.sku],
    ["GTIN", product.gtin],
    ["Marca", product.brand],
    ["Preco", money(product.price)],
    ["Estoque", product.stock],
    ["NCM", product.ncm],
    ["Peso liquido", raw.PesoLiquido],
    ["Peso bruto", raw.PesoBruto],
    ["Largura", raw.Largura],
    ["Altura", raw.Altura],
    ["Profundidade", raw.Profundidade],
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
      {Boolean(informedLink) && (
        <a className="mt-4 inline-flex max-w-full items-center gap-2 truncate rounded-md border border-slate-200 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-slate-50" href={informedLink} target="_blank" rel="noreferrer">
          <ExternalLink size={15} /> Abrir link informado
        </a>
      )}
    </Card>
  );
}

function formatLinkInfo(linkParse: Record<string, unknown>) {
  const productId = linkParse.extracted_product_id || linkParse.extracted_universal_product_id;
  const itemId = linkParse.extracted_item_id;
  return [productId, itemId].filter(Boolean).join(" / ");
}
