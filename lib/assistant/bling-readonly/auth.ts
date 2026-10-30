import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { readOAuthJson } from '../bling-mcp/oauth-response';
import { prisma } from '@/lib/prisma';
import type { AssistantContext } from '../access';
import { validateReadonlyScopes } from './scopes';
import { assistantPublicOrigin } from '../http';

const issuer = 'https://www.bling.com.br/Api/v3/oauth';
type Pending = {
    state: string;
    userId: string;
    redirectUri: string;
    expiresAt: number;
};
type Credentials = {
    clientId?: string;
    clientSecret?: string;
    pending?: Pending;
    grantedScopes?: string[];
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number;
    connectedAt?: string;
    needsReconnect?: boolean;
};
const table = () => prisma.projectBlingReadonlyConnection;
function failure(): never { throw new Error('Conexão de consulta do Bling indisponível. Conecte novamente.'); }
function key() {
    const secret = process.env.BLING_READONLY_ENCRYPTION_SECRET || process.env.AUTH_SECRET;
    if (!secret)
        return failure();
    return createHash('sha256').update(`bling-readonly:v1:${secret}`).digest();
}
function encrypt(projectId: string, value: Credentials) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
    cipher.setAAD(Buffer.from(`bling-readonly:v1:${projectId}`));
    return ['v1', iv.toString('base64url'), Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]).toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
}
function decrypt(projectId: string, value: string): Credentials {
    try {
        const [version, iv, body, tag] = value.split('.');
        if (version !== 'v1')
            return failure();
        const cipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
        cipher.setAAD(Buffer.from(`bling-readonly:v1:${projectId}`));
        cipher.setAuthTag(Buffer.from(tag, 'base64url'));
        return JSON.parse(Buffer.concat([cipher.update(Buffer.from(body, 'base64url')), cipher.final()]).toString());
    }
    catch {
        return failure();
    }
}
async function ensure(c: AssistantContext) {
    await table().upsert({ where: { projectId: c.projectId }, create: { projectId: c.projectId, credentials: encrypt(c.projectId, {}), revision: 0, lockToken: null, lockExpiresAt: null }, update: {} });
}
async function locked<T>(c: AssistantContext, action: (credentials: Credentials, save: (value: Credentials) => Promise<void>, consume: (value: Credentials) => Promise<void>) => Promise<T>, contention?: { revision: number; wait: () => Promise<T> }): Promise<T> {
    await ensure(c);
    const row = await table().findUnique({ where: { projectId: c.projectId } });
    if (!row)
        return failure();
    if (contention && row.revision !== contention.revision)
        return contention.wait();
    const revision = row.revision, token = randomBytes(24).toString('base64url');
    const obtained = await table().updateMany({ where: { projectId: c.projectId, revision, OR: [{ lockToken: null }, { lockExpiresAt: { lt: new Date() } }] }, data: { lockToken: token, lockExpiresAt: new Date(Date.now() + 60000) } });
    if (obtained.count !== 1)
        return contention ? contention.wait() : failure();
    let saved = false;
    try {
        return await action(decrypt(c.projectId, row.credentials), async (value) => {
            const result = await table().updateMany({ where: { projectId: c.projectId, revision, lockToken: token }, data: { credentials: encrypt(c.projectId, value), revision: { increment: 1 }, lockToken: null, lockExpiresAt: null } });
            if (result.count !== 1)
                return failure();
            saved = true;
        }, async (value) => {
            const result = await table().updateMany({ where: { projectId: c.projectId, revision, lockToken: token }, data: { credentials: encrypt(c.projectId, value) } });
            if (result.count !== 1)
                return failure();
        });
    }
    finally {
        if (!saved)
            await table().updateMany({ where: { projectId: c.projectId, revision, lockToken: token }, data: { lockToken: null, lockExpiresAt: null } });
    }
}
async function json(url: string, body: URLSearchParams, credentials: Credentials, signal?: AbortSignal) {
    try {
        const deadline = signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000);
        const response = await fetch(url, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString('base64')}` }, body, signal: deadline });
        if (!response.ok)
            return failure();
        return await readOAuthJson(response, deadline) as any;
    }
    catch {
        return failure();
    }
}
function redirect(origin: string) {
    const configured = process.env.APP_BASE_URL;
    if ((configured && new URL(configured).origin !== origin) || (!configured && process.env.NODE_ENV === 'production'))
        return failure();
    const url = new URL(origin);
    if (url.origin !== origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))))
        return failure();
    return `${origin}/api/assistant/bling-readonly/callback`;
}
function tokens(value: any, previous: Credentials): Credentials {
    if (typeof value.access_token !== 'string' || !value.access_token || value.access_token.length > 16000 || !Number.isFinite(value.expires_in) || value.expires_in <= 0 || String(value.token_type).toLowerCase() !== 'bearer')
        return failure();
    const grantedScopes = validateReadonlyScopes(value.scope);
    if (value.refresh_token !== undefined && (typeof value.refresh_token !== 'string' || !value.refresh_token || value.refresh_token.length > 16000))
        return failure();
    return { clientId: previous.clientId, clientSecret: previous.clientSecret, grantedScopes, accessToken: value.access_token, refreshToken: value.refresh_token ?? previous.refreshToken, expiresAt: Date.now() + value.expires_in * 1000, connectedAt: previous.connectedAt ?? new Date().toISOString(), needsReconnect: false };
}
export async function configureReadonlyBling(c: AssistantContext, input: {
    clientId: string;
    clientSecret: string;
}): Promise<void> {
    if (typeof input.clientId !== 'string' || !input.clientId.trim() || input.clientId.length > 512 || /[\s:]/.test(input.clientId) || typeof input.clientSecret !== 'string' || !input.clientSecret.trim() || input.clientSecret.length > 4096)
        return failure();
    await ensure(c);
    await table().updateMany({ where: { projectId: c.projectId }, data: { credentials: encrypt(c.projectId, { clientId: input.clientId, clientSecret: input.clientSecret }), revision: { increment: 1 }, lockToken: null, lockExpiresAt: null } });
}
export async function startReadonlyBlingConnection(c: AssistantContext, origin: string): Promise<{
    authorizationUrl: string;
}> {
    const redirectUri = redirect(origin);
    return locked(c, async (credentials, save) => {
        if (!credentials.clientId || !credentials.clientSecret)
            return failure();
        const state = `${c.projectId}.${randomBytes(32).toString('base64url')}`;
        await save({ ...credentials, pending: { state, userId: c.userId, redirectUri, expiresAt: Date.now() + 600000 } });
        const url = new URL(`${issuer}/authorize`);
        url.search = new URLSearchParams({ response_type: 'code', client_id: credentials.clientId, redirect_uri: redirectUri, state }).toString();
        return { authorizationUrl: url.toString() };
    });
}
export async function finishReadonlyBlingConnection(c: AssistantContext, input: {
    state: string;
    code: string;
    origin: string;
}): Promise<void> {
    await locked(c, async (credentials, save, consume) => {
        const p = credentials.pending;
        if (!p || input.state.split('.')[0] !== c.projectId || p.userId !== c.userId || p.expiresAt < Date.now() || p.redirectUri !== redirect(input.origin) || !input.code || input.code.length > 8192 || Buffer.byteLength(input.state) !== Buffer.byteLength(p.state) || !timingSafeEqual(Buffer.from(input.state), Buffer.from(p.state)))
            return failure();
        await consume({ ...credentials, pending: undefined });
        const value = await json(`${issuer}/token`, new URLSearchParams({ grant_type: 'authorization_code', code: input.code, redirect_uri: p.redirectUri }), credentials);
        await save(tokens(value, { clientId: credentials.clientId, clientSecret: credentials.clientSecret }));
    });
}
export async function disconnectReadonlyBling(c: AssistantContext): Promise<void> {
    await ensure(c);
    // CAS retries preserve only the currently configured application while invalidating any lease.
    for (let attempt = 0; attempt < 5; attempt++) {
        const row = await table().findUnique({ where: { projectId: c.projectId } });
        if (!row)
            return failure();
        const v = decrypt(c.projectId, row.credentials);
        const result = await table().updateMany({ where: { projectId: c.projectId, revision: row.revision }, data: { credentials: encrypt(c.projectId, { clientId: v.clientId, clientSecret: v.clientSecret }), revision: { increment: 1 }, lockToken: null, lockExpiresAt: null } });
        if (result.count === 1)
            return;
    }
    return failure();
}
export async function getReadonlyBlingStatus(c: AssistantContext) {
    const row = await table().findUnique({ where: { projectId: c.projectId } });
    const v = row ? decrypt(c.projectId, row.credentials) : {};
    let redirectUri: string | undefined;
    try { redirectUri = `${assistantPublicOrigin()}/api/assistant/bling-readonly/callback`; }
    catch { /* Mutations report invalid public configuration; do not break the page. */ }
    return { configured: !!v.clientId && !!v.clientSecret, connected: !!v.accessToken, needsReconnect: !!v.needsReconnect || (!!v.accessToken && (v.expiresAt ?? 0) <= Date.now() && !v.refreshToken), connectedAt: v.connectedAt ?? null, grantedScopes: v.grantedScopes ?? [], ...(redirectUri ? { redirectUri } : {}) };
}
export async function getReadonlyBlingAccess(c: AssistantContext, options?: {
    signal?: AbortSignal;
    forceRefresh?: boolean;
}): Promise<string | null> {
    const row = await table().findUnique({ where: { projectId: c.projectId } });
    if (!row)
        return null;
    const v = decrypt(c.projectId, row.credentials);
    if (!v.accessToken)
        return null;
    if (v.needsReconnect)
        return failure();
    if (!options?.forceRefresh && (v.expiresAt ?? 0) > Date.now() + 60000)
        return v.accessToken;
    const revision = row.revision;
    return locked(c, async (current, save) => {
        if (!current.accessToken)
            return null;
        if (current.needsReconnect || !current.refreshToken || !current.clientId)
            return failure();
        if (!options?.forceRefresh && (current.expiresAt ?? 0) > Date.now() + 60000)
            return current.accessToken;
        try {
            const next = tokens(await json(`${issuer}/token`, new URLSearchParams({ grant_type: 'refresh_token', refresh_token: current.refreshToken, }), current, options?.signal), current);
            await save(next);
            return next.accessToken!;
        }
        catch {
            await save({ ...current, needsReconnect: true });
            return failure();
        }
    }, { revision, wait: async () => {
        const signal = options?.signal
            ? AbortSignal.any([options.signal, AbortSignal.timeout(20000)])
            : AbortSignal.timeout(20000);
        try {
            while (!signal.aborted) {
                const latest = await table().findUnique({ where: { projectId: c.projectId } });
                signal.throwIfAborted();
                if (!latest) return failure();
                const current = decrypt(c.projectId, latest.credentials);
                // Only the single refresh of this connection may satisfy this reader.
                // Disconnect/reconfiguration invalidates the snapshot and must never restart OAuth.
                if (!current.accessToken || current.needsReconnect || current.clientId !== v.clientId || current.clientSecret !== v.clientSecret || current.connectedAt !== v.connectedAt)
                    return failure();
                if (latest.revision !== revision) {
                    if (latest.revision !== revision + 1 || current.accessToken === v.accessToken || (current.expiresAt ?? 0) <= Date.now() + 60000)
                        return failure();
                    return current.accessToken;
                }
                if (!latest.lockToken) return failure();
                await delay(50, undefined, { signal });
            }
        } catch { return failure(); }
        return failure();
    } });
}
