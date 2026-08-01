# Task 5 Report — Apparel profile and query planner

## Status

Implemented deterministic catalog-first apparel profiles, strict optional JSON photo observations,
3–5 explained Mercado Livre searches, and an admin-only suggestion/confirmation route. Suggestion
reads the latest immutable private crop with a 12 MiB cap and never persists. Confirmation alone
persists the validated profile, replaces query rows transactionally, and records immutable audit
evidence with reviewer, time, profile/photo identity and a stable content hash.

## TDD RED

1. Initial test command:
   `npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts`
   - Exit 1. It exposed one test syntax error plus the missing profile module; the syntax error was
     corrected without adding production code because it was not a valid behavioral RED.
2. Valid feature RED, same command after the test-only correction:
   - Exit 1 as expected; both suites failed only because
     `@/lib/opportunities/profile` and `@/lib/opportunities/query-planner` did not exist.
3. Audit identity RED:
   `npx vitest run tests/opportunity-profile.test.ts -t "confirma perfil seguro"`
   - Exit 1, 1 failed / 22 skipped. The stored confirmation hash omitted the immutable crop hash,
     so the same profile over a newly confirmed crop could be mistaken for an identical retry.

## TDD GREEN and verification

- First focused implementation run: 25/27 passed; the two failures showed a fifth fallback query
  being emitted when four strong queries already existed. Minimal fix limited fallbacks to the
  three-query minimum.
- Mandated focused GREEN and typecheck:
  `npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts && npx tsc --noEmit`
  — exit 0, 2 files and 27/27 tests passed; typecheck exit 0.
- Audit identity GREEN:
  `npx vitest run tests/opportunity-profile.test.ts -t "confirma perfil seguro"`
  — exit 0, 1 passed / 22 skipped.
- Fresh final verification:
  `npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts && npx tsc --noEmit && git diff --check`
  — exit 0; focused 39/39, typecheck and diff check clean.
- Fresh full suite after all review fixes: `npm test` — exit 0, 107 files and 1038/1038
  tests passed.

## Files

- `lib/opportunities/profile.ts` — profile types/build/merge/confirmation validation and strict
  multimodal JSON suggestion adapter.
- `lib/opportunities/query-planner.ts` — normalized, distinct, explained 3–5 pt-BR searches.
- `app/api/opportunities/items/[id]/profile/route.ts` — scoped suggest/confirm actions, bounded
  private crop resolution, transactional profile/query persistence and immutable audit evidence.
- `tests/opportunity-profile.test.ts` — unit and route behaviors for precedence, safe claims,
  private image handling, auth, no-mutation suggestion, transactional confirmation and idempotency.
- `tests/opportunity-query-planner.test.ts` — exact legging plan, normalization/cardinality,
  confidence filtering and explicit brand-demand behavior.

## Security/interface self-review

- Catalog code, brand, garment, audience, fabric/line, sizes, colors and catalog notes are compared
  exactly on confirmation. Photo observations can only append six visible keys; they cannot replace
  catalog facts or inject catalog-sourced features.
- Unknown fields, malformed/non-array JSON, empty/oversized values, invalid source/confidence, and
  material/composition, performance/technology, laundering, certification and unconfirmed branding
  claims are rejected rather than silently converted. Each photo key also has its own normalized
  allowlist, including a tightly constrained visible-detail vocabulary.
- The legacy AI interfaces/callers are unchanged. The new adapter accepts only bounded image data
  URLs. The route resolves the latest confirmed immutable crop from private storage and never sends
  the authorized internal route or a public URL to the external provider.
- Route access requires session admin, current project, creating-admin ownership and
  `catalog_opportunity`. Suggest additionally requires `photoStatus=confirmed` and matching catalog
  photo evidence; it performs no Prisma transaction or mutation.
- Confirmation validates a complete searchable base profile before planning. Photo observations
  additionally require confirmed immutable photo evidence. Item update, query
  replacement and audit upsert share one transaction. The audit hash includes profile, reviewer and
  canonical queries plus photo evidence hash; timestamp is captured only on the first successful
  identity. Exact retries return without rewriting rows, while a historical snapshot that is not
  the current profile returns 409 instead of reporting stale state as current.
- Brand is treated as potentially own/private and omitted from searches by default. It appears only
  when `brandDemandSelected=true`, including when catalog notes mention the logo. Negative pocket
  evidence never generates a positive pocket query; no query includes sales/unit estimates.

## Independent review fixes

The independent reviewer reported six Important and two Minor findings. All were reproduced with
behavioral tests first (focused RED: 12 failed / 27 passed), then fixed (focused GREEN: 39/39):

- replaced bypassable blacklist-only validation with key-specific allowlists and exact catalog-brand
  matching;
- distinguished an identical current retry from `P1 -> P2 -> historical P1` and returns 409 for the
  latter;
- included planned queries and immutable photo evidence in the confirmation identity;
- required confirmed photo status/evidence whenever confirming photo observations;
- preserved negative pocket polarity and blocked private-brand leakage through catalog features;
- guaranteed three distinct fallbacks and enforced the exact decoded 12 MiB data-URL cap.

## Concerns

- Provider and Prisma/storage boundaries are exercised with strict behavioral doubles; no live AI,
  private storage object or production database was mutated.
- The JSON vision adapter intentionally fails closed on malformed/unsafe provider output. A provider
  outage therefore returns a fixed 502 from the suggestion action and leaves the profile untouched.
- The key-specific photo vocabulary is intentionally conservative. New safe visual phrasings should
  be added through a failing behavioral test instead of weakening the validation boundary.

## Official review fix — round 1/5

All seven Important findings and the deferred hash-validation Minor were reproduced and fixed
without schema expansion:

- `silhouette` is now the only canonical public/persisted observation key. Legacy provider-only
  `modeling` JSON is migrated at the parsing boundary and never returned or persisted.
- Suggestion returns the exact immutable `photoEvidenceHash`. Confirmation with photo observations
  requires that hash; a serializable transaction re-reads the latest confirmed evidence and returns
  409 without writes if crop A was superseded by crop B.
- Retry/history decisions no longer use the pre-transaction item. The Prisma interactive transaction
  runs with `isolationLevel: "Serializable"`, re-reads the current item, latest relevant evidence and
  current query rows, then compares the complete profile/query/photo identity before any mutation.
- Negative pocket evidence emits `sem bolso` literally in at least one query and never emits a
  standalone positive `bolso` term.
- Accent/Unicode-normalized catalog-brand token sequences are removed from garment, audience,
  fabric, features and the final query unless brand demand is explicitly selected.
- Sales/estimate/unit language and associated counts are stripped from every input-derived query
  component and the final normalized query path; catalog notes are not trusted implicitly.
- A known-brand logo observation is accepted only for `visible_detail`; it cannot bypass the
  key-specific allowlist for silhouette/length/neckline/waist/pocket.
- Catalog photo hashes must match lowercase SHA-256 before private-path interpolation, confirmation
  comparison or audit binding; malformed/traversal-shaped hashes fail closed.

### Review-fix TDD evidence

1. Focused review RED:
   `npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts`
   — exit 1, 14 failed / 36 passed. Failures covered all eight findings, including provider legacy
   migration, stale crop, in-transaction interleaving, current-query drift, Unicode brand fields,
   sales variants, wrong logo key and corrupt hashes.
2. Focused GREEN after minimal production fixes: the same command — exit 0, 2 files, 50/50 passed.
3. The first typecheck exposed only an incomplete test-double signature for Prisma transaction
   options (`TS2493`); the double was corrected to mirror the real two-argument API.
4. Typecheck and related regressions:
   `npx tsc --noEmit && npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts tests/opportunity-photo-route.test.ts tests/opportunity-storage.test.ts tests/opportunity-study-route.test.ts tests/opportunity-catalog.test.ts tests/opportunity-sampler.test.ts && git diff --check`
   — exit 0, typecheck/diff clean, 7 files and 131/131 tests passed.
5. Fresh full suite: `npm test` — exit 0, 107 files and 1049/1049 tests passed.

### Review-fix files

- `lib/opportunities/profile.ts`
- `lib/opportunities/query-planner.ts`
- `app/api/opportunities/items/[id]/profile/route.ts`
- `tests/opportunity-profile.test.ts`
- `tests/opportunity-query-planner.test.ts`

### Remaining concerns

- PostgreSQL serialization contention fails closed through the route's fixed 500 response; no stale
  profile/query state is reported as successful. The pilot is admin-only and low-contention, so an
  automatic transaction retry policy was not added outside the review scope.
- Tests cover Prisma/storage/provider boundaries with behavioral doubles; no live private object or
  production database was mutated.

## Official review fix — round 2/5

The three remaining Important planner/profile findings were fixed without broadening route or
schema scope:

- Profile merge/confirmation now tracks pocket polarity and rejects contradictory positive/negative
  observations in either order. The planner remains defensive for externally constructed profiles:
  it scans every pocket feature, makes any `sem bolso` evidence dominant, emits that literal phrase,
  and never emits a standalone positive `bolso` query for a negative profile.
- Search normalization canonicalizes curly/modifier apostrophes, quotes, hyphens, non-breaking
  hyphens, en/em dashes and Unicode minus signs before tokenization. Brand suppression therefore
  matches straight/curly apostrophe and dash/space variants across garment, audience, fabric,
  features and final queries.
- Metric sanitization now treats estimate, sales, revenue, billing, volume, order and unit vocabulary
  as fail-closed. When detected it removes the associated formatted counts (`10k`, numbers),
  magnitudes (`mil`, `milhao`), currency and monthly/daily/weekly/annual tokens. `addQuery` also has a
  final prohibited-metric postcondition and drops any residual unsafe candidate.

### Round-2 TDD evidence

1. The first focused RED exposed 7 failures / 53 passes, but two metric fixtures were hidden by the
   audience short path and did not prove sanitization. They were moved to `fabricLine` before any
   production edit.
2. Valid focused RED:
   `npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts`
   — exit 1, 9 failed / 51 passed. Failures covered both pocket orders, contradictory confirmation,
   Unicode apostrophe/dash brand leakage, and every required complete metric phrase.
3. Focused GREEN, same command — exit 0, 2 files and 60/60 tests passed.
4. Typecheck and relevant regressions:
   `npx tsc --noEmit && npx vitest run tests/opportunity-profile.test.ts tests/opportunity-query-planner.test.ts tests/opportunity-photo-route.test.ts tests/opportunity-storage.test.ts tests/opportunity-study-route.test.ts tests/opportunity-catalog.test.ts tests/opportunity-sampler.test.ts && git diff --check`
   — exit 0; typecheck/diff clean, 7 files and 141/141 tests passed.

### Round-2 files and concerns

- Changed only `lib/opportunities/profile.ts`, `lib/opportunities/query-planner.ts`, their two tests,
  and this required report.
- The safety vocabulary intentionally favors dropping a suspicious research fragment over emitting
  revenue/sales semantics. Expanding safe search language should remain test-driven.
- Full suite was not rerun in this round because the 141-test opportunity regression set covers the
  amended profile/planner and all adjacent catalog/photo/storage/study boundaries.
