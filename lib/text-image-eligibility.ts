import { MercadoLivreCandidate } from "@prisma/client";
import { ALL_SLOTS, TEXT_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";
import { resolveAiReferenceUrls } from "@/lib/candidate-media";
import { CATEGORY_REFERENCE_PHOTOS_ENABLED } from "@/lib/feature-flags";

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
  opts: { allSlots?: boolean; staleMs?: number } = {}
): string[] {
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  const universe: readonly string[] = opts.allSlots ? ALL_SLOTS : TEXT_SLOTS;
  const blocked = new Set(
    images
      .filter((i) => {
        if (i.status === "rejected") return false;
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

// Slots EXTRAS opcionais (5/6, "imagem por referencia"): so existem quando o
// operador ja subiu uma referencia (a rota de upload cria a linha em
// "generating" na hora). Diferente de pendingWorkerSlots: NUNCA cria slot do
// zero - so re-processa o que ja existe em generating (recem-criado) ou
// rejected (regeneracao apos correcao do revisor).
export function pendingReferenceSlots(images: ImageRow[]): string[] {
  // Feature em standby (ver lib/feature-flags.ts): ponto unico por onde o worker
  // pago descobre trabalho de slot 5/6 - zerando aqui, nenhuma referencia antiga
  // que ficou em generating/rejected volta a gastar credito.
  if (!CATEGORY_REFERENCE_PHOTOS_ENABLED) return [];
  const bySlot = new Map(images.map((i) => [i.slot, i]));
  return REFERENCE_SLOTS.filter((s) => {
    const row = bySlot.get(s);
    return Boolean(row) && (row!.status === "generating" || row!.status === "rejected");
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
