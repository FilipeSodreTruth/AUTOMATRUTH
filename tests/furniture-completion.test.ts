import { describe, expect, it } from "vitest";
import { approvedImageLinks, missingRequiredImages, resolveImageLinks } from "@/lib/erp-export-shared";
import { approvedPhotosInWindow, finalizeProduct, type ReportProduct } from "@/lib/product-report";
import { imageCategory, statusHumano } from "@/lib/product-status-humano";
import { ehFotoQueConta } from "@/lib/report-snapshot";
import { buildBlingProductPayload } from "@/lib/bling-api-export";
import { buildBlingRow, BLING_COLUMNS } from "@/lib/bling-export";
import { buildOlistProductPayload } from "@/lib/olist-api-export";

const furniture = [
  "1-moveis-fundo-branco", "2-moveis-ambientada", "3-moveis-editorial",
  "4-moveis-especificacoes", "5-moveis-detalhes", "6-moveis-acabamento"
];
const legacy = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"];
const stamp = new Date("2026-11-17T12:00:00Z");
const images = (slots: string[]) => slots.map((slot) => ({ slot, status: "approved", publicUrl: `https://cdn/${slot}`, updatedAt: stamp }));
const project = { baseOnly: false, requiresFullImageSet: true, imageSet: "moveis", owner: { clientAccountId: null } };
function report(slots: string[], other: Partial<ReportProduct> & { imageSet?: string } = {}): ReportProduct {
  return {
    id: "p1", projectId: "project", projectName: "Móveis", createdAt: stamp, updatedAt: stamp,
    imageSet: "moveis", images: images(slots),
    aiGenerations: [{ hasContent: true, status: "ai_approved", approvedByEmail: "a@x.com", approvedAt: stamp, createdAt: stamp, updatedAt: stamp }],
    ...other
  } as ReportProduct;
}

describe("conclusão de Móveis", () => {
  it.each([4, 8])("fixa Móveis em seis, mesmo com meta do projeto %i", (requiredPhotoCount) => {
    const p = { ...project, requiredPhotoCount };
    const partial = { images: images(furniture.slice(0, 5)), ownImages: null } as never;
    expect(missingRequiredImages(partial, p)).toEqual([furniture[5]]);
    expect(missingRequiredImages({ images: images(furniture), ownImages: null } as never, p)).toBeNull();
    expect(finalizeProduct(report(furniture.slice(0, 5), { requiredPhotoCount }))).toBeNull();
    expect(finalizeProduct(report(furniture, { requiredPhotoCount }))).not.toBeNull();
    expect(statusHumano({ status: "ai_approved", imageSet: "moveis", requiredPhotoCount, images: images(furniture.slice(0, 5)) }).text).toBe("Fotos para aprovar (5/6)");
  });
  it("bloqueia 5/6 no gate e libera 6/6", () => {
    expect(missingRequiredImages({ images: images(furniture.slice(0, 5)), ownImages: null } as never, project)).toEqual([furniture[5]]);
    expect(missingRequiredImages({ images: images(furniture), ownImages: null } as never, project)).toBeNull();
  });
  it("não substitui slots de Móveis por fotos ou descartes de outro conjunto", () => {
    const old = images(legacy).map((i) => ({ ...i, status: "discarded" }));
    expect(missingRequiredImages({ images: [...images(furniture.slice(0, 5)), ...images(legacy), ...old], ownImages: null } as never, project)).toEqual([furniture[5]]);
    expect(finalizeProduct(report([...furniture.slice(0, 5), ...legacy]))).toBeNull();
  });
  it("mantém descarte do conjunto e substituição por foto própria extra", () => {
    const partial = images(furniture.slice(0, 5));
    const discarded = { ...images([furniture[5]])[0], status: "discarded" };
    expect(missingRequiredImages({ images: [...partial, discarded], ownImages: null } as never, project)).toBeNull();
    expect(finalizeProduct(report([], { images: [...partial, discarded] }))).not.toBeNull();
    expect(finalizeProduct(report([...furniture.slice(0, 5), "extra-1"]))).not.toBeNull();
  });
  it("finaliza e contabiliza apenas as seis fotos do conjunto", () => {
    expect(finalizeProduct(report(furniture.slice(0, 5)))).toBeNull();
    expect(finalizeProduct(report(furniture))).not.toBeNull();
    expect(approvedPhotosInWindow(report([...furniture, ...legacy]), stamp.getTime(), stamp.getTime() + 1)).toBe(6);
  });
  it("exige seis fotos próprias para concluir Móveis e mantém quatro no Padrão", () => {
    expect(finalizeProduct(report([], { ownImages: JSON.stringify(["1", "2", "3", "4", "5"]) }))).toBeNull();
    expect(finalizeProduct(report([], { ownImages: JSON.stringify(["1", "2", "3", "4", "5", "6"]) }))).not.toBeNull();
    expect(finalizeProduct(report(legacy, { imageSet: "padrao" }))).not.toBeNull();
  });
  it("mostra 5/6 para revisão e somente 6/6 pronto", () => {
    const partial = { status: "ai_approved", imageSet: "moveis", images: images([...furniture.slice(0, 5), ...legacy]) };
    expect(statusHumano(partial)).toMatchObject({ group: "revisar", text: "Fotos para aprovar (5/6)" });
    expect(imageCategory(partial)).toBe("review");
    expect(statusHumano({ ...partial, images: images(furniture) }).group).toBe("pronto");
    expect(statusHumano({ status: "ai_approved", imageSet: "padrao", images: images(legacy) }).group).toBe("pronto");
    expect(statusHumano({ status: "ai_approved", imageSet: "padrao", images: images(furniture) }).group).toBe("revisar");
  });
  it("mostra quantidade necessária de fotos próprias por conjunto", () => {
    expect(statusHumano({ status: "ai_approved", imageSet: "moveis", useOwnImages: true, ownImages: JSON.stringify(["1", "2", "3", "4", "5"]) } as never).text).toBe("Suba suas fotos (5/6)");
  });
  it("conta fotos no snapshot conforme conjunto", () => {
    expect(ehFotoQueConta(furniture[0], "approved", "moveis")).toBe(true);
    expect(ehFotoQueConta(legacy[0], "approved", "moveis")).toBe(false);
    expect(ehFotoQueConta(furniture[0], "approved", "padrao")).toBe(false);
  });
  it("exporta as seis em ordem, sem misturar o conjunto anterior", () => {
    const mixed = images([...furniture].reverse().concat(legacy));
    const links = furniture.map((slot) => `https://cdn/${slot}`);
    expect(approvedImageLinks(mixed as never, "moveis")).toEqual(links);
    expect(resolveImageLinks({ images: mixed, project } as never)).toEqual(links);
  });
  it("mantém conta cliente no conjunto Padrão mesmo com projeto marcado Móveis", () => {
    const cliente = { ...project, owner: { clientAccountId: "cliente" } };
    expect(missingRequiredImages({ images: images(legacy), ownImages: null } as never, cliente)).toBeNull();
    expect(resolveImageLinks({ images: images([...furniture, ...legacy]), project: cliente } as never)).toEqual(legacy.map((slot) => `https://cdn/${slot}`));
  });
  it("propaga as seis fotos em ordem nos payloads Bling/Olist e no CSV", () => {
    const product = {
      id: "p", sku: "P", originalName: "Produto", rawSpreadsheetData: "{}", ownImages: null,
      aiGenerations: [], decisions: [], candidates: [], project,
      images: images([...furniture].reverse().concat(legacy))
    } as never;
    const links = furniture.map((slot) => `https://cdn/${slot}`);
    expect(buildBlingProductPayload(product).midia?.imagens.imagensURL.map((i) => i.link)).toEqual(links);
    expect(buildOlistProductPayload(product).payload.anexos?.map((i) => i.url)).toEqual(links);
    expect(buildBlingRow(product)[BLING_COLUMNS.indexOf("URL Imagens Externas")]).toBe(links.join("|"));
  });
});
