# Task 9 — Comparable curation and review API

## Status

Implemented with table-driven TDD. The classifier fails closed: explicit hard exclusions and unequivocal central-differentiator mismatches become `false`, only clear matches become `true`, and omitted or genuinely ambiguous evidence remains `null` with low confidence and a stable reason code.

## Rule table

| Evidence | Effective automatic decision | Stable reason |
|---|---:|---|
| Invalid/missing ML identity | `false` | `invalid_candidate_identity` |
| Missing, non-finite, zero or negative price | `false` | `invalid_price` |
| Exact kit/pack/lote/atacado token or explicit multiple units | `false` | `kit_or_wholesale` |
| Explicit used/seminovo/reconditioned condition | `false` | `wrong_condition` |
| One explicit incompatible garment family | `false` | `wrong_garment_type` |
| Explicit incompatible adult/child/baby or gender audience | `false` | `wrong_audience` |
| Explicit plus-versus-regular mismatch | `false` | `plus_size_mismatch` |
| Explicit opposite pocket/modeling/length/waist/neckline fact | `false` | `conflicting_differentiator` |
| Missing garment, audience, plus/regular, confirmed fabric, modeling or differentiator | `null` | specific `ambiguous_*` reason |
| Multiple garment families, simultaneous plus/regular, multiple signals on any central axis or conflicting weak fabric signals | `null` | specific `conflicting_*` reason |
| Contradictory/missing confirmed profile facts | `null` | `invalid_confirmed_profile` |
| Explicit matching garment, audience, size context and all confirmed central facts | `true` | `matching_garment` |

Normalization uses bounded NFKD text, Portuguese accent removal, Unicode punctuation folding, whitespace normalization and exact bounded tokens. It preserves negative phrases such as `sem bolso`, `não possui bolso` and `não tem bolso`. Exact tokens avoid the `kit`/`Kitten` trap. `G1`–`G5` and related grade tokens count as plus only after a garment family establishes apparel context. Omission never implies regular sizing.

Catalog garment/features are authoritative over photo observations for the same axis. Contradictory observations without an authoritative catalog fact fail closed. Confirmed fabric, modeling, length, waist, neckline, visible detail and full compound catalog notes must be explicit in the candidate before auto-inclusion. Brand is ignored unless `brandDemandSelected` is true. The classifier returns no score, demand, sales estimate or inferred popularity.

## API and audit design

- `GET /api/opportunities/items/:id/comparables` and `PATCH` require an authenticated admin, current project, the batch creator, `catalog_opportunity`, and a currently valid photo/profile/query prerequisite chain.
- GET returns candidate source/capture time, automatic decision, current manual decision and effective decision. Manual wins. Raw data is omitted by default and only returned for `?includeRawData=true`, after size bounding, JSON parsing and sensitive/sales-field sanitization.
- PATCH accepts exactly `{ comparableId, included, reason }`; `included` must be boolean and the normalized pt-BR reason must be bounded and contain at least three meaningful words. Unknown keys are rejected.
- The server owns reviewer email and timestamp. The update runs at `Serializable` isolation and uses a compare-and-swap `updateMany` over the exact prior review fields, so a concurrent change returns `409` instead of losing a review.
- Each real transition records immutable `SourcingEvidence` with `source="catalog"` only for schema compatibility, the exact contract key `evidenceKey="comparable-review:<id>"`, and `evidenceType="manual_comparable_review"` to make its audit meaning explicit. The payload preserves exact raw candidate identity plus complete prior/new decision, confidence, reason, reviewer and time.
- `contentHash` hashes the transition payload, including authoritative review time. Existing `(batchId,evidenceKey,contentHash)` uniqueness therefore permits change/revert history without a schema change. A sequential exact retry is detected from the complete current manual row and creates neither an update nor another event.
- PATCH changes decision fields only. It cannot overwrite candidate identity, `rawData`, source capture or `capturedAt`; Task 8 capture already leaves every row with `reviewedAt` untouched.

## TDD evidence

1. Initial RED: `npx vitest run tests/opportunity-comparables.test.ts` — failed because `@/lib/opportunities/comparables` did not exist.
2. First GREEN: same command — 27/27 passed.
3. Conservative gap RED: same command — 4 expected failures for negative polarity, missing confirmed fabric and missing/conflicting modeling.
4. Audit-identity RED: same command — 1 expected failure because prior/new confidence was absent from the immutable audit payload.
5. Review-gap RED: same focused command — 6 expected failures for catalog precedence, ignored central axes, plus/regular conflict and `calca legging` hierarchy.
6. Compound catalog-note RED: same focused command — 1 expected failure proving that recognizing one axis must not discard the rest of the catalog fact.
7. Garment-boundary RED: same focused command — 1 expected failure distinguishing adjacent `calca legging` from two separate garments `calca e legging`.
8. Final focused integration + typecheck: `npx vitest run tests/opportunity-comparables.test.ts tests/opportunity-browser-capture.test.ts && npx tsc --noEmit` — 72/72 passed; TypeScript exited 0.
9. Full suite: `npx vitest run` — 113 files, 1,253 tests passed.
10. Official review fix RED: `npx vitest run tests/opportunity-comparables.test.ts` — 6 expected failures: five explicit central-differentiator conflicts still returned `null`, and the audit key still used `manual_comparable_review:c1`.
11. Official review fix GREEN: same focused command — 43/43 passed.
12. Official review relevant regression + typecheck: `npx vitest run tests/opportunity-comparables.test.ts tests/opportunity-browser-capture.test.ts && npx tsc --noEmit` — 75/75 passed; TypeScript exited 0.
13. Official review round 2 RED: `npx vitest run tests/opportunity-comparables.test.ts` — 1 expected failure: simultaneous `modelagem ajustada e solta` returned `false/high` instead of pending `null/low`.
14. Official review round 2 GREEN: same focused command — 44/44 passed.
15. Official review round 2 relevant regression + typecheck: `npx vitest run tests/opportunity-comparables.test.ts tests/opportunity-browser-capture.test.ts && npx tsc --noEmit` — 76/76 passed; TypeScript exited 0.
16. Official review round 3 RED: `npx vitest run tests/opportunity-comparables.test.ts` — 4 expected failures: internally contradictory pocket, waist, length and neckline signals collapsed to inclusion or exclusion instead of pending review.
17. Official review round 3 GREEN: same focused command — 48/48 passed.
18. Official review round 3 relevant regression + typecheck: `npx vitest run tests/opportunity-comparables.test.ts tests/opportunity-browser-capture.test.ts && npx tsc --noEmit` — 80/80 passed; TypeScript exited 0.

The only emitted warning was Vite's existing CJS Node API deprecation warning. Existing tests intentionally log handled failure-path diagnostics to stderr.

## Files

- `lib/opportunities/comparables.ts` — deterministic conservative classifier and structured reason contract.
- `app/api/opportunities/items/[id]/comparables/route.ts` — scoped GET/PATCH, safe response shaping, concurrency control and immutable audit history.
- `tests/opportunity-comparables.test.ts` — 48 real-behavior classifier/API/audit tests.
- `.superpowers/sdd/2026-07-31-oportunidades-catalogo-fisico-mercado-livre/task-9-report.md` — this report.

## Self-review

- Checked every binding hard exclusion and ambiguity route against a literal expected decision.
- Checked substring and polarity mutations, catalog/photo contradiction, fabric/modeling omission, plus sizing context and brand non-rule.
- Checked authorization/scope/prerequisite gates, unknown PATCH keys, authoritative reviewer/time, exact retry, revert event, concurrent lost-update defense and candidate immutability.
- Checked default raw-data non-disclosure and explicit sanitized access.
- Independent internal code review found three conservative-rule gaps and two boundary regressions; all were resolved through additional RED→GREEN cycles. The final follow-up reported no remaining Critical/Important finding.
- `git diff --check` passed before the full suite; no schema or migration change was needed.

## Concerns

- `SourcingComparable` has no explicit source column. The API first honors an immutable `rawData.source` marker and otherwise deterministically derives `public_page` from `queryId` or `ml_official` from an official product identity. A future schema change could make this provenance first-class, but is not required for Task 9.
- The rule vocabulary is intentionally bounded and conservative. New garment/fabric/modeling terms remain pending review rather than being guessed or silently excluded.
