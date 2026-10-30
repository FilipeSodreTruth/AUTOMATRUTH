# Task 1 — Sources

Implemented sources.ts exact exported DatasetData / CollectInput contracts; explicit local project projection and safe canonical Bling projection; registry-derived strict filters and granted-scope capabilities; page/detail collection; bounded awaits and pinned access hash; response/ID validation and partial metadata; typed safe HTTP failures with bounded transient retries. Added official invoice emission date/status/type filters from cached OpenAPI. No business writes, primary.env access, migration, or real network calls.

RED: source module missing caused initial collection failure. Invoice filter test failed INVALID_ARGUMENT before schema addition. Stock and company tests failed INVALID_RESPONSE before adapting official ID contracts.
GREEN: sources 14 tests pass; existing readonly-tools 7 pass. TypeScript sources clean; concurrent agent test edits may have outstanding errors (reported to parent).

Limits: unsupported response structures fail safely; canonical projections intentionally omit absent properties. Financial categories and cash pagination remain explicitly unverifiable. Token binding is deliberately conservative across refreshes. Collection phase 55s plus at most 5s final account validation.

## Review corrections

RED: four new regressions failed for short-page limit truncation, singleton partial/error flags, detail partial/error flags, and empty company data. GREEN: all 18 source tests and 7 existing readonly-tools tests pass. `npx tsc --noEmit --pretty false` passes. Common response-envelope validation now applies to every mode, upstream partial signals prevent completion, and requested-limit truncation is checked before short-page completion. Empty company projections cannot become verified records. No extra network or business mutation used.

## Local catalog coverage

RED: local schema metadata omitted ncm/productType/categoryId. GREEN: added the three existing safe scalar fields to explicit Prisma selection, projection, and capability metadata; 19 source tests plus 7 readonly-tools tests pass, and TypeScript passes. ProductReview contains no scalar dimensions or weights, so none were invented or extracted from raw/enriched JSON fields.

## Identity loss and retained data bounds

RED: disconnected/missing identity returned permission error, and local/remote oversized strings remained unbounded. GREEN: disconnected/unconfigured status or missing token now raises ACCOUNT_CHANGED (scope denial remains PERMISSION_DENIED), allowing workspace invalidation. All retained scalar strings cap at 4,000 characters and projected row bytes cap at 8 MiB per dataset. Clipped fields/dropped rows warn and force complete:false. Source suite 23 tests plus 7 readonly-tools tests pass; TypeScript passes. Byte accounting bounds retained row payload (array delimiters add negligible overhead).

## Authentication failure invalidation

RED: HTTP 401/403 returned SOURCE_UNAVAILABLE and throwing identity getters exposed a raw reconnect error. GREEN: authentication HTTP failures now immediately raise safe ACCOUNT_CHANGED without retries; both initial/final access getter failures are safely reclassified ACCOUNT_CHANGED while active aborts retain their abort reason. Source suite 25 tests plus 7 readonly-tools tests pass; TypeScript passes. No real calls.

## Filter semantics and effective scope

RED: product filter descriptions/default metadata were absent. GREEN: official cached /produtos descriptions now explain criterion 1 Últimos incluídos, 2 Ativos, 3 Inativos, 4 Excluídos, 5 Todos and each T/P/S/E/PS/C/V type. Discovery exposes known defaults criterio=1/tipo=T. Collection sends and records those effective defaults, preserving explicit overrides; scope includes known effective default states and requested row limit. No defaults inferred for other resources. Source suite 26 tests plus 7 readonly-tools tests and TypeScript pass.

## Detail cardinality

RED: variations discovery omitted parent-ID meaning and child cardinality; detail collection assumed returned ID matched parent. GREEN: registry now declares children cardinality and parent-ID semantics for product variations. Collector validates/project child arrays, preserves ordinary detail ID matching and all partial/byte/duplicate/account protections, and applies requested row limit to detail rows. Source suite 27 tests plus 7 readonly-tools tests and TypeScript pass. No real API calls.

## Evidence-based HTTP 403 classification

The parent controller's read-only probe observed successful product list/detail alongside a forbidden variations endpoint with the same valid account grants. Revised generic classification: 401 still invalidates; 403 does not retry and checks status plus exact pinned token under the remaining collection deadline. Configured/connected and unchanged token produces safe resource PERMISSION_DENIED, enabling another permitted read resource in the same account; identity mismatch/loss/check failure produces ACCOUNT_CHANGED. No endpoint fallback or scope broadening. Reviewer investigation_review independently agreed with this distinction and required bounded checks. RED: new same-identity 403 regression failed ACCOUNT_CHANGED. GREEN: 28 source +7 readonly-tools tests pass and TypeScript passes; changed-token 403 and 401 retain invalidation behavior.
