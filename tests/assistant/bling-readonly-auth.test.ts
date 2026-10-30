import { beforeEach, expect, test, vi } from 'vitest';
const memory = vi.hoisted(() => ({ rows: new Map<string, any>() }));
vi.mock('@/lib/prisma', () => ({ prisma: { projectBlingReadonlyConnection: {
            findUnique: async ({ where }: any) => memory.rows.get(where.projectId) ?? null,
            upsert: async ({ where, create }: any) => { if (!memory.rows.has(where.projectId))
                memory.rows.set(where.projectId, { ...create }); return memory.rows.get(where.projectId); },
            updateMany: async ({ where, data }: any) => { const r = memory.rows.get(where.projectId); if (!r || (where.revision !== undefined && r.revision !== where.revision) || (where.lockToken !== undefined && r.lockToken !== where.lockToken) || (where.OR && !(r.lockToken === null || r.lockExpiresAt < new Date())))
                return { count: 0 }; for (const [k, v] of Object.entries(data))
                r[k] = k === 'revision' ? r[k] + (v as any).increment : v; return { count: 1 }; }
        } } }));
import { startReadonlyBlingConnection as start, finishReadonlyBlingConnection as finish, getReadonlyBlingAccess as access, disconnectReadonlyBling as disconnect, getReadonlyBlingStatus as status, configureReadonlyBling as configure } from '@/lib/assistant/bling-readonly/auth';
const context = { projectId: 'p1', userId: 'u1' }, origin = 'http://localhost:3002';
let requests: Array<{
    url: string;
    body: any;
}>;
beforeEach(async () => { memory.rows.clear(); process.env.AUTH_SECRET = 'test-secret-only'; delete process.env.APP_BASE_URL; requests = []; vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => { const body = init?.body instanceof URLSearchParams ? Object.fromEntries(init.body) : JSON.parse(init?.body || '{}'); requests.push({ url: String(url), body }); return Response.json(String(url).endsWith('/register') ? { client_id: 'client' } : { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, scope: '98309', token_type: 'Bearer' }); })); await configure(context, { clientId: 'client', clientSecret: 'private-secret' }); });
async function input() { const { authorizationUrl } = await start(context, origin); return { state: new URL(authorizationUrl).searchParams.get('state')!, code: 'code', origin }; }
test('safe independent configuration and fixed callback', async () => { const { authorizationUrl } = await start(context, origin); const u = new URL(authorizationUrl); expect(u.origin).toBe('https://www.bling.com.br'); expect(u.searchParams.get('redirect_uri')).toBe(origin + '/api/assistant/bling-readonly/callback'); expect(u.searchParams.get('state')).toMatch(/^p1\./); expect(await status(context)).toEqual({ configured: true, connected: false, needsReconnect: false, connectedAt: null, grantedScopes: [] }); expect(memory.rows.get('p1').credentials).not.toContain('private-secret'); });
test('valid grant is accepted, Basic authentication used, callback cannot replay', async () => { const i = await input(); await finish(context, i); expect(await access(context)).toBe('access'); expect((await status(context)).grantedScopes).toEqual(['98309']); await expect(finish(context, i)).rejects.toThrow(); });
test('nova autorização aceita menos áreas e substitui o conjunto anterior',async()=>{
    vi.stubGlobal('fetch',async()=>Response.json({access_token:'first',refresh_token:'refresh',expires_in:3600,token_type:'Bearer',scope:'98309 98310 107041'}));
    await finish(context,await input());
    expect((await status(context)).grantedScopes).toContain('107041');
    vi.stubGlobal('fetch',async()=>Response.json({access_token:'reduced',refresh_token:'refresh2',expires_in:3600,token_type:'Bearer',scope:'98309 98310'}));
    await finish(context,await input());
    expect((await status(context)).grantedScopes).toEqual(['98309','98310']);
    expect(await access(context)).toBe('reduced');
});
test('status informa callback canônico sem expor credenciais',async()=>{
    process.env.APP_BASE_URL='https://automatruth.truthcommerce.com.br';
    const result=await status(context);
    expect(result.redirectUri).toBe('https://automatruth.truthcommerce.com.br/api/assistant/bling-readonly/callback');
    expect(JSON.stringify(result)).not.toContain('private-secret');
});
test.each([undefined, '318257556', '98309 318257556'])('rejects missing or unsafe grant %s', async (scope) => { const i = await input(); vi.stubGlobal('fetch', async () => Response.json({ access_token: 'bad', expires_in: 3600, token_type: 'Bearer', scope })); await expect(finish(context, i)).rejects.toThrow(); expect(await access(context)).toBe(null); await expect(finish(context, i)).rejects.toThrow(); });
test('state rejects wrong user and project before network', async () => { const i = await input(); await expect(finish({ ...context, userId: 'wrong' }, i)).rejects.toThrow(); await expect(finish({ ...context, projectId: 'wrong' }, i)).rejects.toThrow(); expect(requests).toHaveLength(0); await finish(context, i); });
test('disconnect fences pending refresh', async () => { const i = await input(); await finish(context, i); const now = Date.now(); const spy = vi.spyOn(Date, 'now').mockReturnValue(now + 3600001); let release: any; vi.stubGlobal('fetch', () => new Promise(r => release = r)); const pending = access(context); while (!release)
    await new Promise(r => setTimeout(r, 0)); await disconnect(context); release(Response.json({ access_token: 'stale', scope: '98309', expires_in: 3600, token_type: 'Bearer' })); await expect(pending).rejects.toThrow(); expect(await access(context)).toBe(null); expect((await status(context)).configured).toBe(true); spy.mockRestore(); });
test('refresh missing scope latches reconnect', async () => { const i = await input(); await finish(context, i); const spy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3600001); vi.stubGlobal('fetch', async () => Response.json({ access_token: 'bad', expires_in: 3600, token_type: 'Bearer' })); await expect(access(context)).rejects.toThrow(); expect((await status(context)).needsReconnect).toBe(true); spy.mockRestore(); });
test('reconfiguration fences pending callback and clears authorization', async () => { const i = await input(); let release: any; vi.stubGlobal('fetch', () => new Promise(r => release = r)); const pending = finish(context, i); while (!release)
    await new Promise(r => setTimeout(r, 0)); await configure(context, { clientId: 'other', clientSecret: 'other-secret' }); release(Response.json({ access_token: 'stale', scope: '98309', expires_in: 3600, token_type: 'Bearer' })); await expect(pending).rejects.toThrow(); expect(await access(context)).toBe(null); });
test('token exchange sends Basic credentials only to fixed OAuth endpoint', async () => { const i = await input(); let seen: any; vi.stubGlobal('fetch', async (url: any, init: any) => { seen = { url, init }; return Response.json({ access_token: 'access', scope: '98309', expires_in: 3600, token_type: 'Bearer' }); }); await finish(context, i); expect(seen.url).toBe('https://www.bling.com.br/Api/v3/oauth/token'); expect(seen.init.method).toBe('POST'); expect(seen.init.redirect).toBe('error'); expect(seen.init.headers.authorization).toBe('Basic ' + Buffer.from('client:private-secret').toString('base64')); expect(Object.fromEntries(seen.init.body)).toEqual({ grant_type: 'authorization_code', code: 'code', redirect_uri: origin + '/api/assistant/bling-readonly/callback' }); });
test('two concurrent callbacks exchange once', async () => { const i = await input(); const results = await Promise.allSettled([finish(context, i), finish(context, i)]); expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1); expect(requests).toHaveLength(1); });
test('expired state and untrusted origin cannot exchange', async () => { process.env.APP_BASE_URL = 'https://app.example.test'; await expect(start(context, origin)).rejects.toThrow(); delete process.env.APP_BASE_URL; const i = await input(); const spy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 600001); await expect(finish(context, i)).rejects.toThrow(); expect(requests).toHaveLength(0); spy.mockRestore(); });
test('ciphertext cannot move across projects', async () => { memory.rows.set('p2', { ...memory.rows.get('p1'), projectId: 'p2' }); await expect(status({ ...context, projectId: 'p2' })).rejects.toThrow(); });
test('all seventeen scopes are allowed exclusively as explicit scope IDs', async () => { const { READONLY_BLING_SCOPES, validateReadonlyScopes } = await import('@/lib/assistant/bling-readonly/scopes'); const ids = Object.keys(READONLY_BLING_SCOPES); expect(ids).toHaveLength(17); expect(validateReadonlyScopes(ids.join(' '))).toEqual(ids); for (const value of [null, [], ['98309'], 98309, '', 'bling:read', '98309,98314', '__proto__'])
    expect(() => validateReadonlyScopes(value)).toThrow(); });

test('five concurrent expiring-token readers share one refresh exchange', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ access_token: 'access', refresh_token: 'refresh', scope: '98309', expires_in: 1, token_type: 'Bearer' }));
    await finish(context, await input());
    let release!: (value: Response) => void;
    const exchange = vi.fn(() => new Promise<Response>(resolve => { release = resolve; }));
    vi.stubGlobal('fetch', exchange);
    const first = access(context);
    while (!release) await new Promise(resolve => setTimeout(resolve, 0));
    const results = Promise.allSettled([first, ...Array.from({ length: 4 }, () => access(context))]);
    await new Promise(resolve => setTimeout(resolve, 10));
    release(Response.json({ access_token: 'renewed', refresh_token: 'rotated', scope: '98309', expires_in: 3600, token_type: 'Bearer' }));
    expect(await results).toEqual(Array.from({ length: 5 }, () => ({ status: 'fulfilled', value: 'renewed' })));
    expect(exchange).toHaveBeenCalledTimes(1);
});

async function holdRefresh() {
    await finish(context, await input());
    let release!: (value: Response) => void;
    const exchange = vi.fn(() => new Promise<Response>(resolve => { release = resolve; }));
    vi.stubGlobal('fetch', exchange);
    const first = access(context, { forceRefresh: true });
    const firstResult = Promise.allSettled([first]);
    while (!release) await new Promise(resolve => setTimeout(resolve, 0));
    return { release: (response: Response) => release(response), exchange, firstResult };
}
const renewed = () => Response.json({ access_token: 'renewed', refresh_token: 'rotated', scope: '98309', expires_in: 3600, token_type: 'Bearer' });

test.each(['disconnect', 'reconfigure', 'replace-account'] as const)('waiting reader fails closed after %s', async (change) => {
    const held = await holdRefresh();
    const waiter = Promise.allSettled([access(context, { forceRefresh: true })]);
    await new Promise(resolve => setTimeout(resolve, 10));
    if (change === 'disconnect') await disconnect(context);
    else await configure(context, { clientId: 'replacement', clientSecret: 'replacement-secret' });
    if (change === 'replace-account') {
        vi.stubGlobal('fetch', async () => Response.json({ access_token: 'replacement-account-token', refresh_token: 'new-refresh', scope: '98309', expires_in: 3600, token_type: 'Bearer' }));
        await finish(context, await input());
    }
    held.release(renewed());
    expect((await held.firstResult)[0].status).toBe('rejected');
    expect((await waiter)[0].status).toBe('rejected');
    expect(held.exchange).toHaveBeenCalledTimes(1);
    expect(await access(context)).toBe(change === 'replace-account' ? 'replacement-account-token' : null);
});

test('waiting reader respects cancellation without invalidating owner refresh', async () => {
    const held = await holdRefresh();
    const controller = new AbortController();
    const waiter = Promise.allSettled([access(context, { forceRefresh: true, signal: controller.signal })]);
    await new Promise(resolve => setTimeout(resolve, 10));
    controller.abort();
    expect((await waiter)[0].status).toBe('rejected');
    held.release(renewed());
    expect(await held.firstResult).toEqual([{ status: 'fulfilled', value: 'renewed' }]);
    expect(await access(context)).toBe('renewed');
    expect(held.exchange).toHaveBeenCalledTimes(1);
});

test('waiting reader respects its deadline while refresh remains pending', async () => {
    const held = await holdRefresh();
    await expect(access(context, { forceRefresh: true, signal: AbortSignal.timeout(10) })).rejects.toThrow('Conexão de consulta');
    held.release(renewed());
    expect(await held.firstResult).toEqual([{ status: 'fulfilled', value: 'renewed' }]);
    expect(held.exchange).toHaveBeenCalledTimes(1);
});

test.each([400, 401, 403])('revoked/unauthorized refresh %s fails both readers and latches reconnect', async (httpStatus) => {
    const held = await holdRefresh();
    const waiter = Promise.allSettled([access(context, { forceRefresh: true })]);
    await new Promise(resolve => setTimeout(resolve, 10));
    held.release(Response.json({ error: 'invalid_grant', error_description: 'sensitive-upstream-detail' }, { status: httpStatus }));
    for (const result of [...await held.firstResult, ...await waiter]) {
        expect(result.status).toBe('rejected');
        if (result.status === 'rejected') expect(result.reason.message).toBe('Conexão de consulta do Bling indisponível. Conecte novamente.');
    }
    expect((await status(context)).needsReconnect).toBe(true);
    await expect(access(context)).rejects.toThrow();
    expect(held.exchange).toHaveBeenCalledTimes(1);
});

test('OAuth refresh deadline fails safely and requires reconnect', async () => {
    await finish(context, await input());
    const exchange = vi.fn((_url: any, init: any) => new Promise<Response>((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
    }));
    vi.stubGlobal('fetch', exchange);
    await expect(access(context, { forceRefresh: true, signal: AbortSignal.timeout(10) })).rejects.toThrow('Conexão de consulta');
    expect((await status(context)).needsReconnect).toBe(true);
    await expect(access(context)).rejects.toThrow();
    expect(exchange).toHaveBeenCalledTimes(1);
});

test('connection setup revision cannot satisfy a forced refresh with the rejected token', async () => {
    await finish(context, await input());
    const row = memory.rows.get(context.projectId);
    row.lockToken = 'connection-setup-lease';
    row.lockExpiresAt = new Date(Date.now() + 60000);
    const waiter = Promise.allSettled([access(context, { forceRefresh: true })]);
    await new Promise(resolve => setTimeout(resolve, 10));
    // Release the setup lease and perform its real revision update before the waiter polls.
    row.lockToken = null;
    row.lockExpiresAt = null;
    await start(context, origin);
    const [result] = await waiter;
    expect(result.status).toBe('rejected');
    expect(requests).toHaveLength(1); // Only the initial authorization exchange.
    expect(await access(context)).toBe('access');
});
