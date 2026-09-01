"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Download, ExternalLink, ImageOff, ImagePlus, Images, Link as LinkIcon, ListChecks, Loader2 } from "lucide-react";
import { MercadoLivreCandidate } from "@prisma/client";
import { scorePercent } from "@/components/Badges";
import { Chip, Panel, Score } from "@/components/hud";
import { Button } from "@/components/ui";
import { candidateMatchReason } from "@/lib/candidate-reason";
import { toHttps } from "@/lib/candidate-media";
import { fromJsonString } from "@/lib/json";
import { confidenceTone } from "@/lib/hud";
import { buildItemUrl, buildProductUrl, resolveCandidateMainLink } from "@/lib/ml-links";
import { confidenceLabel, money } from "@/lib/utils";

export function MercadoLivreCandidateCard({ productId, candidate, linked = false, productGtin = null, linkIds = [] }: { productId: string; candidate: MercadoLivreCandidate; linked?: boolean; productGtin?: string | null; linkIds?: string[] }) {
  const router = useRouter();
  const [imageBroken, setImageBroken] = useState(false);
  const [attrsOpen, setAttrsOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addingPhoto, setAddingPhoto] = useState<number | null>(null);
  const [addedPhotos, setAddedPhotos] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const parsedAttrs = fromJsonString<any[]>(candidate.attributes, []);
  const attrs = Array.isArray(parsedAttrs) ? parsedAttrs.slice(0, attrsOpen ? 20 : 5) : [];
  const photos = candidateImages(candidate.imageUrl, candidate.pictures);
  const mainImage = toHttps(candidate.imageUrl) || photos[0] || "";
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
  // Motivo (hover) do score/confianca: score + correspondencias, conflitos e alertas.
  const matchReason = candidateMatchReason({
    score: candidate.score,
    matches: candidate.matches,
    conflicts: candidate.conflicts,
    warnings: candidate.warnings
  });
  const ringTone = linked ? "var(--ok)" : fromLink ? "var(--info)" : gtinMatch ? "var(--ok)" : null;

  // Confirmar: vincula o anuncio e libera tudo para a IA (titulo, ficha tecnica
  // e descricao - buscada via API ML pela rota de decisao se ainda nao houver).
  // Ignorar: descarta o candidato sem vinculo.
  async function decide(decision: "confirmed" | "ignored") {
    setSaving(true);
    setMessage(decision === "confirmed" ? "Confirmando e buscando descrição..." : "Ignorando candidato...");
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
      if (!response.ok || !result.ok) throw new Error(result.error || "Falha ao salvar decisão.");
      setMessage(decision === "confirmed" ? "Confirmado. Atualizando página..." : "Ignorado. Atualizando página...");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Falha ao salvar decisão.");
      setSaving(false);
    }
  }

  // Manda a foto do anuncio para a galeria FINAL do cadastro (slot "extra-N",
  // aprovada, entra no export junto das 4 da IA) - nao e foto de referencia.
  // Passa pela rota de download do candidato porque o CDN do ML nao libera CORS.
  async function addPhotoToProduct(index: number) {
    setAddingPhoto(index);
    setMessage(null);
    try {
      const downloaded = await fetch(`/api/candidates/${candidate.id}/images/${index}`);
      if (!downloaded.ok) throw new Error("Nao foi possivel baixar a foto do anuncio.");
      const blob = await downloaded.blob();
      const form = new FormData();
      form.append("files", new File([blob], `ml-${candidate.id}-${index}.jpg`, { type: blob.type || "image/jpeg" }));
      // Marca a origem: a rota poe foto de anuncio em quadro branco 1200x1200.
      form.append("origem", "anuncio");
      const saved = await fetch(`/api/products/${productId}/extra-images`, { method: "POST", body: form });
      const result = await saved.json().catch(() => ({}));
      if (!saved.ok || !result.ok) throw new Error(result.error || "Falha ao adicionar a foto ao cadastro.");
      setAddedPhotos((prev) => [...prev, index]);
      setMessage("Foto adicionada ao cadastro em 1200x1200 com fundo branco (aparece em \"Minhas fotos extras\", na aba de imagens).");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Falha ao adicionar a foto ao cadastro.");
    } finally {
      setAddingPhoto(null);
    }
  }

  return (
    <Panel variant="flat" className="overflow-hidden" style={ringTone ? { boxShadow: `0 0 0 2px ${ringTone}` } : undefined}>
      {fromLink ? (
        <div
          className="flex items-center gap-2 border-b px-4 py-2 text-xs font-semibold"
          style={{ borderColor: "color-mix(in srgb, var(--info) 30%, transparent)", background: "color-mix(in srgb, var(--info) 12%, transparent)", color: "var(--info)" }}
        >
          <LinkIcon size={14} /> Este anúncio veio do link informado na planilha — provavelmente é o seu produto.
        </div>
      ) : gtinMatch ? (
        <div
          className="flex items-center gap-2 border-b px-4 py-2 text-xs font-semibold"
          style={{ borderColor: "color-mix(in srgb, var(--ok) 30%, transparent)", background: "color-mix(in srgb, var(--ok) 12%, transparent)", color: "var(--ok)" }}
        >
          <LinkIcon size={14} /> GTIN igual ao do seu produto ({onlyDigits(candidate.gtin)}) — é o mesmo item.
        </div>
      ) : null}
      <div className="grid gap-4 p-4 sm:grid-cols-[132px_1fr]">
        <div className="flex aspect-square items-center justify-center rounded-control" style={{ background: "color-mix(in srgb, var(--line) 40%, transparent)" }}>
          {mainImage && !imageBroken ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mainImage} alt="" className="h-full w-full rounded-control object-contain" onError={() => setImageBroken(true)} />
          ) : (
            <ImageOff style={{ color: "var(--muted)" }} />
          )}
        </div>
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {linked && <Chip tone="ok">Em uso no cadastro</Chip>}
            {fromLink && (
              <Chip tone="info">
                <span className="inline-flex items-center gap-1"><LinkIcon size={11} /> Do seu link</span>
              </Chip>
            )}
            {!fromLink && gtinMatch && <Chip tone="ok">GTIN confere</Chip>}
            <span title={matchReason} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
              Score <Score value={scorePercent(candidate.score)} />%
            </span>
            <span title={matchReason}>
              <Chip tone={confidenceTone(candidate.confidenceLevel)}>{confidenceLabel(candidate.confidenceLevel)}</Chip>
            </span>
            <Chip tone="muted">{sourceLabel(candidate.sourceType)}</Chip>
          </div>
          <h3 className="line-clamp-2 font-semibold" style={{ color: "var(--ink)" }}>{candidate.title ?? candidate.name ?? "Candidato sem título"}</h3>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}><code className="font-mono">{candidate.mlItemId ?? candidate.mlProductId ?? "Sem ID"}</code> · <span className="tabular-nums">{money(candidate.price)}</span></p>
          <div className="mt-3 grid gap-2 text-sm md:grid-cols-2" style={{ color: "var(--ink)" }}>
            <p><span style={{ color: "var(--muted)" }}>Categoria:</span> {candidate.categoryName ?? candidate.categoryId ?? "-"}</p>
            <p><span style={{ color: "var(--muted)" }}>Domínio:</span> {candidate.domainName ?? candidate.domainId ?? "-"}</p>
            <p><span style={{ color: "var(--muted)" }}>Marca:</span> {candidate.brand ?? "-"}</p>
            <p><span style={{ color: "var(--muted)" }}>GTIN:</span> <code className="font-mono">{candidate.gtin ?? "-"}</code></p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {attrs.map((attr: any, index) => (
              <span
                key={`${attr.id ?? attr.name ?? index}`}
                className="rounded-card px-2 py-1 text-xs"
                style={{ background: "color-mix(in srgb, var(--line) 40%, transparent)", color: "var(--ink)" }}
              >
                {attr.name ?? attr.id}: {attr.value_name ?? attr.value ?? "-"}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-t p-4" style={{ borderColor: "var(--line)" }}>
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
        {resolvedMainLink && (
          <a
            className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium"
            style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
            href={resolvedMainLink}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={16} /> Abrir no ML
          </a>
        )}
        {itemLink && itemLink !== resolvedMainLink && (
          <a
            className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium"
            style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
            href={itemLink}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={16} /> Abrir anúncio
          </a>
        )}
        <Button variant="secondary" onClick={() => setPhotosOpen(!photosOpen)}><Images size={16} /> Fotos ({photos.length})</Button>
        {photos.length > 0 && (
          <a
            className="inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium"
            style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
            href={`/api/candidates/${candidate.id}/images/0`}
          >
            <Download size={16} /> Baixar principal
          </a>
        )}
        <Button variant="ghost" onClick={() => setAttrsOpen(!attrsOpen)}><ListChecks size={16} /> Ver atributos</Button>
        {message && <p className="w-full text-sm font-medium" style={{ color: "var(--muted)" }}>{message}</p>}
      </div>
      {photosOpen && (
        <div className="grid gap-3 border-t p-4 sm:grid-cols-2 lg:grid-cols-4" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 25%, transparent)" }}>
          {photos.map((photo, index) => (
            <div key={`${photo}-${index}`} className="rounded-card border p-2" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
              <div className="flex aspect-square items-center justify-center rounded" style={{ background: "color-mix(in srgb, var(--line) 40%, transparent)" }}>
                {/* Clicar na foto amplia na propria pagina (ver ImageLightbox). */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo} alt="" title="Clique para ampliar" className="h-full w-full cursor-zoom-in object-contain" />
              </div>
              <div className="mt-2 flex gap-2">
                <a
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-full text-xs font-medium"
                style={{ background: "var(--neon)", color: "var(--accent-ink)" }}
                  href={`/api/candidates/${candidate.id}/images/${index}`}
                >
                  <Download size={13} /> Baixar
                </a>
              </div>
              <button
                type="button"
                onClick={() => addPhotoToProduct(index)}
                disabled={addingPhoto !== null || addedPhotos.includes(index)}
                className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1 rounded-full border text-xs font-medium disabled:opacity-70"
                style={{ borderColor: addedPhotos.includes(index) ? "var(--ok)" : "var(--line)", color: addedPhotos.includes(index) ? "var(--ok)" : "var(--ink)" }}
                title="Usa esta foto no cadastro final, junto das 4 imagens da IA"
              >
                {addedPhotos.includes(index) ? (
                  <><Check size={13} /> No cadastro</>
                ) : addingPhoto === index ? (
                  <><Loader2 size={13} className="animate-spin" /> Adicionando...</>
                ) : (
                  <><ImagePlus size={13} /> Usar no cadastro</>
                )}
              </button>
            </div>
          ))}
          {photos.length === 0 && <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhuma foto disponível para este candidato.</p>}
        </div>
      )}
    </Panel>
  );
}

function onlyDigits(value?: string | null) {
  return String(value ?? "").replace(/\D/g, "");
}

function sourceLabel(sourceType: string) {
  const labels: Record<string, string> = {
    produto_do_link: "Link da planilha (catálogo)",
    item_do_link: "Link da planilha (anúncio)",
    produto_catalogo: "Catálogo ML",
    busca_produto_por_nome: "Busca por nome",
    busca_produto_por_gtin: "Busca por GTIN",
    extension: "Capturado pela extensão",
    extension_search: "Busca pela extensão"
  };
  return labels[sourceType] ?? sourceType;
}

function candidateImages(imageUrl?: string | null, pictures?: string | null) {
  const parsed = fromJsonString<any[]>(pictures, []);
  const urls = parsed
    .map((picture) => toHttps(typeof picture === "string" ? picture : picture?.secure_url || picture?.url))
    .filter(Boolean);
  if (imageUrl) urls.unshift(toHttps(imageUrl));
  return [...new Set(urls)];
}
