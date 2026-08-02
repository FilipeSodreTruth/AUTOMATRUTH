import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApparelOpportunityProfile } from "@/lib/opportunities/profile";
import type { PlannedQuery } from "@/lib/opportunities/query-planner";
import {
  collectOfficialEvidence,
  type MlEvidenceFetch
} from "@/lib/opportunities/ml-official";
import { persistEvidenceSnapshot } from "@/lib/opportunities/evidence-store";
import { meliFetch } from "@/lib/meli-client";

const prismaMocks = vi.hoisted(() => ({
  mlCredentialFindUnique: vi.fn(),
  mlCredentialUpsert: vi.fn().mockResolvedValue({}),
  webhookLogCreate: vi.fn().mockResolvedValue({})
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    mlCredential: {
      findUnique: prismaMocks.mlCredentialFindUnique,
      upsert: prismaMocks.mlCredentialUpsert
    },
    webhookLog: { create: prismaMocks.webhookLogCreate }
  }
}));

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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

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
          { id: "MLB1001", position: 6, type: "PRODUCT" },
          { id: "MLBU123", position: 7, type: "USER_PRODUCT" },
          { id: "MLB2001", position: 8, type: "ITEM" }
        ]
      }
    },
    "/products/MLB1001": {
      ok: true,
      status: 200,
      body: {
        id: "MLB1001",
        name: "Legging feminina plus size",
        status: "active",
        domain_id: "MLB-LEGGINGS",
        permalink: "https://www.mercadolivre.com.br/p/MLB1001",
        sold_quantity: 999,
        nested: {
          monthlySales: 100,
          apiKey: "collector-secret",
          id_token: "collector-secret",
          clientAssertion: "collector-secret",
          oauth_token: "collector-secret",
          bearer_token: "collector-secret",
          session_token: "collector-secret",
          request: { headers: { Authorization: "Bearer collector-secret", "X-Auth-Token": "collector-secret" } },
          query: { key: "category-query-key" }
        }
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
  it.each([
    ["highlights", "/highlights/MLB/category/MLB123", "/trends/MLB/MLB123"],
    ["trends", "/trends/MLB/MLB123", "/highlights/MLB/category/MLB123"]
  ] as const)("checkpointa %s antes do endpoint concorrente resolver e o retry o reutiliza", async (
    completedKind,
    completedPath,
    pendingPath
  ) => {
    const firstBase = successFake();
    let resolveCompleted: ((reply: MlReply) => void) | undefined;
    let resolvePending: ((reply: MlReply) => void) | undefined;
    const completedReply = await firstBase.fetchMl(completedPath, {} as never);
    const pendingReply = await firstBase.fetchMl(pendingPath, {} as never);
    firstBase.calls.length = 0;
    const firstFetch: MlEvidenceFetch = async (path, options) => {
      if (path === completedPath) return new Promise((resolve) => { resolveCompleted = resolve; });
      if (path === pendingPath) return new Promise((resolve) => { resolvePending = resolve; });
      return firstBase.fetchMl(path, options);
    };
    const saved = new Map<string, import("@/lib/opportunities/ml-official").OfficialEvidenceRecord>();
    const firstRun = collectOfficialEvidence({
      profile, queries: queries.slice(0, 1), fetchMl: firstFetch, capturedAt,
      checkpointEvidence: async (evidence) => {
        saved.set(evidence.evidenceKey, evidence);
        if (evidence.kind === completedKind) throw new Error(`crash_after_${completedKind}`);
      }
    });
    await vi.waitFor(() => {
      expect(resolveCompleted).toBeTypeOf("function");
      expect(resolvePending).toBeTypeOf("function");
    });

    resolveCompleted!(completedReply);
    await expect(firstRun).rejects.toThrow(`crash_after_${completedKind}`);
    expect(saved.has(`ml:${completedKind}:MLB123`)).toBe(true);
    expect(firstBase.calls.some((call) =>
      call.path.startsWith("/products/") || call.path.startsWith("/user-products/")
    )).toBe(false);

    const retryBase = successFake();
    await collectOfficialEvidence({
      profile, queries: queries.slice(0, 1), fetchMl: retryBase.fetchMl, capturedAt,
      lookupEvidence: async (identity) => saved.get(identity.evidenceKey) ?? null
    });

    expect(retryBase.calls.filter((call) => call.path === completedPath)).toHaveLength(0);
    expect(retryBase.calls.filter((call) => call.path === pendingPath)).toHaveLength(1);
    resolvePending!(pendingReply);
  });

  it("checkpoint duravel interrompe crash e retry pula exatamente o endpoint salvo", async () => {
    const { fetchMl, calls } = successFake();
    let saved: import("@/lib/opportunities/ml-official").OfficialEvidenceRecord | null = null;

    await expect(collectOfficialEvidence({
      profile, queries: queries.slice(0, 1), fetchMl, capturedAt,
      checkpointEvidence: async (evidence) => {
        saved = evidence;
        throw new Error("process_crash");
      }
    })).rejects.toThrow("process_crash");

    const result = await collectOfficialEvidence({
      profile, queries: queries.slice(0, 1), fetchMl, capturedAt,
      lookupEvidence: async (identity) => saved && identity.evidenceKey === (saved as { evidenceKey: string }).evidenceKey
        ? saved
        : null
    });

    expect(result.categoryStatus).toBe("confirmed");
    expect(calls.filter((call) => call.path === "/sites/MLB/domain_discovery/search")).toHaveLength(1);
  });

  it("replay terminal schema_drift preserva o registro exato sem parser HTTP", async () => {
    const terminal = {
      kind: "category_discovery" as const,
      evidenceKey: "ml:category-discovery:0",
      sourceEndpoint: "/sites/MLB/domain_discovery/search",
      url: "https://api.mercadolibre.com/sites/MLB/domain_discovery/search?q=legging+feminina+plus+size&limit=3",
      availability: "schema_drift" as const,
      httpStatus: 200,
      errorCode: "provider_schema_drift",
      capturedAt,
      staleAt: null,
      refreshPolicy: "next_run" as const,
      rawPayload: { unexpected: true },
      diagnostics: ["exact:terminal"]
    };
    const fetchMl = vi.fn();
    const checkpointEvidence = vi.fn();

    const result = await collectOfficialEvidence({
      profile, queries: queries.slice(0, 1), fetchMl, capturedAt,
      lookupEvidence: async () => terminal,
      checkpointEvidence
    });

    expect(result.evidence[0]).toBe(terminal);
    expect(fetchMl).not.toHaveBeenCalled();
    expect(checkpointEvidence).not.toHaveBeenCalled();
  });

  it("coleta categoria MLB folha, ranking misto, detalhes resolviveis e trends sem metricas de venda", async () => {
    const { fetchMl, calls } = successFake();

    const result = await collectOfficialEvidence({ profile, queries, fetchMl, capturedAt });

    expect(result.category).toEqual({ id: "MLB123", name: "Leggings Femininas" });
    expect(result.categoryStatus).toBe("confirmed");
    expect(result.highlights[0]).toMatchObject({
      id: "MLB1001",
      position: 6,
      type: "PRODUCT",
      detailAvailability: "available",
      detail: { id: "MLB1001", name: "Legging feminina plus size" }
    });
    expect(result.highlights[1]).toMatchObject({
      id: "MLBU123",
      position: 7,
      type: "USER_PRODUCT",
      detailAvailability: "available"
    });
    expect(result.highlights[2]).toEqual({
      id: "MLB2001",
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
    expect(JSON.stringify(result)).not.toContain("collector-secret");
    expect(result).not.toHaveProperty("monthlySales");
  });

  it("usa categoria humana como override mesmo quando discovery sugere outra categoria", async () => {
    const fixture = successFake();
    const fetchMl: MlEvidenceFetch = async (path, options) => {
      if (path === "/sites/MLB/domain_discovery/search") {
        return { ok: true, status: 200, body: [{ category_id: "MLB999", category_name: "Sugestão divergente" }] };
      }
      return fixture.fetchMl(path, options);
    };

    const result = await collectOfficialEvidence({
      profile,
      queries: queries.slice(0, 1),
      fetchMl,
      capturedAt,
      categoryOverride: { id: "MLB123", confirmationHash: "d".repeat(64) }
    } as never);

    expect(result.category).toEqual({ id: "MLB123", name: "Leggings Femininas" });
    expect(result.evidence).toEqual(expect.arrayContaining([
      expect.objectContaining({ evidenceKey: "ml:highlights:MLB123" }),
      expect.objectContaining({ evidenceKey: "ml:trends:MLB123" })
    ]));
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

  it.each([
    ["path ausente", { id: "MLB123", name: "Leggings", children_categories: [] }],
    ["filhos ausentes", { id: "MLB123", name: "Leggings", path_from_root: [{ id: "MLB123", name: "Leggings" }] }],
    ["path malformado", { id: "MLB123", name: "Leggings", path_from_root: {}, children_categories: [] }],
    ["filhos malformados", { id: "MLB123", name: "Leggings", path_from_root: [{ id: "MLB123", name: "Leggings" }], children_categories: {} }]
  ])("nao confirma folha com campos oficiais incompletos: %s", async (_label, body) => {
    const { fetchMl, calls } = successFake({
      "/categories/MLB123": { ok: true, status: 200, body }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.category).toBeNull();
    expect(result.categoryStatus).toBe("invalid");
    expect(result.evidence.find((entry) => entry.kind === "category_detail")).toMatchObject({
      availability: "schema_drift",
      diagnostics: expect.arrayContaining([expect.stringMatching(/path_from_root|children_categories/)])
    });
    expect(calls.some((call) => call.path.startsWith("/highlights/") || call.path.startsWith("/trends/"))).toBe(false);
  });

  it("preserva linhas validas e marca arrays mistos como parciais com diagnosticos", async () => {
    const { fetchMl, calls } = successFake({
      "/highlights/MLB/category/MLB123": {
        ok: true,
        status: 200,
        body: {
          content: [
            { id: "MLB1001", position: 6, type: "PRODUCT" },
            { id: "MLBU999", position: 7, type: "PRODUCT" },
            { id: "MLB2001", type: "ITEM" },
            { id: "MLB3001", position: 8, type: "ITEM" }
          ]
        }
      },
      "/trends/MLB/MLB123": {
        ok: true,
        status: 200,
        body: [
          { keyword: "legging valida", url: "https://lista.mercadolivre.com.br/legging-valida#trend", rank: 0 },
          { keyword: "sem url", rank: 1 },
          { keyword: "rank invalido", url: "https://lista.mercadolivre.com.br/rank-invalido#trend", rank: 70 }
        ]
      }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.highlights.map((entry) => entry.id)).toEqual(["MLB1001", "MLB3001"]);
    expect(result.trends.map((entry) => entry.keyword)).toEqual(["legging valida"]);
    expect(result.evidence.find((entry) => entry.kind === "highlights")).toMatchObject({
      availability: "partial",
      diagnostics: expect.arrayContaining(["content[1]:invalid_product_id", "content[2]:invalid_position"])
    });
    expect(result.evidence.find((entry) => entry.kind === "trends")).toMatchObject({
      availability: "partial",
      diagnostics: expect.arrayContaining(["trends[1]:invalid_url", "trends[2]:invalid_rank"])
    });
    expect(calls.some((call) => call.path === "/products/MLBU999")).toBe(false);
  });

  it("marca arrays inteiramente malformados como schema drift, nao como demanda vazia disponivel", async () => {
    const { fetchMl } = successFake({
      "/highlights/MLB/category/MLB123": {
        ok: true,
        status: 200,
        body: { content: [{ id: "MLBU1", position: 1, type: "PRODUCT" }, null] }
      },
      "/trends/MLB/MLB123": {
        ok: true,
        status: 200,
        body: [{ keyword: "sem url" }, { url: "https://evil.example/trend" }]
      }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.highlights).toEqual([]);
    expect(result.trends).toEqual([]);
    expect(result.evidence.find((entry) => entry.kind === "highlights")?.availability).toBe("schema_drift");
    expect(result.evidence.find((entry) => entry.kind === "trends")?.availability).toBe("schema_drift");
  });

  it("exige detalhe semantico e marca resposta somente com id como schema drift", async () => {
    const { fetchMl } = successFake({
      "/products/MLB1001": { ok: true, status: 200, body: { id: "MLB1001" } },
      "/user-products/MLBU123": { ok: true, status: 200, body: { id: "MLBU123" } }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.highlights.slice(0, 2).map((entry) => entry.detailAvailability)).toEqual(["schema_drift", "schema_drift"]);
    expect(result.highlights.slice(0, 2).every((entry) => entry.detail === null)).toBe(true);
    expect(result.evidence.filter((entry) => entry.kind.endsWith("product_detail"))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ availability: "schema_drift", diagnostics: ["detail:missing_semantic_fields"] })
      ])
    );
  });

  it("nao trata arrays de atributos vazios ou sem conteudo como detalhe semantico", async () => {
    const { fetchMl } = successFake({
      "/products/MLB1001": { ok: true, status: 200, body: { id: "MLB1001", attributes: [] } },
      "/user-products/MLBU123": { ok: true, status: 200, body: { id: "MLBU123", attributes: [{}] } }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.highlights.slice(0, 2).map((entry) => entry.detailAvailability)).toEqual([
      "schema_drift",
      "schema_drift"
    ]);
    expect(result.evidence.filter((entry) => entry.kind.endsWith("product_detail"))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ diagnostics: ["detail:missing_semantic_fields"] })
      ])
    );
  });

  it("aceita atributo semantico validado e campos de detalhe realmente retidos", async () => {
    const { fetchMl } = successFake({
      "/products/MLB1001": {
        ok: true,
        status: 200,
        body: { id: "MLB1001", attributes: [{ id: "COLOR", value_name: "Preto" }] }
      },
      "/user-products/MLBU123": {
        ok: true,
        status: 200,
        body: { id: "MLBU123", family_name: "Legging fitness" }
      }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.highlights.slice(0, 2).map((entry) => entry.detailAvailability)).toEqual([
      "available",
      "available"
    ]);
    expect(result.highlights[1].detail?.familyName).toBe("Legging fitness");
  });

  it("aceita somente posicoes oficiais de highlight entre 1 e 20", async () => {
    const { fetchMl } = successFake({
      "/highlights/MLB/category/MLB123": {
        ok: true,
        status: 200,
        body: {
          content: [
            { id: "MLB3000", position: 0, type: "ITEM" },
            { id: "MLB3001", position: 1, type: "ITEM" },
            { id: "MLB3020", position: 20, type: "ITEM" },
            { id: "MLB3021", position: 21, type: "ITEM" },
            { id: "MLB3999", position: 999_999, type: "ITEM" }
          ]
        }
      }
    });

    const result = await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt });

    expect(result.highlights.map(({ id, position }) => ({ id, position }))).toEqual([
      { id: "MLB3001", position: 1 },
      { id: "MLB3020", position: 20 }
    ]);
    expect(result.evidence.find((entry) => entry.kind === "highlights")).toMatchObject({
      availability: "partial",
      diagnostics: expect.arrayContaining([
        "content[0]:invalid_position",
        "content[3]:invalid_position",
        "content[4]:invalid_position"
      ])
    });
  });

  it("preserva highlights parciais e representa 403, 404 e 429 como indisponibilidade, nunca zero", async () => {
    const { fetchMl } = successFake({
      "/products/MLB1001": {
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

    let observedSignal: AbortSignal | null = null;
    const timeout = await collectOfficialEvidence({
      profile,
      queries: queries.slice(0, 1),
      capturedAt,
      timeoutMs: 5,
      fetchMl: async (_path, options) => {
        observedSignal = options.signal;
        return new Promise<MlReply>((_resolve, reject) => {
          options.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        });
      }
    });
    expect(timeout.evidence[0]).toMatchObject({ availability: "timeout", errorCode: "provider_timeout" });
    expect((observedSignal as AbortSignal | null)?.aborted).toBe(true);
  });

  it("rejeita overrides acima dos tetos absolutos e transmite o limite pre-parse ao adapter", async () => {
    const { fetchMl, calls } = successFake();

    await expect(collectOfficialEvidence({
      profile,
      queries: queries.slice(0, 1),
      fetchMl,
      capturedAt,
      timeoutMs: 30_001
    })).rejects.toThrow("Timeout excede o limite");
    await expect(collectOfficialEvidence({
      profile,
      queries: queries.slice(0, 1),
      fetchMl,
      capturedAt,
      maxBodyBytes: 1_048_577
    })).rejects.toThrow("Limite de corpo excede o limite");

    await collectOfficialEvidence({ profile, queries: queries.slice(0, 1), fetchMl, capturedAt, maxBodyBytes: 1234 });
    expect(calls.every((call) =>
      typeof call.options === "object" &&
      call.options !== null &&
      (call.options as { maxResponseBytes?: unknown }).maxResponseBytes === 1234
    )).toBe(true);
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
      id: `MLB${1000 + index}`,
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
  const prerequisiteA = "a".repeat(64);
  const prerequisiteB = "b".repeat(64);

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
      prerequisiteHash: prerequisiteA,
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
    expect(rows[0].prerequisiteHash).toBe(prerequisiteA);
  });

  it("cria snapshot distinto para o mesmo payload sob novo pre-requisito", async () => {
    const { tx, rows } = memoryTx();
    const evidence = {
      batchId: "batch-1",
      itemId: "item-1",
      queryId: null,
      source: "ml_official" as const,
      evidenceKey: "ml:trends:MLB123",
      url: "https://api.mercadolibre.com/trends/MLB/MLB123",
      rawPayload: { keyword: "legging" },
      capturedAt,
      staleAt: "2026-08-08T12:00:00.000Z"
    };

    const first = await persistEvidenceSnapshot(tx, { ...evidence, prerequisiteHash: prerequisiteA });
    const nextGeneration = await persistEvidenceSnapshot(tx, { ...evidence, prerequisiteHash: prerequisiteB });

    expect(first).toBe("evidence-1");
    expect(nextGeneration).toBe("evidence-2");
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.prerequisiteHash)).toEqual([prerequisiteA, prerequisiteB]);
    expect(rows[0].contentHash).not.toBe(rows[1].contentHash);
  });

  it("nao colapsa o mesmo payload de dois itens do mesmo lote", async () => {
    const { tx, rows } = memoryTx();
    const evidence = {
      batchId: "batch-1",
      prerequisiteHash: prerequisiteA,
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
      prerequisiteHash: prerequisiteA,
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

  it.each([
    ["api_key", { api_key: "secret" }],
    ["apiKey", { apiKey: "secret" }],
    ["id-token", { "id-token": "secret" }],
    ["clientAssertion", { clientAssertion: "secret" }],
    ["private key", { private_key: "secret" }],
    ["sessionSecret", { sessionSecret: "secret" }],
    ["generic token", { nested: { token: "secret" } }],
    ["generic secret", { nested: { secret: "secret" } }],
    ["generic key", { nested: { key: "secret" } }],
    ["nested auth headers", { request: { headers: { "Proxy-Authorization": "Bearer secret" } } }],
    ["prefixed API key header", { request: { headers: { "X-API-Key": "secret" } } }],
    ["X-Auth-Token header", { request: { headers: { "X-Auth-Token": "secret" } } }],
    ["OAuth token", { nested: { oauth_token: "secret" } }],
    ["bearer token", { nested: { bearer_token: "secret" } }],
    ["session token", { nested: { session_token: "secret" } }],
    ["auth token", { nested: { auth_token: "secret" } }],
    ["authentication container", { request: { authentication: { scheme: "Bearer", value: "secret" } } }]
  ])("recusa variante de credencial %s em persistencia direta", async (_label, rawPayload) => {
    const { tx, rows } = memoryTx();
    await expect(persistEvidenceSnapshot(tx, {
      batchId: "batch-1",
      prerequisiteHash: prerequisiteA,
      source: "ml_official",
      evidenceKey: "ml:product:MLB123",
      url: "https://api.mercadolibre.com/products/MLB123",
      rawPayload,
      capturedAt
    })).rejects.toThrow("credencial");
    expect(rows).toEqual([]);
  });

  it("aceita chaves de dominio legitimas que apenas terminam em key/hash", async () => {
    const { tx, rows } = memoryTx();
    await expect(persistEvidenceSnapshot(tx, {
      batchId: "batch-1",
      prerequisiteHash: prerequisiteA,
      source: "ml_official",
      evidenceKey: "ml:product:MLB123",
      url: "https://api.mercadolibre.com/products/MLB123",
      rawPayload: {
        evidenceKey: "ml:source:1",
        contentHash: "abc",
        keyboardLayout: "ABNT2",
        query: { key: "category-query-key" },
        category: { key: "leggings" }
      },
      capturedAt
    })).resolves.toBe("evidence-1");
    expect(rows).toHaveLength(1);
  });

  it.each(["sold_quantity", "soldQuantity", "monthlySales", "sales_estimate"])(
    "recusa o campo proibido %s mesmo quando persistencia e chamada diretamente",
    async (field) => {
      const { tx, rows } = memoryTx();
      await expect(persistEvidenceSnapshot(tx, {
        batchId: "batch-1",
        prerequisiteHash: prerequisiteA,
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

describe("meliFetch bounded response adapter", () => {
  it("nao toca a rede quando o sinal ja foi cancelado", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const result = await meliFetch("/categories/MLB123", {
      auth: false,
      signal: controller.signal,
      maxResponseBytes: 100
    });

    expect(result).toMatchObject({ ok: false, status: 0, errorType: "aborted" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("recusa Content-Length excessivo antes de ler ou parsear o corpo", async () => {
    const response = new Response('{"padding":"' + "x".repeat(200) + '"}', {
      status: 200,
      headers: { "content-type": "application/json", "content-length": "214" }
    });
    const text = vi.spyOn(response, "text");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const result = await meliFetch("/categories/MLB123", {
      auth: false,
      signal: new AbortController().signal,
      maxResponseBytes: 100
    });

    expect(result).toMatchObject({ ok: false, status: 200, errorType: "body_too_large" });
    expect(text).not.toHaveBeenCalled();
  });

  it("interrompe corpo chunked quando os bytes reais excedem o limite", async () => {
    const response = new Response('{' + '"padding":"' + "x".repeat(200) + '"}', {
      status: 200,
      headers: { "content-type": "application/json" }
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    const result = await meliFetch("/categories/MLB123", {
      auth: false,
      signal: new AbortController().signal,
      maxResponseBytes: 100
    });

    expect(result).toMatchObject({ ok: false, status: 200, errorType: "body_too_large" });
  });

  it("aborta backoff de rede sem iniciar nova tentativa", async () => {
    const controller = new AbortController();
    const fetchSpy = vi.fn().mockRejectedValue(new Error("network down"));
    vi.stubGlobal("fetch", fetchSpy);

    const pending = meliFetch("/categories/MLB123", {
      auth: false,
      signal: controller.signal,
      maxResponseBytes: 1_000
    });
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    controller.abort();

    await expect(pending).resolves.toMatchObject({ ok: false, status: 0, errorType: "aborted" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("aborta Retry-After, libera slot e deixa chamada enfileirada prosseguir", async () => {
    const firstController = new AbortController();
    const secondController = new AbortController();
    const fetchSpy = vi.fn(async (url: string) => {
      if (url.includes("queued")) {
        return new Response("{}", {
          status: 200,
          headers: { "content-type": "application/json", "content-length": "2" }
        });
      }
      return new Response('{"error":"rate_limited"}', {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": "3600" }
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const first = meliFetch("/retry-first", { auth: false, signal: firstController.signal });
    const second = meliFetch("/retry-second", { auth: false, signal: secondController.signal });
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    const queued = meliFetch("/queued", { auth: false, maxResponseBytes: 1 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    firstController.abort();

    await expect(first).resolves.toMatchObject({ ok: false, errorType: "aborted" });
    await expect(queued).resolves.toMatchObject({ status: 200, errorType: "body_too_large" });
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("queued"))).toBe(true);
    secondController.abort();
    await expect(second).resolves.toMatchObject({ ok: false, errorType: "aborted" });
  });

  it("libera a chamada ao abortar enquanto aguarda refresh do token", async () => {
    vi.stubEnv("ML_CLIENT_ID", "test-client");
    vi.stubEnv("ML_CLIENT_SECRET", "test-secret");
    let resolveRefresh!: (response: Response) => void;
    const refreshResponse = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });
    prismaMocks.mlCredentialFindUnique.mockResolvedValueOnce({
      accessToken: "expired-access",
      refreshToken: "single-use-refresh",
      expiresAt: new Date(0)
    });
    const fetchSpy = vi.fn().mockReturnValue(refreshResponse);
    vi.stubGlobal("fetch", fetchSpy);
    const controller = new AbortController();

    const pending = meliFetch("/categories/MLB123", {
      signal: controller.signal,
      maxResponseBytes: 1_000
    });
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/oauth/token");
    controller.abort();

    await expect(pending).resolves.toMatchObject({ ok: false, status: 0, errorType: "aborted" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveRefresh(new Response(JSON.stringify({
      access_token: "new-access",
      refresh_token: "new-refresh",
      expires_in: 21600
    }), { status: 200, headers: { "content-type": "application/json" } }));
    await vi.waitFor(() => expect(prismaMocks.mlCredentialUpsert).toHaveBeenCalledTimes(1));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
