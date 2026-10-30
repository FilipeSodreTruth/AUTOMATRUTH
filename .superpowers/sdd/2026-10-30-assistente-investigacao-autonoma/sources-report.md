# Task 1 — Sources

Implemented sources.ts exact exported DatasetData / CollectInput contracts; explicit local project projection and safe canonical Bling projection; registry-derived strict filters and granted-scope capabilities; page/detail collection; bounded awaits and pinned access hash; response/ID validation and partial metadata; typed safe HTTP failures with bounded transient retries. Added official invoice emission date/status/type filters from cached OpenAPI. No business writes, primary.env access, migration, or real network calls.

RED: source module missing caused initial collection failure. Invoice filter test failed INVALID_ARGUMENT before schema addition. Stock and company tests failed INVALID_RESPONSE before adapting official ID contracts.
GREEN: sources 14 tests pass; existing readonly-tools 7 pass. TypeScript sources clean; concurrent agent test edits may have outstanding errors (reported to parent).

Limits: unsupported response structures fail safely; canonical projections intentionally omit absent properties. Financial categories and cash pagination remain explicitly unverifiable. Token binding is deliberately conservative across refreshes. Collection phase 55s plus at most 5s final account validation.

## Review corrections

RED: four new regressions failed for short-page limit truncation, singleton partial/error flags, detail partial/error flags, and empty company data. GREEN: all 18 source tests and 7 existing readonly-tools tests pass. `npx tsc --noEmit --pretty false` passes. Common response-envelope validation now applies to every mode, upstream partial signals prevent completion, and requested-limit truncation is checked before short-page completion. Empty company projections cannot become verified records. No extra network or business mutation used.

## Local catalog coverage

RED: local schema metadata omitted ncm/productType/categoryId. GREEN: added the three existing safe scalar fields to explicit Prisma selection, projection, and capability metadata; 19 source tests plus 7 readonly-tools tests pass, and TypeScript passes. ProductReview contains no scalar dimensions or weights, so none were invented or extracted from raw/enriched JSON fields.
