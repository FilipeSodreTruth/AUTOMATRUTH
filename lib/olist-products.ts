import { olistFetch } from "@/lib/olist-client";
import type { OlistProductPayload, OlistVariationPayload, OlistVariationImages } from "@/lib/olist-api-export";

export type UpsertAction = "created" | "updated" | "skipped";

export interface UpsertResult {
  ok: boolean;
  action: UpsertAction;
  olistId?: number;
  error?: string;
  unconfirmed?: boolean;
  raw?: unknown; // resposta crua do Tiny (para log/diagnostico)
}

export type OlistListItem = {
  id: number;
  sku?: string;
  tipoVariacao?: "N" | "P" | "V" | string;
  situacao?: "A" | "E" | string;
};
type OlistVariationRaw = { id: number; sku?: string; grade?: Array<{ chave?: string; valor?: string }> };

export type OlistProductResolution =
  | { kind: "found"; id: number }
  | { kind: "not_found" }
  | { kind: "blocked"; message: string };

export function selectOlistProductCandidate(
  items: OlistListItem[],
  sku: string,
  expectedType: "N" | "P"
): OlistProductResolution {
  const exact = items.filter((item) => String(item.sku ?? "") === sku);
  if (!exact.length) return { kind: "not_found" };

  const compatible = exact.filter(
    (item) => item.tipoVariacao === expectedType && item.situacao === "A"
  );
  if (!compatible.length) {
    const onlyVariations = exact.every((item) => item.tipoVariacao === "V");
    return {
      kind: "blocked",
      message: onlyVariations
        ? `O SKU ${sku} existe no Olist somente como variação e não pode ser atualizado como produto principal.`
        : `O SKU ${sku} existe no Olist, mas não há um produto principal ativo compatível com esta exportação.`
    };
  }

  if (compatible.length > 1) {
    return {
      kind: "blocked",
      message: `SKU duplicado no Olist: existem múltiplos produtos ativos compatíveis para o SKU ${sku}. Corrija o cadastro no Olist e tente novamente.`
    };
  }

  return { kind: "found", id: compatible[0].id };
}

// Procura um produto principal ativo no Tiny pelo codigo (SKU). A lista pode
// incluir variacoes e registros excluidos que nao aparecem como duplicados no
// painel; eles nunca sao candidatos de escrita.
export async function findOlistProductByCode(
  sku: string,
  expectedType: "N" | "P",
  projectId: string
): Promise<OlistProductResolution> {
  const res = await olistFetch<{ data?: OlistListItem[]; itens?: OlistListItem[] }>("/produtos", { query: { codigo: sku } }, projectId);
  if (!res.ok) {
    return {
      kind: "blocked",
      message: `Não foi possível consultar o SKU ${sku} no Olist (${olistError(res.body, res.status)}).`
    };
  }
  const list = Array.isArray(res.body?.data)
    ? res.body.data
    : Array.isArray(res.body?.itens)
      ? res.body.itens
      : null;
  if (!list) {
    return {
      kind: "blocked",
      message: `Não foi possível consultar o SKU ${sku} no Olist (resposta inválida da listagem de produtos).`
    };
  }
  return selectOlistProductCandidate(list, sku, expectedType);
}

// Cache em memoria das marcas ja resolvidas por projeto (nome normalizado -> id).
const brandCache = new Map<string, Map<string, number>>();

// Normaliza texto p/ comparar sem depender de acentos/caixa/espacos.
function normText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Resolve o id da marca no Tiny pelo nome: procura na 1a pagina de /marcas
// (filtro local, case/acentos-insensitive) e, se nao achar, CRIA via POST /marcas.
// Best-effort: nunca lanca - devolve null se nao conseguir (produto sai sem marca).
export async function resolveOlistBrandId(nome: string, projectId: string): Promise<number | null> {
  const clean = String(nome ?? "").trim();
  if (!clean) return null;
  const key = normText(clean);

  let cache = brandCache.get(projectId);
  if (cache?.has(key)) return cache.get(key) ?? null;
  if (!cache) {
    cache = new Map();
    brandCache.set(projectId, cache);
  }

  try {
    const res = await olistFetch<{ data?: Array<{ id?: number; nome?: string }>; itens?: Array<{ id?: number; nome?: string }> }>(
      "/marcas",
      { query: { limit: 100 } },
      projectId
    );
    const list = (res.ok && (res.body?.data || res.body?.itens)) || [];
    const found = list.find((m) => normText(m?.nome) === key);
    if (found?.id != null) {
      cache.set(key, found.id);
      return found.id;
    }
    const created = await olistFetch<{ data?: { id?: number }; id?: number }>("/marcas", { method: "POST", body: { nome: clean } }, projectId);
    const id = created.body?.data?.id ?? created.body?.id ?? null;
    if (id != null) {
      cache.set(key, id);
      return id;
    }
  } catch {
    // best-effort: sem marca e melhor que derrubar a exportacao.
  }
  return null;
}

// Imagens do produto: o Tiny IGNORA `anexos` no corpo do POST/PUT /produtos
// (caso real 2026-08-03: 4 URLs validas enviadas inline, produto criado com
// anexos:[]) - como variacoes/estoque, anexos tem endpoint proprio. Este PUT
// SUBSTITUI o conjunto inteiro (idempotente). Best-effort: nunca lanca.
export async function syncOlistAttachments(
  produtoId: number | undefined,
  links: string[],
  projectId: string
): Promise<string | null> {
  if (!produtoId || !links.length) return null;
  // externo:false = o Tiny baixa a imagem da URL e hospeda internamente.
  const body = links.map((url) => ({ url, externo: false }));
  const res = await olistFetch(`/produtos/${produtoId}/anexos`, { method: "PUT", body }, projectId);
  if (!res.ok) return `anexos: ${olistError(res.body, res.status)}`;
  return null;
}

// Fotos pertencem ao ID da variação. A ordem e a grade não identificam com
// segurança a foto de um SKU: só sincronizamos correspondências exatas e únicas.
async function syncOlistVariationImages(
  produtoId: number | undefined,
  images: OlistVariationImages[],
  projectId: string
): Promise<string | null> {
  const pending = images.filter(({ links }) => links.length);
  if (!pending.length) return null;
  if (!produtoId) return "Fotos das variações: Olist não retornou o ID do produto.";
  const errors: string[] = [];
  try {
    const res = await olistFetch<{ data?: { variacoes?: OlistVariationRaw[] }; variacoes?: OlistVariationRaw[] }>(
      `/produtos/${produtoId}`, {}, projectId
    );
    if (!res.ok) return `Fotos das variações: ${olistError(res.body, res.status)}`;
    const existing = res.body?.data?.variacoes ?? res.body?.variacoes;
    if (!Array.isArray(existing)) return "Fotos das variações: Olist não retornou uma lista válida de variações.";
    for (const image of pending) {
      const matches = existing.filter(v => v && String(v.sku ?? "") === image.sku);
      const id = matches[0]?.id;
      if (!image.sku || images.filter(other => other.sku === image.sku).length !== 1 ||
        matches.length !== 1 || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || id === produtoId ||
        existing.filter(v => v?.id === id).length !== 1) {
        errors.push(`Fotos da variação ${image.sku || "sem SKU"}: não foi possível identificar um cadastro único no Olist.`);
        continue;
      }
      try {
        const error = await syncOlistAttachments(id, image.links, projectId);
        if (error) errors.push(`Fotos da variação ${image.sku}: ${error}`);
      } catch (error) {
        errors.push(`Fotos da variação ${image.sku}: ${error instanceof Error ? error.message : "falha no envio"}`);
      }
    }
  } catch (error) {
    errors.push(`Fotos das variações: ${error instanceof Error ? error.message : "falha na consulta"}`);
  }
  return errors.length ? errors.join(" | ").slice(0, 1000) : null;
}

// O Tiny valida o DIGITO VERIFICADOR do gtin e recusa o produto inteiro com
// 400 {campo:"gtin"}. Decisao do dono (2026-08-03): o produto vai MESMO ASSIM -
// na recusa por gtin re-tentamos UMA vez sem o campo (produto entra "sem GTIN")
// e avisamos na tela. Outros 400 nao re-tentam.
function isGtinDigitError(body: unknown): boolean {
  const detalhes = (body as { detalhes?: Array<{ campo?: string }> })?.detalhes;
  return Array.isArray(detalhes) && detalhes.some((d) => d?.campo === "gtin");
}

const SEM_GTIN_AVISO = "enviado sem GTIN (dígito verificador inválido — corrija o código de barras no cadastro quando puder)";

// Remove gtin do produto e de todas as variacoes (o Tiny valida ambos).
function stripGtin(payload: OlistProductPayload): OlistProductPayload {
  const { gtin, ...rest } = payload;
  void gtin;
  const variacoes = rest.variacoes?.map((v) => {
    const { gtin: vg, ...vr } = v as { gtin?: string } & OlistVariationPayload;
    void vg;
    return vr as OlistVariationPayload;
  });
  return { ...rest, ...(variacoes ? { variacoes } : {}) } as OlistProductPayload;
}

function hasAnyGtin(payload: OlistProductPayload): boolean {
  if (payload.gtin) return true;
  return Boolean(payload.variacoes?.some((v) => (v as { gtin?: string }).gtin));
}

async function validatePersistedOlistId(
  id: number,
  sku: string,
  expectedType: "N" | "P",
  projectId: string
): Promise<boolean> {
  const res = await olistFetch<{
    data?: OlistListItem;
    id?: number;
    sku?: string;
    tipoVariacao?: string;
    situacao?: string;
  }>(`/produtos/${id}`, {}, projectId);
  if (!res.ok) return false;
  const item = res.body?.data ?? res.body;
  return (
    Number(item?.id) === id &&
    String(item?.sku ?? "") === sku &&
    item?.tipoVariacao === expectedType &&
    item?.situacao === "A"
  );
}

// Cria ou atualiza o produto. mode controla o que fazer quando o SKU ja existe.
export async function upsertOlistProduct(
  payload: OlistProductPayload,
  mode: "update" | "skip" | "create",
  projectId: string,
  persistedOlistId?: number,
  marcaNome?: string,
  variationImages: OlistVariationImages[] = []
): Promise<UpsertResult> {
  const sku = String(payload.sku || "").trim();
  const anexoLinks = (payload.anexos ?? []).map((a) => a.url).filter(Boolean);
  const failureAction: UpsertAction = mode === "create" ? "created" : "updated";

  if (!sku) {
    return { ok: false, action: failureAction, error: "Produto sem SKU/codigo." };
  }

  let existingId: number | null = null;
  if (sku) {
    const expectedType = payload.variacoes?.length ? "P" : "N";
    const hasValidPersistedId =
      mode !== "create" &&
      persistedOlistId != null &&
      Number.isFinite(persistedOlistId) &&
      persistedOlistId > 0 &&
      (await validatePersistedOlistId(persistedOlistId, sku, expectedType, projectId));
    if (hasValidPersistedId) {
      existingId = persistedOlistId;
    } else {
      const resolution = await findOlistProductByCode(sku, expectedType, projectId);
      if (resolution.kind === "blocked") {
        return { ok: false, action: failureAction, error: resolution.message };
      }
      if (resolution.kind === "found" && mode === "create") {
        return {
          ok: false,
          action: "created",
          error: `O SKU ${sku} já existe como produto principal ativo no Olist. A criação foi bloqueada para evitar duplicidade.`
        };
      }
      existingId = resolution.kind === "found" ? resolution.id : null;
    }
  }

  if (existingId && mode === "skip") {
    return { ok: true, action: "skipped", olistId: existingId };
  }

  // A resolucao de marca pode criar um cadastro no Tiny. Por isso ela so roda
  // depois que a selecao segura do produto autorizou este fluxo de escrita.
  if (marcaNome) {
    const marcaId = await resolveOlistBrandId(marcaNome, projectId);
    if (marcaId != null) payload.marca = { id: marcaId };
  }

  if (existingId && mode === "update") {
    // No PUT /produtos/{id} NAO vao `grade`/`variacoes` (endpoints proprios) nem `estoque`
    // (saldo via /estoque). Enviar aqui recriaria variacoes ou seria ignorado.
    const { variacoes, grade, estoque, ...body } = payload;
    void grade;
    void estoque;
    let gtinAviso: string | null = null;
    let res = await olistFetch<{ data?: { id?: number }; id?: number }>(`/produtos/${existingId}`, { method: "PUT", body }, projectId);
    if (!res.ok && !res.unconfirmed && isGtinDigitError(res.body) && body.gtin) {
      const { gtin, ...semGtin } = body;
      void gtin;
      res = await olistFetch<{ data?: { id?: number }; id?: number }>(`/produtos/${existingId}`, { method: "PUT", body: semGtin }, projectId);
      if (res.ok) gtinAviso = SEM_GTIN_AVISO;
    }
    if (!res.ok) return { ok: false, action: "updated", olistId: existingId, error: olistError(res.body, res.status), unconfirmed: res.unconfirmed, raw: res.body };
    // Reconcilia variacoes e anexos best-effort: falha individual nao derruba o produto.
    const varError = variacoes?.length ? await syncOlistVariations(existingId, variacoes, projectId) : null;
    const anexoError = await syncOlistAttachments(existingId, anexoLinks, projectId);
    const variationImageError = await syncOlistVariationImages(existingId, variationImages, projectId);
    const error = [gtinAviso, varError, anexoError, variationImageError].filter(Boolean).join(" | ") || undefined;
    return { ok: true, action: "updated", olistId: existingId, error };
  }

  // CREATE: manda tudo inline (variacoes + estoque inicial no proprio corpo).
  let gtinAviso: string | null = null;
  let res = await olistFetch<{ data?: { id?: number }; id?: number }>("/produtos", { method: "POST", body: payload }, projectId);
  if (!res.ok && !res.unconfirmed && isGtinDigitError(res.body) && hasAnyGtin(payload)) {
    res = await olistFetch<{ data?: { id?: number }; id?: number }>("/produtos", { method: "POST", body: stripGtin(payload) }, projectId);
    if (res.ok) gtinAviso = SEM_GTIN_AVISO;
  }
  if (!res.ok) return { ok: false, action: "created", error: olistError(res.body, res.status), unconfirmed: res.unconfirmed, raw: res.body };
  const id = res.body?.data?.id ?? res.body?.id;
  // Mesmo no create os anexos inline nao "pegam" - sincroniza pelo endpoint proprio.
  const anexoError = await syncOlistAttachments(id ?? undefined, anexoLinks, projectId);
  const variationImageError = await syncOlistVariationImages(id ?? undefined, variationImages, projectId);
  const error = [gtinAviso, anexoError, variationImageError].filter(Boolean).join(" | ") || undefined;
  return { ok: true, action: "created", olistId: id ?? undefined, error };
}

// Chave comparavel da grade de uma variacao (ordenada, sem acentos/caixa/espacos).
function normGrade(grade: Array<{ chave?: string; valor?: string }> | undefined): string {
  if (!Array.isArray(grade)) return "";
  return grade
    .map((g) => `${normText(g?.chave)}:${normText(g?.valor)}`)
    .filter((s) => s !== ":")
    .sort()
    .join(";");
}

// Rotulo legivel da grade (para mensagens de erro).
function gradeLabel(grade: Array<{ chave?: string; valor?: string }> | undefined): string {
  if (!Array.isArray(grade) || !grade.length) return "";
  return grade.map((g) => `${g?.chave ?? ""}:${g?.valor ?? ""}`).join(";");
}

// No UPDATE: pega as variacoes que ja existem no Tiny (GET /produtos/{id}), casa
// cada uma do payload por SKU (senao pela grade normalizada) e faz PUT na existente
// ou POST numa nova. Best-effort: acumula os erros de variacao e os devolve (o
// produto ja foi atualizado; variacao furada nao derruba tudo).
async function syncOlistVariations(
  produtoId: number,
  variacoes: OlistVariationPayload[],
  projectId: string
): Promise<string | null> {
  const errors: string[] = [];
  try {
    const res = await olistFetch<{ data?: { variacoes?: OlistVariationRaw[] }; variacoes?: OlistVariationRaw[] }>(
      `/produtos/${produtoId}`,
      {},
      projectId
    );
    const existing = res.body?.data?.variacoes || res.body?.variacoes || [];

    const bySku = new Map<string, number>();
    const byGrade = new Map<string, number>();
    for (const v of existing) {
      if (v?.sku) bySku.set(String(v.sku), v.id);
      const g = normGrade(v?.grade);
      if (g) byGrade.set(g, v.id);
    }

    for (let i = 0; i < variacoes.length; i++) {
      const v = variacoes[i];
      const id = (v.sku && bySku.get(String(v.sku))) || byGrade.get(normGrade(v.grade)) || null;
      const label = gradeLabel(v.grade) || v.sku || `#${i + 1}`;
      const send = (body: OlistVariationPayload) =>
        id
          ? olistFetch(`/produtos/${produtoId}/variacoes/${id}`, { method: "PUT", body }, projectId)
          : olistFetch(`/produtos/${produtoId}/variacoes`, { method: "POST", body }, projectId);
      let r = await send(v);
      // Mesmo fallback de gtin invalido do produto pai: re-tenta UMA vez sem o campo.
      if (!r.ok && !r.unconfirmed && isGtinDigitError(r.body) && (v as { gtin?: string }).gtin) {
        const { gtin, ...semGtin } = v as { gtin?: string } & OlistVariationPayload;
        void gtin;
        r = await send(semGtin as OlistVariationPayload);
        if (r.ok) errors.push(`variacao ${label}: ${SEM_GTIN_AVISO}`);
      }
      if (!r.ok) errors.push(`variacao ${label}: ${olistError(r.body, r.status)}`);
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : "falha ao sincronizar variacoes");
  }
  return errors.length ? errors.join(" | ").slice(0, 1000) : null;
}

// Define o saldo do produto num deposito (best-effort: nao derruba a exportacao).
// tipo "B" = balanco (ajusta o saldo para a quantidade informada).
export async function setOlistStock(olistProductId: number, quantidade: number, projectId: string): Promise<boolean> {
  if (!olistProductId || !Number.isFinite(quantidade)) return false;
  try {
    const deposits = await olistFetch<{ data?: Array<{ id: number; padrao?: boolean }>; itens?: Array<{ id: number; padrao?: boolean }> }>(
      "/depositos",
      {},
      projectId
    );
    const list = deposits.body?.data || deposits.body?.itens || [];
    const deposito = list.find((d) => d.padrao) || list[0];
    if (!deposito?.id) return false;
    const res = await olistFetch(`/estoque/${olistProductId}`, { method: "POST", body: { deposito: { id: deposito.id }, tipo: "B", quantidade } }, projectId);
    return res.ok;
  } catch {
    return false;
  }
}

// Formata os detalhes do erro do Tiny (ErrorDTO.detalhes pode ser array de objetos
// ou de strings) de forma legivel.
function formatDetalhes(detalhes: unknown): string {
  if (!detalhes) return "";
  const arr = Array.isArray(detalhes) ? detalhes : [detalhes];
  return arr
    .map((d) => {
      if (typeof d === "string") return d;
      if (d && typeof d === "object") {
        const dd = d as any;
        const campo = dd.campo || dd.field || dd.propriedade || "";
        const msg = dd.mensagem || dd.message || dd.erro || dd.descricao || "";
        return [campo, msg].filter(Boolean).join(": ") || JSON.stringify(dd);
      }
      return String(d ?? "");
    })
    .filter(Boolean)
    .slice(0, 10)
    .join("; ");
}

// Explicacao humana para status HTTP que o Tiny devolve com corpo VAZIO (sem
// ErrorDTO). Caso real de producao (2026-08-03): leitura funcionava e toda
// escrita dava 403 corpo vazio = usuario que autorizou o app sem permissao de
// escrita na conta Tiny. Sem isso a UI mostrava o inutil "Erro do Olist. — raw:{}".
function statusHint(status: number | undefined): string | null {
  if (!status) return null;
  if (status === 401) return "Olist recusou o acesso (HTTP 401): token inválido. Reconecte o Olist em Configurações.";
  if (status === 403) {
    return "Olist negou a operação (HTTP 403): a conta Tiny conectada não tem permissão de escrita via API. Confira o perfil do usuário que autorizou o app (Produtos: incluir/alterar; Cadastros) ou o plano da conta Tiny, e reconecte.";
  }
  if (status === 404) return "Olist não encontrou o recurso (HTTP 404).";
  if (status === 429) return "Olist limitou as chamadas (HTTP 429). Tente de novo em instantes.";
  return `Erro do Olist (HTTP ${status}).`;
}

// Erro do Tiny v3: { mensagem, detalhes }. Monta uma linha legivel e anexa o
// JSON cru truncado quando ele tem conteudo (as vezes so o cru revela o motivo;
// o WebhookLog guarda o completo). Corpo vazio (o Tiny faz isso em 401/403):
// usa a explicacao do status HTTP em vez de "raw:{}". Mesmo espirito do blingError.
export function olistError(body: unknown, status?: number): string {
  const b = body as any;
  const isEmptyObject = b && typeof b === "object" && Object.keys(b).length === 0;
  if (!b || typeof b !== "object" || isEmptyObject) {
    return statusHint(status) ?? "Erro do Olist.";
  }
  const head = b?.mensagem || b?.message || (typeof b?.text === "string" ? b.text.slice(0, 300) : "") || statusHint(status) || "Erro do Olist.";
  const detail = formatDetalhes(b?.detalhes);
  // Status sempre visivel, mesmo quando o corpo trouxe mensagem propria.
  const httpTag = status && !String(head).includes(`HTTP ${status}`) ? `(HTTP ${status})` : "";
  let raw = "";
  try {
    raw = JSON.stringify(b).slice(0, 1500);
  } catch {
    raw = "";
  }
  return [head, httpTag, detail, raw && `raw:${raw}`].filter(Boolean).join(" — ").slice(0, 2000) || "Erro do Olist.";
}
