import { cookies } from "next/headers";
import { SESSION_COOKIE, verifyToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";

export type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  theme: string | null;
  clientAccountId: string | null;
};

// Usuario da sessao atual (server-side). O middleware ja garante que existe
// cookie valido nas rotas protegidas; aqui carregamos o usuario do banco.
export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "session" || !payload.sub) return null;
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, email: true, name: true, role: true, theme: true, clientAccountId: true }
  });
  return user;
}

export function isAdmin(user: SessionUser | null) {
  return user?.role === "admin";
}

export function isCliente(user: SessionUser | null) {
  return user?.role === "cliente";
}
