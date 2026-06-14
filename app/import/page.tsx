import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { SpreadsheetImportForm } from "@/components/SpreadsheetImportForm";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

export default async function ImportPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Importar planilha</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Importando para o projeto <a className="font-semibold text-slate-900 dark:text-slate-100 hover:underline" href="/projects">{project.name}</a>. Cole os dados da planilha para buscar candidatos no Mercado Livre e criar a fila de revisao.
        </p>
      </div>
      <SpreadsheetImportForm />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
