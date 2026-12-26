import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth-token";
import { activeProject, portalAllowed, PORTAL_COOKIE } from "@/lib/portal-access";
import Preview from "@/app/portal/Preview";
import Login from "./Login";
import { reviewView } from "@/lib/review";

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Showcase({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const token = await verifyToken((await cookies()).get(PORTAL_COOKIE)?.value || "");
  const access = await prisma.projectPortal.findFirst({
    where: { key, project: activeProject },
    select: { pricingFields: true, email: true, expiresAt: true, revision: true, projectId: true, project: { select: { name: true } } }
  });
  if (!access || (access.expiresAt && +access.expiresAt <= Date.now())) {
    return <main className="mx-auto max-w-md py-20">Vitrine indisponível. Solicite um novo acesso à equipe.</main>;
  }
  if (!portalAllowed(access, token)) return <Login emailRequired={!!access.email}/>;
  // Antes da aprovacao interna a vitrine continua so leitura, como sempre foi.
  const review = await reviewView(access.projectId, "cliente");
  const active = review.notes.length > 0 || ["aprovado", "cliente_ajustes", "cliente_aprovado"].includes(review.phase);
  return <Preview id={access.projectId} name={access.project.name} viewer fields={access.pricingFields} review={active ? review : undefined} />;
}
