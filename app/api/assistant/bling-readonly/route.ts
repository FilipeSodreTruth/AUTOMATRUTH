import { assistantRoute, assistantPublicOrigin, AssistantHttpError, readLimitedBody } from '@/lib/assistant/http';
import { configureReadonlyBling, disconnectReadonlyBling, getReadonlyBlingStatus, startReadonlyBlingConnection } from '@/lib/assistant/bling-readonly/auth';
export const runtime = 'nodejs';
const headers = { 'cache-control': 'no-store' };
export const GET = (request: Request) => assistantRoute(request, false, async (context) => Response.json(await getReadonlyBlingStatus(context), { headers }));
export const POST = (request: Request) => assistantRoute(request, true, async (context) => Response.json(await startReadonlyBlingConnection(context, assistantPublicOrigin(request)), { headers }));
export const PUT = (request: Request) => assistantRoute(request, true, async (context) => {
    let body: unknown;
    try {
        body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readLimitedBody(request, 8192)));
    }
    catch (error) {
        if (error instanceof AssistantHttpError)
            throw error;
        throw new AssistantHttpError(400, 'Configuração inválida.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !['clientId', 'clientSecret'].includes(k)) || !('clientId' in body) || !('clientSecret' in body) || typeof body.clientId !== 'string' || typeof body.clientSecret !== 'string')
        throw new AssistantHttpError(400, 'Configuração inválida.');
    await configureReadonlyBling(context, { clientId: body.clientId, clientSecret: body.clientSecret });
    return Response.json({ configured: true }, { headers });
});
export const DELETE = (request: Request) => assistantRoute(request, true, async (context) => { await disconnectReadonlyBling(context); return Response.json({ disconnected: true }, { headers }); });
