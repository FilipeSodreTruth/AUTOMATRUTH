import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  itemFindFirst,
  itemFindUnique,
  itemUpdate,
  itemUpdateMany,
  batchFindFirst,
  batchStatusFindFirst,
  evidenceFindFirst,
  txEvidenceFindFirst,
  evidenceFindUnique,
  evidenceUpsert,
  queryFindMany,
  queryDeleteMany,
  queryCreateMany,
  comparableUpdateMany,
  evidenceUpdateMany,
  transaction,
  downloadPrivateObject
} = vi.hoisted(() => {
  const itemFindUnique = vi.fn();
  const itemUpdate = vi.fn();
  const itemUpdateMany = vi.fn();
  const batchFindFirst = vi.fn();
  const batchStatusFindFirst = vi.fn();
  const txEvidenceFindFirst = vi.fn();
  const evidenceFindUnique = vi.fn();
  const evidenceUpsert = vi.fn();
  const queryFindMany = vi.fn();
  const queryDeleteMany = vi.fn();
  const queryCreateMany = vi.fn();
  const comparableUpdateMany = vi.fn();
  const evidenceUpdateMany = vi.fn();
  const transaction = vi.fn(async (operation: (client: unknown) => Promise<unknown>, _options?: unknown) =>
    operation({
      sourcingItem: { findUnique: itemFindUnique, update: itemUpdate, updateMany: itemUpdateMany },
      sourcingBatch: { findFirst: batchFindFirst },
      sourcingEvidence: { findFirst: txEvidenceFindFirst, findUnique: evidenceFindUnique, upsert: evidenceUpsert, updateMany: evidenceUpdateMany },
      sourcingResearchQuery: { findMany: queryFindMany, deleteMany: queryDeleteMany, createMany: queryCreateMany },
      sourcingComparable: { updateMany: comparableUpdateMany }
    })
  );
  return {
    itemFindFirst: vi.fn(),
    itemFindUnique,
    itemUpdate,
    itemUpdateMany,
    batchFindFirst,
    batchStatusFindFirst,
    evidenceFindFirst: vi.fn(),
    txEvidenceFindFirst,
    evidenceFindUnique,
    evidenceUpsert,
    queryFindMany,
    queryDeleteMany,
    queryCreateMany,
    comparableUpdateMany,
    evidenceUpdateMany,
    transaction,
    downloadPrivateObject: vi.fn()
  };
});

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    sourcingItem: { findFirst: itemFindFirst },
    sourcingBatch: { findFirst: batchStatusFindFirst },
    sourcingEvidence: { findFirst: evidenceFindFirst },
    $transaction: transaction
  }
}));
vi.mock("@/lib/supabase-storage", () => ({
  OPPORTUNITY_STORAGE_BUCKET: "opportunity-catalogs",
  downloadPrivateObject
}));

import {
  ProfileValidationError,
  allowedPhotoFeature,
  buildCatalogProfile,
  mergeProfile,
  suggestPhotoFeatures,
  validateConfirmedProfile
} from "@/lib/opportunities/profile";
import { POST } from "@/app/api/opportunities/items/[id]/profile/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";

const admin = { id: "admin-1", email: "admin@example.com", name: "Admin", role: "admin", theme: null };
const operator = { ...admin, id: "operator-1", role: "operador" };
const project = { id: "project-1", ownerId: admin.id };
const batch = {
  id: "batch-1",
  projectId: project.id,
  userId: admin.id,
  studyType: "catalog_opportunity",
  status: "review"
};
const item = {
  id: "item-1",
  batchId: batch.id,
  sourceCode: "6385",
  brand: "Sango's Fitness",
  segment: "Plus Size",
  garmentType: "LEGGING COM BOLSO",
  fabricLine: "SUPLEX",
  sizesJson: '["P PLUS","GG PLUS"]',
  colorsJson: '["PRETO","ROXO"]',
  rawRow: JSON.stringify({ notes: "zero transparência" }),
  photoStatus: "confirmed",
  currentPhotoEvidenceHash: "a".repeat(64),
  profileJson: null,
  batch
};
const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const photoHash = "a".repeat(64);

function context(id = item.id) {
  return { params: Promise.resolve({ id }) };
}

function profileRequest(body: unknown) {
  return new Request(`http://localhost/api/opportunities/items/${item.id}/profile`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AI_API_KEY", "test-key");
  vi.stubEnv("AI_BASE_URL", "https://vision.example/v1");
  vi.mocked(getSessionUser).mockResolvedValue(admin as never);
  vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
  vi.mocked(getCurrentProject).mockResolvedValue(project as never);
  itemFindFirst.mockResolvedValue(item);
  batchFindFirst.mockResolvedValue({ id: batch.id, status: "review" });
  batchStatusFindFirst.mockResolvedValue({ id: batch.id, status: "review" });
  itemFindUnique.mockResolvedValue({
    id: item.id,
    batchId: item.batchId,
    profileJson: null,
    photoStatus: "confirmed",
    currentPhotoEvidenceHash: photoHash
  });
  evidenceFindFirst.mockResolvedValue({ contentHash: photoHash, visualUrl: `/photo?evidence=${photoHash}` });
  txEvidenceFindFirst.mockResolvedValue({ contentHash: photoHash, visualUrl: `/photo?evidence=${photoHash}` });
  evidenceFindUnique.mockResolvedValue(null);
  evidenceUpsert.mockResolvedValue({ id: "profile-evidence-1" });
  itemUpdate.mockResolvedValue(item);
  itemUpdateMany.mockResolvedValue({ count: 1 });
  queryDeleteMany.mockResolvedValue({ count: 0 });
  queryCreateMany.mockResolvedValue({ count: 4 });
  queryFindMany.mockResolvedValue([]);
  comparableUpdateMany.mockResolvedValue({ count: 2 });
  evidenceUpdateMany.mockResolvedValue({ count: 4 });
  downloadPrivateObject.mockResolvedValue({ bytes: pngBytes, contentType: "image/png" });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify([
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]) } }]
  }), { status: 200, headers: { "content-type": "application/json" } })));
});

describe("apparel opportunity profile", () => {
  it("preserva os fatos completos do catalogo e transforma observacoes do catalogo em evidencia", () => {
    expect(buildCatalogProfile(item)).toEqual({
      productCode: "6385",
      brand: "Sango's Fitness",
      brandDemandSelected: false,
      garmentType: "LEGGING COM BOLSO",
      audience: "Plus Size",
      fabricLine: "SUPLEX",
      sizes: ["P PLUS", "GG PLUS"],
      colors: ["PRETO", "ROXO"],
      features: [{ value: "zero transparência", source: "catalog", confidence: "high" }]
    });
  });

  it("nunca permite que observacao visual sobrescreva tecido/linha do catalogo", () => {
    const catalogProfile = { ...buildCatalogProfile(item), fabricLine: "DRY FIT" };

    const merged = mergeProfile(catalogProfile, [
      { key: "visible_detail", value: "recorte lateral", source: "photo_observation", confidence: "low" }
    ]);

    expect(merged.fabricLine).toBe("DRY FIT");
    expect(merged.features.at(-1)).toMatchObject({ value: "recorte lateral", source: "photo_observation" });
  });

  it("nao incorpora foto sem bolso quando garmentType do catalogo confirma com bolso", () => {
    const catalogProfile = buildCatalogProfile(item);

    const merged = mergeProfile(catalogProfile, [
      { key: "pocket", value: "sem bolso", source: "photo_observation", confidence: "high" }
    ]);

    expect(merged.garmentType).toBe("LEGGING COM BOLSO");
    expect(merged.features).toEqual(catalogProfile.features);
  });

  it("nao incorpora foto sem bolso quando um fato do catalogo confirma bolso lateral", () => {
    const catalogProfile: ReturnType<typeof buildCatalogProfile> = {
      ...buildCatalogProfile(item),
      garmentType: "LEGGING",
      features: [{ value: "bolso lateral", source: "catalog", confidence: "high" }]
    };

    const merged = mergeProfile(catalogProfile, [
      { key: "pocket", value: "sem bolso", source: "photo_observation", confidence: "high" }
    ]);

    expect(merged.features).toEqual(catalogProfile.features);
  });

  it.each([
    "",
    "algodão com elastano",
    "proteção UV 50+",
    "tecnologia dry fit",
    "lavável na máquina",
    "certificação sustentável",
    "logo Nike",
    "Nike",
    "malha canelada",
    "seca rápido",
    "OEKO-TEX"
  ])("recusa claim visual proibido sem coerção: %s", (value) => {
    expect(allowedPhotoFeature(value, buildCatalogProfile(item))).toBe(false);
  });

  it("aceita somente branding visual que ja esteja no catalogo", () => {
    expect(allowedPhotoFeature("logo Sango's Fitness", buildCatalogProfile(item))).toBe(true);
  });

  it("recusa observacao com chave desconhecida em vez de ignora-la", () => {
    expect(() => mergeProfile(buildCatalogProfile(item), [
      { key: "material", value: "algodão", source: "photo_observation", confidence: "high" } as never
    ])).toThrow(ProfileValidationError);
  });

  it("valida cada observacao por um vocabulario visual proprio da chave", () => {
    expect(() => mergeProfile(buildCatalogProfile(item), [
      { key: "silhouette", value: "ajustada", source: "photo_observation", confidence: "high" },
      { key: "waist", value: "cintura alta", source: "photo_observation", confidence: "high" },
      { key: "neckline", value: "decote em V", source: "photo_observation", confidence: "medium" }
    ])).not.toThrow();
    expect(() => mergeProfile(buildCatalogProfile(item), [
      { key: "waist", value: "decote em V", source: "photo_observation", confidence: "high" }
    ])).toThrow(ProfileValidationError);
  });

  it("mantem silhouette como chave canonica e converte modeling apenas na fronteira do provedor", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify([
        { key: "modeling", value: "ajustada", source: "photo_observation", confidence: "high" }
      ]) } }]
    }), { status: 200 }));

    const features = await suggestPhotoFeatures(buildCatalogProfile(item), "data:image/png;base64,eA==");

    expect(features).toEqual([
      { key: "silhouette", value: "ajustada", source: "photo_observation", confidence: "high" }
    ]);
    expect(JSON.stringify(features)).not.toContain("modeling");
  });

  it("nao permite branding conhecido fora de visible_detail", () => {
    expect(() => mergeProfile(buildCatalogProfile(item), [
      { key: "waist", value: "logo Sango's Fitness", source: "photo_observation", confidence: "high" }
    ])).toThrow(ProfileValidationError);
  });

  it.each([
    ["positiva depois negativa", ["bolso lateral", "sem bolso"]],
    ["negativa depois positiva", ["sem bolso", "bolso lateral"]]
  ])("recusa confirmacao com observacoes contraditorias de bolso: %s", (_label, values) => {
    const base = { ...buildCatalogProfile(item), garmentType: "LEGGING" };
    const submitted = {
      ...base,
      features: [
        ...base.features,
        ...values.map((value) => ({ key: "pocket", value, source: "photo_observation", confidence: "high" }))
      ]
    };

    expect(() => validateConfirmedProfile(base, submitted)).toThrow(ProfileValidationError);
  });

  it("envia apenas data URL privada ao provedor e aceita JSON estrito seguro", async () => {
    const dataUrl = `data:image/png;base64,${Buffer.from(pngBytes).toString("base64")}`;
    const features = await suggestPhotoFeatures(buildCatalogProfile(item), dataUrl);

    expect(features).toEqual([
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);
    const providerBody = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(providerBody.messages[0].content[1].image_url.url).toBe(dataUrl);
    expect(JSON.stringify(providerBody)).not.toContain("/api/opportunities/items");
  });

  it.each([
    ["URL interna", "/api/opportunities/items/item-1/photo"],
    ["JSON invalido", "not-json"],
    ["chave desconhecida", JSON.stringify([{ key: "material", value: "malha", source: "photo_observation", confidence: "low" }])],
    ["valor vazio", JSON.stringify([{ key: "pocket", value: " ", source: "photo_observation", confidence: "low" }])],
    ["claim proibido", JSON.stringify([{ key: "visible_detail", value: "proteção UV 50+", source: "photo_observation", confidence: "high" }])]
  ])("rejeita %s na sugestao", async (kind, payload) => {
    if (kind !== "URL interna") {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: payload } }]
      }), { status: 200 }));
    }

    await expect(suggestPhotoFeatures(buildCatalogProfile(item), kind === "URL interna" ? payload : "data:image/png;base64,eA=="))
      .rejects.toBeInstanceOf(ProfileValidationError);
  });
});

describe("imutabilidade do perfil após conclusão", () => {
  it("recusa sugestão completed antes de storage e provedor visual", async () => {
    itemFindFirst.mockResolvedValueOnce({ ...item, batch: { ...batch, status: "completed" } });

    const response = await POST(profileRequest({ action: "suggest" }), context());

    expect(response.status).toBe(409);
    expect(downloadPrivateObject).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("revalida status após outer read e evita storage/provedor quando completed vence o preflight", async () => {
    batchStatusFindFirst.mockResolvedValueOnce({ id: batch.id, status: "completed" });

    const response = await POST(profileRequest({ action: "suggest" }), context());

    expect(response.status).toBe(409);
    expect(downloadPrivateObject).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("revalida completed dentro da mesma tx da confirmação após outer read review", async () => {
    const confirmed = mergeProfile(buildCatalogProfile(item), []);
    batchFindFirst.mockResolvedValueOnce({ id: batch.id, status: "completed" });

    const response = await POST(profileRequest({ action: "confirm", profile: confirmed }), context());

    expect(response.status).toBe(409);
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(queryDeleteMany).not.toHaveBeenCalled();
    expect(evidenceUpsert).not.toHaveBeenCalled();
  });
});

describe("POST /api/opportunities/items/:id/profile", () => {
  it("exige admin, projeto atual e item pertencente ao lote de oportunidades", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await POST(profileRequest({ action: "suggest" }), context())).status).toBe(401);

    vi.mocked(getSessionUser).mockResolvedValueOnce(operator as never);
    expect((await POST(profileRequest({ action: "suggest" }), context())).status).toBe(403);

    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    expect((await POST(profileRequest({ action: "suggest" }), context())).status).toBe(400);

    itemFindFirst.mockResolvedValueOnce(null);
    expect((await POST(profileRequest({ action: "suggest" }), context("other"))).status).toBe(404);
    expect(itemFindFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: "other",
        batch: { projectId: project.id, userId: admin.id, studyType: "catalog_opportunity" }
      })
    }));
  });

  it("sugere a partir do ultimo recorte imutavel privado sem mutar perfil ou consultas", async () => {
    const response = await POST(profileRequest({ action: "suggest" }), context());

    expect(response.status).toBe(200);
    expect(downloadPrivateObject).toHaveBeenCalledWith(
      "opportunity-catalogs",
      `opportunities/project-1/batch-1/items/item-1/evidence/${photoHash}.png`,
      12_582_912
    );
    const responseBody = await response.json();
    expect(responseBody.suggestions).toEqual([
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);
    expect(responseBody.photoEvidenceHash).toBe(photoHash);
    expect(transaction).not.toHaveBeenCalled();
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(queryCreateMany).not.toHaveBeenCalled();
  });

  it("recusa sugestao sem foto confirmada ou sem evidencia imutavel", async () => {
    itemFindFirst.mockResolvedValueOnce({ ...item, photoStatus: null });
    expect((await POST(profileRequest({ action: "suggest" }), context())).status).toBe(409);

    evidenceFindFirst.mockResolvedValueOnce(null);
    expect((await POST(profileRequest({ action: "suggest" }), context())).status).toBe(409);
    expect(downloadPrivateObject).not.toHaveBeenCalled();
  });

  it.each([
    ["ponteiro ausente", null],
    ["evidencia diferente do ponteiro", "d".repeat(64)]
  ])("recusa sugestao com %s", async (_label, currentPhotoEvidenceHash) => {
    itemFindFirst.mockResolvedValueOnce({ ...item, currentPhotoEvidenceHash });

    const response = await POST(profileRequest({ action: "suggest" }), context());

    expect(response.status).toBe(409);
    expect(downloadPrivateObject).not.toHaveBeenCalled();
  });

  it("recusa hash de evidencia corrompido antes de formar caminho privado", async () => {
    evidenceFindFirst.mockResolvedValueOnce({ contentHash: "../private/secret", visualUrl: null });

    const response = await POST(profileRequest({ action: "suggest" }), context());

    expect(response.status).toBe(409);
    expect(downloadPrivateObject).not.toHaveBeenCalled();
  });

  it("confirma perfil seguro e substitui as consultas junto com auditoria imutavel em uma transacao", async () => {
    const confirmed = mergeProfile(buildCatalogProfile(item), [
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);

    const response = await POST(profileRequest({ action: "confirm", profile: confirmed, photoEvidenceHash: photoHash }), context());

    expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][1]).toEqual({ isolationLevel: "Serializable" });
    expect(itemUpdateMany).toHaveBeenCalledWith({
      where: { id: item.id, batchId: item.batchId },
      data: expect.objectContaining({
        profileJson: JSON.stringify(confirmed),
        researchLeaseGeneration: { increment: 1 },
        researchLeaseStartedAt: null,
        researchPrerequisiteHash: null,
        researchStatus: "pending",
        researchError: null,
        conclusion: null,
        score: null
      })
    });
    expect(queryDeleteMany).toHaveBeenCalledWith({ where: { itemId: item.id } });
    expect(queryCreateMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({ itemId: item.id, queryText: "legging feminina plus size", purpose: "tipo_publico" })
      ])
    });
    expect(queryCreateMany.mock.calls[0][0].data).toHaveLength(4);
    const auditQueries = queryCreateMany.mock.calls[0][0].data.map(({ queryText, purpose }: { queryText: string; purpose: string }) => ({
      text: queryText,
      purpose
    }));
    const expectedContentHash = createHash("sha256").update(JSON.stringify({
      profile: confirmed,
      queries: auditQueries,
      reviewer: { id: admin.id, email: admin.email },
      photoEvidenceHash: photoHash
    })).digest("hex");
    expect(evidenceUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        batchId: batch.id,
        itemId: item.id,
        source: "photo_observation",
        evidenceKey: `profile-confirmation:${item.id}`,
        contentHash: expectedContentHash,
        rawPayload: expect.stringContaining('"reviewedByEmail":"admin@example.com"'),
        capturedAt: expect.any(Date)
      }),
      update: {}
    }));
  });

  it("mudança de perfil invalida pesquisa, decisões e revisões de comparáveis na mesma tx", async () => {
    const confirmed = mergeProfile(buildCatalogProfile(item), []);

    const response = await POST(profileRequest({ action: "confirm", profile: confirmed }), context());

    expect(response.status).toBe(200);
    expect(itemUpdateMany).toHaveBeenCalledWith({
      where: { id: item.id, batchId: item.batchId },
      data: expect.objectContaining({
        profileJson: JSON.stringify(confirmed),
        categoryId: null,
        categoryStatus: null,
        researchStatus: "pending",
        researchLeaseGeneration: { increment: 1 },
        analysis: null,
        demandLevel: null,
        competitionLevel: null,
        priceEvidenceJson: null,
        evidenceConfidence: null,
        conclusion: null,
        conclusionReasons: null,
        score: null,
        analyzedAt: null
      })
    });
    expect(comparableUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { itemId: item.id },
      data: expect.objectContaining({ included: null, reviewedAt: null, reviewedByEmail: null })
    }));
    expect(evidenceUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ itemId: item.id, staleAt: null })
    }));
  });

  it("torna retry identico idempotente sem regravar perfil, consultas ou evidencia", async () => {
    const confirmed = buildCatalogProfile(item);
    itemFindUnique.mockResolvedValueOnce({ id: item.id, batchId: item.batchId, profileJson: JSON.stringify(confirmed), photoStatus: "confirmed" });
    queryFindMany.mockResolvedValueOnce([
      { queryText: "legging feminina plus size", purpose: "tipo_publico" },
      { queryText: "legging academia plus size bolso", purpose: "segmento_diferencial" },
      { queryText: "calça legging suplex feminina bolso", purpose: "tecido_linha" },
      { queryText: "legging zero transparência plus size", purpose: "diferencial_confirmado" }
    ]);
    evidenceFindUnique.mockResolvedValueOnce({ id: "existing" });

    const response = await POST(profileRequest({ action: "confirm", profile: confirmed }), context());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, idempotent: true });
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(queryDeleteMany).not.toHaveBeenCalled();
    expect(queryCreateMany).not.toHaveBeenCalled();
    expect(evidenceUpsert).not.toHaveBeenCalled();
  });

  it("retorna conflito quando um snapshot historico nao e o estado atual P1 -> P2 -> P1", async () => {
    const p1 = buildCatalogProfile(item);
    const p2 = { ...p1, brandDemandSelected: true };
    itemFindFirst.mockResolvedValueOnce({ ...item, profileJson: JSON.stringify(p1) });
    itemFindUnique.mockResolvedValueOnce({ id: item.id, batchId: item.batchId, profileJson: JSON.stringify(p2), photoStatus: "confirmed" });
    evidenceFindUnique.mockResolvedValueOnce({ id: "historical-p1" });

    const response = await POST(profileRequest({ action: "confirm", profile: p1 }), context());

    expect(response.status).toBe(409);
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(queryDeleteMany).not.toHaveBeenCalled();
  });

  it("nao aceita retry quando as consultas atuais divergiram dentro da transacao", async () => {
    const confirmed = buildCatalogProfile(item);
    itemFindUnique.mockResolvedValueOnce({ id: item.id, batchId: item.batchId, profileJson: JSON.stringify(confirmed), photoStatus: "confirmed" });
    queryFindMany.mockResolvedValueOnce([{ queryText: "consulta adulterada", purpose: "tipo_publico" }]);
    evidenceFindUnique.mockResolvedValueOnce({ id: "existing" });

    const response = await POST(profileRequest({ action: "confirm", profile: confirmed }), context());

    expect(response.status).toBe(409);
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("recusa confirmar sugestoes do recorte A quando B virou a evidencia atual", async () => {
    const suggestion = await POST(profileRequest({ action: "suggest" }), context());
    const suggested = await suggestion.json();
    const hashB = "b".repeat(64);
    txEvidenceFindFirst.mockResolvedValueOnce({ contentHash: hashB, visualUrl: `/photo?evidence=${hashB}` });

    const response = await POST(profileRequest({
      action: "confirm",
      profile: suggested.profile,
      photoEvidenceHash: suggested.photoEvidenceHash
    }), context());

    expect(response.status).toBe(409);
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(queryCreateMany).not.toHaveBeenCalled();
  });

  it("inclui consultas canonicas na identidade do snapshot", async () => {
    const confirmed = buildCatalogProfile(item);
    await POST(profileRequest({ action: "confirm", profile: confirmed }), context());

    const plannedQueries = queryCreateMany.mock.calls[0][0].data.map(({ queryText, purpose }: { queryText: string; purpose: string }) => ({
      text: queryText,
      purpose
    }));
    const expected = createHash("sha256").update(JSON.stringify({
      profile: confirmed,
      queries: plannedQueries,
      reviewer: { id: admin.id, email: admin.email },
      photoEvidenceHash: null
    })).digest("hex");
    expect(evidenceUpsert.mock.calls[0][0].create.contentHash).toBe(expected);
  });

  it("recusa confirmar observacao fotografica sem foto e evidencia imutavel confirmadas", async () => {
    const confirmed = mergeProfile(buildCatalogProfile(item), [
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);
    itemFindUnique.mockResolvedValueOnce({ id: item.id, batchId: item.batchId, profileJson: null, photoStatus: null });
    expect((await POST(profileRequest({ action: "confirm", profile: confirmed, photoEvidenceHash: photoHash }), context())).status).toBe(409);

    txEvidenceFindFirst.mockResolvedValueOnce(null);
    expect((await POST(profileRequest({ action: "confirm", profile: confirmed, photoEvidenceHash: photoHash }), context())).status).toBe(409);
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("recusa confirmacao visual quando a evidencia nao corresponde ao ponteiro atual", async () => {
    const confirmed = mergeProfile(buildCatalogProfile(item), [
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);
    itemFindUnique.mockResolvedValueOnce({
      id: item.id,
      batchId: item.batchId,
      profileJson: null,
      photoStatus: "confirmed",
      currentPhotoEvidenceHash: "d".repeat(64)
    });

    const response = await POST(profileRequest({
      action: "confirm", profile: confirmed, photoEvidenceHash: photoHash
    }), context());

    expect(response.status).toBe(409);
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("recusa hash informado malformado antes de abrir transacao", async () => {
    const confirmed = mergeProfile(buildCatalogProfile(item), [
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);
    const response = await POST(profileRequest({
      action: "confirm",
      profile: confirmed,
      photoEvidenceHash: "../../etc/passwd"
    }), context());

    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("recusa data URL cujo corpo decodificado ultrapassa 12 MiB", async () => {
    const oversized = `data:image/png;base64,${Buffer.alloc(12_582_913).toString("base64")}`;
    await expect(suggestPhotoFeatures(buildCatalogProfile(item), oversized)).rejects.toBeInstanceOf(ProfileValidationError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("recusa perfil incompleto, fatos alterados e claims proibidos sem abrir transacao", async () => {
    const base = buildCatalogProfile(item);
    const requests = [
      { ...base, garmentType: null },
      { ...base, fabricLine: "ALGODAO" },
      { ...base, features: [...base.features, { key: "visible_detail", value: "proteção UV", source: "photo_observation", confidence: "high" }] }
    ];

    for (const profile of requests) {
      const response = await POST(profileRequest({ action: "confirm", profile }), context());
      expect(response.status).toBe(400);
    }
    expect(transaction).not.toHaveBeenCalled();
  });
});
