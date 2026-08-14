import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getQuotaBlockedInProject } from "@/lib/quota-blocked";
import { getSessionUser, isCliente } from "@/lib/session";

// Destrava de volta pra fila SO os produtos do projeto atual pausados por falta
// de credito na OpenAI (categoria "cota") - nao mexe em produto pausado por
// outro motivo (foto sem referencia, moderacao, etc.) nem em pausa manual.
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 });

  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const gate = await gateProjectMutation(project.id);
  if (gate) return gate;

  const { ids } = await getQuotaBlockedInProject(project.id);
  if (!ids.length) return NextResponse.json({ ok: true, count: 0 });

  await prisma.productReview.updateMany({
    where: { id: { in: ids } },
    data: { imageGenApproved: true, imageGenError: null },
  });
  return NextResponse.json({ ok: true, count: ids.length });
}
