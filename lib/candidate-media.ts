import { MercadoLivreCandidate, ReviewDecision } from "@prisma/client";
import { fromJsonString } from "@/lib/json";

// O candidato "em uso": o confirmado na decisao, senao o principal (primeiro).
// Espelha a escolha feita em buildProductCopyPrompt.
export function pickDecisionCandidate(source: {
  decisions: ReviewDecision[];
  candidates: MercadoLivreCandidate[];
}): MercadoLivreCandidate | null {
  const decision = source.decisions[0];
  const candidate = decision?.candidateId
    ? source.candidates.find((item) => item.id === decision.candidateId)
    : source.candidates[0];
  return candidate ?? null;
}

// Foto(s) que a DESCRICAO deve usar, com a prioridade CORRETA:
// 1) fotos proprias; 2) candidato CONFIRMADO; 3) foto MANUAL do usuario;
// 4) candidato sugerido (topo) - so como ultimo recurso.
// O bug que isto corrige: uma sugestao NAO confirmada (match fuzzy errado, ex.:
// uma mangueira trançada casada com "Conexao C/ Registro Ar Quente") tinha
// prioridade sobre a foto que o usuario subiu de proposito -> a IA descrevia a
// foto errada. Foto manual = escolha explicita do usuario, vence a sugestao.
export function resolveCopyPhotoUrls(source: {
  decisions: ReviewDecision[];
  candidates: MercadoLivreCandidate[];
  aiReferenceSource?: string | null;
  aiReferenceImages?: string | null;
  referencePhotoUrls?: string | null;
  manualPhotoUrl?: string | null;
}): string[] {
  const decision = source.decisions[0];
  const confirmed = decision?.candidateId
    ? source.candidates.find((item) => item.id === decision.candidateId) ?? null
    : null;
  const primary = resolveAiReferenceUrls({
    aiReferenceSource: source.aiReferenceSource,
    aiReferenceImages: source.aiReferenceImages,
    referencePhotoUrls: source.referencePhotoUrls,
    manualPhotoUrl: source.manualPhotoUrl,
    candidate: confirmed
  });
  if (primary.length) return primary;
  // Sem proprias, sem confirmado e sem manual: cai na sugestao do topo.
  const top = source.candidates[0];
  return top ? candidateImageUrls(top) : [];
}

// O ML costuma devolver imagem em http:// (campo thumbnail/url). O app roda em
// https -> o navegador BLOQUEIA como mixed content e a foto "some" (dispara
// onError). Sobe pra https, que o ML serve igual. Vazio continua vazio.
export function toHttps(url?: string | null): string {
  const value = String(url ?? "").trim();
  if (!value) return "";
  return value.startsWith("http://") ? "https://" + value.slice("http://".length) : value;
}

export function candidateImageUrls(candidate?: MercadoLivreCandidate | null) {
  if (!candidate) return [];

  const parsed = fromJsonString<any[]>(candidate.pictures, []);
  const urls = parsed
    .map((picture) => toHttps(typeof picture === "string" ? picture : picture?.secure_url || picture?.url))
    .filter((url): url is string => Boolean(url));

  if (candidate.imageUrl) urls.unshift(toHttps(candidate.imageUrl));
  return [...new Set(urls)];
}

// Aplica a SELECAO de fotos de referencia do usuario sobre as fotos disponiveis.
// `selectedJson` = ProductReview.referencePhotoUrls (JSON array de URLs escolhidas).
// Vazio/null = usa todas. Se a selecao nao casar com nenhuma disponivel (ex.: o
// anuncio mudou), cai para todas - nunca devolve lista vazia se ha fotos.
export function selectReferenceUrls(allPhotos: string[], selectedJson?: string | null): string[] {
  const selected = fromJsonString<string[]>(selectedJson, []).filter((url) => typeof url === "string" && url.trim());
  if (!selected.length) return allPhotos;
  const filtered = allPhotos.filter((url) => selected.includes(url));
  return filtered.length ? filtered : allPhotos;
}

// Resolve as fotos de referencia que a IA usa para gerar, na ordem de prioridade:
// 1) fotos PROPRIAS do usuario (aiReferenceSource === "own"); 2) fotos do anuncio
// vinculado (respeitando a selecao); 3) foto manual (produto sem anuncio).
export function resolveAiReferenceUrls(opts: {
  aiReferenceSource?: string | null;
  aiReferenceImages?: string | null;
  referencePhotoUrls?: string | null;
  manualPhotoUrl?: string | null;
  candidate?: MercadoLivreCandidate | null;
}): string[] {
  if (opts.aiReferenceSource === "own") {
    const own = fromJsonString<string[]>(opts.aiReferenceImages, []).filter((url) => typeof url === "string" && url.trim());
    if (own.length) return own;
  }
  const linkedPhotos = opts.candidate ? selectReferenceUrls(candidateImageUrls(opts.candidate), opts.referencePhotoUrls) : [];
  if (linkedPhotos.length) return linkedPhotos;
  return [opts.manualPhotoUrl].filter((url): url is string => Boolean(url && url.trim()));
}
