import { NextResponse } from "next/server";
import { SESSION_MAX_AGE_SECONDS, hashPassword, verifyPassword } from "@/lib/auth";
import { SESSION_COOKIE, signToken } from "@/lib/auth-token";
import { loginBlockMessage } from "@/lib/client-gate";
import { prisma } from "@/lib/prisma";
import { THEME_COOKIE } from "@/lib/theme";

export async function POST(request: Request) {
  const payload = await request.json().catch(() => ({}));
  const email = String(payload.email ?? "").trim().toLowerCase();
  const password = String(payload.password ?? "");

  if (!email || !password) {
    return NextResponse.json({ ok: false, error: "Informe e-mail e senha." }, { status: 400 });
  }

  let user = await prisma.user.findUnique({ where: { email } });

  // Bootstrap do primeiro usuario: se a tabela esta vazia e as credenciais
  // batem com ADMIN_EMAIL/ADMIN_PASSWORD do ambiente, cria o admin.
  if (!user && (await prisma.user.count()) === 0) {
    const adminEmail = String(process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
    const adminPassword = String(process.env.ADMIN_PASSWORD ?? "");
    if (!adminEmail || !adminPassword) {
      return NextResponse.json(
        { ok: false, error: "Nenhum usuario cadastrado. Defina ADMIN_EMAIL e ADMIN_PASSWORD no ambiente e entre com eles." },
        { status: 400 }
      );
    }
    if (email === adminEmail && password === adminPassword) {
      user = await prisma.user.create({
        data: { email: adminEmail, name: "Admin", passwordHash: hashPassword(adminPassword), role: "admin" }
      });
    }
  }

  if (!user || !verifyPassword(password, user.passwordHash)) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return NextResponse.json({ ok: false, error: "E-mail ou senha incorretos." }, { status: 401 });
  }

  // Conta cliente bloqueada (plano encerrou ha tempo / suspensa): nem loga.
  const blockMsg = await loginBlockMessage(user.clientAccountId);
  if (blockMsg) return NextResponse.json({ ok: false, error: blockMsg }, { status: 403 });

  const token = await signToken({
    scope: "session",
    sub: user.id,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS
  });

  const response = NextResponse.json({ ok: true, email: user.email });
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS
  });
  // Semeia o tema da CONTA no dispositivo/navegador atual (cobre outro PC ou
  // storage limpo): o script anti-flash e o layout leem este cookie.
  if (user.theme === "dark" || user.theme === "light") {
    response.cookies.set(THEME_COOKIE, user.theme, {
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365
    });
  }
  return response;
}
