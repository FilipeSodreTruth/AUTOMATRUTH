import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import { downloadPrivateObject, OPPORTUNITY_STORAGE_BUCKET } from "@/lib/supabase-storage";

export const dynamic = "force-dynamic";

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function safePdfFilename(sourceFileName: string | null): string {
  const basename = (sourceFileName || "catalogo").split(/[\\/]/).pop() || "catalogo";
  const stem = basename.replace(/\.[^.]*$/, "").replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 100) || "catalogo";
  return `${stem}.pdf`;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem acessar o PDF do estudo.", 403);

  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const { id } = await context.params;
  const study = await prisma.sourcingBatch.findFirst({
    where: {
      id,
      projectId: project.id,
      userId: user.id,
      studyType: "catalog_opportunity",
      sourcePdfUrl: { not: null }
    },
    select: { sourcePdfUrl: true, sourceFileName: true }
  });
  if (!study?.sourcePdfUrl) return jsonError("Estudo nao encontrado.", 404);

  try {
    const { bytes } = await downloadPrivateObject(OPPORTUNITY_STORAGE_BUCKET, study.sourcePdfUrl);
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "private, no-store",
        "Content-Disposition": `inline; filename="${safePdfFilename(study.sourceFileName)}"`,
        "Content-Length": String(bytes.byteLength)
      }
    });
  } catch {
    return jsonError("Falha ao carregar o PDF de origem.", 502);
  }
}
