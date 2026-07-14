import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { THEME_COOKIE, normalizeThemeInput } from "@/lib/theme";

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const theme = normalizeThemeInput(body?.theme);
  if (!theme) return NextResponse.json({ ok: false, error: "Tema invalido." }, { status: 400 });

  await prisma.user.update({ where: { id: user.id }, data: { theme } });

  const response = NextResponse.json({ ok: true, theme });
  response.cookies.set(THEME_COOKIE, theme, {
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365
  });
  return response;
}
