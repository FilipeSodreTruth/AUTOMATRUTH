export const runtime = 'nodejs';
export async function GET(_request: Request) {
  return Response.json({ error: 'A autorização antiga foi desativada.' }, { status: 410, headers: { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}
