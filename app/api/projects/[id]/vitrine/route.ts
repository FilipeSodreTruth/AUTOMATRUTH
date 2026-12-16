import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { getSessionUser } from "@/lib/session";
import { canManageCollaborators } from "@/lib/project-context";
import { activeProject } from "@/lib/portal-access";

const select = { key: true, expiresAt: true, email: true };
async function manage(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await context.params;
  const user = await getSessionUser();
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...activeProject }, select: { ownerId: true }
  });
  if (!project || !user || !canManageCollaborators(user, project)) return new Response(null, { status: 403 });
  const where = { projectId };
  if (req.method === "GET") return Response.json(await prisma.projectPortal.findUnique({ where, select }));
  if (req.method === "DELETE") {
    await prisma.projectPortal.deleteMany({ where });
    return Response.json(null);
  }
  if (!req.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });
  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase() || null;
  const password = body?.password;
  if (typeof password !== "string" || password.trim().length < 12 || password.length > 128 ||
      ![0, 30].includes(body.days) || (email && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)))) {
    return new Response(null, { status: 400 });
  }
  const data = {
    email, passwordHash: hashPassword(password), revision: randomUUID(),
    expiresAt: body.days ? new Date(Date.now() + 30 * 86400000) : null,
    blockedUntil: null, failedAttempts: 0
  };
  return Response.json(await prisma.projectPortal.upsert({
    where, create: { projectId, ...data }, update: data, select
  }));
}
export { manage as GET, manage as PUT, manage as DELETE };
