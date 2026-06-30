import { MercadoLivreCandidate } from "@prisma/client";
import { TEXT_SLOTS } from "@/lib/image-roles";
import { resolveAiReferenceUrls } from "@/lib/candidate-media";

const DEFAULT_STALE_MS = 10 * 60 * 1000;

export type ImageRow = { slot: string; status: string; updatedAt: Date; rejectionReason?: string | null };

// Quais slots de TEXTO ainda faltam. Mesma regra do /pending: aprovado /
// pending_review / generating recente bloqueiam; rejeitado e generating
// abandonado (stale) voltam a faltar.
export function pendingTextSlots(images: ImageRow[], now: number, staleMs = DEFAULT_STALE_MS): string[] {
  const blocked = new Set(
    images
      .filter((i) => {
        if (i.status === "rejected") return false;
        if (i.status === "generating") return now - i.updatedAt.getTime() < staleMs;
        return true;
      })
      .map((i) => i.slot)
  );
  return TEXT_SLOTS.filter((s) => !blocked.has(s));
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
