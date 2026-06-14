import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ProjectsBoard } from "@/components/ProjectsBoard";
import { PROJECT_COOKIE, adoptLegacyProducts } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { cookies } from "next/headers";

export default async function ProjectsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  await adoptLegacyProducts(user);

  const projects = await prisma.project.findMany({
    where: isAdmin(user) ? {} : { ownerId: user.id },
    orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
    include: { owner: { select: { email: true, name: true } } }
  });

  const counts = await prisma.productReview.groupBy({
    by: ["projectId", "status"],
    _count: { _all: true },
    where: { projectId: { in: projects.map((project) => project.id) } }
  });

  const store = await cookies();
  const currentProjectId = store.get(PROJECT_COOKIE)?.value || "";

  const cards = projects.map((project) => {
    const byStatus = Object.fromEntries(
      counts.filter((item) => item.projectId === project.id).map((item) => [item.status, item._count._all])
    );
    const total = Object.values(byStatus).reduce((sum, value) => sum + value, 0);
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      ownerLabel: project.owner.name || project.owner.email,
      archived: Boolean(project.archivedAt),
      updatedAt: project.updatedAt.toISOString(),
      total,
      pending: byStatus.pending_review ?? 0,
      generated: (byStatus.ai_generated ?? 0) + (byStatus.ai_approved ?? 0),
      prohibited: byStatus.prohibited ?? 0
    };
  });

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Projetos</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {isAdmin(user)
            ? "Pastas de trabalho de todos os usuarios. Abra um projeto para trabalhar nele."
            : "Suas pastas de trabalho. Abra um projeto para importar e revisar produtos nele."}
        </p>
      </div>
      <ProjectsBoard cards={cards} currentProjectId={currentProjectId} showOwner={isAdmin(user)} />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
