import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  itemFindFirst,
  itemUpdate,
  evidenceFindFirst,
  evidenceFindUnique,
  evidenceUpsert,
  queryDeleteMany,
  queryCreateMany,
  transaction,
  downloadPrivateObject
} = vi.hoisted(() => {
  const itemUpdate = vi.fn();
  const evidenceFindUnique = vi.fn();
  const evidenceUpsert = vi.fn();
  const queryDeleteMany = vi.fn();
  const queryCreateMany = vi.fn();
  const transaction = vi.fn(async (operation: (client: unknown) => Promise<unknown>) =>
    operation({
      sourcingItem: { update: itemUpdate },
      sourcingEvidence: { findUnique: evidenceFindUnique, upsert: evidenceUpsert },
      sourcingResearchQuery: { deleteMany: queryDeleteMany, createMany: queryCreateMany }
    })
  );
  return {
    itemFindFirst: vi.fn(),
    itemUpdate,
    evidenceFindFirst: vi.fn(),
    evidenceFindUnique,
    evidenceUpsert,
    queryDeleteMany,
    queryCreateMany,
    transaction,
    downloadPrivateObject: vi.fn()
  };
});

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    sourcingItem: { findFirst: itemFindFirst },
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
  suggestPhotoFeatures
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
  studyType: "catalog_opportunity"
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
  evidenceFindFirst.mockResolvedValue({ contentHash: photoHash, visualUrl: `/photo?evidence=${photoHash}` });
  evidenceFindUnique.mockResolvedValue(null);
  evidenceUpsert.mockResolvedValue({ id: "profile-evidence-1" });
  itemUpdate.mockResolvedValue(item);
  queryDeleteMany.mockResolvedValue({ count: 0 });
  queryCreateMany.mockResolvedValue({ count: 4 });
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
      { key: "waist", value: "cintura alta", source: "photo_observation", confidence: "high" },
      { key: "neckline", value: "decote em V", source: "photo_observation", confidence: "medium" }
    ])).not.toThrow();
    expect(() => mergeProfile(buildCatalogProfile(item), [
      { key: "waist", value: "decote em V", source: "photo_observation", confidence: "high" }
    ])).toThrow(ProfileValidationError);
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
    expect((await response.json()).suggestions).toEqual([
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);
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

  it("confirma perfil seguro e substitui as consultas junto com auditoria imutavel em uma transacao", async () => {
    const confirmed = mergeProfile(buildCatalogProfile(item), [
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);

    const response = await POST(profileRequest({ action: "confirm", profile: confirmed }), context());

    expect(response.status).toBe(200);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(itemUpdate).toHaveBeenCalledWith({
      where: { id: item.id },
      data: { profileJson: JSON.stringify(confirmed), researchStatus: "pending", researchError: null }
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

  it("torna retry identico idempotente sem regravar perfil, consultas ou evidencia", async () => {
    const confirmed = buildCatalogProfile(item);
    itemFindFirst.mockResolvedValueOnce({ ...item, profileJson: JSON.stringify(confirmed) });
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
    itemFindFirst.mockResolvedValueOnce({ ...item, profileJson: JSON.stringify(p2) });
    evidenceFindUnique.mockResolvedValueOnce({ id: "historical-p1" });

    const response = await POST(profileRequest({ action: "confirm", profile: p1 }), context());

    expect(response.status).toBe(409);
    expect(itemUpdate).not.toHaveBeenCalled();
    expect(queryDeleteMany).not.toHaveBeenCalled();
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
      photoEvidenceHash: photoHash
    })).digest("hex");
    expect(evidenceUpsert.mock.calls[0][0].create.contentHash).toBe(expected);
  });

  it("recusa confirmar observacao fotografica sem foto e evidencia imutavel confirmadas", async () => {
    const confirmed = mergeProfile(buildCatalogProfile(item), [
      { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
    ]);
    itemFindFirst.mockResolvedValueOnce({ ...item, photoStatus: null });
    expect((await POST(profileRequest({ action: "confirm", profile: confirmed }), context())).status).toBe(409);

    evidenceFindFirst.mockResolvedValueOnce(null);
    expect((await POST(profileRequest({ action: "confirm", profile: confirmed }), context())).status).toBe(409);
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
