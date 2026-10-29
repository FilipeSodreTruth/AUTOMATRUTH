import { MercadoLivreCandidate } from "@prisma/client";
import { ALL_SLOTS, TEXT_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";
import { resolveAiReferenceUrls } from "@/lib/candidate-media";
import { enginesOf, type ImageSetId } from "@/lib/image-sets";

const DEFAULT_STALE_MS = 10 * 60 * 1000;

export type ImageRow = { slot: string; status: string; updatedAt: Date; rejectionReason?: string | null };

// Quais slots o WORKER pago ainda precisa gerar. Mesma regra do /pending:
// aprovado / pending_review / generating recente bloqueiam; rejeitado e
// generating abandonado (stale) voltam a faltar.
// `allSlots` = conta cliente: o worker gera as 4 (o robo Codex local nao entra).
// Sem `allSlots` (conta interna): so os 2 cards de texto, como sempre foi.
export function pendingWorkerSlots(
  images: ImageRow[],
  now: number,
  opts: { allSlots?: boolean; imageSet?: ImageSetId; staleMs?: number } = {}
): string[] {
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  // Conta cliente (allSlots) leva as 4 no pago, como hoje - conjunto nao se
  // aplica a ela. Sem conjunto informado, mantem o comportamento historico.
  const universe: readonly string[] = opts.allSlots
    ? ALL_SLOTS
    : opts.imageSet
      ? enginesOf(opts.imageSet, "pago")
      : TEXT_SLOTS;
  const blocked = new Set(
    images
      .filter((i) => {
        if (i.status === "rejected" || i.status === "queued") return false;
        if (i.status === "generating") return now - i.updatedAt.getTime() < staleMs;
        return true;
      })
      .map((i) => i.slot)
  );
  return universe.filter((s) => !blocked.has(s));
}

// Compat: so os slots de TEXTO (comportamento historico do worker).
export function pendingTextSlots(images: ImageRow[], now: number, staleMs = DEFAULT_STALE_MS): string[] {
  return pendingWorkerSlots(images, now, { staleMs });
}

// Slots EXTRAS opcionais (5/6, "imagem por referencia"): so existem quando ja ha
// uma referencia de estilo definida - a categoria ou o modo manual cria a linha
// em "queued" (ver lib/product-category-images.ts). Diferente de
// pendingWorkerSlots: NUNCA cria slot do zero.
//
// Quem consome: o ROBO local, via /api/images/pending e /api/images/claim. O
// worker pago NAO gera mais 5/6 - desde 2026-08-25 essas imagens saem de graca no
// Codex do PC do operador.
//
// Falta gerar quando: "queued" (ninguem pegou ainda), "rejected" (revisor pediu
// outra) ou "generating" abandonado (o robo morreu no meio).
export function pendingReferenceSlots(images: ImageRow[], now: number, staleMs = DEFAULT_STALE_MS): string[] {
  const bySlot = new Map(images.map((i) => [i.slot, i]));
  return REFERENCE_SLOTS.filter((s) => {
    const row = bySlot.get(s);
    if (!row) return false;
    if (row.status === "queued" || row.status === "rejected") return true;
    return row.status === "generating" && now - row.updatedAt.getTime() >= staleMs;
  });
}

// A 1 referencia do lado pago: a foto principal (primeira por prioridade).
export function pickPaidReference(opts: {
  aiReferenceSource?: string | null;
  aiReferenceImages?: string | null;
  referencePhotoUrls?: string | null;
  manualPhotoUrl?: string | null;
  candidate?: MercadoLivreCandidate | null;
}): string | null {
  return resolveAiReferenceUrls(opts)[0] || null;
}
