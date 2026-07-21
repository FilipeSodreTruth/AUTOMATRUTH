import { describe, expect, it } from "vitest";
import { buildRequeueWhere } from "@/lib/requeue-scope";

describe("buildRequeueWhere", () => {
  it("so alcanca produtos PAUSADOS, nos projetos do escopo", () => {
    const w = buildRequeueWhere({ projectIds: ["p1", "p2"], errorNeedle: "sexual" });
    expect(w.imageGenApproved).toBe(false);
    expect(w.projectId).toEqual({ in: ["p1", "p2"] });
  });

  it("filtra pelo trecho do erro, sem diferenciar maiuscula", () => {
    const w = buildRequeueWhere({ projectIds: ["p1"], errorNeedle: "SEXUAL" });
    expect(w.imageGenError).toEqual({ contains: "SEXUAL", mode: "insensitive" });
  });

  // Pausa MANUAL do usuario (botao Pausar) deixa imageGenError null. Reenfileirar
  // esses seria desfazer uma decisao dele — nunca pode acontecer, nem no --all-errors.
  it("sem trecho de erro -> todos os pausados COM erro, nunca os pausados a mao", () => {
    const w = buildRequeueWhere({ projectIds: ["p1"], errorNeedle: null });
    expect(w.imageGenError).toEqual({ not: null });
  });

  it("trecho vazio ou so espaco conta como 'todos os erros'", () => {
    for (const needle of ["", "   "]) {
      expect(buildRequeueWhere({ projectIds: ["p1"], errorNeedle: needle }).imageGenError).toEqual({ not: null });
    }
  });

  it("escopo vazio nao alcanca nada (evita updateMany global)", () => {
    expect(buildRequeueWhere({ projectIds: [], errorNeedle: "x" }).projectId).toEqual({ in: [] });
  });
});
