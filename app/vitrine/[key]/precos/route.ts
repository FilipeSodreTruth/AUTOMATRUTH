import { cookies } from "next/headers";
import { verifyToken } from "@/lib/auth-token";
import { PORTAL_COOKIE } from "@/lib/portal-access";
import { decidePrices } from "@/lib/portal-price-decisions";

export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return new Response(null, { status: 415 });
  }
  const token = await verifyToken((await cookies()).get(PORTAL_COOKIE)?.value || "");
  const status = await decidePrices((await params).key, token, await request.json().catch(() => null));
  return Response.json({ ok: status === 200 }, { status });
}
