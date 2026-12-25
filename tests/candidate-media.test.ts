import { describe, expect, it } from "vitest";
import { confirmedCandidate, resolveAiReferenceUrls } from "../lib/candidate-media";

const own = ["https://images.example.com/frente.jpg", "https://images.example.com/lateral.jpg"];
const manualPhotoUrl = "https://images.example.com/manual.jpg";
const candidate = { imageUrl: "https://images.example.com/anuncio.jpg", pictures: null };
const references = { aiReferenceSource: null, aiReferenceImages: JSON.stringify(own) };

describe("resolveAiReferenceUrls", () => {
  it("usa as fotos próprias cadastradas quando não há anúncio vinculado nem foto manual", () => {
    expect(resolveAiReferenceUrls(references)).toEqual(own);
  });

  it("mantém a prioridade do anúncio vinculado e da foto manual quando a fonte é padrão", () => {
    expect(resolveAiReferenceUrls({ ...references, candidate, manualPhotoUrl })).toEqual([candidate.imageUrl]);
    expect(resolveAiReferenceUrls({ ...references, manualPhotoUrl })).toEqual([manualPhotoUrl]);
  });

  it("prioriza fotos próprias quando essa fonte foi escolhida", () => {
    expect(resolveAiReferenceUrls({ ...references, aiReferenceSource: "own", candidate })).toEqual(own);
  });

  it("continua sem referência quando não há fotos cadastradas", () => {
    expect(resolveAiReferenceUrls({ aiReferenceImages: "[]" })).toEqual([]);
  });
});

describe("confirmedCandidate", () => {
  const candidates = [{ id: "palpite" }, { id: "escolhido" }];

  it("devolve só o anúncio confirmado, nunca o primeiro da busca", () => {
    expect(confirmedCandidate({ decisions: [{ candidateId: "escolhido" }], candidates })).toEqual({ id: "escolhido" });
    expect(confirmedCandidate({ decisions: [], candidates })).toBeNull();
    expect(confirmedCandidate({ decisions: [{ candidateId: null }], candidates })).toBeNull();
    expect(confirmedCandidate({ decisions: [{ candidateId: "sumiu" }], candidates })).toBeNull();
  });
});
