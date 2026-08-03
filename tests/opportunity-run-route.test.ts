import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  createPrismaRunItemRepository,
  runItemStudy,
  type RunItemRepository,
  type RunItemScopedItem,
  type RunItemSnapshot
} from "@/lib/opportunities/run-item";
import { createOpportunityRunPost } from "@/lib/opportunities/run-route";
import * as opportunityRunRoute from "@/app/api/opportunities/studies/[id]/run/route";
import type { OfficialResearchResult } from "@/lib/opportunities/ml-official";

const now = new Date("2026-08-01T12:00:00.000Z");
const profile = {
  productCode: "6385",
  brand: "Marca A",
  brandDemandSelected: false,
  garmentType: "legging",
  audience: "feminino plus size",
  fabricLine: "suplex",
  sizes: ["G"],
  colors: ["preto"],
  features: []
};
const queries = [
  { id: "q1", queryText: "legging feminina plus size", purpose: "tipo_publico", status: "pending", attempt: 0, startedAt: null, completedAt: null },
  { id: "q2", queryText: "legging academia plus size", purpose: "segmento_diferencial", status: "pending", attempt: 0, startedAt: null, completedAt: null },
  { id: "q3", queryText: "calça legging suplex feminina", purpose: "tecido_linha", status: "pending", attempt: 0, startedAt: null, completedAt: null }
];
const photoHash = "a".repeat(64);
const confirmationPayload = JSON.stringify({
  profile,
  queries: queries.map((query) => ({ text: query.queryText, purpose: query.purpose })),
  photoEvidenceHash: null
});
const currentPrerequisiteHash = createHash("sha256").update(JSON.stringify({
  photoEvidenceHash: photoHash,
  profileConfirmationHash: "b".repeat(64),
  categoryConfirmationHash: null,
  queries: queries.map(({ id, queryText, purpose }) => ({ id, queryText, purpose }))
})).digest("hex");

function scopedItem(overrides: Partial<RunItemScopedItem> = {}): RunItemScopedItem {
  return {
    id: "i1",
    batchId: "b1",
    photoStatus: "confirmed",
    currentPhotoEvidenceHash: photoHash,
    profileJson: JSON.stringify(profile),
    researchStatus: "pending",
    researchLeaseGeneration: 0,
    researchLeaseStartedAt: null,
    researchPrerequisiteHash: currentPrerequisiteHash,
    sourceCode: "6385",
    brand: "Marca A",
    segment: "feminino plus size",
    garmentType: "legging",
    fabricLine: "suplex",
    sizesJson: '["G"]',
    colorsJson: '["preto"]',
    rawRow: null,
    hasPhotoEvidence: true,
    hasProfileConfirmation: true,
    photoEvidenceHash: photoHash,
    profileConfirmationPayload: confirmationPayload,
    profileConfirmationHash: "b".repeat(64),
    categoryId: null,
    categoryStatus: null,
    categoryConfirmationHash: null,
    queries: queries.map((query) => ({ ...query })),
    ...overrides
  };
}

function officialResult(overrides: Partial<OfficialResearchResult> = {}): OfficialResearchResult {
  return {
    siteId: "MLB",
    category: { id: "MLB123", name: "Leggings" },
    categoryStatus: "confirmed",
    highlights: [],
    trends: [],
    capturedAt: now.toISOString(),
    evidence: queries.map((_, index) => ({
      kind: "category_discovery" as const,
      evidenceKey: `ml:category-discovery:${index}`,
      sourceEndpoint: "/sites/MLB/domain_discovery/search",
      url: `https://api.mercadolibre.com/sites/MLB/domain_discovery/search?q=q${index + 1}&limit=3`,
      availability: "available" as const,
      httpStatus: 200,
      errorCode: null,
      capturedAt: now.toISOString(),
      staleAt: null,
      refreshPolicy: "next_run" as const,
      rawPayload: [{ category_id: "MLB123", category_name: "Leggings" }],
      diagnostics: []
    })),
    ...overrides
  };
}

function repository(item = scopedItem()) {
  const snapshot: RunItemSnapshot = {
    item,
    snapshotStartedAt: now,
    leaseToken: now,
    leaseGeneration: 1,
    prerequisiteHash: "c".repeat(64),
    priorOfficialEvidence: []
  };
  const repo: RunItemRepository = {
    loadScopedItem: vi.fn().mockResolvedValue(item),
    claim: vi.fn().mockResolvedValue({ state: "claimed", snapshot }),
    heartbeat: vi.fn(async ({ at }) => {
      snapshot.leaseToken = at;
      return true;
    }),
    checkpoint: vi.fn().mockResolvedValue(true),
    finalize: vi.fn(async (input, persist) => {
      for (const evidence of input.evidence) {
        await persist({} as never, { ...evidence, batchId: "b1", itemId: "i1" });
      }
      item.researchStatus = input.state;
      return true;
    }),
    fail: vi.fn().mockResolvedValue(true)
  };
  return { repo, item, snapshot };
}

function runInput() {
  return { batchId: "b1", itemId: "i1", projectId: "p1", userId: "u1" };
}

describe("runItemStudy", () => {
  it("passa a categoria humana vigente ao coletor e preserva o override na finalização", async () => {
    const item = Object.assign(scopedItem(), {
      categoryId: "MLB456",
      categoryStatus: "confirmed",
      categoryConfirmationHash: "d".repeat(64)
    });
    const { repo } = repository(item);
    const collector = vi.fn().mockResolvedValue(officialResult({
      category: { id: "MLB456", name: "Calças femininas" }
    }));

    const result = await runItemStudy(runInput(), {
      repository: repo, collector, store: vi.fn(), fetchMl: vi.fn(), now: () => now
    });

    expect(result.status).toBe(200);
    expect(collector).toHaveBeenCalledWith(expect.objectContaining({
      categoryOverride: { id: "MLB456", confirmationHash: "d".repeat(64) }
    }));
    expect(repo.finalize).toHaveBeenCalledWith(expect.objectContaining({
      categoryId: "MLB456",
      categoryStatus: "confirmed"
    }), expect.any(Function));
  });

  it.each([
    ["photo_not_confirmed", { photoStatus: "pending" }],
    ["profile_not_confirmed", { hasProfileConfirmation: false }],
    ["profile_not_confirmed", { profileConfirmationPayload: JSON.stringify({ profile: { ...profile, productCode: "old" } }) }],
    ["profile_invalid", { profileJson: "{" }],
    ["queries_not_ready", { queries: queries.slice(0, 2) }]
  ] as const)("recusa pre-requisito %s sem claim nem rede", async (code, overrides) => {
    const { repo } = repository(scopedItem(overrides));
    const collector = vi.fn();

    const result = await runItemStudy(runInput(), { repository: repo, collector, store: vi.fn(), fetchMl: vi.fn(), now: () => now });

    expect(result).toMatchObject({ status: 409, body: { ok: false, code } });
    expect(repo.claim).not.toHaveBeenCalled();
    expect(collector).not.toHaveBeenCalled();
  });

  it.each([
    ["ponteiro ausente", null, photoHash],
    ["ponteiro sem evidencia correspondente", "d".repeat(64), photoHash]
  ])("recusa foto confirmada com %s", async (_label, currentPhotoEvidenceHash, evidenceHash) => {
    const itemWithPointer = Object.assign(scopedItem(), {
      currentPhotoEvidenceHash,
      photoEvidenceHash: evidenceHash
    });
    const { repo } = repository(itemWithPointer);
    const collector = vi.fn();

    const result = await runItemStudy(runInput(), {
      repository: repo, collector, store: vi.fn(), fetchMl: vi.fn(), now: () => now
    });

    expect(result).toMatchObject({ status: 409, body: { code: "photo_not_confirmed" } });
    expect(repo.claim).not.toHaveBeenCalled();
    expect(collector).not.toHaveBeenCalled();
  });

  it("retorna already_running quando outro processo possui lease ativa", async () => {
    const { repo } = repository();
    vi.mocked(repo.claim).mockResolvedValue({ state: "already_running", retryAfterSeconds: 60 });
    const collector = vi.fn();

    const result = await runItemStudy(runInput(), { repository: repo, collector, store: vi.fn(), fetchMl: vi.fn(), now: () => now });

    expect(result).toEqual({
      status: 409,
      body: { ok: false, code: "already_running", error: "A pesquisa deste item ja esta em andamento.", retryAfterSeconds: 60 }
    });
    expect(collector).not.toHaveBeenCalled();
  });

  it("persiste cada evidencia oficial antes de mover o item para review", async () => {
    const { repo } = repository();
    const store = vi.fn().mockResolvedValue("e1");
    const collector = vi.fn().mockResolvedValue(officialResult());

    const result = await runItemStudy(runInput(), { repository: repo, collector, store, fetchMl: vi.fn(), now: () => now });

    expect(result).toMatchObject({
      status: 200,
      body: { ok: true, state: "review", publicCaptureStatus: "pending", categoryStatus: "confirmed" }
    });
    expect(store).toHaveBeenCalledTimes(3);
    expect(store).toHaveBeenNthCalledWith(1, expect.anything(), expect.objectContaining({
      batchId: "b1", itemId: "i1", queryId: "q1", source: "ml_official", evidenceKey: "ml:category-discovery:0",
      prerequisiteHash: "c".repeat(64)
    }));
    expect(repo.finalize).toHaveBeenCalledWith(expect.objectContaining({
      state: "review",
      demandLevel: null,
      publicCaptureStatus: "pending"
    }), store);
  });

  it("persiste sinais oficiais normalizados e limitados sem URL ou payload bruto", async () => {
    const { repo } = repository();
    const base = officialResult();
    const collector = vi.fn().mockResolvedValue(officialResult({
      highlights: [{
        id: "MLB123",
        position: 1,
        type: "PRODUCT",
        detail: {
          id: "MLB123",
          name: "Legging feminina plus size com bolso",
          familyName: "Legging",
          status: "active",
          domainId: "MLB-LEGGINGS",
          permalink: "https://www.mercadolivre.com.br/produto/MLB123"
        },
        detailAvailability: "available"
      }],
      trends: [{
        keyword: "legging feminina plus size com bolso",
        url: "https://www.mercadolivre.com.br/tendencias/legging",
        rank: 3,
        group: "growing",
        capturedAt: now.toISOString(),
        staleAt: "2026-08-08T12:00:00.000Z"
      }],
      evidence: [
        ...base.evidence,
        {
          kind: "highlights",
          evidenceKey: "ml:highlights:MLB123",
          sourceEndpoint: "/highlights/MLB/category/MLB123",
          url: "https://api.mercadolibre.com/highlights/MLB/category/MLB123",
          availability: "available",
          httpStatus: 200,
          errorCode: null,
          capturedAt: now.toISOString(),
          staleAt: null,
          refreshPolicy: "next_run",
          rawPayload: { content: [] },
          diagnostics: []
        },
        {
          kind: "trends",
          evidenceKey: "ml:trends:MLB123",
          sourceEndpoint: "/trends/MLB/MLB123",
          url: "https://api.mercadolibre.com/trends/MLB/MLB123",
          availability: "available",
          httpStatus: 200,
          errorCode: null,
          capturedAt: now.toISOString(),
          staleAt: "2026-08-08T12:00:00.000Z",
          refreshPolicy: "seven_days",
          rawPayload: [],
          diagnostics: []
        }
      ]
    }));

    const result = await runItemStudy(runInput(), {
      repository: repo,
      collector,
      store: vi.fn(),
      fetchMl: vi.fn(),
      now: () => now
    });

    expect(result.status).toBe(200);
    const finalizeInput = vi.mocked(repo.finalize).mock.calls[0][0];
    expect(finalizeInput.officialSummary).toEqual({
      schemaVersion: "official-normalized-v1",
      prerequisiteHash: "c".repeat(64),
      capturedAt: now.toISOString(),
      evidenceCount: 5,
      highlightsStatus: "available",
      trendsStatus: "available",
      highlights: [{
        id: "MLB123",
        position: 1,
        type: "PRODUCT",
        name: "Legging feminina plus size com bolso",
        familyName: "Legging",
        domainId: "MLB-LEGGINGS",
        detailAvailability: "available"
      }],
      trends: [{ keyword: "legging feminina plus size com bolso", rank: 3, group: "growing" }]
    });
    expect(JSON.stringify(finalizeInput.officialSummary)).not.toMatch(/url|permalink|rawPayload|https?:/i);
  });

  it("retry depois de review nao repete rede nem duplica evidencia", async () => {
    const item = scopedItem({ researchStatus: "review" });
    const { repo } = repository(item);
    const collector = vi.fn();
    const store = vi.fn();

    const result = await runItemStudy(runInput(), { repository: repo, collector, store, fetchMl: vi.fn(), now: () => now });

    expect(result).toMatchObject({ status: 200, body: { ok: true, state: "review", idempotent: true } });
    expect(repo.claim).not.toHaveBeenCalled();
    expect(collector).not.toHaveBeenCalled();
    expect(store).not.toHaveBeenCalled();
  });

  it("retry parcial reutiliza consultas concluidas e chama a rede somente para a pendente", async () => {
    const item = scopedItem({
      researchStatus: "retryable",
      queries: queries.map((query, index) => ({
        ...query,
        status: index === 1 ? "retryable" : "completed"
      }))
    });
    const { repo, snapshot } = repository(item);
    const cachedEvidence = (index: number) => ({
      ...officialResult().evidence[index],
      url: `https://api.mercadolibre.com/sites/MLB/domain_discovery/search?q=${encodeURIComponent(item.queries[index].queryText).replace(/%20/g, "+")}&limit=3`
    });
    snapshot.priorOfficialEvidence = [0, 2].map((index) => ({
      queryId: item.queries[index].id,
      evidenceKey: `ml:category-discovery:${index}`,
      prerequisiteHash: snapshot.prerequisiteHash,
      rawPayload: JSON.stringify(cachedEvidence(index)),
      capturedAt: now,
      staleAt: null
    }));
    snapshot.priorOfficialEvidence.push({
      queryId: "old-q2",
      evidenceKey: "ml:category-discovery:1",
      prerequisiteHash: snapshot.prerequisiteHash,
      rawPayload: JSON.stringify(cachedEvidence(1)),
      capturedAt: now,
      staleAt: null
    });
    const fetchMl = vi.fn().mockResolvedValue({ ok: true, status: 200, body: [{ category_id: "MLB123", category_name: "Leggings" }] });
    const collector = vi.fn(async (input) => {
      for (const [index, query] of input.queries.entries()) {
        const url = `https://api.mercadolibre.com/sites/MLB/domain_discovery/search?q=${encodeURIComponent(query.text).replace(/%20/g, "+")}&limit=3`;
        const replay = await input.lookupEvidence?.({
          kind: "category_discovery", evidenceKey: `ml:category-discovery:${index}`, url, queryIndex: index
        });
        if (!replay) {
          await input.beforeEndpoint?.({
            kind: "category_discovery", evidenceKey: `ml:category-discovery:${index}`, url, queryIndex: index
          });
          await input.fetchMl("/sites/MLB/domain_discovery/search", {
            query: { q: query.text, limit: 3 }, auth: true,
            signal: new AbortController().signal, maxResponseBytes: 512 * 1024
          });
        }
      }
      return officialResult();
    });

    const result = await runItemStudy(runInput(), {
      repository: repo, collector, store: vi.fn(), fetchMl, now: () => now
    });

    expect(result.status).toBe(200);
    expect(fetchMl).toHaveBeenCalledTimes(1);
    expect(repo.heartbeat).toHaveBeenCalledTimes(1);
    expect(repo.heartbeat).toHaveBeenCalledWith(expect.objectContaining({ queryId: "q2" }));
  });

  it.each([
    ["trend future-valid de pre-requisito antigo", "d".repeat(64), "2026-08-08T12:00:00.000Z"],
    ["evidencia legada sem pre-requisito", null, "2026-08-08T12:00:00.000Z"],
    ["A corrigida para B e depois A com snapshot A obsoleto", "c".repeat(64), "2026-07-31T12:00:00.000Z"]
  ])("nao reproduz %s", async (_label, prerequisiteHash, staleAt) => {
    const { repo, snapshot } = repository();
    const evidence = officialResult().evidence[0];
    snapshot.priorOfficialEvidence = [{
      queryId: "q1",
      evidenceKey: evidence.evidenceKey,
      prerequisiteHash,
      rawPayload: JSON.stringify(evidence),
      capturedAt: now,
      staleAt: new Date(staleAt)
    }];
    const fetchMl = vi.fn().mockResolvedValue({ ok: true, status: 200, body: [] });
    const collector = vi.fn(async (input) => {
      const replay = await input.lookupEvidence?.({
        kind: "category_discovery",
        evidenceKey: evidence.evidenceKey,
        url: evidence.url,
        queryIndex: 0
      });
      if (!replay) {
        await input.fetchMl("/sites/MLB/domain_discovery/search", {
          query: { q: "legging", limit: 3 }, auth: true,
          signal: new AbortController().signal, maxResponseBytes: 512 * 1024
        });
      }
      return officialResult();
    });

    const result = await runItemStudy(runInput(), {
      repository: repo, collector, store: vi.fn(), fetchMl, now: () => now
    });

    expect(result.status).toBe(200);
    expect(fetchMl).toHaveBeenCalledTimes(1);
  });

  it("limita o retry-after informado pelo provedor", async () => {
    const { repo } = repository();
    const evidence = officialResult().evidence;
    evidence[0] = { ...evidence[0], availability: "rate_limited", httpStatus: 429, errorCode: "provider_rate_limited", rawPayload: null };
    const collector = vi.fn(async (input) => {
      await input.fetchMl("/sites/MLB/domain_discovery/search", {
        query: { q: input.queries[0].text, limit: 3 }, auth: true,
        signal: new AbortController().signal, maxResponseBytes: 512 * 1024
      });
      return officialResult({ category: null, categoryStatus: "unavailable", evidence });
    });
    const fetchMl = vi.fn().mockResolvedValue({
      ok: false, status: 429, body: { error: "too_many_requests", retry_after: 999 }
    });

    const result = await runItemStudy(runInput(), {
      repository: repo, collector, store: vi.fn(), fetchMl, now: () => now
    });

    expect(result).toMatchObject({ status: 429, body: { retryAfterSeconds: 300 } });
  });

  it("persiste progresso parcial e devolve retryable com retry limitado", async () => {
    const { repo } = repository();
    const evidence = officialResult().evidence;
    evidence[1] = { ...evidence[1], availability: "rate_limited", httpStatus: 429, errorCode: "provider_rate_limited", rawPayload: null };
    const collector = vi.fn().mockResolvedValue(officialResult({ category: null, categoryStatus: "unavailable", evidence }));
    const store = vi.fn().mockResolvedValue("e1");

    const result = await runItemStudy(runInput(), { repository: repo, collector, store, fetchMl: vi.fn(), now: () => now, defaultRetryAfterSeconds: 30 });

    expect(result).toMatchObject({
      status: 429,
      body: { ok: false, code: "provider_retryable", retryAfterSeconds: 30, partialEvidenceCount: 3 }
    });
    expect(store).toHaveBeenCalledTimes(3);
    expect(repo.finalize).toHaveBeenCalledWith(expect.objectContaining({ state: "retryable" }), store);
  });

  it("categoria ambigua termina em review inconclusivo sem inventar demanda", async () => {
    const { repo } = repository();
    const collector = vi.fn().mockResolvedValue(officialResult({ category: null, categoryStatus: "ambiguous" }));

    const result = await runItemStudy(runInput(), { repository: repo, collector, store: vi.fn(), fetchMl: vi.fn(), now: () => now });

    expect(result).toMatchObject({ status: 200, body: { state: "review", categoryStatus: "ambiguous" } });
    expect(repo.finalize).toHaveBeenCalledWith(expect.objectContaining({
      state: "review", categoryId: null, demandLevel: null, conclusion: null
    }), expect.any(Function));
  });

  it("mutacao durante coleta perde fence antes do proximo endpoint", async () => {
    const { repo } = repository();
    vi.mocked(repo.checkpoint).mockResolvedValue(false);
    const fetchMl = vi.fn().mockResolvedValue({ ok: true, status: 200, body: [] });
    const collector = vi.fn(async (input) => {
      const identity = {
        kind: "category_discovery" as const,
        evidenceKey: "ml:category-discovery:0",
        url: "https://api.mercadolibre.com/sites/MLB/domain_discovery/search?q=legging&limit=3",
        queryIndex: 0
      };
      await input.beforeEndpoint?.(identity);
      await input.fetchMl("/sites/MLB/domain_discovery/search", {
        query: { q: "legging", limit: 3 }, auth: true,
        signal: new AbortController().signal, maxResponseBytes: 512 * 1024
      });
      await input.checkpointEvidence?.(officialResult().evidence[0], identity);
      await input.fetchMl("/categories/MLB123", {
        auth: true, signal: new AbortController().signal, maxResponseBytes: 512 * 1024
      });
      return officialResult();
    });

    const result = await runItemStudy(runInput(), {
      repository: repo, collector, store: vi.fn(), fetchMl, now: () => now
    });

    expect(result).toMatchObject({ status: 409, body: { code: "lease_lost" } });
    expect(fetchMl).toHaveBeenCalledTimes(1);
    expect(repo.finalize).not.toHaveBeenCalled();
  });

  it("serializa heartbeat e checkpoint de endpoints concorrentes na mesma lease", async () => {
    const { repo } = repository();
    let activeLeaseOperations = 0;
    let overlapped = false;
    const guardedLeaseOperation = vi.fn(async () => {
      activeLeaseOperations += 1;
      if (activeLeaseOperations > 1) overlapped = true;
      await new Promise((resolve) => setTimeout(resolve, 0));
      activeLeaseOperations -= 1;
      return true;
    });
    repo.heartbeat = guardedLeaseOperation;
    repo.checkpoint = guardedLeaseOperation;
    const collector = vi.fn(async (input) => {
      await Promise.all([0, 1].map(async (index) => {
        const identity = {
          kind: "category_discovery" as const,
          evidenceKey: `ml:category-discovery:${index}`,
          url: officialResult().evidence[index].url,
          queryIndex: index
        };
        await input.beforeEndpoint?.(identity);
        await input.checkpointEvidence?.(officialResult().evidence[index], identity);
      }));
      return officialResult();
    });

    const result = await runItemStudy(runInput(), {
      repository: repo, collector, store: vi.fn(), fetchMl: vi.fn(), now: () => now
    });

    expect(result.status).toBe(200);
    expect(overlapped).toBe(false);
  });
});

describe("lease fencing", () => {
  it("inclui status do batch no CAS do claim para bloquear completed antes de qualquer rede", async () => {
    const item = scopedItem();
    const claimUpdate = vi.fn().mockResolvedValue({ count: 0 });
    const transaction = vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      sourcingItem: {
        updateMany: claimUpdate,
        findUnique: vi.fn().mockResolvedValue({ researchStatus: "completed", researchLeaseStartedAt: null })
      }
    }));
    const repo = createPrismaRunItemRepository({ $transaction: transaction } as never);

    const result = await repo.claim({ ...runInput(), item, at: now, staleBefore: new Date(now.getTime() - 900_000) });

    expect(result).toEqual({ state: "conflict" });
    expect(claimUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        batch: {
          projectId: "p1",
          userId: "u1",
          studyType: "catalog_opportunity",
          status: { not: "completed" }
        }
      })
    }));
  });

  it("heartbeat renova a query ancora usando IDs distintos de item e query", async () => {
    const itemUpdate = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      sourcingItem: { updateMany: itemUpdate }
    }));
    const repo = createPrismaRunItemRepository({ $transaction: transaction } as never);
    const snapshot: RunItemSnapshot = {
      item: scopedItem(), snapshotStartedAt: now, leaseToken: now,
      leaseGeneration: 1, prerequisiteHash: "c".repeat(64), priorOfficialEvidence: []
    };

    const renewed = await repo.heartbeat({ snapshot, queryId: null, at: new Date(now.getTime() + 1_000) });

    expect(renewed).toBe(true);
    expect(itemUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "i1", researchLeaseGeneration: 1 })
    }));
  });

  it("revalida evidencias e queries dentro do claim antes de mutar", async () => {
    const item = scopedItem();
    const itemUpdate = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      sourcingItem: {
        findUnique: vi.fn().mockResolvedValue({
          photoStatus: "confirmed",
          profileJson: item.profileJson,
          researchQueries: item.queries,
          evidences: [{ source: "catalog", evidenceKey: "catalog-photo:i1" }]
        }),
        updateMany: itemUpdate
      },
      sourcingResearchQuery: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ attempt: 1 })
      },
      sourcingBatch: {
        updateMany: vi.fn(),
        findUnique: vi.fn().mockResolvedValue({ snapshotStartedAt: now })
      },
      sourcingEvidence: { findMany: vi.fn().mockResolvedValue([]) }
    }));
    const repo = createPrismaRunItemRepository({ $transaction: transaction } as never);

    const result = await repo.claim({ ...runInput(), item, at: now, staleBefore: new Date(now.getTime() - 900_000) });

    expect(result).toEqual({ state: "conflict" });
    expect(itemUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ researchLeaseGeneration: { increment: 1 } })
    }));
  });

  it("reabre o batch ao reclamar trabalho reintroduzido sem trocar snapshotStartedAt", async () => {
    const item = scopedItem();
    const batchUpdateMany = vi.fn().mockImplementation(async ({ data }) => ({ count: data.status ? 1 : 0 }));
    const evidenceFindMany = vi.fn().mockResolvedValue([]);
    const transaction = vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      sourcingItem: {
        findUnique: vi.fn().mockResolvedValue({
          ...item,
          researchQueries: item.queries,
          evidences: [
            { source: "catalog", evidenceKey: "catalog-photo:i1", contentHash: photoHash, rawPayload: null },
            { source: "catalog", evidenceKey: "profile-confirmation:i1", contentHash: "b".repeat(64), rawPayload: confirmationPayload }
          ]
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 })
      },
      sourcingResearchQuery: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ attempt: 1 })
      },
      sourcingBatch: {
        updateMany: batchUpdateMany,
        findUnique: vi.fn().mockResolvedValue({ snapshotStartedAt: new Date("2026-07-31T12:00:00.000Z") })
      },
      sourcingEvidence: { findMany: evidenceFindMany }
    }));
    const repo = createPrismaRunItemRepository({ $transaction: transaction } as never);

    const result = await repo.claim({ ...runInput(), item, at: now, staleBefore: new Date(now.getTime() - 900_000) });

    expect(result.state).toBe("claimed");
    expect(batchUpdateMany).toHaveBeenCalledWith({
      where: { id: "b1", status: { not: "completed" } }, data: { status: "analyzing", snapshotCompletedAt: null }
    });
    expect(evidenceFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        batchId: "b1",
        itemId: "i1",
        source: "ml_official",
        prerequisiteHash: currentPrerequisiteHash,
        OR: [{ staleAt: null }, { staleAt: { gt: now } }]
      }
    }));
    if (result.state === "claimed") {
      expect(result.snapshot.snapshotStartedAt).toEqual(new Date("2026-07-31T12:00:00.000Z"));
    }
  });

  it("resultado tardio da lease A nao persiste depois que B assumiu outra geracao", async () => {
    const item = scopedItem();
    const leaseA: RunItemSnapshot = {
      item,
      snapshotStartedAt: now,
      leaseToken: new Date("2026-08-01T12:00:00.000Z"),
      leaseGeneration: 1,
      prerequisiteHash: "c".repeat(64),
      priorOfficialEvidence: []
    };
    const findLease = vi.fn().mockResolvedValue({ id: "q1" });
    const fenceItem = vi.fn().mockResolvedValue({ count: 0 }); // B ja gravou attempt=2 e outro startedAt.
    const transaction = vi.fn(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      sourcingResearchQuery: { findFirst: findLease, updateMany: vi.fn() },
      sourcingEvidence: { upsert: vi.fn() },
      sourcingItem: { updateMany: fenceItem },
      sourcingBatch: { update: vi.fn(), updateMany: vi.fn() }
    }));
    const repo = createPrismaRunItemRepository({ $transaction: transaction } as never);
    const store = vi.fn();

    const accepted = await repo.finalize({
      snapshot: leaseA,
      state: "review",
      evidence: [{
        batchId: "b1", itemId: "i1", queryId: "q1", source: "ml_official",
        prerequisiteHash: "c".repeat(64),
        evidenceKey: "ml:category-discovery:0",
        url: "https://api.mercadolibre.com/sites/MLB/domain_discovery/search?q=legging&limit=3",
        rawPayload: officialResult().evidence[0], capturedAt: now
      }],
      queryOutcomes: [{ id: "q1", status: "completed", error: null }],
      categoryId: "MLB123",
      categoryStatus: "confirmed",
      researchError: null,
      demandLevel: null,
      conclusion: null,
      publicCaptureStatus: "pending",
      officialSummary: {
        schemaVersion: "official-normalized-v1",
        prerequisiteHash: "c".repeat(64),
        capturedAt: now.toISOString(),
        evidenceCount: 1,
        highlightsStatus: "unavailable",
        trendsStatus: "unavailable",
        highlights: [],
        trends: []
      },
      completedAt: now
    }, store);

    expect(accepted).toBe(false);
    expect(fenceItem).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: "i1",
        researchLeaseGeneration: 1,
        researchLeaseStartedAt: leaseA.leaseToken,
        researchPrerequisiteHash: leaseA.prerequisiteHash
      })
    }));
    expect(store).not.toHaveBeenCalled();
  });
});

describe("POST /api/opportunities/studies/[id]/run", () => {
  const admin = { id: "u1", role: "admin" };
  const project = { id: "p1" };
  const request = (body: unknown) => new Request("http://localhost/api/opportunities/studies/b1/run", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });

  it("exige admin e projeto atual antes de executar", async () => {
    const run = vi.fn();
    const post = createOpportunityRunPost({
      getUser: vi.fn().mockResolvedValue({ id: "x", role: "operador" }),
      isAdmin: () => false,
      getProject: vi.fn().mockResolvedValue(project),
      run
    });

    const response = await post(request({ itemId: "i1" }), { params: Promise.resolve({ id: "b1" }) });

    expect(response.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    [{}, "body_invalid"],
    [{ itemId: "i1", extra: true }, "body_invalid"],
    [{ itemId: "" }, "body_invalid"],
    [{ itemId: "x".repeat(192) }, "body_invalid"]
  ])("aceita somente body exato e limitado: %j", async (body, code) => {
    const run = vi.fn();
    const post = createOpportunityRunPost({
      getUser: vi.fn().mockResolvedValue(admin), isAdmin: () => true,
      getProject: vi.fn().mockResolvedValue(project), run
    });

    const response = await post(request(body), { params: Promise.resolve({ id: "b1" }) });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, code });
    expect(run).not.toHaveBeenCalled();
  });

  it("repassa batch da URL, item, projeto e criador ao runner", async () => {
    const run = vi.fn().mockResolvedValue({ status: 200, body: { ok: true, state: "review" } });
    const post = createOpportunityRunPost({
      getUser: vi.fn().mockResolvedValue(admin), isAdmin: () => true,
      getProject: vi.fn().mockResolvedValue(project), run
    });

    const response = await post(request({ itemId: "i1" }), { params: Promise.resolve({ id: "b1" }) });

    expect(response.status).toBe(200);
    expect(run).toHaveBeenCalledWith({ batchId: "b1", itemId: "i1", projectId: "p1", userId: "u1" });
  });
});

describe("contrato de exports da route de pesquisa", () => {
  it("expoe somente handler e configuracao aceitos pelo Next", () => {
    expect(Object.keys(opportunityRunRoute).sort()).toEqual(["POST", "dynamic"]);
  });
});
