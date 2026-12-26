import { openPriceRequests } from "@/lib/client-price-requests";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PatchNotesPanel } from "@/components/PatchNotesPanel";
import { ProjectsBoard } from "@/components/ProjectsBoard";
import { PlanBanner } from "@/components/clientes/PlanBanner";
import { Kicker } from "@/components/hud";
import { getUsageForUser } from "@/lib/client-account-db";
import { PATCH_NOTES } from "@/lib/patch-notes";
import { PROJECT_COOKIE, adoptLegacyProducts } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { cookies } from "next/headers";

export default async function ProjectsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  await adoptLegacyProducts(user);

  const scope = isAdmin(user)
    ? {}
    : { OR: [{ ownerId: user.id }, { collaborators: { some: { userId: user.id } } }] };
  const projects = await prisma.project.findMany({
    where: { ...scope, deletedAt: null },
    orderBy: [{ archivedAt: "asc" }, { updatedAt: "desc" }],
    include: {
      owner: { select: { id: true, email: true, name: true } },
      collaborators: { select: { user: { select: { id: true, email: true, name: true } } } }
    }
  });
  const trashed = await prisma.project.findMany({
    where: { ...scope, deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    include: {
      owner: { select: { id: true, email: true, name: true } },
      collaborators: { select: { user: { select: { id: true, email: true, name: true } } } }
    }
  });

  const allProjects = [...projects, ...trashed];
  const counts = await prisma.productReview.groupBy({
    by: ["projectId", "status"],
    _count: { _all: true },
    where: { projectId: { in: allProjects.map((project) => project.id) } }
  });

  const activeIds = projects.filter(p => !p.archivedAt).map(p => p.id);
  const [clientRequests, priceRequests] = isCliente(user) ? [[], []] : await Promise.all([
    prisma.reviewNote.groupBy({
      by: ["projectId"], _count: true,
      where: { projectId: { in: activeIds }, origin: "cliente", resolvedAt: null }
    }),
    openPriceRequests(activeIds)
  ]);
  const requestsByProject = new Map(clientRequests.map(row => [row.projectId, row._count]));
  for (const { projectId } of priceRequests) {
    requestsByProject.set(projectId, (requestsByProject.get(projectId) ?? 0) + 1);
  }
  const store = await cookies();
  const currentProjectId = store.get(PROJECT_COOKIE)?.value || "";
  const usage = await getUsageForUser(user); // null p/ operador/admin: nada muda na pagina

  const toCard = (project: (typeof allProjects)[number]) => {
    const byStatus = Object.fromEntries(
      counts.filter((item) => item.projectId === project.id).map((item) => [item.status, item._count._all])
    );
    const total = Object.values(byStatus).reduce((sum, value) => sum + value, 0);
    return {
      id: project.id,
      erp: project.erp as "bling" | "olist",
      name: project.name,
      description: project.description,
      ownerLabel: project.owner.name || project.owner.email,
      participants: [project.owner, ...project.collaborators.map(({ user }) => user)],
      isOwner: project.ownerId === user.id,
      archived: Boolean(project.archivedAt),
      deleted: Boolean(project.deletedAt),
      baseOnly: project.baseOnly,
      requiresFullImageSet: project.requiresFullImageSet,
      imageSet: project.imageSet,
      updatedAt: project.updatedAt.toISOString(),
      total,
      clientRequests: requestsByProject.get(project.id) ?? 0,
      pending: byStatus.pending_review ?? 0,
      generated: (byStatus.ai_generated ?? 0) + (byStatus.ai_approved ?? 0),
      prohibited: byStatus.prohibited ?? 0
    };
  };

  return (
    <AppShell role={user.role}>
      {usage && <PlanBanner usage={usage} />}

      <div className="mb-6">
        <Kicker>PROJETOS</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Projetos</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          {isAdmin(user)
            ? "Pastas de trabalho de todos os usuarios. Abra um projeto para trabalhar nele."
            : "Suas pastas de trabalho. Abra um projeto para importar e revisar produtos nele."}
        </p>
      </div>
      {!isCliente(user) && <PatchNotesPanel notes={PATCH_NOTES.slice(0, 5)} />}
      <ProjectsBoard
        cards={projects.map(toCard)}
        trash={trashed.map(toCard)}
        currentProjectId={currentProjectId}
        showOwner={!isCliente(user)}
        viewerIsAdmin={isAdmin(user)}
        viewerIsCliente={isCliente(user)}
        viewerRole={user.role}
      />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
