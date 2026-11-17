import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseDelimited } from "@/lib/spreadsheet-grid";

const mock = vi.hoisted(() => ({ project: vi.fn(), products: vi.fn(), record: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn().mockResolvedValue({ id: "u" }) }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: mock.project }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findMany: mock.products }, exportRecord: { create: mock.record } } }));
vi.mock("node:fs/promises", () => ({ mkdir: vi.fn(), writeFile: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ getBlingConnectionStatus: vi.fn().mockResolvedValue({ connected: true }) }));
vi.mock("@/lib/olist-client", () => ({ getOlistConnectionStatus: vi.fn().mockResolvedValue({ connected: true }) }));

import { GET as blingCsv } from "@/app/api/export/bling/route";
import { GET as blingApi } from "@/app/api/export/bling-api/route";
import { GET as olistApi } from "@/app/api/export/olist-api/route";

const slots = ["1-moveis-fundo-branco", "2-moveis-ambientada", "3-moveis-editorial", "4-moveis-especificacoes", "5-moveis-detalhes", "6-moveis-acabamento"];
const legacy = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"];
const image = (slot: string) => ({ slot, status: "approved", publicUrl: `https://cdn/${slot}.jpg` });
function product(photoSlots: string[], clientAccountId: string | null = null) {
  return { id: "p", sku: "SKU", originalName: "Mesa", rawSpreadsheetData: "{}", ownImages: null,
    aiGenerations: [], decisions: [], candidates: [],
    project: { imageSet: "moveis", owner: { clientAccountId } }, images: photoSlots.map(image) };
}
beforeEach(() => {
  vi.clearAllMocks();
  // The selected project has no owner relation; the product query must supply it.
  mock.project.mockResolvedValue({ id: "project", name: "Móveis", imageSet: "moveis", requiredPhotoCount: 4, baseOnly: false, requiresFullImageSet: true });
  mock.products.mockResolvedValue([]);
  mock.record.mockResolvedValue({ id: "export" });
});

describe.each([["Bling", blingApi], ["Olist", olistApi]] as const)("gate da lista %s com conjunto efetivo", (_name, get) => {
  it("bloqueia cinco fotos de Móveis mesmo com fotos do conjunto anterior", async () => {
    mock.products.mockResolvedValue([product([...slots.slice(0, 5), ...legacy])]);
    const data = await (await get()).json();
    expect(data.products[0].missingImages).toEqual([slots[5]]);
    expect(mock.products.mock.calls[0][0].select.project.select).toMatchObject({ imageSet: true, owner: { select: { clientAccountId: true } } });
  });
  it("libera seis fotos e mantém conta cliente no Padrão", async () => {
    mock.products.mockResolvedValue([product(slots), product(legacy, "account")]);
    const data = await (await get()).json();
    expect(data.products.map((p: { missingImages: unknown }) => p.missingImages)).toEqual([null, null]);
  });
});

it("CSV bloqueia 5/6, depois exporta seis fotos em ordem sem o conjunto anterior", async () => {
  mock.products.mockResolvedValueOnce([product([...slots.slice(0, 5), ...legacy])]).mockResolvedValueOnce([]);
  expect((await blingCsv()).status).toBe(409);
  mock.products.mockResolvedValueOnce([product([...slots].reverse().concat(legacy))]).mockResolvedValueOnce([]);
  const response = await blingCsv();
  expect(response.status).toBe(200);
  const [headers, row] = parseDelimited((await response.text()).replace(/^\uFEFF/, ""), ";");
  expect(row[headers.indexOf("URL Imagens Externas")]).toBe(slots.map(slot => image(slot).publicUrl).join("|"));
  expect(mock.products.mock.calls[0][0].include.project.select).toMatchObject({ imageSet: true, owner: { select: { clientAccountId: true } } });
});
