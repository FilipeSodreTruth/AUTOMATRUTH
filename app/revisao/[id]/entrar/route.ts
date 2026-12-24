import { signToken, verifyToken } from "@/lib/auth-token";
import { REVIEW_COOKIE } from "@/lib/review";

// Troca o link curto emitido pelo CRM pelo cookie da revisao DESTE projeto.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = await verifyToken(new URL(request.url).searchParams.get("t") ?? "");
  // Location relativo: atras do proxy, request.url traz o host interno do container.
  const headers = new Headers({ Location: `/revisao/${id}`, "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" });
  if (token?.scope === "review" && token.projectId === id) {
    const maxAge = 8 * 3600;
    const session = await signToken({ ...token, exp: Math.floor(Date.now() / 1000) + maxAge });
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    headers.set("Set-Cookie", `${REVIEW_COOKIE}=${session}; Path=/revisao/${id}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`);
  }
  return new Response(null, { status: 303, headers });
}
