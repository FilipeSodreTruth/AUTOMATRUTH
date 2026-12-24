import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth-token";
import { activeProject, portalAllowed, PORTAL_COOKIE } from "@/lib/portal-access";
import { handleReview } from "@/lib/review";

// Aprovacao ou pedido de ajuste do CLIENTE, com a mesma sessao da vitrine.
export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const token = await verifyToken((await cookies()).get(PORTAL_COOKIE)?.value || "");
  const access = await prisma.projectPortal.findFirst({
    where: { key, project: activeProject }, select: { projectId: true, revision: true, expiresAt: true, email: true }
  });
  const allowed = access && portalAllowed(access, token);
  return handleReview(access?.projectId ?? "", allowed ? { role: "cliente", name: access.email ? `Cliente (${access.email})` : "Cliente" } : null, request);
}
