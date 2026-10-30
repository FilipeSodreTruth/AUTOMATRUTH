import { describe, it, expect } from "vitest";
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

describe("pendingWorkerSlots com conjunto", () => {
  const semImagens: Array<{ slot: string; status: string; updatedAt: Date }> = [];

  it("sem conjunto informado, mantem o comportamento historico (so os cards de texto)", () => {
    expect(pendingWorkerSlots(semImagens, now)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("conjunto roupa: o worker pago pega especificacoes e ambientada", () => {
    expect(pendingWorkerSlots(semImagens, now, { imageSet: "roupa" })).toEqual([
      "2-especificacoes",
      "4-ambientada",
    ]);
  });

  it("conta cliente (allSlots) continua levando as 4, mesmo com conjunto informado", () => {
    expect(pendingWorkerSlots(semImagens, now, { allSlots: true, imageSet: "roupa" })).toEqual([
      "1-fundo-branco",
      "2-especificacoes",
      "3-avaliacoes",
      "4-ambientada",
    ]);
  });

  it("slot ja aprovado nao volta a faltar", () => {
    const imagens = [{ slot: "2-especificacoes", status: "approved", updatedAt: new Date(now) }];
    expect(pendingWorkerSlots(imagens, now, { imageSet: "roupa" })).toEqual(["4-ambientada"]);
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
  const STALE_MS = 10 * 60 * 1000;

  it("sem nenhum slot 5/6 criado, nao ha nada pendente", () => {
    expect(pendingReferenceSlots([], now)).toEqual([]);
  });

  it("slot recem-criado (queued, pela categoria ou pelo modo manual) esta pendente", () => {
    const images = [{ slot: "5-referencia-1", status: "queued", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images, now)).toEqual(["5-referencia-1"]);
  });

  it("slot rejeitado volta a ficar pendente (regeneracao com correcao)", () => {
    const images = [{ slot: "6-referencia-2", status: "rejected", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images, now)).toEqual(["6-referencia-2"]);
  });

  // "generating" agora significa "um robo pegou" (o claim troca queued -> generating),
  // nao "esperando a vez" - por isso ele SEGURA o slot, como nos outros 4.
  it("generating recente NAO esta pendente (robo ja reivindicou)", () => {
    const images = [{ slot: "5-referencia-1", status: "generating", updatedAt: new Date(now - 1000) }];
    expect(pendingReferenceSlots(images, now)).toEqual([]);
  });

  it("generating abandonado volta a ficar pendente (robo morreu no meio)", () => {
    const images = [{ slot: "5-referencia-1", status: "generating", updatedAt: new Date(now - STALE_MS - 1) }];
    expect(pendingReferenceSlots(images, now)).toEqual(["5-referencia-1"]);
  });

  it("aprovado ou aguardando revisao NAO esta pendente", () => {
    const images = [
      { slot: "5-referencia-1", status: "approved", updatedAt: new Date(now) },
      { slot: "6-referencia-2", status: "pending_review", updatedAt: new Date(now) },
    ];
    expect(pendingReferenceSlots(images, now)).toEqual([]);
  });

  it("ignora slots que nao sao de referencia", () => {
    const images = [{ slot: "2-especificacoes", status: "queued", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images, now)).toEqual([]);
  });
});

it('primeira geração que falhou e voltou para queued continua elegível no worker', () => {
  expect(pendingWorkerSlots([{slot:'2-especificacoes',status:'queued',updatedAt:new Date(now)}],now)).toContain('2-especificacoes');
});
