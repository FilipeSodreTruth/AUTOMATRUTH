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
// 1) fotos proprias; 2) candidato CONFIRMADO; 3) foto MANUAL do usuario.
// Sugestao de anuncio NAO confirmada NAO entra (pode ser match fuzzy errado, ex.:
// uma mangueira trançada casada com "Conexao C/ Registro Ar Quente"). So o que o
// usuario escolheu/confirmou vira fonte da descricao; sem isso, usa so a planilha.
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
  return resolveAiReferenceUrls({
    aiReferenceSource: source.aiReferenceSource,
    aiReferenceImages: source.aiReferenceImages,
    referencePhotoUrls: source.referencePhotoUrls,
    manualPhotoUrl: source.manualPhotoUrl,
    candidate: confirmed
  });
}

// O ML costuma devolver imagem em http:// (campo thumbnail/url). O app roda em
// https -> o navegador BLOQUEIA como mixed content e a foto "some" (dispara
// onError). Sobe pra https, que o ML serve igual. Vazio continua vazio.
export function toHttps(url?: string | null): string {
  const value = String(url ?? "").trim();
  if (!value) return "";
  return value.startsWith("http://") ? "https://" + value.slice("http://".length) : value;
}

export function candidateImageUrls(candidate?: Pick<MercadoLivreCandidate, "imageUrl" | "pictures"> | null) {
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
// vinculado (respeitando a selecao); 3) foto manual; 4) fotos proprias
// cadastradas quando as fontes anteriores nao tem fotos.
export function resolveAiReferenceUrls(opts: {
  aiReferenceSource?: string | null;
  aiReferenceImages?: string | null;
  referencePhotoUrls?: string | null;
  manualPhotoUrl?: string | null;
  candidate?: Pick<MercadoLivreCandidate, "imageUrl" | "pictures"> | null;
}): string[] {
  const stored = fromJsonString<unknown>(opts.aiReferenceImages, []);
  const own = Array.isArray(stored)
    ? stored.filter((url): url is string => typeof url === "string" && Boolean(url.trim()))
    : [];
  if (opts.aiReferenceSource === "own" && own.length) return own;
  const linkedPhotos = opts.candidate ? selectReferenceUrls(candidateImageUrls(opts.candidate), opts.referencePhotoUrls) : [];
  if (linkedPhotos.length) return linkedPhotos;
  if (opts.manualPhotoUrl?.trim()) return [opts.manualPhotoUrl];
  return own;
}

// A API de imagem recebe UMA foto so (lib/openai-image.ts: fetchFirstReference usa
// a primeira que baixar). Como cada slot pede um angulo diferente (2 = lateral,
// 3 = verso, 4 = de cima), mandar sempre a primeira faz o modelo INVENTAR o angulo
// que ele nao viu. O diretor de arte informa, por imagem, qual foto mostra o angulo
// certo (artDirection.referencia_por_imagem, 1-based); aqui essa foto vai pra frente
// da lista. O resto continua atras como fallback de download - nunca descarta URL.
// Fotos que podem virar REFERENCIA DE GERACAO, pelo rotulo do diretor de arte
// (artDirection.fotos[].tipo). Anuncio do ML mistura card de infografico e foto da
// caixa junto das fotos limpas do produto - e a API de imagem nao "le" a referencia
// pra se informar, ela REDESENHA em cima. Card como referencia unica sai um card
// reproduzido, com o texto e os logos do vendedor concorrente. Se o filtro esvaziar
// (rotulo errado, anuncio so de card, brief antigo sem o campo) devolve a lista
// inteira: ficar SEM referencia e pior que referencia ruim.
export function eligibleReferenceUrls(urls: string[], artDirection: unknown): string[] {
  const fotos = (artDirection as { fotos?: Array<{ n?: unknown; tipo?: unknown }> } | null)?.fotos;
  if (!Array.isArray(fotos) || !fotos.length) return urls;

  const barradas = new Set(
    fotos
      .filter((f) => f && f.tipo && String(f.tipo).trim().toLowerCase() !== "produto")
      .map((f) => Number(f.n))
      .filter((n) => Number.isInteger(n))
  );
  if (!barradas.size) return urls;

  const filtradas = urls.filter((_, i) => !barradas.has(i + 1));
  return filtradas.length ? filtradas : urls;
}

export function orderReferencesForSlot(urls: string[], artDirection: unknown, slot: string): string[] {
  if (urls.length < 2) return urls;
  const pool = eligibleReferenceUrls(urls, artDirection);
  const map = (artDirection as { referencia_por_imagem?: Record<string, unknown> } | null)?.referencia_por_imagem;
  if (!map || typeof map !== "object") return pool;

  const index = Number(map[String(slot).charAt(0)]); // "2-especificacoes" -> "2"
  // O indice do diretor numera a lista ORIGINAL (foi ela que ele viu), nao a filtrada.
  if (!Number.isInteger(index) || index < 1 || index > urls.length) return pool;

  const chosen = urls[index - 1];
  if (!pool.includes(chosen)) return pool; // apontou pra uma foto barrada
  return [chosen, ...pool.filter((url) => url !== chosen)];
}
