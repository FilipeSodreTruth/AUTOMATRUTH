# Opportunities Final Review Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close every Critical/Important finding from the whole-branch review without weakening the evidence-first Mercado Livre pilot.

**Architecture:** Fix evidence correctness first, then freeze/reopen state and human correction workflows, then close audit/promotion/report wording gaps. Each task is independently testable and receives a fresh implementation and review gate.

**Tech Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Vitest, Chrome extension Manifest V3.

## Global Constraints

- Never infer sales, revenue or demand from listing count, reviews, seller concentration or sponsored position.
- Missing public fields remain unknown; absence of a visible badge never becomes `false`.
- Official/public evidence and every human override remain attributable and timestamped.
- `completed` is immutable unless an explicit audited reopen invalidates prior decisions and report eligibility.
- Admin, current project, batch creator and `catalog_opportunity` scope are revalidated inside writes.
- No live run, deployment, production migration or external credential use is authorized by this plan.

---

### Task 1: Evidence and decision correctness

**Files:**
- Modify: `lib/opportunities/comparables.ts`
- Modify: `lib/opportunities/profile.ts`
- Modify: `lib/opportunities/query-planner.ts`
- Modify: `lib/opportunities/complete-study.ts`
- Modify: `lib/opportunities/decision.ts`
- Modify: `app/api/opportunities/items/[id]/browser-capture/route.ts`
- Modify: `tools/ml-pricing-extension/content.js`
- Modify: `tools/ml-pricing-extension/background.js`
- Modify: `prisma/schema.prisma` and add an additive migration if query provenance needs a join model
- Test: relevant `tests/opportunity-*.test.ts` and extension tests

**Interfaces:**
- Produces stable multi-query provenance per comparable.
- Produces adult/juvenile/child/baby and regular/plus compatibility without guessing.
- Produces moderate demand independently from unresolved product-attribute ambiguity.
- Produces incomplete capture rather than successful empty evidence.

- [ ] **Step 1: Add failing table tests for audience/size and catalog pocket precedence**

```ts
expect(classifyComparable(regularAdultProfile, card("legging plus size"))).toMatchObject({ included: false });
expect(classifyComparable(juvenileProfile, card("legging infantil"))).toMatchObject({ included: false });
expect(mergeProfile(catalogComBolso, photoSemBolso)).toMatchObject({ pocket: "with_pocket" });
```

- [ ] **Step 2: Add failing pipeline tests for multi-query provenance and moderate-demand reachability**

```ts
expect(persistedComparable.queryIds).toEqual(["q1", "q2", "q3"]);
expect(completedDecision).toMatchObject({ demandLevel: "moderate", conclusion: "small_batch_test" });
```

- [ ] **Step 3: Add failing capture tests for zero visible cards and indicator coverage**

```ts
expect(await capture([])).toMatchObject({ ok: false, code: "no_visible_cards" });
expect(flow.index).toBe(previousIndex);
expect(unknownBadges).toEqual({ sponsored: null, catalogListing: null });
```

- [ ] **Step 4: Implement the minimum schema/domain/capture changes**

Use an additive comparable-query join or immutable snapshot provenance; never overwrite the only origin query. Keep competition confidence low when fewer than three real indicators exist, but document/return the exact missing indicators rather than fabricating coverage. Wait for visible cards with a bounded timeout and make retry explicit.

- [ ] **Step 5: Verify and commit**

Run: `npx vitest run tests/opportunity-*.test.ts tests/ml-pricing-extension-content.test.ts && npx prisma validate && npx tsc --noEmit && npm run build`

Commit: `fix(opportunities): preserve evidence semantics`

### Task 2: Immutable completion and human correction workflows

**Files:**
- Modify: photo/profile/browser-session/browser-capture routes
- Create or modify: audited reopen route/helper
- Modify: `components/opportunities/OpportunityItemDetail.tsx`
- Modify: opportunity detail server page
- Test: route, completion and UI interaction suites

**Interfaces:**
- Produces `reopenOpportunityStudy(...)` with audit evidence and decision invalidation.
- Produces editable/reconfirmable crop, visual observations and category selection before completion.

- [ ] **Step 1: Add failing tests proving every mutable route rejects `completed` inside its transaction**

```ts
expect((await mutateCompletedStudy()).status).toBe(409);
expect(writes).toHaveLength(0);
```

- [ ] **Step 2: Add failing audited-reopen tests**

```ts
expect(await reopen({ reason: "corrigir categoria" })).toMatchObject({ status: "review" });
expect(items).toSatisfyAll((item) => item.conclusion === null);
expect(audit.evidenceKey).toMatch(/^study-reopen:/);
```

- [ ] **Step 3: Add UI tests for replacing crop, editing observations and confirming/correcting category**

Render real controls, accessible validation and prerequisite invalidation; do not use static display-only text.

- [ ] **Step 4: Implement state fences, reopen and correction APIs/UI**

All dependent profile/query/research/decision state must be invalidated atomically when a prerequisite changes. A completed study changes only through the explicit audited reopen.

- [ ] **Step 5: Verify and commit**

Run: `npx vitest run tests/opportunity-*.test.ts && npx tsc --noEmit && npm run build`

Commit: `fix(opportunities): audit corrections and freeze snapshots`

### Task 3: Decision audit, finalist gate and truthful copy

**Files:**
- Create/modify authorized sanitized evidence-detail endpoint
- Modify opportunity detail page/components
- Modify finalist route and UI
- Modify `lib/opportunities/report.ts`
- Modify extension retry copy
- Test report, finalist, evidence and UI suites

**Interfaces:**
- Produces sanitized on-demand evidence inspection and translated reasons.
- Requires completed/current decision before finalist handoff; manual selection requires reason/audit.

- [ ] **Step 1: Add failing evidence-detail and translated-reason tests**

```ts
expect(detail.officialEvidence[0]).toMatchObject({ source: "ml_official", capturedAt: expect.any(String) });
expect(screen.getByText("Os três vendedores mais recorrentes concentram os anúncios da amostra")).toBeVisible();
expect(screen.queryByText(/vendas concentradas/i)).toBeNull();
```

- [ ] **Step 2: Add failing finalist precondition/audit tests**

```ts
expect((await promote({ batchStatus: "review" })).status).toBe(409);
expect((await promoteManual({ reason: "estoque estratégico" })).status).toBe(200);
expect(audit.previousConclusion).toBeTruthy();
```

- [ ] **Step 3: Implement sanitized evidence view, pt-BR reason mapping and finalist gates**

Do not return credentials, signed URLs or unbounded raw payloads. Require batch `completed`, current conclusion reasons and explicit reason for manual selection outside `investigate_first`.

- [ ] **Step 4: Correct extension retry text and runbook if needed**

Zero-card/callback errors instruct retry in the same flow; a new `Abrir captura` explicitly replaces it.

- [ ] **Step 5: Verify and commit**

Run: `npm test && npx prisma validate && npx prisma generate && npx tsc --noEmit && npm run build && git diff --check`

Commit: `fix(opportunities): close audit and finalist gates`

---

## Final gate

- [ ] Re-run whole-branch review against the original design and this remediation plan.
- [ ] Run fresh full verification with a documented non-production Prisma URL only when required for schema tooling.
- [ ] Keep live 30-item, EasyPanel/Supabase and production migration checks pending.
