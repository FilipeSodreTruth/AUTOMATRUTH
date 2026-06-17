import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ProjectHistory } from "@/components/ProjectHistory";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export default async function ProjectHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !canAccessProject(user, project)) redirect("/projects");

  return (
    <AppShell>
      <div className="mb-6">
        <Link href="/projects" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <ArrowLeft size={15} /> Projetos
        </Link>
        <h1 className="text-2xl font-bold">Historico - {project.name}</h1>
        <p className="mt-1 text-sm text-slate-600">Importacoes e exportacoes deste projeto.</p>
      </div>
      <ProjectHistory projectId={project.id} />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
