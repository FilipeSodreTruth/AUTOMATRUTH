"use client";

import { useState } from "react";
import { Download, ExternalLink, ImageOff, Images, Link as LinkIcon, ListChecks } from "lucide-react";
import { MercadoLivreCandidate } from "@prisma/client";
import { ConfidenceBadge, ScoreBadge } from "@/components/Badges";
import { Button, Card } from "@/components/ui";
import { fromJsonString } from "@/lib/json";
import { buildItemUrl, buildProductUrl, resolveCandidateMainLink } from "@/lib/ml-links";
import { money } from "@/lib/utils";

export function MercadoLivreCandidateCard({ productId, candidate, linked = false, productGtin = null, linkIds = [] }: { productId: string; candidate: MercadoLivreCandidate; linked?: boolean; productGtin?: string | null; linkIds?: string[] }) {
  const [imageBroken, setImageBroken] = useState(false);
  const [attrsOpen, setAttrsOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const parsedAttrs = fromJsonString<any[]>(candidate.attributes, []);
  const attrs = Array.isArray(parsedAttrs) ? parsedAttrs.slice(0, attrsOpen ? 20 : 5) : [];
  const photos = candidateImages(candidate.imageUrl, candidate.pictures);
  const itemLink = candidate.mlItemId ? buildItemUrl(candidate.mlItemId) : null;
  const productLink = candidate.mlProductId ? buildProductUrl(candidate.mlProductId) : null;
  const mainLink = candidate.permalink || itemLink || productLink;
  const resolvedMainLink = resolveCandidateMainLink(candidate) || mainLink;
  // Candidato que veio do LINK informado na planilha: pelo tipo de origem OU
  // quando o id do candidato bate com o id extraido do link.
  const idMatchesLink = linkIds.some((id) => id && (id === candidate.mlProductId || id === candidate.mlItemId));
  const fromLink = candidate.sourceType === "produto_do_link" || candidate.sourceType === "item_do_link" || idMatchesLink;
  // GTIN igual ao do produto = prova forte de ser o mesmo item (mesmo codigo de barras).
  const gtinMatch = onlyDigits(productGtin).length >= 8 && onlyDigits(candidate.gtin) === onlyDigits(productGtin);

  // Confirmar: vincula o anuncio e libera tudo para a IA (titulo, ficha tecnica
  // e descricao - buscada via API ML pela rota de decisao se ainda nao houver).
  // Ignorar: descarta o candidato sem vinculo.
  async function decide(decision: "confirmed" | "ignored") {
    setSaving(true);
    setMessage(decision === "confirmed" ? "Confirmando e buscando descricao..." : "Ignorando candidato...");
    try {
      const response = await fetch(`/api/n8n/products/${productId}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          candidateId: decision === "confirmed" ? candidate.id : null,
          decision,
          useTechnicalMl: decision === "confirmed" ? "sim" : "nao",
          useQuestionsMl: false
        })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao salvar decisao.");
      setMessage(decision === "confirmed" ? "Confirmado. Atualizando pagina..." : "Ignorado. Atualizando pagina...");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Falha ao salvar decisao.");
      setSaving(false);
    }
  }

  return (
    <Card className={`overflow-hidden ${linked ? "ring-2 ring-emerald-500" : fromLink ? "ring-2 ring-blue-500" : gtinMatch ? "ring-2 ring-emerald-400" : ""}`}>
      {fromLink ? (
        <div className="flex items-center gap-2 border-b border-blue-100 bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-800">
          <LinkIcon size={14} /> Este anuncio veio do link informado na planilha — provavelmente e o seu produto.
        </div>
      ) : gtinMatch ? (
        <div className="flex items-center gap-2 border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
          <LinkIcon size={14} /> GTIN igual ao do seu produto ({onlyDigits(candidate.gtin)}) — e o mesmo item.
        </div>
      ) : null}
      <div className="grid gap-4 p-4 sm:grid-cols-[132px_1fr]">
        <div className="flex aspect-square items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800">
          {candidate.imageUrl && !imageBroken ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={candidate.imageUrl} alt="" className="h-full w-full rounded-md object-contain" onError={() => setImageBroken(true)} />
          ) : (
            <ImageOff className="text-slate-400 dark:text-slate-500" />
          )}
        </div>
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap gap-2">
            {linked && <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white">Em uso no cadastro</span>}
            {fromLink && <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-1 text-xs font-bold text-white"><LinkIcon size={12} /> Do seu link</span>}
            {!fromLink && gtinMatch && <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white">GTIN confere</span>}
            <ScoreBadge score={candidate.score} />
            <ConfidenceBadge level={candidate.confidenceLevel} />
            <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300">{sourceLabel(candidate.sourceType)}</span>
          </div>
          <h3 className="line-clamp-2 font-semibold text-slate-950">{candidate.title ?? candidate.name ?? "Candidato sem titulo"}</h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{candidate.mlItemId ?? candidate.mlProductId ?? "Sem ID"} · {money(candidate.price)}</p>
          <div className="mt-3 grid gap-2 text-sm text-slate-700 dark:text-slate-300 md:grid-cols-2">
            <p><span className="text-slate-500 dark:text-slate-400">Categoria:</span> {candidate.categoryName ?? candidate.categoryId ?? "-"}</p>
            <p><span className="text-slate-500 dark:text-slate-400">Dominio:</span> {candidate.domainName ?? candidate.domainId ?? "-"}</p>
            <p><span className="text-slate-500 dark:text-slate-400">Marca:</span> {candidate.brand ?? "-"}</p>
            <p><span className="text-slate-500 dark:text-slate-400">GTIN:</span> {candidate.gtin ?? "-"}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {attrs.map((attr: any, index) => (
              <span key={`${attr.id ?? attr.name ?? index}`} className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-1 text-xs text-slate-700 dark:text-slate-300">{attr.name ?? attr.id}: {attr.value_name ?? attr.value ?? "-"}</span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-slate-100 dark:border-slate-800 p-4">
        {!linked && (
          <Button onClick={() => decide("confirmed")} disabled={saving}>
            {saving ? "Salvando..." : "Confirmar produto"}
          </Button>
        )}
        {!linked && (
          <Button variant="ghost" onClick={() => decide("ignored")} disabled={saving}>
            Ignorar
          </Button>
        )}
        {resolvedMainLink && <a className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800" href={resolvedMainLink} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Abrir no ML</a>}
        {itemLink && itemLink !== resolvedMainLink && <a className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800" href={itemLink} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Abrir anuncio</a>}
        <Button variant="secondary" onClick={() => setPhotosOpen(!photosOpen)}><Images size={16} /> Fotos ({photos.length})</Button>
        {photos.length > 0 && <a className="inline-flex h-10 items-center gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800" href={`/api/candidates/${candidate.id}/images/0`}><Download size={16} /> Baixar principal</a>}
        <Button variant="ghost" onClick={() => setAttrsOpen(!attrsOpen)}><ListChecks size={16} /> Ver atributos</Button>
        {message && <p className="w-full text-sm font-medium text-slate-600 dark:text-slate-300">{message}</p>}
      </div>
      {photosOpen && (
        <div className="grid gap-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {photos.map((photo, index) => (
            <div key={`${photo}-${index}`} className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2">
              <div className="flex aspect-square items-center justify-center rounded bg-slate-100 dark:bg-slate-800">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo} alt="" className="h-full w-full object-contain" />
              </div>
              <div className="mt-2 flex gap-2">
                <a className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800" href={photo} target="_blank" rel="noreferrer">
                  <ExternalLink size={13} /> Ver
                </a>
                <a className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md bg-slate-900 text-xs font-medium text-white hover:bg-slate-800" href={`/api/candidates/${candidate.id}/images/${index}`}>
                  <Download size={13} /> Baixar
                </a>
              </div>
            </div>
          ))}
          {photos.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Nenhuma foto disponivel para este candidato.</p>}
        </div>
      )}
    </Card>
  );
}

function onlyDigits(value?: string | null) {
  return String(value ?? "").replace(/\D/g, "");
}

function sourceLabel(sourceType: string) {
  const labels: Record<string, string> = {
    produto_do_link: "Link da planilha (catalogo)",
    item_do_link: "Link da planilha (anuncio)",
    produto_catalogo: "Catalogo ML",
    busca_produto_por_nome: "Busca por nome",
    busca_produto_por_gtin: "Busca por GTIN",
    extension: "Capturado pela extensao",
    extension_search: "Busca pela extensao"
  };
  return labels[sourceType] ?? sourceType;
}

function candidateImages(imageUrl?: string | null, pictures?: string | null) {
  const parsed = fromJsonString<any[]>(pictures, []);
  const urls = parsed
    .map((picture) => {
      if (typeof picture === "string") return picture;
      return picture?.secure_url || picture?.url;
    })
    .filter(Boolean);
  if (imageUrl) urls.unshift(imageUrl);
  return [...new Set(urls)];
}
