# Task 1 — official Bling MCP OAuth

Implemented separate project-scoped OAuth registration/PKCE flow, AES-256-GCM credentials bound by AAD to project ID, stable AUTH_SECRET or BLING_MCP_ENCRYPTION_SECRET-derived key, Prisma model and additive migration. Never reads REST credentials.

Pending authorization binds state, initiating user, project via AAD and row key, redirect URI, public client, verifier and ten-minute expiry. State is consumed before token exchange under DB lease. CAS revision plus lease token fence callback/refresh/start saves; disconnect increments revision and clears lease, preventing stale callbacks/refreshes from restoring tokens. Existing authorized client remains usable while replacement authorization is pending. Refresh errors keep an explicitly reconnect-required connection instead of silently selecting REST.

Authorization requests only bling:read; rejects widened/empty/invalid explicit token scopes and non-Bearer tokens. Requests carry official resource. Static endpoints are fixed to the live-verified official issuer. Configured APP_BASE_URL must match request origin; production requires APP_BASE_URL. Network requests have 20s deadline and reject redirects. Credentials and raw upstream errors are never returned by routes. Callback validates existing session/current project via assistantRoute and redirects to a generic result.

## Verification

- RED: `npx vitest run tests/assistant-bling-mcp-auth.test.ts` after interface stubs: 4 tests failed with `Not implemented` (expected missing behavior). Initial missing-module run was corrected with stubs before the valid RED run.
- GREEN: `npx vitest run tests/assistant-bling-mcp-auth.test.ts tests/assistant-bling-mcp-routes.test.ts`: 15 tests passed, 2 files.
- `npx prisma generate`: Prisma Client 5.22.0 generated successfully; no DB connection or migration apply.
- `npx tsc --noEmit`: latest run clean (exit 0); earlier UI test diagnostic was fixed by its owner.
- Tests cover PKCE/read-only scope, ciphertext, user binding, expiry, replay, concurrent callback, ciphertext swapping, callback and refresh disconnect fencing, refresh rotation/failure, pending replacement client isolation, configured origin, route session/project checks, origin checks, cross-site OAuth navigation, safe callback errors.

No production migration or DB write was executed. Tests mock database and fetch. Parent reported applying additive migration only to explicitly verified local port54324 isolated database and performs live consent flow. Route tests were added after route wiring; OAuth service behavior had verified RED first. Vitest emits its pre-existing Vite CJS deprecation warning.

## Review follow-up — byte cap and scope evidence

OAuth response reader now checks declared Content-Length, counts actual streamed bytes (32768 maximum), cancels oversized responses before decoding/JSON parsing, and cancels pending reads on the same 20-second/caller AbortSignal deadline. Redirect rejection retained. Errors remain generic at public auth boundary.

Encrypted token payload now persists requestedScope=bling:read and grantedScope only when the token endpoint explicitly returns exact bling:read. Omitted scope is null, including refresh responses. Safe status exposes requestedScope, grantedScope, and authorizationScopeVerified. Legacy encrypted connections have unknown grant evidence and stay connected; no forced disconnect, live refresh, network call or migration was performed. Verification means provider response evidence, not a claim about the provider consent page or actual write authorization; the separate application read-only firewall is still necessary. Registration scopes/catalog visibility do not prove access-token grants.

RED: oversized-stream test failed on `canceled` false before helper; scope-evidence tests failed because status omitted fields. GREEN: `npx vitest run tests/assistant-bling-mcp-auth.test.ts tests/assistant-bling-mcp-routes.test.ts` => 20 passed. Tests include Content-Length rejection without reads, actual streamed excess cancellation, abort cancellation, explicit reported scope versus missing scope. `npx tsc --noEmit` currently reports only concurrently edited firewall tests passing unsupported schemas options (parent notified).

## Optional explicit MCP scope refresh

Added getOfficialBlingAccess(context, {forceRefresh:true}) for a later deliberate scope inspection/narrowing attempt. Default valid cached-token behavior remains unchanged. Forced refresh uses the same DB lease/CAS, only this project's official MCP refresh token/client, official token URL, resource and explicit bling:read scope; never REST. Explicit broader reported scopes are rejected and latch reconnect; omitted reported scope persists unknown. No live invocation performed, no endpoint/UI action added.

RED: two focused tests failed (returned cached `access` instead of forced token; wider-scope promise resolved instead of rejected). GREEN: auth+route suite 23 tests passed. `npx tsc --noEmit` currently blocked only by concurrent products test importing its not-yet-created module; no auth diagnostics.
