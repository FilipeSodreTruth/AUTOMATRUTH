import { describe, it, expect } from "vitest";
import { pendingTextSlots, pickPaidReference } from "@/lib/text-image-eligibility";

const now = 1_000_000_000_000;
const STALE = 10 * 60 * 1000;

describe("pendingTextSlots", () => {
  it("sem imagens, os 2 slots de texto faltam", () => {
    expect(pendingTextSlots([], now)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("approved/pending_review/fresh-generating bloqueiam", () => {
    const images = [
      { slot: "2-especificacoes", status: "approved", updatedAt: new Date(now) },
      { slot: "3-avaliacoes", status: "generating", updatedAt: new Date(now - 1000) },
    ];
    expect(pendingTextSlots(images, now, STALE)).toEqual([]);
  });

  it("rejected e generating abandonado voltam a faltar", () => {
    const images = [
      { slot: "2-especificacoes", status: "rejected", updatedAt: new Date(now - 1000) },
      { slot: "3-avaliacoes", status: "generating", updatedAt: new Date(now - STALE - 1) },
    ];
    expect(pendingTextSlots(images, now, STALE)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("ignora slots fotograficos", () => {
    const images = [{ slot: "1-fundo-branco", status: "approved", updatedAt: new Date(now) }];
    expect(pendingTextSlots(images, now)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });
});

describe("pickPaidReference", () => {
  it("escolhe a foto manual quando nao ha candidato", () => {
    const url = pickPaidReference({ manualPhotoUrl: "https://x/capa.jpg", candidate: null });
    expect(url).toBe("https://x/capa.jpg");
  });

  it("sem nenhuma referencia => null", () => {
    expect(pickPaidReference({ candidate: null })).toBeNull();
  });
});
