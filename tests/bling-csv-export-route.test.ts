import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ session: vi.fn(), project: vi.fn(), products: vi.fn(), record: vi.fn(), mkdir: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSessionUser: mock.session }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: mock.project }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findMany: mock.products }, exportRecord: { create: mock.record } } }));
vi.mock("node:fs/promises", () => ({ mkdir: mock.mkdir, writeFile: mock.write }));
import { GET, POST } from "@/app/api/export/bling/route";
import { BLING_COLUMNS } from "@/lib/bling-export";
import { parseDelimited } from "@/lib/spreadsheet-grid";
const project = { id: "filmin", name: "Grupo Filmin", baseOnly: false, requiresFullImageSet: true, requiredPhotoCount: 6 };
const product = (values: Record<string, unknown> = {}) => ({ id: "p1", sku: "000624", originalName: "FELTRO VELUDO PRETO PARA ESPATULA", status: "pending_review", relationType: "parent", ownImages: null, images: [], aiGenerations: [], decisions: [], candidates: [], rawSpreadsheetData: "{}", ...values });
const post = (body: unknown) => POST(new Request("http://localhost/api/export/bling", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
beforeEach(() => {
  vi.clearAllMocks(); mock.session.mockResolvedValue({ id: "u1" }); mock.project.mockResolvedValue(project);
  mock.products.mockResolvedValue([]); mock.record.mockResolvedValue({ id: "export" });
});
it("baixa os selecionados sem fotos quando a requisição permite planilha incompleta", async () => {
  mock.products.mockResolvedValueOnce([product()]).mockResolvedValueOnce([]);
  const response = await post({ ids: ["p1"], allowIncompleteImages: true });
  expect(response.status).toBe(200); expect(response.headers.get("content-type")).toContain("text/csv");
  const [headers, row] = parseDelimited((await response.text()).replace(/^\uFEFF/, ""), ";");
  expect(row[headers.indexOf("Código")]).toBe("000624"); expect(row[headers.indexOf("URL Imagens Externas")]).toBe("");
  expect(mock.products.mock.calls[0][0].where).toMatchObject({ projectId: "filmin", id: { in: ["p1"] } });
  expect(mock.record).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ productCount: 1, projectId: "filmin" }) }));
});
it("inclui todas as linhas selecionadas e suas variações, sem exportar fotos não aprovadas", async () => {
  const approved = "https://cdn/approved.jpg", review = "https://cdn/review.jpg";
  mock.products.mockResolvedValueOnce([product({ images: [{ slot: "1-fundo-branco", status: "approved", publicUrl: approved }, { slot: "2-especificacoes", status: "pending_review", publicUrl: review }] }), product({ id: "p2", sku: "000625" })]).mockResolvedValueOnce([product({ id: "child", sku: "000624-A", parentSku: "000624", relationType: "variation" })]);
  const response = await post({ ids: ["p1", "p2"], allowIncompleteImages: true });
  expect(response.status).toBe(200); const csv = await response.text(); const rows = parseDelimited(csv.replace(/^\uFEFF/, ""), ";");
  expect(rows).toHaveLength(4); expect(csv).toContain(approved); expect(csv).not.toContain(review);
  const code = BLING_COLUMNS.indexOf("Código"); expect(rows.slice(1).map(row => row[code])).toEqual(["000624", "000624-A", "000625"]);
});
it("mantém o bloqueio padrão sem a opção explícita ou com um valor que não seja booleano true", async () => {
  for (const options of [{}, { allowIncompleteImages: false }, { allowIncompleteImages: "true" }]) {
    mock.products.mockResolvedValueOnce([product()]).mockResolvedValueOnce([]);
    expect((await post({ ids: ["p1"], ...options })).status).toBe(409);
  }
  expect(mock.record).not.toHaveBeenCalled();
});
it("baixar tudo por GET mantém a validação de fotos do projeto", async () => {
  mock.products.mockResolvedValueOnce([product()]).mockResolvedValueOnce([]);
  expect((await GET()).status).toBe(409); expect(mock.record).not.toHaveBeenCalled();
});
it("exige seleção válida e projeto da sessão", async () => {
  expect((await post({ ids: [], allowIncompleteImages: true })).status).toBe(400);
  mock.project.mockResolvedValueOnce(null); expect((await post({ ids: ["p1"], allowIncompleteImages: true })).status).toBe(400);
});
