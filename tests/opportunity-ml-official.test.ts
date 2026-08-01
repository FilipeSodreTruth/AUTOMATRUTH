import { describe, expect, it } from "vitest";
import type { ApparelOpportunityProfile } from "@/lib/opportunities/profile";
import type { PlannedQuery } from "@/lib/opportunities/query-planner";
import {
  collectOfficialEvidence,
  type MlEvidenceFetch
} from "@/lib/opportunities/ml-official";
import { persistEvidenceSnapshot } from "@/lib/opportunities/evidence-store";

const capturedAt = "2026-08-01T12:00:00.000Z";
const profile: ApparelOpportunityProfile = {
  productCode: "6385",
  brand: "Sango's Fitness",
  brandDemandSelected: false,
  garmentType: "legging com bolso",
  audience: "plus size",
  fabricLine: "suplex",
  sizes: ["P PLUS", "GG PLUS"],
  colors: ["PRETO"],
  features: []
};
const queries: PlannedQuery[] = [
  { text: "legging feminina plus size", purpose: "tipo_publico" },
  { text: "legging academia plus size bolso", purpose: "segmento_diferencial" }
];

type MlReply = Awaited<ReturnType<MlEvidenceFetch>>;

function categoryDiscovery() {
  return [{
    domain_id: "MLB-LEGGINGS",
    domain_name: "Leggings",
    category_id: "MLB123",
    category_name: "Leggings Femininas",
    attributes: []
  }];
}

function successFake(overrides: Record<string, MlReply> = {}) {
  const calls: Array<{ path: string; options: unknown }> = [];
  const responses: Record<string, MlReply> = {
    "/sites/MLB/domain_discovery/search": { ok: true, status: 200, body: categoryDiscovery() },
    "/categories/MLB123": {
      ok: true,
      status: 200,
      body: {
        id: "MLB123",
        name: "Leggings Femininas",
        path_from_root: [
          { id: "MLB1430", name: "Roupas e Acessórios" },
          { id: "MLB123", name: "Leggings Femininas" }
        ],
        children_categories: []
      }
    },
    "/highlights/MLB/category/MLB123": {
      ok: true,
      status: 200,
      body: {
        query_data: { highlight_type: "BEST_SELLER", criteria: "CATEGORY", id: "MLB123" },
        content: [
          { id: "MLBPROD1", position: 6, type: "PRODUCT" },
          { id: "MLBU123", position: 7, type: "USER_PRODUCT" },
          { id: "MLBITEM1", position: 8, type: "ITEM" }
        ]
      }
    },
    "/products/MLBPROD1": {
      ok: true,
      status: 200,
      body: {
        id: "MLBPROD1",
        name: "Legging feminina plus size",
        status: "active",
        domain_id: "MLB-LEGGINGS",
        permalink: "https://www.mercadolivre.com.br/p/MLBPROD1",
        sold_quantity: 999,
        nested: { monthlySales: 100 }
      }
    },
    "/user-products/MLBU123": {
      ok: true,
      status: 200,
      body: {
        id: "MLBU123",
        name: "Legging com bolso",
        family_name: "Legging fitness",
        domain_id: "MLB-LEGGINGS",
        soldQuantity: 88
      }
    },
    "/trends/MLB/MLB123": {
      ok: true,
      status: 200,
      body: Array.from({ length: 50 }, (_, index) => ({
        keyword: index === 0 ? "legging academia plus size" : `termo ${index}`,
        url: `https://lista.mercadolivre.com.br/termo-${index}#trend`
      }))
    },
    ...overrides
  };
  const fetchMl: MlEvidenceFetch = async (path, options) => {
    calls.push({ path, options });
    return responses[path] ?? { ok: false, status: 404, body: { error: "not_found" } };
  };
  return { fetchMl, calls };
}

describe("collectOfficialEvidence", () => {
  it("coleta categoria MLB folha, ranking misto, detalhes resolviveis e trends sem metricas de venda", async () => {
    const { fetchMl, calls } = successFake();

    const result = await collectOfficialEvidence({ profile, queries, fetchMl, capturedAt });

    expect(result.category).toEqual({ id: "MLB123", name: "Leggings Femininas" });
    expect(result.categoryStatus).toBe("confirmed");
    expect(result.highlights[0]).toMatchObject({
      id: "MLBPROD1",
      position: 6,
      type: "PRODUCT",
      detailAvailability: "available",
      detail: { id: "MLBPROD1", name: "Legging feminina plus size" }
    });
    expect(result.highlights[1]).toMatchObject({
      id: "MLBU123",
      position: 7,
      type: "USER_PRODUCT",
      detailAvailability: "available"
    });
    expect(result.highlights[2]).toEqual({
      id: "MLBITEM1",
      position: 8,
      type: "ITEM",
      detail: null,
      detailAvailability: "not_requested"
    });
    expect(result.trends[0]).toMatchObject({
      keyword: "legging academia plus size",
      rank: 0,
      group: "growing",
      capturedAt,
      staleAt: "2026-08-08T12:00:00.000Z"
    });
    expect(result.evidence.every((entry) => entry.sourceEndpoint.startsWith("/"))).toBe(true);
    expect(result.evidence.every((entry) => entry.capturedAt === capturedAt)).toBe(true);
    expect(result.evidence.find((entry) => entry.kind === "trends")?.staleAt).toBe("2026-08-08T12:00:00.000Z");
    expect(result.evidence.find((entry) => entry.kind === "highlights")?.staleAt).toBeNull();
    expect(calls.filter((call) => call.path === "/sites/MLB/domain_discovery/search")).toHaveLength(2);
    expect(calls.filter((call) => call.path.startsWith("/products/") || call.path.startsWith("/user-products/"))).toHaveLength(2);
    expect(calls.some((call) => call.path.startsWith("/items/"))).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/sold[_-]?quantity|monthlySales|monthly_sales|salesEstimate/i);
    expect(result).not.toHaveProperty("monthlySales");
  });

  it("usa rank/index explicito, nao a ordem do array, para os grupos de trends", async () => {
    const { fetchMl } = successFake({
      "/trends/MLB/MLB123": {
        ok: true,
        status: 200,
        body: [
          { keyword: "popular", url: "https://lista.mercadolivre.com.br/popular#trend", rank: 30 },
          { keyword: "crescendo", url: "https://lista.mercadolivre.com.br/crescendo#trend", index: 9 },
          { keyword: "desejado", url: "https://lista.mercadolivre.com.br/desejado#trend", rank: 10 }
        ]
      }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.trends.map(({ keyword, rank, group }) => ({ keyword, rank, group }))).toEqual([
      { keyword: "crescendo", rank: 9, group: "growing" },
      { keyword: "desejado", rank: 10, group: "desired" },
      { keyword: "popular", rank: 30, group: "popular" }
    ]);
  });

  it("marca categoria divergente como ambigua e nao adivinha nem consulta fontes dependentes", async () => {
    let discovery = 0;
    const calls: string[] = [];
    const fetchMl: MlEvidenceFetch = async (path) => {
      calls.push(path);
      if (path === "/sites/MLB/domain_discovery/search") {
        discovery += 1;
        return {
          ok: true,
          status: 200,
          body: discovery === 1 ? categoryDiscovery() : [{
            domain_id: "MLB-PANTS",
            domain_name: "Calças",
            category_id: "MLB999",
            category_name: "Calças Femininas",
            attributes: []
          }]
        };
      }
      return { ok: false, status: 500, body: {} };
    };

    const result = await collectOfficialEvidence({ profile, queries, fetchMl, capturedAt });

    expect(result.category).toBeNull();
    expect(result.categoryStatus).toBe("ambiguous");
    expect(result.highlights).toEqual([]);
    expect(result.trends).toEqual([]);
    expect(calls).toEqual([
      "/sites/MLB/domain_discovery/search",
      "/sites/MLB/domain_discovery/search"
    ]);
    expect(result.evidence).toHaveLength(2);
  });

  it("rejeita categoria nao folha quando o detalhe oficial fornece filhos", async () => {
    const { fetchMl, calls } = successFake({
      "/categories/MLB123": {
        ok: true,
        status: 200,
        body: {
          id: "MLB123",
          name: "Roupas",
          path_from_root: [{ id: "MLB123", name: "Roupas" }],
          children_categories: [{ id: "MLB456", name: "Leggings" }]
        }
      }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.category).toBeNull();
    expect(result.categoryStatus).toBe("invalid");
    expect(result.evidence.find((entry) => entry.kind === "category_detail")?.availability).toBe("invalid_category");
    expect(calls.some((call) => call.path.startsWith("/highlights/") || call.path.startsWith("/trends/"))).toBe(false);
  });

  it("preserva highlights parciais e representa 403, 404 e 429 como indisponibilidade, nunca zero", async () => {
    const { fetchMl } = successFake({
      "/products/MLBPROD1": {
        ok: false,
        status: 403,
        body: { error: "forbidden", authorization: "Bearer secret-value" }
      },
      "/user-products/MLBU123": {
        ok: false,
        status: 404,
        body: { error: "not_found", access_token: "secret-value" }
      },
      "/trends/MLB/MLB123": {
        ok: false,
        status: 429,
        body: { error: "too_many_requests", message: "secret-value" }
      }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.highlights).toHaveLength(3);
    expect(result.highlights[0]).toMatchObject({ detail: null, detailAvailability: "forbidden" });
    expect(result.highlights[1]).toMatchObject({ detail: null, detailAvailability: "not_found" });
    expect(result.highlights[2]).toMatchObject({ type: "ITEM", detailAvailability: "not_requested" });
    expect(result.trends).toEqual([]);
    expect(result.evidence.find((entry) => entry.kind === "trends")).toMatchObject({
      availability: "rate_limited",
      httpStatus: 429,
      errorCode: "provider_rate_limited"
    });
    expect(JSON.stringify(result)).not.toContain("secret-value");
    expect(result).not.toHaveProperty("demand", 0);
  });

  it("classifica HTML, corpo excessivo e timeout sem expor o corpo remoto", async () => {
    const html = await collectOfficialEvidence({
      profile,
      queries: queries.slice(0, 1),
      capturedAt,
      fetchMl: async () => ({ ok: false, status: 502, body: { text: "<html>internal-secret</html>" } })
    });
    expect(html.categoryStatus).toBe("unavailable");
    expect(html.evidence[0]).toMatchObject({ availability: "non_json", errorCode: "provider_non_json" });
    expect(JSON.stringify(html)).not.toContain("internal-secret");

    const oversized = await collectOfficialEvidence({
      profile,
      queries: queries.slice(0, 1),
      capturedAt,
      maxBodyBytes: 100,
      fetchMl: async () => ({ ok: true, status: 200, body: [{ padding: "x".repeat(200) }] })
    });
    expect(oversized.evidence[0]).toMatchObject({ availability: "body_too_large", errorCode: "provider_body_too_large" });
    expect(oversized.evidence[0].rawPayload).toBeNull();

    const timeout = await collectOfficialEvidence({
      profile,
      queries: queries.slice(0, 1),
      capturedAt,
      timeoutMs: 5,
      fetchMl: async () => new Promise<MlReply>(() => undefined)
    });
    expect(timeout.evidence[0]).toMatchObject({ availability: "timeout", errorCode: "provider_timeout" });
  });

  it("marca schema drift de trends bem-sucedido sem converter a ausencia em demanda vazia", async () => {
    const { fetchMl } = successFake({
      "/trends/MLB/MLB123": {
        ok: true,
        status: 200,
        body: { results: [{ keyword: "formato novo" }] }
      }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.trends).toEqual([]);
    expect(result.evidence.find((entry) => entry.kind === "trends")).toMatchObject({
      availability: "schema_drift",
      errorCode: "provider_schema_drift"
    });
  });

  it("limita consultas e detalhes e rejeita mercado diferente de MLB", async () => {
    const manyQueries = Array.from({ length: 8 }, (_, index): PlannedQuery => ({
      text: `legging teste ${index}`,
      purpose: "tipo_publico"
    }));
    const highlights = Array.from({ length: 25 }, (_, index) => ({
      id: `MLBPROD${index}`,
      position: index + 1,
      type: "PRODUCT"
    }));
    const { fetchMl, calls } = successFake({
      "/highlights/MLB/category/MLB123": { ok: true, status: 200, body: { content: highlights } }
    });

    const result = await collectOfficialEvidence({ profile, queries: manyQueries, fetchMl, capturedAt });

    expect(calls.filter((call) => call.path === "/sites/MLB/domain_discovery/search")).toHaveLength(5);
    expect(result.highlights).toHaveLength(20);
    expect(calls.filter((call) => call.path.startsWith("/products/"))).toHaveLength(20);
    await expect(collectOfficialEvidence({
      profile,
      queries,
      fetchMl,
      capturedAt,
      siteId: "MLA" as "MLB"
    })).rejects.toThrow("Somente o site MLB");
  });
});

describe("persistEvidenceSnapshot", () => {
  function memoryTx() {
    const rows: Array<Record<string, unknown>> = [];
    let nextId = 1;
    return {
      rows,
      tx: {
        sourcingEvidence: {
          async upsert(args: {
            where: { batchId_evidenceKey_contentHash: { batchId: string; evidenceKey: string; contentHash: string } };
            create: Record<string, unknown>;
            update: Record<string, never>;
            select: { id: true };
          }) {
            const key = args.where.batchId_evidenceKey_contentHash;
            const existing = rows.find((row) =>
              row.batchId === key.batchId &&
              row.evidenceKey === key.evidenceKey &&
              row.contentHash === key.contentHash
            );
            if (existing) return { id: existing.id as string };
            const created = { id: `evidence-${nextId++}`, ...args.create };
            rows.push(created);
            return { id: created.id as string };
          }
        }
      }
    };
  }

  it("serializa canonicamente, torna retry idempotente e cria nova linha para payload alterado", async () => {
    const { tx, rows } = memoryTx();
    const base = {
      batchId: "batch-1",
      itemId: "item-1",
      queryId: null,
      source: "ml_official" as const,
      evidenceKey: "ml:trends:MLB123",
      url: "https://api.mercadolibre.com/trends/MLB/MLB123",
      rawPayload: { b: 2, a: { y: 2, x: 1 } },
      capturedAt,
      staleAt: "2026-08-08T12:00:00.000Z"
    };

    const firstId = await persistEvidenceSnapshot(tx, base);
    const retryId = await persistEvidenceSnapshot(tx, {
      ...base,
      capturedAt: "2026-08-01T12:01:00.000Z",
      rawPayload: { a: { x: 1, y: 2 }, b: 2 }
    });
    const changedId = await persistEvidenceSnapshot(tx, {
      ...base,
      rawPayload: { a: { x: 1, y: 3 }, b: 2 }
    });

    expect(firstId).toBe("evidence-1");
    expect(retryId).toBe(firstId);
    expect(changedId).toBe("evidence-2");
    expect(rows).toHaveLength(2);
    expect(rows[0].rawPayload).toBe('{"a":{"x":1,"y":2},"b":2}');
    expect(rows[0].capturedAt).toEqual(new Date(capturedAt));
    expect(rows[0].contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("nao colapsa o mesmo payload de dois itens do mesmo lote", async () => {
    const { tx, rows } = memoryTx();
    const evidence = {
      batchId: "batch-1",
      source: "ml_official" as const,
      evidenceKey: "ml:trends:MLB123",
      url: "https://api.mercadolibre.com/trends/MLB/MLB123",
      rawPayload: [{ keyword: "legging", url: "https://lista.mercadolivre.com.br/legging#trend" }],
      capturedAt
    };

    const first = await persistEvidenceSnapshot(tx, { ...evidence, itemId: "item-1" });
    const second = await persistEvidenceSnapshot(tx, { ...evidence, itemId: "item-2" });

    expect(first).toBe("evidence-1");
    expect(second).toBe("evidence-2");
    expect(rows).toHaveLength(2);
    expect(rows[0].contentHash).not.toBe(rows[1].contentHash);
  });

  it("valida fonte, chave e URL oficial e recusa credenciais em qualquer profundidade", async () => {
    const { tx, rows } = memoryTx();
    const valid = {
      batchId: "batch-1",
      source: "ml_official" as const,
      evidenceKey: "ml:highlights:MLB123",
      url: "https://api.mercadolibre.com/highlights/MLB/category/MLB123",
      rawPayload: { content: [] },
      capturedAt
    };

    await expect(persistEvidenceSnapshot(tx, { ...valid, source: "public_page" as "ml_official" }))
      .rejects.toThrow("Fonte de evidencia invalida");
    await expect(persistEvidenceSnapshot(tx, { ...valid, evidenceKey: "../authorization" }))
      .rejects.toThrow("Chave de evidencia invalida");
    await expect(persistEvidenceSnapshot(tx, { ...valid, url: "https://evil.example/highlights" }))
      .rejects.toThrow("URL de evidencia invalida");
    await expect(persistEvidenceSnapshot(tx, {
      ...valid,
      rawPayload: { request: { headers: { Authorization: "Bearer secret" } } }
    })).rejects.toThrow("credencial");
    await expect(persistEvidenceSnapshot(tx, {
      ...valid,
      rawPayload: { access_token: "secret" }
    })).rejects.toThrow("credencial");
    expect(rows).toEqual([]);
  });

  it.each(["sold_quantity", "soldQuantity", "monthlySales", "sales_estimate"])(
    "recusa o campo proibido %s mesmo quando persistencia e chamada diretamente",
    async (field) => {
      const { tx, rows } = memoryTx();
      await expect(persistEvidenceSnapshot(tx, {
        batchId: "batch-1",
        source: "ml_official",
        evidenceKey: "ml:product:MLB123",
        url: "https://api.mercadolibre.com/products/MLB123",
        rawPayload: { id: "MLB123", nested: { [field]: 99 } },
        capturedAt
      })).rejects.toThrow("metrica de venda proibida");
      expect(rows).toEqual([]);
    }
  );
});
