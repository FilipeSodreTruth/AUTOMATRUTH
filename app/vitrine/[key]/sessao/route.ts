import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/auth";
import { signToken } from "@/lib/auth-token";
import { activeProject, PORTAL_COOKIE } from "@/lib/portal-access";

type Context = { params: Promise<{ key: string }> };
function session(key: string, token = "", maxAge = 0) {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(PORTAL_COOKIE, token, {
    path: "/vitrine/" + key, sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge
  });
  return response;
}

export async function DELETE(_: Request, { params }: Context) {
  return session((await params).key);
}

export async function POST(req: Request, { params }: Context) {
  const { key } = await params;
  const body = await req.json().catch(() => null);
  const denied = () => new Response(null, { status: 401 });
  if (typeof body?.password !== "string" || body.password.length > 128) return denied();
  const access = await prisma.projectPortal.findFirst({ where: { key, project: activeProject } });
  const now = Date.now();
  if (!access || (access.expiresAt && +access.expiresAt <= now)) return denied();
  if (access.blockedUntil && +access.blockedUntil > now) return new Response(null, { status: 429 });
  const where = { key, revision: access.revision };
  if (!verifyPassword(body.password, access.passwordHash) ||
      (access.email && access.email !== String(body.email || "").trim().toLowerCase())) {
    const result = await prisma.projectPortal.updateMany({ where, data: { failedAttempts: { increment: 1 } } });
    if (result.count) await prisma.projectPortal.updateMany({
      where: { ...where, failedAttempts: { gte: 8 } },
      data: { blockedUntil: new Date(now + 60000), failedAttempts: 0 }
    });
    return denied();
  }
  await prisma.projectPortal.updateMany({ where, data: { failedAttempts: 0, blockedUntil: null } });
  const maxAge = 8 * 3600;
  return session(key, await signToken({
    scope: "portal", projectId: access.projectId, sub: access.revision, exp: Math.floor(now / 1000) + maxAge
  }), maxAge);
}
