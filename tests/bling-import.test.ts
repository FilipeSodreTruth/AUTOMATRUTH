import { describe, it, expect, vi, beforeEach } from "vitest";

const { blingFetch } = vi.hoisted(() => ({ blingFetch: vi.fn() }));
vi.mock("@/lib/bling-client", () => ({ blingFetch }));

import { listBlingProducts, getBlingProductDetail } from "@/lib/bling-import";

beforeEach(() => {
  blingFetch.mockReset();
});

describe("listBlingProducts", () => {
  it("pagina ate a pagina incompleta", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: Array.from({ length: 100 }, (_, i) => ({ id: i, codigo: `S${i}` })) } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 100, codigo: "S100" }] } });

    const products = await listBlingProducts("proj1");

    expect(products).toHaveLength(101);
    expect(blingFetch).toHaveBeenCalledTimes(2);
    expect(blingFetch.mock.calls[0][1]).toMatchObject({ query: { pagina: 1, limite: 100 } });
    expect(blingFetch.mock.calls[1][1]).toMatchObject({ query: { pagina: 2, limite: 100 } });
  });

  it("para na primeira pagina se ela ja vier incompleta", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "S1" }] } });
    const products = await listBlingProducts("proj1");
    expect(products).toHaveLength(1);
    expect(blingFetch).toHaveBeenCalledTimes(1);
  });

  it("lanca erro se uma pagina falhar", async () => {
    blingFetch.mockResolvedValueOnce({ ok: false, status: 500, body: {} });
    await expect(listBlingProducts("proj1")).rejects.toThrow(/Falha ao listar/);
  });
});

describe("getBlingProductDetail", () => {
  it("retorna o corpo data em sucesso", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 5, codigo: "X" } } });
    const detail = await getBlingProductDetail(5, "proj1");
    expect(detail).toMatchObject({ id: 5, codigo: "X" });
    expect(blingFetch).toHaveBeenCalledWith("/produtos/5", {}, "proj1");
  });

  it("retorna null em falha", async () => {
    blingFetch.mockResolvedValueOnce({ ok: false, status: 404, body: {} });
    expect(await getBlingProductDetail(5, "proj1")).toBeNull();
  });
});
