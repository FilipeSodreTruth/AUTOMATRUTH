import { beforeEach, expect, it, vi } from "vitest";

const { findMany, getCurrentProject } = vi.hoisted(() => ({
  findMany: vi.fn(),
  getCurrentProject: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findMany } } }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => ({ id: "operator" }), isCliente: () => false }));

import { GET, POST } from "@/app/api/products/sheet-export/route";

const url = "http://localhost/api/products/sheet-export";
const parent = { id: "parent", sku: "P1", originalName: "Camiseta", relationType: "parent", aiGenerations: [], images: [] };
const child = { id: "child", sku: "V1", parentSku: "P1", originalName: "Camiseta P", relationType: "variation", aiGenerations: [], images: [] };

beforeEach(() => {
  findMany.mockReset();
  getCurrentProject.mockResolvedValue({ id: "project", name: "Minha loja", erp: "olist", owner: { clientAccountId: null } });
});

it("baixa o CSV da seleção Olist com as variações do mesmo projeto", async () => {
  findMany.mockResolvedValueOnce([parent]).mockResolvedValueOnce([child]);
  const result = await POST(new Request(url, { method: "POST", body: JSON.stringify({ ids: ["parent", "parent"] }) }));
  expect(result.status).toBe(200);
  expect(result.headers.get("content-disposition")).toContain("olist-");
  expect(await result.text()).toContain('"P1","Modelo:P"');
  expect(findMany.mock.calls.map(([query]) => query.where)).toEqual([
    { projectId: "project", id: { in: ["parent"] } },
    { projectId: "project", parentSku: { in: ["P1"] }, relationType: "variation", id: { notIn: ["parent"] } }
  ]);
});

it("usa o modelo Olist no download completo e mantém o CSV de edição acessível", async () => {
  findMany.mockResolvedValue([]);
  expect(await (await GET(new Request(url))).text()).toContain('"ID","Código (SKU)","Descrição"');
  expect(await (await GET(new Request(url + "?format=interno"))).text()).toContain("Código SKU;SKU do pai");
});
