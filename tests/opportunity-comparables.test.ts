import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  comparableFindFirst,
  comparableUpdateMany,
  batchFindFirst,
  evidenceUpsert,
  itemFindFirst,
  transaction
} = vi.hoisted(() => {
  const comparableFindFirst = vi.fn();
  const comparableUpdateMany = vi.fn();
  const evidenceUpsert = vi.fn();
  return {
    comparableFindFirst,
    comparableUpdateMany,
    batchFindFirst: vi.fn(),
    evidenceUpsert,
    itemFindFirst: vi.fn(),
    transaction: vi.fn(async (operation: (client: unknown) => Promise<unknown>, _options?: unknown) =>
      operation({
        sourcingComparable: { findFirst: comparableFindFirst, updateMany: comparableUpdateMany },
        sourcingEvidence: { upsert: evidenceUpsert },
        sourcingBatch: { findFirst: batchFindFirst }
      })
    )
  };
});

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    sourcingItem: { findFirst: itemFindFirst },
    $transaction: transaction
  }
}));

import {
  classifyComparable,
  classifyComparableSignal
} from "@/lib/opportunities/comparables";
import { GET, PATCH } from "@/app/api/opportunities/items/[id]/comparables/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const admin = { id: "admin-1", email: "admin@example.com", name: "Admin", role: "admin", theme: null };
const project = { id: "project-1", ownerId: admin.id };
const profile = {
  productCode: "6385",
  brand: "Sango's Fitness",
  brandDemandSelected: false,
  garmentType: "LEGGING COM BOLSO",
  audience: "Feminino Plus Size",
  fabricLine: null,
  sizes: ["G1", "G2", "G3"],
  colors: ["PRETO"],
  features: []
};
const photoHash = "a".repeat(64);
const profileHash = "b".repeat(64);
const queries = [
  { id: "q1", queryText: "legging feminina plus size", purpose: "tipo_publico", createdAt: new Date("2026-08-01T09:00:00Z") },
  { id: "q2", queryText: "legging com bolso", purpose: "segmento_diferencial", createdAt: new Date("2026-08-01T09:01:00Z") },
  { id: "q3", queryText: "legging suplex", purpose: "tecido_linha", createdAt: new Date("2026-08-01T09:02:00Z") }
];

function comparable(title: string, overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    itemId: "item-1",
    queryId: "q1",
    mlItemId: "MLB123",
    mlProductId: null,
    permalink: "https://produto.mercadolivre.com.br/MLB-123-legging",
    title,
    price: 129.9,
    sellerId: "99",
    position: 1,
    sponsored: false,
    catalogListing: false,
    fullShipping: true,
    freeShipping: true,
    included: null,
    inclusionReasons: null,
    exclusionReasons: null,
    comparisonConfidence: null,
    reviewedByEmail: null,
    reviewedAt: null,
    rawData: JSON.stringify({ source: "public_page", id: "MLB123", title, rawText: title }),
    capturedAt: new Date("2026-08-01T10:00:00Z"),
    queryLinks: [{ queryId: "q1" }],
    ...overrides
  };
}

function scopedItem(comparables = [comparable("Legging feminina plus size com bolso")]) {
  return {
    id: "item-1",
    batchId: "batch-1",
    photoStatus: "confirmed",
    currentPhotoEvidenceHash: photoHash,
    profileJson: JSON.stringify(profile),
    researchQueries: queries,
    evidences: [
      { source: "catalog", evidenceKey: "catalog-photo:item-1", contentHash: photoHash, rawPayload: null },
      {
        source: "catalog",
        evidenceKey: "profile-confirmation:item-1",
        contentHash: profileHash,
        rawPayload: JSON.stringify({
          profile,
          queries: queries.map(({ queryText, purpose }) => ({ text: queryText, purpose })),
          photoEvidenceHash: photoHash,
          profileContentHash: profileHash
        })
      }
    ],
    comparables,
    batch: { id: "batch-1", projectId: project.id, userId: admin.id, studyType: "catalog_opportunity", status: "review" }
  };
}

function apiRequest(method: "GET" | "PATCH", body?: unknown, suffix = "") {
  return new Request(`http://localhost/api/opportunities/items/item-1/comparables${suffix}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

const context = { params: Promise.resolve({ id: "item-1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  itemFindFirst.mockResolvedValue(scopedItem());
  comparableFindFirst.mockResolvedValue(comparable("Legging feminina plus size com bolso"));
  comparableUpdateMany.mockResolvedValue({ count: 1 });
  batchFindFirst.mockResolvedValue({ id: "batch-1" });
  evidenceUpsert.mockResolvedValue({ id: "e1" });
});

describe("classifyComparable", () => {
  it.each([
    ["kit 3 leggings plus size", false, "kit_or_wholesale"],
    ["legging infantil com bolso", null, "ambiguous_audience"],
    ["legging feminina plus size com bolso", true, "matching_garment"],
    ["bermuda feminina suplex", false, "wrong_garment_type"]
  ])("classifica %s conservadoramente", (title, included, primaryReason) => {
    expect(classifyComparable(profile, comparable(title))).toMatchObject({
      included,
      primaryReason
    });
  });

  it.each([
    ["Legging feminina com bolso", "ambiguous_plus_size"],
    ["Legging feminina plus size", "ambiguous_differentiator"],
    ["Roupa feminina plus size com bolso", "ambiguous_garment_type"]
  ])("mantem evidencia ambigua pendente: %s", (title, primaryReason) => {
    expect(classifyComparable(profile, comparable(title))).toMatchObject({
      included: null,
      comparisonConfidence: "low",
      primaryReason
    });
  });

  it("usa tokens completos para nao confundir marca Kitten com kit", () => {
    expect(classifyComparable(profile, comparable("Legging Kitten feminina plus size com bolso"))).toMatchObject({
      included: true,
      primaryReason: "matching_garment"
    });
  });

  it("interpreta G1 como plus somente dentro do contexto explicito da peca", () => {
    expect(classifyComparable(profile, comparable("Legging feminina G1 com bolso"))).toMatchObject({ included: true });
    expect(classifyComparable(profile, comparable("Legging feminina G1+ com bolso"))).toMatchObject({ included: true });
    expect(classifyComparable(profile, comparable("Produto G1 feminino com bolso"))).toMatchObject({
      included: null,
      primaryReason: "ambiguous_garment_type"
    });
  });

  it("separa grade regular adulta de plus sem adivinhar quando a grade do anuncio falta", () => {
    const regularAdult = {
      ...profile,
      audience: "Feminino Adulto",
      sizes: ["P", "M", "G", "GG"]
    };

    expect(classifyComparable(regularAdult, comparable("Legging feminina adulta plus size com bolso"))).toMatchObject({
      included: false,
      primaryReason: "plus_size_mismatch"
    });
    expect(classifyComparable(regularAdult, comparable("Legging feminina adulta com bolso"))).toMatchObject({
      included: null,
      primaryReason: "ambiguous_plus_size"
    });
    expect(classifyComparable(profile, comparable("Legging feminina grade P M G GG com bolso"))).toMatchObject({
      included: false,
      primaryReason: "plus_size_mismatch"
    });
    expect(classifyComparable(regularAdult, comparable("Legging feminina adulta tamanho 60 com bolso"))).toMatchObject({
      included: null,
      primaryReason: "ambiguous_plus_size"
    });
  });

  it.each([
    ["adulto", { ...profile, audience: "Feminino Adulto", sizes: [] }, "Legging feminina juvenil com bolso"],
    ["juvenil", { ...profile, audience: "Feminino Juvenil", sizes: [] }, "Legging feminina infantil com bolso"],
    ["infantil", { ...profile, audience: "Feminino Infantil", sizes: [] }, "Legging feminina bebê com bolso"],
    ["bebê", { ...profile, audience: "Feminino Bebê", sizes: [] }, "Legging feminina infantil com bolso"]
  ])("hard-exclui faixa etaria explicitamente incompativel com perfil %s", (_label, expectedProfile, title) => {
    expect(classifyComparable(expectedProfile, comparable(title))).toMatchObject({
      included: false,
      primaryReason: "wrong_audience"
    });
  });

  it("mantem faixa etaria ausente como incerta em vez de converter juvenil em infantil", () => {
    const juvenile = { ...profile, audience: "Feminino Juvenil", sizes: ["P", "M", "G"] };
    expect(classifyComparable(juvenile, comparable("Legging feminina tamanho P com bolso"))).toMatchObject({
      included: null,
      comparisonConfidence: "low",
      primaryReason: "ambiguous_audience"
    });
    expect(classifyComparable(juvenile, comparable("Legging feminina adulta tamanho P com bolso"))).toMatchObject({
      included: false,
      primaryReason: "wrong_audience"
    });
    expect(classifyComparable(juvenile, comparable("Legging feminina juvenil plus size com bolso"))).toMatchObject({
      included: false,
      primaryReason: "plus_size_mismatch"
    });
  });

  it("trata calca legging como uma familia especifica, nao como duas pecas conflitantes", () => {
    expect(classifyComparable(profile, comparable("Calça legging feminina plus size com bolso"))).toMatchObject({
      included: true,
      primaryReason: "matching_garment"
    });
    expect(classifyComparable(profile, comparable("Calça e legging feminina plus size com bolso"))).toMatchObject({
      included: null,
      primaryReason: "conflicting_garment_signals"
    });
  });

  it("mantem sinais plus e regular simultaneos pendentes em vez de excluir", () => {
    expect(classifyComparable(profile, comparable("Legging feminina plus size grade regular com bolso"))).toMatchObject({
      included: null,
      primaryReason: "conflicting_size_signals"
    });
  });

  it.each([
    [comparable("Legging feminina plus size com bolso usada"), "wrong_condition"],
    [comparable("Legging feminina plus size com bolso", { price: null }), "invalid_price"],
    [comparable("Legging feminina plus size com bolso", { mlItemId: null, mlProductId: null, permalink: "" }), "invalid_candidate_identity"]
  ])("exclui somente evidencia impeditiva explicita", (card, primaryReason) => {
    expect(classifyComparable(profile, card)).toMatchObject({ included: false, primaryReason });
  });

  it("preserva polaridade negativa e falha fechado diante de perfil confirmado contraditorio", () => {
    const withoutPocket = { ...profile, garmentType: "legging sem bolso" };
    expect(classifyComparable(withoutPocket, comparable("Legging feminina plus size sem bolso"))).toMatchObject({ included: true });
    expect(classifyComparable(withoutPocket, comparable("Legging feminina plus size não possui bolso"))).toMatchObject({ included: true });
    expect(classifyComparable(withoutPocket, comparable("Legging feminina plus size com bolso"))).toMatchObject({
      included: false,
      primaryReason: "conflicting_differentiator"
    });

    const contradictory = {
      ...profile,
      garmentType: "legging",
      features: [
        { key: "pocket", value: "com bolso", source: "photo_observation", confidence: "high" },
        { key: "pocket", value: "sem bolso", source: "photo_observation", confidence: "high" }
      ]
    };
    expect(classifyComparable(contradictory as never, comparable("Legging feminina plus size com bolso"))).toMatchObject({
      included: null,
      primaryReason: "invalid_confirmed_profile"
    });
  });

  it("nao usa marca privada como filtro quando demanda de marca nao foi selecionada", () => {
    expect(classifyComparable(profile, comparable("Legging OutraMarca feminina plus size com bolso"))).toMatchObject({
      included: true,
      primaryReason: "matching_garment"
    });
  });

  it.each([
    ["Legging feminina plus size com bolso", null, "ambiguous_fabric"],
    ["Legging feminina plus size com bolso em suplex", true, "matching_garment"],
    ["Legging feminina plus size com bolso em poliamida", null, "conflicting_fabric"]
  ])("nao inventa tecido ausente ou conflitante: %s", (title, included, primaryReason) => {
    expect(classifyComparable({ ...profile, fabricLine: "SUPLEX" }, comparable(title))).toMatchObject({
      included,
      primaryReason
    });
  });

  it.each([
    ["Legging feminina plus size com bolso", null, "ambiguous_differentiator", "low"],
    ["Legging feminina plus size com bolso modelagem solta", false, "conflicting_differentiator", "high"],
    ["Legging feminina plus size com bolso modelagem ajustada e solta", null, "conflicting_differentiator", "low"],
    ["Legging feminina plus size com bolso modelagem ajustada", true, "matching_garment", "high"]
  ])("mantem modelagem confirmada explicita: %s", (title, included, primaryReason, comparisonConfidence) => {
    expect(classifyComparable({
      ...profile,
      features: [{ key: "silhouette", value: "ajustada", source: "photo_observation", confidence: "high" }]
    }, comparable(title))).toMatchObject({ included, primaryReason, comparisonConfidence });
  });

  it.each([
    {
      label: "bolso",
      confirmed: { ...profile, garmentType: "legging sem bolso" },
      title: "Legging feminina plus size com bolso e sem bolso"
    },
    {
      label: "cintura",
      confirmed: { ...profile, features: [{ key: "waist", value: "cintura alta", source: "photo_observation", confidence: "high" }] },
      title: "Legging feminina plus size cintura alta e baixa com bolso"
    },
    {
      label: "comprimento",
      confirmed: { ...profile, features: [{ key: "length", value: "longa", source: "photo_observation", confidence: "high" }] },
      title: "Legging feminina plus size longa e curta com bolso"
    },
    {
      label: "decote",
      confirmed: { ...profile, features: [{ key: "neckline", value: "decote V", source: "photo_observation", confidence: "high" }] },
      title: "Legging feminina plus size decote V e quadrado com bolso"
    }
  ])("mantem sinais internos contraditorios de $label pendentes", ({ confirmed, title }) => {
    expect(classifyComparable(confirmed as never, comparable(title))).toMatchObject({
      included: null,
      comparisonConfidence: "low",
      primaryReason: "conflicting_differentiator"
    });
  });

  it("faz o fato de catalogo prevalecer sobre observacao fotografica do mesmo eixo", () => {
    const catalogFirst = {
      ...profile,
      features: [
        { value: "cintura alta", source: "catalog", confidence: "high" },
        { key: "waist", value: "cintura baixa", source: "photo_observation", confidence: "high" }
      ]
    };

    expect(classifyComparable(catalogFirst as never, comparable("Legging feminina plus size cintura alta com bolso")))
      .toMatchObject({ included: true, primaryReason: "matching_garment" });
    expect(classifyComparable(catalogFirst as never, comparable("Legging feminina plus size cintura baixa com bolso")))
      .toMatchObject({ included: false, primaryReason: "conflicting_differentiator" });
  });

  it.each([
    ["Legging feminina plus size com bolso", null, "ambiguous_differentiator"],
    ["Legging feminina plus size curta com bolso", false, "conflicting_differentiator"],
    ["Legging feminina plus size longa com bolso", true, "matching_garment"]
  ])("explicita comprimento confirmado antes de incluir: %s", (title, included, primaryReason) => {
    expect(classifyComparable({
      ...profile,
      features: [{ key: "length", value: "longa", source: "photo_observation", confidence: "high" }]
    }, comparable(title))).toMatchObject({ included, primaryReason });
  });

  it.each([
    ["Legging feminina plus size com bolso", null, "ambiguous_differentiator"],
    ["Legging feminina plus size decote quadrado com bolso", false, "conflicting_differentiator"],
    ["Legging feminina plus size decote V com bolso", true, "matching_garment"]
  ])("separa decote omitido de decote explicitamente incompativel: %s", (title, included, primaryReason) => {
    expect(classifyComparable({
      ...profile,
      features: [{ key: "neckline", value: "decote V", source: "photo_observation", confidence: "high" }]
    }, comparable(title))).toMatchObject({ included, primaryReason });
  });

  it("nao ignora diferencial textual confirmado no catalogo", () => {
    const catalogFact = {
      ...profile,
      features: [{ value: "zero transparência", source: "catalog", confidence: "high" }]
    };

    expect(classifyComparable(catalogFact as never, comparable("Legging feminina plus size com bolso")))
      .toMatchObject({ included: null, primaryReason: "ambiguous_differentiator" });
    expect(classifyComparable(catalogFact as never, comparable("Legging feminina plus size com bolso zero transparência")))
      .toMatchObject({ included: true, primaryReason: "matching_garment" });
  });

  it("preserva o fato textual completo quando a nota de catalogo combina mais de um eixo", () => {
    const compoundCatalogFact = {
      ...profile,
      features: [{ value: "cintura alta e zero transparência", source: "catalog", confidence: "high" }]
    };

    expect(classifyComparable(compoundCatalogFact as never, comparable("Legging feminina plus size cintura alta com bolso")))
      .toMatchObject({ included: null, primaryReason: "ambiguous_differentiator" });
    expect(classifyComparable(compoundCatalogFact as never, comparable("Legging feminina plus size cintura alta e zero transparência com bolso")))
      .toMatchObject({ included: true, primaryReason: "matching_garment" });
  });
});

describe("classifyComparableSignal", () => {
  it("reusa as regras semânticas sem inventar identidade ou preço para o sinal oficial", () => {
    expect(classifyComparableSignal(profile, "Legging feminina plus size com bolso")).toMatchObject({
      included: true,
      primaryReason: "matching_garment"
    });
    expect(classifyComparableSignal(profile, "Legging plus size com bolso")).toMatchObject({
      included: null,
      primaryReason: "ambiguous_audience"
    });
    expect(classifyComparableSignal(profile, "Bermuda feminina plus size com bolso")).toMatchObject({
      included: false,
      primaryReason: "wrong_garment_type"
    });
  });
});

describe("GET /api/opportunities/items/:id/comparables", () => {
  it("exige admin, projeto atual, criador e estudo catalog_opportunity", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await GET(apiRequest("GET"), context)).status).toBe(401);

    vi.mocked(isAdmin).mockReturnValueOnce(false);
    expect((await GET(apiRequest("GET"), context)).status).toBe(403);

    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    expect((await GET(apiRequest("GET"), context)).status).toBe(400);

    itemFindFirst.mockResolvedValueOnce(null);
    expect((await GET(apiRequest("GET"), context)).status).toBe(404);
    expect(itemFindFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: {
        id: "item-1",
        batch: { projectId: project.id, userId: admin.id, studyType: "catalog_opportunity" }
      }
    }));
  });

  it("lista decisao automatica, manual e efetiva sem expor rawData por padrao", async () => {
    itemFindFirst.mockResolvedValueOnce(scopedItem([
      comparable("Legging feminina plus size com bolso", {
        queryLinks: [{ queryId: "q3" }, { queryId: "q2" }, { queryId: "q1" }]
      }),
      comparable("Legging feminina plus size", {
        id: "c2",
        permalink: "https://produto.mercadolivre.com.br/MLB-456-legging",
        mlItemId: "MLB456",
        included: false,
        exclusionReasons: "Modelagem incompatível confirmada na revisão.",
        reviewedByEmail: "reviewer@example.com",
        reviewedAt: new Date("2026-08-01T11:00:00Z")
      })
    ]));

    const response = await GET(apiRequest("GET"), context);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.comparables[0]).toMatchObject({
      id: "c1",
      source: "public_page",
      capturedAt: "2026-08-01T10:00:00.000Z",
      queryIds: ["q1", "q2", "q3"],
      autoDecision: { included: true, comparisonConfidence: "high", primaryReason: "matching_garment" },
      manualDecision: null,
      effectiveDecision: { included: true, decisionSource: "automatic" }
    });
    expect(body.comparables[0]).not.toHaveProperty("rawData");
    expect(body.comparables[1]).toMatchObject({
      autoDecision: { included: null, comparisonConfidence: "low" },
      manualDecision: {
        included: false,
        reason: "Modelagem incompatível confirmada na revisão.",
        reviewedByEmail: "reviewer@example.com",
        reviewedAt: "2026-08-01T11:00:00.000Z"
      },
      effectiveDecision: { included: false, decisionSource: "manual" }
    });
  });

  it("retorna rawData sanitizado somente quando admin solicita explicitamente", async () => {
    const response = await GET(apiRequest("GET", undefined, "?includeRawData=true"), context);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.comparables[0].rawData).toEqual({
      source: "public_page",
      id: "MLB123",
      title: "Legging feminina plus size com bolso",
      rawText: "Legging feminina plus size com bolso"
    });
  });

  it("recusa lista quando a confirmacao atual do perfil nao valida mais", async () => {
    itemFindFirst.mockResolvedValueOnce({ ...scopedItem(), currentPhotoEvidenceHash: "c".repeat(64) });

    const response = await GET(apiRequest("GET"), context);

    expect(response.status).toBe(409);
  });
});

describe("fence do status do estudo na revisão", () => {
  it("bloqueia revisão depois de completed e revalida review dentro da transação", async () => {
    itemFindFirst.mockResolvedValueOnce({
      ...scopedItem(),
      batch: { ...scopedItem().batch, status: "completed" }
    });

    const completed = await PATCH(apiRequest("PATCH", {
      comparableId: "c1",
      included: true,
      reason: "Produto comparável confirmado manualmente."
    }), context);

    expect(completed.status).toBe(409);
    expect(transaction).not.toHaveBeenCalled();

    batchFindFirst.mockResolvedValueOnce(null);
    const raced = await PATCH(apiRequest("PATCH", {
      comparableId: "c1",
      included: true,
      reason: "Produto comparável confirmado manualmente."
    }), context);

    expect(raced.status).toBe(409);
    expect(batchFindFirst).toHaveBeenCalledWith({
      where: {
        id: "batch-1",
        projectId: project.id,
        userId: admin.id,
        studyType: "catalog_opportunity",
        status: "review"
      },
      select: { id: true }
    });
    expect(comparableUpdateMany).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/opportunities/items/:id/comparables", () => {
  const review = { comparableId: "c1", included: true, reason: "Mesma peça, público e bolso confirmados." };

  it.each([
    [{ ...review, extra: true }],
    [{ ...review, included: null }],
    [{ ...review, reason: "ok" }],
    [{ ...review, comparableId: "../c1" }]
  ])("rejeita payload que nao seja o contrato exato", async (body) => {
    const response = await PATCH(apiRequest("PATCH", body), context);

    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("registra transicao imutavel e atualiza apenas os campos manuais em Serializable", async () => {
    const previous = comparable("Legging feminina plus size com bolso", {
      included: false,
      exclusionReasons: "Primeira avaliação manual.",
      reviewedByEmail: "old@example.com",
      reviewedAt: new Date("2026-08-01T10:30:00Z")
    });
    comparableFindFirst.mockResolvedValueOnce(previous);

    const response = await PATCH(apiRequest("PATCH", review), context);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, idempotent: false, comparable: { id: "c1", included: true } });
    expect(transaction.mock.calls[0][1]).toEqual({ isolationLevel: "Serializable" });
    expect(comparableUpdateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: "c1",
        itemId: "item-1",
        included: false,
        reviewedByEmail: "old@example.com",
        reviewedAt: previous.reviewedAt
      }),
      data: {
        included: true,
        inclusionReasons: review.reason,
        exclusionReasons: null,
        comparisonConfidence: "high",
        reviewedByEmail: admin.email,
        reviewedAt: expect.any(Date)
      }
    });
    expect(comparableUpdateMany.mock.calls[0][0].data).not.toHaveProperty("rawData");
    expect(comparableUpdateMany.mock.calls[0][0].data).not.toHaveProperty("capturedAt");
    const evidenceCreate = evidenceUpsert.mock.calls[0][0].create;
    expect(evidenceCreate).toMatchObject({
      batchId: "batch-1",
      itemId: "item-1",
      source: "human_decision",
      evidenceKey: "comparable-review:c1",
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      capturedAt: expect.any(Date)
    });
    expect(JSON.parse(evidenceCreate.rawPayload)).toMatchObject({
      evidenceType: "manual_comparable_review",
      candidateIdentity: {
        id: "c1",
        mlItemId: "MLB123",
        permalink: previous.permalink,
        rawData: previous.rawData
      },
      previousDecision: {
        included: false,
        comparisonConfidence: null,
        reason: "Primeira avaliação manual.",
        reviewedByEmail: "old@example.com",
        reviewedAt: "2026-08-01T10:30:00.000Z"
      },
      newDecision: {
        included: true,
        comparisonConfidence: "high",
        reason: review.reason,
        reviewedByUserId: admin.id,
        reviewedByEmail: admin.email,
        reviewedAt: expect.any(String)
      }
    });
  });

  it("trata retry exato do mesmo revisor como idempotente sem novo evento", async () => {
    comparableFindFirst.mockResolvedValueOnce(comparable("Legging feminina plus size com bolso", {
      included: true,
      inclusionReasons: review.reason,
      comparisonConfidence: "high",
      reviewedByEmail: admin.email,
      reviewedAt: new Date("2026-08-01T12:00:00Z")
    }));

    const response = await PATCH(apiRequest("PATCH", review), context);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, idempotent: true });
    expect(comparableUpdateMany).not.toHaveBeenCalled();
    expect(evidenceUpsert).not.toHaveBeenCalled();
  });

  it("reverter a decisao cria outro evento em vez de sobrescrever evidencia", async () => {
    comparableFindFirst.mockResolvedValueOnce(comparable("Legging feminina plus size com bolso", {
      included: true,
      inclusionReasons: "Primeira avaliação manual.",
      reviewedByEmail: admin.email,
      reviewedAt: new Date("2026-08-01T12:00:00Z")
    }));

    const response = await PATCH(apiRequest("PATCH", {
      comparableId: "c1",
      included: false,
      reason: "Revisão visual confirmou modelagem incompatível."
    }), context);

    expect(response.status).toBe(200);
    expect(evidenceUpsert).toHaveBeenCalledWith(expect.objectContaining({ update: {} }));
    expect(comparableUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ included: false, inclusionReasons: null })
    }));
  });

  it("recusa update perdido quando o estado muda durante a revisao", async () => {
    comparableUpdateMany.mockResolvedValueOnce({ count: 0 });

    const response = await PATCH(apiRequest("PATCH", review), context);

    expect(response.status).toBe(409);
    expect(evidenceUpsert).not.toHaveBeenCalled();
  });
});
