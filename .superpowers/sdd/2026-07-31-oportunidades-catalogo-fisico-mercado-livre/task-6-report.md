# Task 6 Report — Official Mercado Livre evidence collector

## Status

Implemented an injected, MLB-only official evidence collector and immutable evidence snapshot
store. The collector records category discovery and leaf validation, mixed highlights, resolvable
PRODUCT/USER_PRODUCT details, ITEM rows without invented detail, and weekly trends. HTTP/auth/rate
limit/schema/timeout/body-format failures remain explicit evidence availability states; partial
results are retained and never converted to zero demand. The normalized contract and persistence
boundary remove/reject forbidden sales-estimate fields and authentication material.

## Official documentation verified on 2026-08-01

- Category predictor and category detail:
  https://developers.mercadolivre.com.br/pt_br/categorizacao-de-produtos
  (updated 2025-12-29). Documents `GET /sites/{SITE_ID}/domain_discovery/search?q=...`, recommends
  `limit=3`, says the first suggestion is highest probability, and documents
  `GET /categories/{CATEGORY_ID}`. Examples send `Authorization: Bearer $ACCESS_TOKEN`.
- Domain/category tree:
  https://developers.mercadolivre.com.br/pt_br/categorias-e-publicacoes
  (updated 2025-12-30). Confirms site/category identifiers and bearer-authenticated category reads.
- Highlights:
  https://developers.mercadolivre.com.br/pt_br/gerenciamento-perguntas-respostas/mais-vendidos-no-mercado-livre
  (updated 2026-06-22). Documents `GET /highlights/{SITE_ID}/category/{CATEGORY_ID}`, up to 20 rows,
  bearer auth, 401 without a valid token, and the mixed `ITEM | PRODUCT | USER_PRODUCT` contract.
- Trends:
  https://developers.mercadolivre.com.br/pt_br/relatorios-de-faturamento/tendencias
  (updated 2025-05-27). Documents `GET /trends/{SITE_ID}/{CATEGORY_ID}`, bearer auth, weekly updates,
  and 50 positions split as first 10 growing, next 20 desired, last 20 popular.
- Catalog product detail:
  https://developers.mercadolivre.com.br/buscador-de-produtos
  (updated 2025-12-29). Documents bearer-authenticated `GET /products/{PRODUCT_ID}` and its product
  detail fields.
- User Products:
  https://developers.mercadolivre.com.br/pt_br/envio-personalizado/user-products
  (updated 2026-06-17). Defines User Product and references `GET /user-products/{USER_PRODUCT_ID}`
  to obtain its family.

### Endpoint/auth matrix

| Adapter | Official endpoint | Auth used | Notes |
| --- | --- | --- | --- |
| Discovery/predictor | `/sites/MLB/domain_discovery/search?q=...&limit=3` | Bearer | At most five planned queries |
| Leaf detail | `/categories/{MLB_CATEGORY_ID}` | Bearer | Rejects cross-site, path mismatch, and provided non-empty children |
| Highlights | `/highlights/MLB/category/{MLB_CATEGORY_ID}` | Bearer | At most 20 mixed rows |
| Trends | `/trends/MLB/{MLB_CATEGORY_ID}` | Bearer | At most 50; explicit rank/index wins over array order |
| Product detail | `/products/{PRODUCT_ID}` | Bearer | Only PRODUCT highlight rows |
| User Product detail | `/user-products/{USER_PRODUCT_ID}` | Bearer | Only USER_PRODUCT rows; unavailable detail preserves highlight |

No endpoint/type contradiction with the brief was found. One documentation nuance: the current User
Products FAQ names the GET resource but does not repeat a curl/auth example on that page. The adapter
uses the existing authenticated `meliFetch` convention (`auth: true`) consistently with the other
official evidence endpoints. No credentialed or mutating live call was made.

## TDD evidence

1. Initial RED:
   `npx vitest run tests/opportunity-ml-official.test.ts` — exit 1; suite could not resolve the two
   missing Task 6 modules, exactly the intended missing-feature failure.
2. First implementation run — 7/9 passed; two failures correctly exposed an evidence-key validator
   that rejected uppercase official MLB identifiers. Minimal validator fix produced 9/9 plus clean
   typecheck.
3. Self-review RED — 5 failed / 9 passed after adding malformed-success trends and direct forbidden
   sales-field persistence cases. Minimal fixes marked schema drift and rejected forbidden fields.
4. Cross-item identity RED:
   `npx vitest run tests/opportunity-ml-official.test.ts -t "nao colapsa"` — exit 1; identical payload
   for item 2 incorrectly reused item 1's ID. The canonical identity now includes item/query linkage.
5. Required focused GREEN:
   `npx vitest run tests/opportunity-ml-official.test.ts tests/ranking-opportunity-route.test.ts && npx tsc --noEmit && git diff --check`
   — exit 0; 2 files, 16/16 tests, typecheck and diff check clean.
6. Full suite once after final fixes: `npm test` — exit 0; 108 files and 1074/1074 tests passed.

## Files

- `lib/opportunities/ml-official.ts` — explicit bounded endpoint adapters, validation, normalization,
  freshness and availability metadata.
- `lib/opportunities/evidence-store.ts` — canonical JSON, credential/sales-field rejection, official
  URL/key/source validation, SHA-256 identity and atomic no-update upsert.
- `tests/opportunity-ml-official.test.ts` — official fixtures and success, partial failure, schema
  drift, bounds, timeout, rank mapping, safety and immutability/idempotency coverage.

## Initial self-review (historical; superseded where review-fix sections differ)

This section records the state of the initial Task 6 commit. The review-fix sections below are the
authoritative current behavior.

- Only MLB category IDs and a matching leaf path are accepted when official fields are present;
  divergent predictors remain `ambiguous` and stop dependent calls.
- Every provider record carries source endpoint/URL, capture time, stale time, refresh policy,
  availability, status and a bounded scrubbed raw payload. Trends use exactly 0–9/10–29/30–49 and
  expire seven days after capture; other evidence declares `next_run` refresh.
- Success bodies are recursively stripped of credentials and forbidden sales fields. Error bodies
  expose only safe provider error identifiers, never provider messages or HTML. Persistence rejects
  credentials/auth headers and forbidden sales fields even if called outside the collector.
- Fan-out is capped at five predictor calls, twenty highlights/details, fifty trends and four
  concurrent detail calls. Calls have a bounded wait and parsed bodies have a 512 KiB default cap.
- Persistence hashes canonical source/key/item/query/URL/payload identity. Exact retries preserve the
  first immutable row; changed payload or a different item/query creates a new row; `update` is empty.

## Initial concerns (historical; resolved/superseded by review round 1)

The transport limitation below described the initial `7092d88` implementation and no longer
applies to the current adapter. The USER_PRODUCT access caveat remains applicable.

- The injected `meliFetch` contract returns an already parsed body, so the collector enforces its
  byte cap after parsing and its timeout bounds the collector wait but cannot abort an underlying
  legacy `meliFetch` request. Transport retries/concurrency/auth remain owned by the existing
  `meli-client`; changing that legacy behavior was outside Task 6.
- USER_PRODUCT detail availability can depend on technical-account access. A 403/404 is recorded on
  that detail while the official highlight row remains usable and auditable.

## Official review fix — round 1/5

Historical review record: round 2 below supersedes the round-1 claims about semantic attributes,
credential-alias completeness and abortable retry waits.

### Findings addressed

- Category confirmation now requires both official leaf fields. Missing or malformed
  `path_from_root` / `children_categories` is `schema_drift`; a mismatched terminal path or any
  child is `invalid_category`. Dependent calls stop in either case.
- Successful nested payloads are semantically validated. Type-specific highlight IDs, positions,
  trend URLs/ranks/keywords and detail IDs/meaningful fields are checked. Mixed arrays retain valid
  rows as `partial` with indexed diagnostics; wholly malformed non-empty arrays and ID-only product
  details are `schema_drift`.
- Collector and direct persistence now share recursive credential detection/sanitization in
  `evidence-safety.ts`. It covers normalized compound variants such as `api_key`, `id_token`,
  `client_assertion`, prefixed `X-API-Key`, nested auth headers and value-bearing generic
  `token`/`secret`/`key`, without rejecting domain fields such as `evidenceKey` or `contentHash`.
- Timeout and body limits are transport-aware. Every injected call receives an abort signal and a
  pre-parse byte ceiling; the collector aborts at timeout, rejects overrides above 30 seconds / 1
  MiB, and the backwards-compatible `meliFetch` adapter refuses oversized `Content-Length` before
  reading and cancels chunked bodies once actual bytes cross the ceiling.

### Review TDD and verification evidence

1. Review RED: `npx vitest run tests/opportunity-ml-official.test.ts` — exit 1; 20 failed / 15
   passed. Failures covered all four findings: incomplete leaf fields, mixed/wholly malformed nested
   successes, ID-only details, credential variants, absent abort/adapter limits and pre-parse body
   enforcement.
2. Additional credential RED: focused `prefixed API key header|bytes reais` run — prefixed
   `X-API-Key` incorrectly persisted while the chunked-byte limit already passed. Strong normalized
   credential suffix detection fixed the remaining case.
3. Queue-cancellation RED: focused `sinal ja foi cancelado` run failed because a pre-aborted request
   still reached the adapter. The shared concurrency queue now removes canceled waiters and a
   pre-aborted request returns without touching the network.
4. Focused GREEN plus static checks:
   `npx vitest run tests/opportunity-ml-official.test.ts && npx tsc --noEmit --pretty false && git diff --check`
   — exit 0; 38/38 tests passed, typecheck and diff check clean.
5. Final full regression: `npm test -- --run` — exit 0; 108/108 test files and 1097/1097 tests
   passed.

### Remaining concerns

- `meliFetch` keeps its existing retry/concurrency behavior for callers that omit the new optional
  `signal` and `maxResponseBytes` fields. Task 6 supplies both, so queued requests, in-flight fetches
  and body streams are cancellable, and response bytes are bounded before parsing.
- PRODUCT and USER_PRODUCT semantic detail fields remain deliberately minimal and fail closed.
  Provider access failures still preserve the independently valid highlight row and its explicit
  detail availability.

## Official review fix — round 2/5

### Findings addressed

- PRODUCT and USER_PRODUCT detail now accepts `attributes` as semantic evidence only when at least
  one attribute object contains a meaningful `id`, `name`, `value`, `value_id` or `value_name`.
  Empty arrays and arrays of empty objects are `schema_drift`; retained name/family/domain fields
  and validated non-empty attributes remain available.
- Highlight positions are restricted to the documented 1–20 range. Values 0, 21 and arbitrarily
  large positions produce indexed `invalid_position` diagnostics while positions 1 and 20 remain.
- Credential safety is path-aware. Common auth aliases (`X-Auth-Token`, `oauth_token`,
  `bearer_token`, `session_token`, `auth_token`), proxy authorization and non-empty authentication
  containers are rejected/scrubbed. Legitimate `evidenceKey`, `contentHash`, and `key` fields inside
  category/query domain objects are preserved.
- All network-error backoff and `Retry-After` waits are abortable and clear their timers. Signal
  checks cover queue acquisition, token lookup/refresh waiting, retries, response reads and audit
  waiting. An aborted retry releases its global concurrency slot immediately and does not start the
  next provider attempt; a canceled caller waiting on the single-flight refresh also releases its
  slot and never starts its data request.

### Review TDD and verification evidence

1. Round-2 RED: `npx vitest run tests/opportunity-ml-official.test.ts --testTimeout=1500` — exit 1;
   11 failed / 38 passed. Failures reproduced both malformed attribute cases, out-of-range
   positions, six credential aliases/containers, the false positive for legitimate query/category
   keys, a second fetch after aborting backoff, and a timed-out Retry-After queue.
2. Item-level GREEN runs: semantic/position 3/3; collector/credential path safety 8/8; retry,
   Retry-After queue release and token-refresh waiting 3/3.
3. Focused GREEN: `npx vitest run tests/opportunity-ml-official.test.ts --testTimeout=3000` — exit 0;
   50/50 passed.
4. Typecheck: `npx tsc --noEmit --pretty false` — exit 0.
5. Relevant Mercado Livre/opportunity regressions: nine test files covering pricing integration,
   category/pricing consumers, opportunity study/storage and ranking — exit 0; 126/126 passed.
6. Full regression: `npm test -- --run` — exit 0; 108/108 test files and 1109/1109 tests passed.

### Remaining concerns

- OAuth refresh remains intentionally single-flight because the Mercado Livre refresh token is
  single-use. An individual canceled consumer stops waiting and releases its ML concurrency slot;
  the shared refresh operation is allowed to finish for other/current consumers instead of being
  canceled out from under them.
- The collector still records provider 403/404 detail availability without discarding an otherwise
  valid official highlight row.
