import { blingFetch } from "@/lib/bling-client";
import type { BlingProductPayload } from "@/lib/bling-api-export";

export type UpsertAction = "created" | "updated" | "skipped";

export interface UpsertResult {
  ok: boolean;
  action: UpsertAction;
  blingId?: number;
  error?: string;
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
    const res = await blingFetch<{ data?: { id: number } }>(`/produtos/${existingId}`, { method: "PUT", body: payload }, projectId);
    if (!res.ok) return { ok: false, action: "updated", blingId: existingId, error: blingError(res.body) };
    return { ok: true, action: "updated", blingId: existingId };
  }

  const res = await blingFetch<{ data?: { id: number } }>("/produtos", { method: "POST", body: payload }, projectId);
  if (!res.ok) return { ok: false, action: "created", error: blingError(res.body) };
  return { ok: true, action: "created", blingId: res.body?.data?.id };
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

function blingError(body: unknown): string {
  const b = body as any;
  const err = b?.error;
  if (!err) return typeof b?.text === "string" ? b.text.slice(0, 200) : "Erro do Bling.";
  const fields = Array.isArray(err?.fields) ? err.fields.map((f: any) => `${f.element || f.field}: ${f.msg || f.message}`).join("; ") : "";
  return [err?.description || err?.message || err?.type, fields].filter(Boolean).join(" — ").slice(0, 300) || "Erro do Bling.";
}
