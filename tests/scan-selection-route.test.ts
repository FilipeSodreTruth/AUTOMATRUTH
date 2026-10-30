import { beforeEach, describe, expect, it, vi } from "vitest";
import { selectionFixture } from "./fixtures/opportunities/scan-selection";

const db = vi.hoisted(() => ({ find: vi.fn(), commit: vi.fn(), review: vi.fn(), transaction: vi.fn() }));
const session = vi.hoisted(() => ({ user: vi.fn(), project: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { sourcingItem: { findFirst: db.find }, $transaction: db.transaction } }));
vi.mock("@/lib/session", () => ({ getSessionUser: session.user, isCliente: (user: { role: string }) => user.role === "cliente" }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: session.project }));
import { PATCH } from "@/app/api/opportunities/scan/item/[id]/comparables/route";

const version = new Date("2026-10-21T12:00:00Z");
function request(body: unknown = { selectedIds: ["c2"] }, expectedRevision: string | null = "2026-10-20T20:00:00.000Z") {
  return PATCH(new Request("http://localhost/api/opportunities/scan/item/p1/comparables", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(body as object), expectedRevision })
  }), { params: Promise.resolve({ id: "p1" }) });
}
beforeEach(() => {
  vi.clearAllMocks();
  const { item, snapshot } = selectionFixture();
  session.user.mockResolvedValue({ id: "operator-1", email: "operator@example.com", name: "Operador", role: "operador" });
  session.project.mockResolvedValue({ id: "project-1" });
  db.find.mockResolvedValue({ ...item, researchStatus: "done", batch: { id: "b1", updatedAt: version, competitivenessJson: JSON.stringify(snapshot) } });
  db.commit.mockResolvedValue({ count: 1 });
  db.review.mockImplementation(async ({ where }: { where: { id: { in?: string[]; notIn?: string[] } } }) => ({ count: where.id.in?.length ?? 2 }));
  db.transaction.mockImplementation(async fn => fn({ sourcingBatch: { updateMany: db.commit }, sourcingComparable: { updateMany: db.review } }));
});

describe("seleção dos anúncios da varredura", () => {
  it("salva seleção e resultado juntos, preservando a cotação e os outros produtos", async () => {
    const { item, snapshot, previous } = selectionFixture();
    const other = { ...previous, id: "p2", nome: "Outro produto" };
    db.find.mockResolvedValue({ ...item, researchStatus: "done", batch: { id: "b1", updatedAt: version, competitivenessJson: JSON.stringify({ ...snapshot, produtos: [previous, other] }) } });
    const response = await request();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, produto: { id: "p1", mercado: { mediana: 60 }, veredito: "muito_competitivo", selecaoManual: true } });
    const saved = JSON.parse(db.commit.mock.calls[0][0].data.competitivenessJson);
    expect(saved.produtos[1]).toEqual(other);
    expect(saved.produtos[0].anuncios.filter((a: { naFaixa: boolean }) => a.naFaixa)).toHaveLength(1);
    expect(saved.parametros).toEqual(snapshot.parametros);
    expect(saved.calculadoEm).toBe(snapshot.calculadoEm);
    expect(saved.resumo.contagem.muito_competitivo).toBe(1);
    expect(db.commit.mock.calls[0][0].where).toMatchObject({ id: "b1", updatedAt: version, projectId: "project-1", studyType: "market_scan" });
    expect(db.review).toHaveBeenCalledWith(expect.objectContaining({ where: { itemId: "p1", id: { in: ["c2"] } }, data: expect.objectContaining({ included: true, reviewedByEmail: "operator@example.com", reviewedAt: expect.any(Date) }) }));
    expect(db.review).toHaveBeenCalledWith(expect.objectContaining({ where: { itemId: "p1", id: { notIn: ["c2"] } }, data: expect.objectContaining({ included: false }) }));
  });

  it("salva a seleção vazia sem repor automaticamente os anúncios", async () => {
    db.review.mockResolvedValue({ count: 3 });
    const response = await request({ selectedIds: [] });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ produto: { mercado: null, bloqueio: "sem_concorrente", veredito: null } });
  });

  it("restringe por projeto e tipo de rodada sem exigir ser o usuário que importou", async () => {
    await request();
    expect(db.find.mock.calls[0][0].where).toEqual({ id: "p1", batch: { projectId: "project-1", studyType: "market_scan" } });
  });

  it("não grava nada se o resultado tiver sido alterado por outra sessão", async () => {
    db.commit.mockResolvedValue({ count: 0 });
    expect((await request()).status).toBe(409);
    expect(db.review).not.toHaveBeenCalled();
  });

  it("recusa uma seleção feita numa aba anterior ao último cálculo da rodada", async () => {
    const loaded = await db.find();
    const snapshot = JSON.parse(loaded.batch.competitivenessJson);
    db.find.mockResolvedValue({ ...loaded, batch: { ...loaded.batch, competitivenessJson: JSON.stringify({ ...snapshot, revisao: "nova-revisao", parametros: { ...snapshot.parametros, desiredMarginPercent: 30 } }) } });
    const result = await request();
    expect(result.status).toBe(409);
    expect((await result.json()).error).toMatch(/recarregue/i);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("recusa pedido sem a versão do resultado exibido", async () => {
    expect((await request({ selectedIds: ["c2"] }, null)).status).toBe(400);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it.each([{}, { selectedIds: ["de-outro-produto"] }, { selectedIds: ["c2", "c2"] }, { selectedIds: "c2" }, { selectedIds: ["c2"], extra: true }])("recusa seleção inválida: %j", async body => {
    expect((await request(body)).status).toBe(400);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("recusa candidato sem preço válido e resultado ainda não calculado", async () => {
    const loaded = await db.find();
    db.find.mockResolvedValueOnce({ ...loaded, comparables: loaded.comparables.map((c: { id: string }) => c.id === "c2" ? { ...c, price: null } : c) });
    expect((await request()).status).toBe(400);
    db.find.mockResolvedValueOnce({ ...loaded, batch: { ...loaded.batch, competitivenessJson: null } });
    expect((await request()).status).toBe(409);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("rejeita cotações antigas se custo ou categoria mudaram desde o cálculo", async () => {
    const loaded = await db.find();
    db.find.mockResolvedValueOnce({ ...loaded, cost: 99 });
    expect((await request()).status).toBe(409);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("protege contra acesso anônimo, cliente e produto de outro projeto", async () => {
    session.user.mockResolvedValueOnce(null);
    expect((await request()).status).toBe(401);
    session.user.mockResolvedValueOnce({ role: "cliente" });
    expect((await request()).status).toBe(403);
    db.find.mockResolvedValueOnce(null);
    expect((await request()).status).toBe(404);
    expect(db.transaction).not.toHaveBeenCalled();
  });
});
