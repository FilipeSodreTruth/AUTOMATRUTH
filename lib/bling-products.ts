import { blingFetch, sleep } from "@/lib/bling-client";
import type { BlingProductPayload } from "@/lib/bling-api-export";

export type UpsertAction = "created" | "updated" | "skipped";

export interface UpsertResult {
  ok: boolean;
  action: UpsertAction;
  blingId?: number;
  error?: string;
  unconfirmed?: boolean;
  raw?: unknown; // resposta crua do Bling (para log/diagnostico)
}

// Procura um produto no Bling pelo codigo (SKU). Retorna o id interno ou null.
export async function findBlingProductIdByCode(codigo: string, projectId: string): Promise<number | null> {
  const res = await blingFetch<{ data?: Array<{ id: number; codigo?: string }> }>("/produtos", { query: { codigo } }, projectId);
  const list = res.body?.data;
  if (!res.ok || !Array.isArray(list)) throw new Error("Não foi possível conferir o SKU no Bling. Envio bloqueado.");
  if (!list.length) return null;
  const matches = list.filter((p) => String(p.codigo ?? "").trim() === codigo);
  if (matches.length !== 1 || !Number.isSafeInteger(matches[0].id) || matches[0].id <= 0) {
    throw new Error("SKU ausente ou duplicado na resposta do Bling. Confira o cadastro antes de enviar.");
  }
  return matches[0].id;
}

// Cria ou atualiza o produto. mode controla o que fazer quando o SKU ja existe.
export async function upsertBlingProduct(
  payload: BlingProductPayload,
  mode: "update" | "skip" | "create",
  projectId: string
): Promise<UpsertResult> {
  const codigo = String(payload.codigo || "").trim();

  let existingId: number | null = null;
  if (codigo && mode !== "create") {
    try {
      existingId = await findBlingProductIdByCode(codigo, projectId);
    } catch (error) {
      return { ok: false, action: "updated", error: error instanceof Error ? error.message : "Falha ao consultar SKU." };
    }
  }

  if (existingId && mode === "skip") {
    return { ok: true, action: "skipped", blingId: existingId };
  }

  if (existingId && mode === "update") {
    // Reconcilia as variacoes: pega o id de cada uma que ja existe no Bling e injeta
    // no payload, senao o Bling tenta CRIAR de novo e da "variacao ja cadastrada".
    const body = await attachVariationIds(payload, existingId, projectId);
    // O Bling SO baixa midia.imagens.imagensURL quando o campo esta VAZIO antes -
    // um produto que ja tem imagem ignora silenciosamente foto nova no UPDATE
    // (sem erro, sem trocar nada; confirmado ao vivo contra producao). Fix:
    // limpa (imagensURL:[]) num PUT a parte ANTES do update real - so entao o
    // proximo PUT (com a foto nova) e tratado como "campo vazio -> preenche" de
    // novo. Se o passo de limpar falhar (rede/timeout), o PUT real seguiria
    // atualizando tudo MENOS a foto (Bling ignora silenciosamente) e reportaria
    // sucesso - por isso aborta aqui com erro explicito em vez de seguir.
    if (hasImages(body)) {
      const clearRes = await blingFetch(`/produtos/${existingId}`, { method: "PUT", body: withImagesCleared(body) }, projectId);
      if (!clearRes.ok) {
        return { ok: false, action: "updated", blingId: existingId, error: `Falha ao limpar imagem antes do update: ${blingError(clearRes.body)}`, unconfirmed: clearRes.unconfirmed, raw: clearRes.body };
      }
      // O 200 do PUT de limpar nao garante que o Bling ja processou a mudanca
      // internamente antes do proximo PUT chegar (mais provavel de dar corrida
      // num lote rodando varios produtos seguidos rapido) - da uma folga antes
      // do PUT real, senao ele pode ver o campo ainda "nao vazio" e ignorar a
      // foto nova de novo, so que agora sem erro nenhum (os dois PUTs sucesso).
      await sleep(1500);
    }
    const res = await blingFetch<{ data?: { id: number } }>(`/produtos/${existingId}`, { method: "PUT", body }, projectId);
    if (!res.ok) return { ok: false, action: "updated", blingId: existingId, error: blingError(res.body), unconfirmed: res.unconfirmed, raw: res.body };
    return { ok: true, action: "updated", blingId: existingId };
  }

  const res = await blingFetch<{ data?: { id: number } }>("/produtos", { method: "POST", body: payload }, projectId);
  if (!res.ok) return { ok: false, action: "created", error: blingError(res.body), unconfirmed: res.unconfirmed, raw: res.body };
  return { ok: true, action: "created", blingId: res.body?.data?.id };
}

function hasImages(payload: BlingProductPayload): boolean {
  return Boolean(payload.midia) || Boolean(payload.variacoes?.some((v) => v.midia));
}

// Mesmo payload, mas com midia.imagens.imagensURL ZERADO (produto e cada
// variacao que tinha midia) - usado so pro PUT de "limpar antes" no UPDATE,
// ver comentario em upsertBlingProduct.
function withImagesCleared(payload: BlingProductPayload): BlingProductPayload {
  const emptyMidia = { imagens: { imagensURL: [] } };
  return {
    ...payload,
    ...(payload.midia ? { midia: emptyMidia } : {}),
    ...(payload.variacoes
      ? { variacoes: payload.variacoes.map((v) => (v.midia ? { ...v, midia: emptyMidia } : v)) }
      : {})
  };
}

// Normaliza o atributo da variacao pra casar ("Tamanho: 1kg" == "tamanho:1kg").
export function normAttr(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s*:\s*/g, ":")
    .replace(/\s+/g, " ")
    .trim();
}

// No UPDATE: busca o produto no Bling e casa cada variacao do payload com a que ja
// existe (por SKU/codigo, senao pelo atributo), injetando o `id` dela. Assim o Bling
// ATUALIZA a variacao no lugar em vez de tentar recriar ("variacao ja cadastrada").
// Best-effort: se a busca falhar, devolve o payload original (comportamento antigo).
// Le as variacoes que o produto tem HOJE no Bling e devolve dois indices:
// por codigo (SKU) e pelo atributo normalizado. Usado tanto pra reconciliar ids
// no UPDATE quanto pra aplicar o estoque de cada variacao depois do envio.
export async function getBlingVariationIndex(
  blingProductId: number,
  projectId: string
): Promise<{ byCodigo: Map<string, number>; byAttr: Map<string, number> }> {
  const byCodigo = new Map<string, number>();
  const byAttr = new Map<string, number>();
  try {
    const res = await blingFetch<{ data?: { variacoes?: Array<{ id: number; codigo?: string; variacao?: { nome?: string } }> } }>(
      `/produtos/${blingProductId}`,
      {},
      projectId
    );
    const existing = res.ok ? res.body?.data?.variacoes : null;
    if (!Array.isArray(existing)) return { byCodigo, byAttr };
    for (const v of existing) {
      if (v?.codigo) byCodigo.set(String(v.codigo), v.id);
      const attr = v?.variacao?.nome;
      if (attr) byAttr.set(normAttr(attr), v.id);
    }
  } catch {
    /* best-effort: indices vazios */
  }
  return { byCodigo, byAttr };
}

async function attachVariationIds(payload: BlingProductPayload, existingId: number, projectId: string): Promise<BlingProductPayload> {
  if (!payload.variacoes?.length) return payload;
  try {
    const { byCodigo, byAttr } = await getBlingVariationIndex(existingId, projectId);
    if (!byCodigo.size && !byAttr.size) return payload;

    const variacoes = payload.variacoes.map((v) => {
      const id = (v.codigo && byCodigo.get(String(v.codigo))) || byAttr.get(normAttr(v.variacao?.nome)) || undefined;
      return id ? { ...v, id } : v;
    });
    return { ...payload, variacoes };
  } catch {
    return payload;
  }
}

// Define o saldo do produto num deposito. Best-effort (nao derruba a exportacao),
// mas AGORA devolve o motivo da falha: antes retornava um `false` mudo e o produto
// ficava zerado no Bling sem nada aparecer no app.
export async function setBlingStock(
  blingProductId: number,
  quantidade: number,
  projectId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!blingProductId) return { ok: false, error: "produto sem id no Bling" };
  if (!Number.isFinite(quantidade)) return { ok: false, error: "quantidade invalida" };
  try {
    const deposits = await blingFetch<{ data?: Array<{ id: number; situacao?: number; padrao?: boolean }> }>("/depositos", {}, projectId);
    if (!deposits.ok) return { ok: false, error: `nao foi possivel listar os depositos (${blingError(deposits.body) || "erro"})` };
    const list = deposits.body?.data || [];
    const deposito = list.find((d) => d.padrao) || list[0];
    if (!deposito?.id) return { ok: false, error: "nenhum deposito cadastrado no Bling" };
    const res = await blingFetch(
      "/estoques",
      { method: "POST", body: { produto: { id: blingProductId }, deposito: { id: deposito.id }, operacao: "B", quantidade } },
      projectId
    );
    if (!res.ok) return { ok: false, error: blingError(res.body) || "o Bling recusou o balanco de estoque" };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "falha de rede" };
  }
}

// Erros de validacao do Bling sao ANINHADOS: o campo "variacoes" tem dentro de
// si os erros de cada variacao (fields[].fields). Antes so liamos o nivel de cima
// ("variacoes: uma ou mais variacoes possuem erros") e perdiamos o motivo real.
// Esta versao desce na arvore e mostra "variacoes.gtin: ...", "variacoes.preco: ..."
function collectFieldErrors(fields: any[], prefix = ""): string[] {
  const out: string[] = [];
  for (const f of fields || []) {
    const label = [prefix, f?.element || f?.field || f?.name].filter(Boolean).join(".");
    // O Bling aninha os erros das variacoes em `collection` (alem de fields/elements).
    const children = Array.isArray(f?.fields)
      ? f.fields
      : Array.isArray(f?.elements)
        ? f.elements
        : Array.isArray(f?.collection)
          ? f.collection
          : null;
    if (children && children.length) {
      out.push(...collectFieldErrors(children, label));
    } else if (f?.msg || f?.message) {
      out.push(`${label || "campo"}: ${f.msg || f.message}`);
    }
  }
  return out;
}

function blingError(body: unknown): string {
  const b = body as any;
  const err = b?.error;
  if (!err) return typeof b?.text === "string" ? b.text.slice(0, 300) : "Erro do Bling.";
  const head = err?.description || err?.message || err?.type || "Erro do Bling.";
  const detail = collectFieldErrors(Array.isArray(err?.fields) ? err.fields : []).slice(0, 10).join("; ");
  // SEMPRE anexa o JSON cru do erro do Bling (mantido a pedido, p/ diagnostico):
  // as vezes o Bling nao aninha o detalhe legivel e so o cru revela o motivo.
  // Limite folgado pra nao cortar o JSON no meio. (O WebhookLog guarda o completo.)
  let raw = "";
  try {
    raw = JSON.stringify(err).slice(0, 1500);
  } catch {
    raw = "";
  }
  return [head, detail, raw && `raw:${raw}`].filter(Boolean).join(" — ").slice(0, 2000) || "Erro do Bling.";
}
