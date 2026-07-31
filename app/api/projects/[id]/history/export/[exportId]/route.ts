import { readFile } from "node:fs/promises";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Re-download do CSV salvo no volume na exportacao original.
export async function GET(_request: Request, context: { params: Promise<{ id: string; exportId: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });

  const { id, exportId } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return new Response("Projeto nao encontrado.", { status: 404 });
  }

  const record = await prisma.exportRecord.findUnique({ where: { id: exportId } });
  if (!record || record.projectId !== id) {
    return new Response("Exportacao nao encontrada.", { status: 404 });
  }
  if (!record.filePath) {
    return new Response("Arquivo desta exportacao nao esta disponivel para re-download.", { status: 410 });
  }

  let csv: string;
  try {
    csv = await readFile(record.filePath, "utf-8");
  } catch {
    return new Response("Arquivo nao encontrado no servidor (pode ter sido removido).", { status: 410 });
  }

  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename=\"${record.fileName}\"`
    }
  });
}
