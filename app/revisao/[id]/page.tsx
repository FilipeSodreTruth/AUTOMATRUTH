import { notFound, redirect } from "next/navigation";
import Preview from "@/app/portal/Preview";
import { prisma } from "@/lib/prisma";
import { activeProject } from "@/lib/portal-access";
import { reviewActor, reviewView } from "@/lib/review";
import { getSessionUser } from "@/lib/session";

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Revisao({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await reviewActor(id);
  if (!actor) {
    if (await getSessionUser()) notFound();
    redirect(`/login?next=/revisao/${id}`);
  }
  const project = await prisma.project.findFirst({ where: { id, ...activeProject }, select: { name: true } });
  if (!project) notFound();
  return <Preview id={id} name={project.name} viewer={false} fields={[]} review={await reviewView(id, actor.role)} />;
}
