import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ProjectHistory } from "@/components/ProjectHistory";
import { Kicker } from "@/components/hud";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export default async function ProjectHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) redirect("/projects");

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Link
          href="/projects"
          className="mb-3 inline-flex items-center gap-1 text-sm hover:underline"
          style={{ color: "var(--muted)" }}
        >
          <ArrowLeft size={15} /> Projetos
        </Link>
        <Kicker>HISTÓRICO</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>{project.name}</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Importacoes e exportacoes deste projeto.</p>
      </div>
      <ProjectHistory projectId={project.id} />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
