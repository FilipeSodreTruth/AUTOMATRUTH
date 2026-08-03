import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchMlOfficialItemEnrichment } from "@/lib/opportunities/ml-item-enrichment";

function officialResult(id: string) {
  return {
    code: 200,
    body: {
      id,
      seller_id: 123,
      catalog_listing: false,
      shipping: { logistic_type: "cross_docking", free_shipping: true }
    }
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("enriquecimento oficial de itens do Mercado Livre", () => {
  it("limita o multiget a 20 IDs e no maximo duas requisicoes concorrentes", async () => {
    const requestedBatches: string[][] = [];
    let active = 0;
    let maxActive = 0;
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const ids = url.searchParams.get("ids")?.split(",") ?? [];
      requestedBatches.push(ids);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      active -= 1;
      expect(init?.headers).toEqual({ accept: "application/json" });
      return new Response(JSON.stringify(ids.map(officialResult)), { status: 200 });
    }) as typeof fetch;
    const ids = Array.from({ length: 41 }, (_, index) => `MLB${index + 1}`);

    const enrichment = await fetchMlOfficialItemEnrichment(ids, fetcher);

    expect(requestedBatches.map((batch) => batch.length)).toEqual([20, 20, 1]);
    expect(maxActive).toBe(2);
    expect(enrichment.snapshot.status).toBe("available");
    expect(enrichment.snapshot.results).toHaveLength(41);
  });

  it("cancela uma resposta acima do limite e preserva o resultado como indisponivel", async () => {
    let canceled = false;
    const response = new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(262_145));
      },
      cancel() {
        canceled = true;
      }
    }), { status: 200 });
    const fetcher = vi.fn(async () => response) as unknown as typeof fetch;

    const enrichment = await fetchMlOfficialItemEnrichment(["MLB123"], fetcher);

    expect(canceled).toBe(true);
    expect(enrichment.snapshot.status).toBe("unavailable");
    expect(enrichment.snapshot.errors).toEqual([{ batchIndex: 0, code: "body_too_large" }]);
    expect(enrichment.snapshot.missingIds).toEqual(["MLB123"]);
  });

  it("aborta a requisicao oficial apos cinco segundos", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    })) as typeof fetch;

    const pending = fetchMlOfficialItemEnrichment(["MLB123"], fetcher);
    await vi.advanceTimersByTimeAsync(5_000);
    const enrichment = await pending;

    expect(enrichment.snapshot.status).toBe("unavailable");
    expect(enrichment.snapshot.errors).toEqual([{ batchIndex: 0, code: "timeout" }]);
  });

  it("descarta ID nao solicitado e registra schema drift", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify([officialResult("MLB999")]), {
      status: 200
    })) as unknown as typeof fetch;

    const enrichment = await fetchMlOfficialItemEnrichment(["MLB123"], fetcher);

    expect(enrichment.snapshot.status).toBe("unavailable");
    expect(enrichment.snapshot.results).toEqual([]);
    expect(enrichment.snapshot.errors).toEqual([{ batchIndex: 0, code: "schema_drift" }]);
    expect(enrichment.snapshot.missingIds).toEqual(["MLB123"]);
    expect(enrichment.fieldsById.has("MLB999")).toBe(false);
  });

  it("mantem a primeira ocorrencia de ID duplicado sem sobrescrever campos nem declarar available", async () => {
    const duplicate = officialResult("MLB123");
    duplicate.body.catalog_listing = true;
    duplicate.body.shipping = { logistic_type: "fulfillment", free_shipping: false };
    const fetcher = vi.fn(async () => new Response(JSON.stringify([
      officialResult("MLB123"),
      duplicate
    ]), { status: 200 })) as unknown as typeof fetch;

    const enrichment = await fetchMlOfficialItemEnrichment(["MLB123"], fetcher);

    expect(enrichment.snapshot.status).toBe("partial");
    expect(enrichment.snapshot.results).toHaveLength(1);
    expect(enrichment.snapshot.errors).toEqual([{ batchIndex: 0, code: "schema_drift" }]);
    expect(enrichment.fieldsById.get("MLB123")).toEqual({
      sellerId: "123",
      catalogListing: false,
      fullShipping: false,
      freeShipping: true
    });
  });
});
