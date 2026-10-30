import { assistantRoute } from '@/lib/assistant/http';
import { finishReadonlyBlingConnection } from '@/lib/assistant/bling-readonly/auth';
export const runtime = 'nodejs';
export async function GET(request: Request) {
    const url = new URL(request.url), state = url.searchParams.get('state') ?? '';
    // Public project identifier only; credentials are fetched after session/active-project authorization.
    const match = /^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{43})$/.exec(state);
    let connected = false;
    if (match && !url.searchParams.has('error')) {
        const internal = new URL(url);
        internal.searchParams.set('projectId', match[1]);
        const result = await assistantRoute(new Request(internal, { headers: request.headers }), false, async (context) => {
            await finishReadonlyBlingConnection(context, { state, code: url.searchParams.get('code') ?? '', origin: url.origin });
            return new Response(null, { status: 204 });
        });
        connected = result.ok;
    }
    return new Response(null, { status: 303, headers: { location: new URL(`/assistente?blingReadonly=${connected ? 'connected' : 'error'}`, url.origin).toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}
