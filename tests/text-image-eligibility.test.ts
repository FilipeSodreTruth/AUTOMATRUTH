import { describe, it, expect, vi } from "vitest";

// A feature de slots 5/6 esta em standby (lib/feature-flags.ts). Estes testes
// cobrem a LOGICA real, entao ligam a flag; o caminho desligado tem teste proprio
// em text-image-eligibility-feature-flag.test.ts.
vi.mock("@/lib/feature-flags", () => ({ CATEGORY_REFERENCE_PHOTOS_ENABLED: true }));
import { pendingTextSlots, pendingWorkerSlots, pendingReferenceSlots, pickPaidReference } from "@/lib/text-image-eligibility";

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

describe("pendingWorkerSlots", () => {
  const img = (slot: string, status: string) => ({ slot, status, updatedAt: new Date(now) });

  it("com allSlots: devolve os 4 slots faltantes na ordem canonica", () => {
    expect(pendingWorkerSlots([], now, { allSlots: true })).toEqual([
      "1-fundo-branco",
      "2-especificacoes",
      "3-avaliacoes",
      "4-ambientada",
    ]);
  });

  it("sem allSlots: identico a pendingTextSlots", () => {
    const images = [img("2-especificacoes", "approved")];
    expect(pendingWorkerSlots(images, now)).toEqual(pendingTextSlots(images, now));
  });

  it("com allSlots: aprovado nao volta; rejeitado volta", () => {
    const images = [img("1-fundo-branco", "approved"), img("4-ambientada", "rejected")];
    expect(pendingWorkerSlots(images, now, { allSlots: true })).toEqual([
      "2-especificacoes",
      "3-avaliacoes",
      "4-ambientada",
    ]);
  });

  it("com allSlots: generating recente bloqueia; abandonado volta a faltar", () => {
    const images = [
      { slot: "1-fundo-branco", status: "generating", updatedAt: new Date(now - 1000) },
      { slot: "4-ambientada", status: "generating", updatedAt: new Date(now - STALE - 1) },
    ];
    expect(pendingWorkerSlots(images, now, { allSlots: true, staleMs: STALE })).toEqual([
      "2-especificacoes",
      "3-avaliacoes",
      "4-ambientada",
    ]);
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

describe("pendingReferenceSlots", () => {
  it("sem nenhum slot 5/6 criado, nao ha nada pendente", () => {
    expect(pendingReferenceSlots([])).toEqual([]);
  });

  it("slot recem-criado (generating, pela rota de upload) esta pendente", () => {
    const images = [{ slot: "5-referencia-1", status: "generating", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images)).toEqual(["5-referencia-1"]);
  });

  it("slot rejeitado volta a ficar pendente (regeneracao com correcao)", () => {
    const images = [{ slot: "6-referencia-2", status: "rejected", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images)).toEqual(["6-referencia-2"]);
  });

  it("aprovado ou aguardando revisao NAO esta pendente", () => {
    const images = [
      { slot: "5-referencia-1", status: "approved", updatedAt: new Date(now) },
      { slot: "6-referencia-2", status: "pending_review", updatedAt: new Date(now) },
    ];
    expect(pendingReferenceSlots(images)).toEqual([]);
  });

  it("ignora slots que nao sao de referencia", () => {
    const images = [{ slot: "2-especificacoes", status: "generating", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images)).toEqual([]);
  });
});
