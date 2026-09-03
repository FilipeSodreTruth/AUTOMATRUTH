import { describe, it, expect, vi, beforeEach } from "vitest";

const { blingFetch } = vi.hoisted(() => ({ blingFetch: vi.fn() }));
// sleep real (1.5s) deixaria a suite lenta pra nada - so a pausa entre o PUT de
// limpar e o PUT real importa em producao, aqui os testes rodam sem esperar.
vi.mock("@/lib/bling-client", () => ({ blingFetch, sleep: () => Promise.resolve() }));

import { upsertBlingProduct } from "@/lib/bling-products";
import type { BlingProductPayload } from "@/lib/bling-api-export";

function basePayload(overrides: Partial<BlingProductPayload> = {}): BlingProductPayload {
  return {
    nome: "Produto Teste",
    codigo: "SKU1",
    tipo: "P",
    situacao: "A",
    formato: "S",
    unidade: "UN",
    condicao: 0,
    ...overrides
  };
}

beforeEach(() => {
  blingFetch.mockReset();
});

describe("upsertBlingProduct - update com imagens (limpar antes de repor)", () => {
  it("produto COM midia: manda um PUT extra zerando imagensURL antes do PUT real", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 42, codigo: "SKU1" }] } }) // findBlingProductIdByCode
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 42 } } }) // PUT de limpar
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 42 } } }); // PUT real

    const payload = basePayload({ midia: { imagens: { imagensURL: [{ link: "https://x/foto.jpg" }] } } });
    const result = await upsertBlingProduct(payload, "update", "proj1");

    expect(result).toEqual({ ok: true, action: "updated", blingId: 42 });
    expect(blingFetch).toHaveBeenCalledTimes(3);
    // Chamada 2: PUT de limpar - mesmo produto, midia zerada
    expect(blingFetch.mock.calls[1][0]).toBe("/produtos/42");
    expect(blingFetch.mock.calls[1][1]).toMatchObject({
      method: "PUT",
      body: expect.objectContaining({ nome: "Produto Teste", midia: { imagens: { imagensURL: [] } } })
    });
    // Chamada 3: PUT real - midia com a foto de verdade
    expect(blingFetch.mock.calls[2][0]).toBe("/produtos/42");
    expect(blingFetch.mock.calls[2][1]).toMatchObject({
      method: "PUT",
      body: expect.objectContaining({ midia: { imagens: { imagensURL: [{ link: "https://x/foto.jpg" }] } } })
    });
  });

  it("produto SEM midia: nao manda PUT extra, so o update normal", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 42, codigo: "SKU1" }] } })
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 42 } } });

    const payload = basePayload();
    const result = await upsertBlingProduct(payload, "update", "proj1");

    expect(result).toEqual({ ok: true, action: "updated", blingId: 42 });
    expect(blingFetch).toHaveBeenCalledTimes(2);
    expect(blingFetch.mock.calls[1][1]).toMatchObject({ method: "PUT" });
  });

  it("limpar falhando (rede/timeout) aborta o update com erro explicito, sem rodar o PUT real", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 42, codigo: "SKU1" }] } }) // findBlingProductIdByCode
      .mockResolvedValueOnce({ ok: false, status: 0, body: { error: "timeout" } }); // PUT de limpar falhou

    const payload = basePayload({ midia: { imagens: { imagensURL: [{ link: "https://x/foto.jpg" }] } } });
    const result = await upsertBlingProduct(payload, "update", "proj1");

    expect(result.ok).toBe(false);
    expect(result.action).toBe("updated");
    expect(result.blingId).toBe(42);
    expect(result.error).toMatch(/limpar/i);
    // Nao chega a rodar o PUT real (senao o Bling recebe a foto mas ignora, ja
    // que o campo nao tava vazio - foto "sumida" com sucesso falso, ver bug original).
    expect(blingFetch).toHaveBeenCalledTimes(2);
  });

  it("variacao com midia tambem e zerada no PUT de limpar", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 42, codigo: "SKU1" }] } }) // findBlingProductIdByCode
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { variacoes: [] } } }) // getBlingVariationIndex (attachVariationIds)
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 42 } } }) // PUT de limpar
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 42 } } }); // PUT real

    const payload = basePayload({
      formato: "V",
      variacoes: [
        {
          nome: "Produto Teste",
          codigo: "SKU1-A",
          tipo: "P",
          unidade: "UN",
          situacao: "A",
          formato: "S",
          condicao: 0,
          variacao: { nome: "Cor: Azul" },
          midia: { imagens: { imagensURL: [{ link: "https://x/variacao.jpg" }] } }
        }
      ]
    });
    await upsertBlingProduct(payload, "update", "proj1");

    const clearBody = blingFetch.mock.calls[2][1].body;
    expect(clearBody.variacoes[0].midia).toEqual({ imagens: { imagensURL: [] } });
  });

  it("create (produto novo) nao manda PUT de limpar - so o POST normal", async () => {
    blingFetch.mockResolvedValueOnce({ ok: true, status: 200, body: { data: { id: 99 } } });

    const payload = basePayload({ midia: { imagens: { imagensURL: [{ link: "https://x/foto.jpg" }] } } });
    const result = await upsertBlingProduct(payload, "create", "proj1");

    expect(result).toEqual({ ok: true, action: "created", blingId: 99 });
    expect(blingFetch).toHaveBeenCalledTimes(1);
    expect(blingFetch.mock.calls[0][1]).toMatchObject({ method: "POST" });
  });
});
