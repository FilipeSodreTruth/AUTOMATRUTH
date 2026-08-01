# Task 7 Report — Resumable study runner

## Outcome

Implemented a one-item-per-POST official-study runner with strict route/scoping validation,
precondition checks before mutation, a recoverable database-backed lease, generation fencing,
immutable official-evidence persistence, resumable provider calls, partial 429 handling and batch
snapshot lifecycle updates. Official completion stops at `review` with public capture explicitly
`pending`; it does not produce demand, sales or recommendation fields.

## State table

| Starting state | Condition | Network | Durable result | HTTP |
| --- | --- | --- | --- | --- |
| any pre-official | photo/profile/evidence/query prerequisite missing | none | no mutation | 409 + safe actionable code |
| `pending`, `error`, `retryable` | claim wins | official calls not already durable in snapshot | `running` during execution | continues |
| `running` | lease newer than fixed 15-minute cutoff | none | unchanged | 409 `already_running` + retry seconds |
| stale `running` | claim wins next persisted generation | only incomplete/non-durable calls | `running` under new fence | continues |
| `running` | returned evidence contains 429/timeout/provider/network transient | as needed | evidence + per-query progress, item `retryable`, batch `partial` | 429 bounded `retryAfterSeconds` |
| `running` | category/auth/schema result is fatal or inconclusive | as needed | evidence, item `review`, no demand/conclusion | 200 |
| `running` | official result is complete | as needed | evidence, item `review`, public `pending` | 200 |
| `review`, `completed` | exact retry | none | unchanged | 200 idempotent |
| any claimed run | lease tuple changed before durable result | none after detection | late result rejected | 409 |

## Concurrency, lease and resumability design

- Scope is enforced in the Prisma lookup and again in the conditional claim: exact batch ID,
  current project, creator user, and `catalog_opportunity` study type.
- The claim uses a conditional `SourcingItem.updateMany` inside a short transaction. It accepts
  retryable starting states or a `running` state whose dedicated lease timestamp is older than the
  fixed 15-minute cutoff. It never keeps a transaction or row lock open across ML calls.
- After the conditional item-row claim, confirmed pointer-bound photo/profile evidences and the
  exact ordered 3–5 query plan are re-read in the same serializable transaction.
- `researchLeaseGeneration`, `researchLeaseStartedAt`, and `researchPrerequisiteHash` form the
  dedicated fencing tuple. Research-query `attempt` is only incremented at a real outbound
  discovery call boundary and is never lease state.
- Heartbeats and checkpoints are serialized locally so concurrent detail calls cannot race the
  mutable lease timestamp.
- Finalization first performs a conditional no-op item update whose relation filter requires the
  exact dedicated fencing tuple. This acquires the item row lock for the evidence/final-state
  transaction. A reclaimed generation therefore rejects a late predecessor before its first
  evidence write. The final state update repeats the same fence.
- Returned evidence records are persisted through `persistEvidenceSnapshot`, with category
  discovery evidence mapped to the corresponding ordered query ID and shared category/ranking/
  trends/detail evidence retaining `queryId=null`.
- The immutable payload is the complete sanitized `OfficialEvidenceRecord`, not an analysis-only
  summary. Durable terminal records are reconstructed as a same-snapshot fetch cache, so completed
  query/end-point calls are not repeated. Transient records are deliberately not cached.
- `snapshotStartedAt` is set only when null. `snapshotCompletedAt` is set only when every sampled
  item is in `review`/`completed`; any retryable item keeps the batch explicitly `partial`.

## TDD evidence

1. Initial RED: `npx vitest run tests/opportunity-run-route.test.ts` — exit 1 because
   `@/lib/opportunities/run-item` did not exist.
2. First GREEN cycle: focused suite reached 15/15 after the minimal runner/route implementation.
3. Historical intermediate (superseded by round 1) fencing RED: focused suite 15 passed / 1 failed because
   `createPrismaRunItemRepository` and persisted generation fencing were absent. GREEN added the
   claim generation and `(attempt, startedAt)` checks: 16/16.
4. Claim race RED: focused suite 18 passed / 1 failed because confirmed evidences were not re-read
   inside the claim. GREEN added same-transaction prerequisite/query revalidation: 19/19.
5. Atomic late-result RED: focused suite 18 passed / 1 failed because the old lease was checked by
   a read rather than a locking conditional write. GREEN moved the fence before persistence and
   repeated it on transition: 19/19.
6. Historical intermediate (superseded by round 1) ID-regression RED: focused suite 18 passed / 2 failed after assertions distinguished the
   item ID from the anchor-query ID in heartbeat and final fencing. Correcting both predicates made
   the focused runner suite 20/20.
7. Batch-reopen RED: focused suite 20 passed / 1 failed because a newly claimed item did not clear
   an older completion timestamp. GREEN reopens batch status/completion while preserving the
   existing `snapshotStartedAt`.
8. Profile-evidence integrity review added a regression for a historical confirmation payload;
   the runner now requires the persisted confirmed profile/query plan and, when visual observations
   exist, its photo hash to match the explicitly selected immutable crop.
9. Additional behavior coverage verifies exact body/admin scope, no mutation/network on missing
   prerequisites, active-lease refusal, review idempotency, same-snapshot cache reuse, query/evidence
   identity, bounded provider retry hints, partial persistence and ambiguous-category review.

## Initial verification (historical; superseded by review rounds below)

- `npx vitest run tests/opportunity-run-route.test.ts tests/opportunity-study-route.test.ts && npx tsc --noEmit`
  — exit 0; 44/44 tests passed and typecheck clean.
- `npm test` — exit 0; 109/109 test files and 1131/1131 tests passed.
- Expected existing stderr from fail-safe pricing tests remained present; no Task 7 failure or new
  warning was emitted.

## Files

- `lib/opportunities/run-item.ts`
- `app/api/opportunities/studies/[id]/run/route.ts`
- `tests/opportunity-run-route.test.ts`
- `.superpowers/sdd/2026-07-31-oportunidades-catalogo-fisico-mercado-livre/task-7-report.md`

## Self-review

- Only the strictly additive Task 7 schema migration was introduced; no destructive SQL, long
  network transaction, public evidence URL, provider body,
  credential, `sold_quantity`, demand estimate or final recommendation was introduced.
- 401/403/404/schema/category ambiguity are review/inconclusive outcomes; 429, timeout, 5xx and
  network-unavailable results are retryable without erasing earlier evidence.
- The real route adapter passes the collector-required abort signal and response-byte ceiling to
  `meliFetch`; missing/failed ML authorization is normalized to a safe 401 evidence response.
- Mutation check: removing exact body keys, ownership scope, claim predicate, dedicated lease fence,
  pre-persistence fence, evidence/query mapping, transient classification or review idempotency is
  covered by a behavioral test.

## Remaining concerns

- Legacy confirmed photos with a null explicit current pointer intentionally fail closed and require
  administrator reconfirmation; the pilot performs no latest-evidence heuristic migration.
- The 15-minute lease is deliberately conservative. A provider call lasting beyond it may be
  duplicated by a recovery caller, but the old generation cannot persist evidence or state after
  the reclaim.

## Official review fix — round 1/5

### Schema and fencing corrections

- Added the strictly additive `SourcingItem.researchLeaseGeneration`,
  `researchLeaseStartedAt`, and `researchPrerequisiteHash` fields in migration
  `20260801120000_opportunity_runner_lease`; no table or row is dropped or rewritten.
- Photo and profile confirmation now invalidate an active runner atomically by incrementing the
  dedicated generation and clearing lease/hash state. Exact photo content and exact profile/audit
  retries remain idempotent and do not advance the generation.
- The serializable claim conditionally acquires the item row and increments the dedicated
  generation before re-reading immutable photo/profile evidence and ordered queries. It hashes the
  exact photo evidence content hash, profile-confirmation audit content hash, and ordered query
  IDs/text/purpose, then persists that SHA-256 as the lease prerequisite revision.
- Heartbeat, per-endpoint checkpoint, finalization, and failure transitions all require item ID,
  generation, exact lease timestamp, and prerequisite hash. Query `attempt` is no longer lease
  state; every discovery row increments only immediately before its real outbound endpoint call.

### Durable collector checkpoints

- `collectOfficialEvidence` now accepts awaited `lookupEvidence`, `beforeEndpoint`, and
  `checkpointEvidence` hooks. Exact terminal records are replayed directly, without constructing a
  pseudo HTTP response or reclassifying schema/auth diagnostics.
- Every newly normalized discovery/category/highlight/trend/detail evidence record is checkpointed
  before dependent work continues. The runner checkpoint uses a short serializable transaction,
  verifies the full fence, persists through the immutable evidence store, and updates the exact
  discovery query progress.
- Replay identity includes the current batch/item scope from the claim, exact nullable query ID,
  evidence key, URL, and fixed snapshot capture boundary. Replaced query rows cannot consume old
  evidence even when their text/URL is identical.
- A lost fence rejects the checkpoint and aborts the collector before its next endpoint. Terminal
  review idempotency now revalidates the current prerequisite hash rather than trusting status.

### Round-1 TDD and verification evidence

1. Initial schema/invalidation RED: 3 failures / 81 passes across schema, photo, and profile suites.
   Failures proved missing additive fields and missing Task 4/5 generation invalidation.
2. Checkpoint/crash tests cover immediate first-record durability, retry skipping exactly that
   endpoint, and byte/semantic identity preservation for terminal `schema_drift` replay.
3. Runner tests cover mutation-driven fence loss before the next endpoint, no final transition after
   checkpoint rejection, exact query identity cache lookup, and no query attempt for replayed work.
4. `DATABASE_URL=postgresql://user:pass@localhost:5432/db DIRECT_URL=postgresql://user:pass@localhost:5432/db npx prisma validate`
   — exit 0; schema valid.
5. Focused six-file run — exit 0; 183/183 passed, including the final same-URL/different-query-ID
   cache regression and concurrent heartbeat/checkpoint serialization; `npx tsc --noEmit` exited 0.
6. Opportunity regression run — exit 0; 11/11 files and 221/221 tests passed.
7. `npm test` — exit 0; 109/109 files and 1137/1137 tests passed. Existing expected fail-safe
   pricing stderr remained unchanged.

### Round-1 concerns

- The checkpoint contract is intentionally limited to official evidence endpoints. Shared
  category/highlight/trend/detail calls carry `queryId=null`; only discovery endpoints mutate a
  research query attempt/status.
- Concurrent detail endpoints serialize their heartbeat and checkpoint database operations on one
  local lease queue, preventing a mutable lease timestamp from racing another endpoint's fence.
- The fixed lease remains 15 minutes. Recovery may repeat an endpoint whose remote response was
  produced but whose fenced checkpoint never committed; committed checkpoints are never repeated.

## Official review fix — round 2/5

### Independent concurrent checkpoints

- Highlights and trends still start concurrently, but each promise now performs its own
  normalization and awaited durable checkpoint immediately after its response. One slow peer can
  no longer delay persistence of the completed endpoint.
- Highlight detail fanout begins only after the normalized highlights record has crossed its
  checkpoint. Retry lookup replays either independently completed highlights or trends record with
  exact semantic identity.

### Explicit current-photo activation

- The same undeployed additive migration now includes nullable
  `SourcingItem.currentPhotoEvidenceHash`. Null legacy pointers fail closed and require explicit
  reconfirmation; no captured-at fallback selects a photo.
- Photo confirmation first uploads the immutable object, then acquires the item row with a short
  no-op conditional update. While holding that row lock it compares the submitted hash to the
  persisted current pointer. Only an exact active-pointer retry is idempotent.
- A different hash, including reactivation of historical evidence, atomically upserts the immutable
  photo record, changes the pointer, increments the dedicated lease generation, clears lease and
  prerequisite state, and adds a separate immutable `catalog-photo-activation:*` audit record.
- The mutable storage alias was removed. Stable GET resolves only the current pointer's immutable
  object; historical GET resolves only its requested immutable hash. Concurrent old/new requests
  therefore cannot make stable bytes disagree with the database pointer.
- Profile suggestion/confirmation and the runner resolve the exact evidence row named by
  `currentPhotoEvidenceHash`. Null or mismatched pointers are rejected before visual inference,
  claim, or provider network work.

### Round-2 RED evidence

1. `npx vitest run tests/opportunity-ml-official.test.ts -t "checkpointa"` — exit 1; 2/2 selected
   tests timed out at 5 seconds (10.008 seconds total), proving both completion orders waited for
   the unresolved peer before checkpoint.
2. `npx vitest run tests/opportunity-schema.test.ts tests/opportunity-run-route.test.ts -t "currentPhotoEvidenceHash|ponteiro|lease e revisao"`
   — exit 1; 3 failures / 25 skipped. The field was absent and the runner continued into collection
   for both null and mismatched pointers.
3. `npx vitest run tests/opportunity-photo-route.test.ts -t "retry do mesmo|reativar|duas primeiras|rota estavel somente|ainda nao possui ponteiro"`
   — exit 1; 5 failures / 41 skipped. Historical evidence was treated as active, two identical
   confirmations advanced generation twice, and stable GET ignored the pointer.
4. `npx vitest run tests/opportunity-profile.test.ts -t "recusa sugestao com|nao corresponde ao ponteiro"`
   — exit 1; 3 failures / 40 skipped. Suggestion and confirmation accepted absent/mismatched
   pointers.

### Round-2 GREEN and verification evidence

1. The same four targeted commands exited 0 after their minimal production changes: collector
   2/2, schema/runner 3/3, photo 5/5, and profile 3/3.
2. `npx vitest run tests/opportunity-schema.test.ts tests/opportunity-photo-route.test.ts tests/opportunity-profile.test.ts tests/opportunity-run-route.test.ts tests/opportunity-ml-official.test.ts && npx tsc --noEmit`
   — exit 0; 5/5 files and 172/172 tests passed; typecheck clean.
3. `DATABASE_URL=postgresql://user:pass@localhost:5432/db DIRECT_URL=postgresql://user:pass@localhost:5432/db npx prisma validate`
   — exit 0; schema valid.
4. `npx vitest run tests/opportunity-catalog.test.ts tests/opportunity-sampler.test.ts tests/opportunity-query-planner.test.ts tests/opportunity-profile.test.ts tests/opportunity-photo-route.test.ts tests/opportunity-ml-official.test.ts tests/opportunity-storage.test.ts tests/opportunity-study-route.test.ts tests/opportunity-run-route.test.ts tests/opportunity-schema.test.ts tests/ranking-opportunity-route.test.ts`
   — exit 0; 11/11 files and 232/232 tests passed.
5. `npm test` — exit 0; 109/109 files and 1148/1148 tests passed. Existing expected
   fail-safe pricing stderr remained unchanged.
