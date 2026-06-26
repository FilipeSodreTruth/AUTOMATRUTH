import { blingFetch } from "@/lib/bling-client";
import type { BlingProductPayload } from "@/lib/bling-api-export";

export type UpsertAction = "created" | "updated" | "skipped";

export interface UpsertResult {
  ok: boolean;
  action: UpsertAction;
  blingId?: number;
  error?: string;
  raw?: unknown; // resposta crua do Bling (para log/diagnostico)
}

// Procura um produto no Bling pelo codigo (SKU). Retorna o id interno ou null.
export async function findBlingProductIdByCode(codigo: string, projectId: string): Promise<number | null> {
  const res = await blingFetch<{ data?: Array<{ id: number; codigo?: string }> }>("/produtos", { query: { codigo } }, projectId);
  if (!res.ok) return null;
  const list = res.body?.data || [];
  const match = list.find((p) => String(p.codigo || "") === String(codigo)) || list[0];
  return match?.id ?? null;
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
    existingId = await findBlingProductIdByCode(codigo, projectId);
  }

  if (existingId && mode === "skip") {
    return { ok: true, action: "skipped", blingId: existingId };
  }

  if (existingId && mode === "update") {
    // Reconcilia as variacoes: pega o id de cada uma que ja existe no Bling e injeta
    // no payload, senao o Bling tenta CRIAR de novo e da "variacao ja cadastrada".
    const body = await attachVariationIds(payload, existingId, projectId);
    const res = await blingFetch<{ data?: { id: number } }>(`/produtos/${existingId}`, { method: "PUT", body }, projectId);
    if (!res.ok) return { ok: false, action: "updated", blingId: existingId, error: blingError(res.body), raw: res.body };
    return { ok: true, action: "updated", blingId: existingId };
  }

  const res = await blingFetch<{ data?: { id: number } }>("/produtos", { method: "POST", body: payload }, projectId);
  if (!res.ok) return { ok: false, action: "created", error: blingError(res.body), raw: res.body };
  return { ok: true, action: "created", blingId: res.body?.data?.id };
}

// Normaliza o atributo da variacao pra casar ("Tamanho: 1kg" == "tamanho:1kg").
function normAttr(value: unknown): string {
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
async function attachVariationIds(payload: BlingProductPayload, existingId: number, projectId: string): Promise<BlingProductPayload> {
  if (!payload.variacoes?.length) return payload;
  try {
    const res = await blingFetch<{ data?: { variacoes?: Array<{ id: number; codigo?: string; variacao?: { nome?: string } }> } }>(
      `/produtos/${existingId}`,
      {},
      projectId
    );
    const existing = res.ok ? res.body?.data?.variacoes : null;
    if (!Array.isArray(existing) || !existing.length) return payload;

    const byCodigo = new Map<string, number>();
    const byAttr = new Map<string, number>();
    for (const v of existing) {
      if (v?.codigo) byCodigo.set(String(v.codigo), v.id);
      const attr = v?.variacao?.nome;
      if (attr) byAttr.set(normAttr(attr), v.id);
    }

    const variacoes = payload.variacoes.map((v) => {
      const id = (v.codigo && byCodigo.get(String(v.codigo))) || byAttr.get(normAttr(v.variacao?.nome)) || undefined;
      return id ? { ...v, id } : v;
    });
    return { ...payload, variacoes };
  } catch {
    return payload;
  }
}

// Define o saldo do produto num deposito (best-effort: nao derruba a exportacao).
export async function setBlingStock(blingProductId: number, quantidade: number, projectId: string): Promise<boolean> {
  if (!blingProductId || !Number.isFinite(quantidade)) return false;
  try {
    const deposits = await blingFetch<{ data?: Array<{ id: number; situacao?: number; padrao?: boolean }> }>("/depositos", {}, projectId);
    const list = deposits.body?.data || [];
    const deposito = list.find((d) => d.padrao) || list[0];
    if (!deposito?.id) return false;
    const res = await blingFetch(
      "/estoques",
      { method: "POST", body: { produto: { id: blingProductId }, deposito: { id: deposito.id }, operacao: "B", quantidade } },
      projectId
    );
    return res.ok;
  } catch {
    return false;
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
