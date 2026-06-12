import { NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

// Abre um registro de importacao no projeto atual.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto antes de importar." }, { status: 400 });

  const payload = await request.json().catch(() => ({}));
  const batch = await prisma.importBatch.create({
    data: {
      projectId: project.id,
      userId: user.id,
      source: String(payload.source ?? "paste"),
      totalRows: Number(payload.totalRows) || 0
    }
  });
  return NextResponse.json({ ok: true, batchId: batch.id });
}
