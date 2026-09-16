import { describe, it, expect } from "vitest";
import { missingRequiredImages } from "@/lib/erp-export-shared";
import { statusHumano, imageCategory } from "@/lib/product-status-humano";
import { pendingWorkerSlots } from "@/lib/text-image-eligibility";

// Foto DESCARTADA ("discarded"): o revisor nao quer aquela foto no anuncio e nao
// quer outra no lugar. Diferente de "rejected", que volta pra fila do robo.
const SLOTS = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"];
const tresAprovadasUmaDescartada = SLOTS.map((slot, i) => ({
  slot,
  status: i === 2 ? "discarded" : "approved",
  publicUrl: "https://x/" + slot,
  updatedAt: new Date(),
}));

describe("foto descartada", () => {
  it("nao volta pra fila de geracao (rejeitada volta)", () => {
    const agora = Date.now();
    const linha = (status: string) => [{ slot: "2-especificacoes", status, updatedAt: new Date() }];
    expect(pendingWorkerSlots(linha("discarded"), agora)).not.toContain("2-especificacoes");
    expect(pendingWorkerSlots(linha("rejected"), agora)).toContain("2-especificacoes");
  });

  it("nao segura a exportacao: 3 aprovadas + 1 descartada libera", () => {
    expect(missingRequiredImages(
      { images: tresAprovadasUmaDescartada as never, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });

  it("fotos proprias extra-N tapam slot da IA que nunca foi gerado", () => {
    const images = [
      { slot: "1-fundo-branco", status: "discarded", publicUrl: "https://x/1" },
      { slot: "4-ambientada", status: "discarded", publicUrl: "https://x/4" },
      { slot: "extra-1", status: "approved", publicUrl: "https://x/e1" },
      { slot: "extra-2", status: "approved", publicUrl: "https://x/e2" },
    ];
    const project = { baseOnly: false, requiresFullImageSet: true };
    expect(missingRequiredImages({ images: images as never, ownImages: null }, project)).toBeNull();
    // Referencia 5/6 nao e foto propria: continua sem tapar buraco.
    const soReferencia = [...images.slice(0, 2), { slot: "5-referencia-1", status: "approved", publicUrl: "https://x/5" }];
    expect(missingRequiredImages({ images: soReferencia as never, ownImages: null }, project)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("produto com 3 aprovadas + 1 descartada fica Pronto para exportar", () => {
    const p = { status: "ai_approved", images: tresAprovadasUmaDescartada };
    expect(statusHumano(p).group).toBe("pronto");
    expect(imageCategory(p)).toBe("approved");
  });

  it("descartar as 4 nao vira pronto (total exigido nunca zera)", () => {
    const p = { status: "ai_approved", images: SLOTS.map((slot) => ({ slot, status: "discarded" })) };
    expect(statusHumano(p).group).toBe("revisar");
  });
});
