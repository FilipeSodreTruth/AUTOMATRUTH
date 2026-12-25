import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Não autenticado." },
      { status: 401 }
    );
  }
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });
  const { id } = await context.params;
  const approval = await prisma.marketplacePriceApproval.findUnique({
    where: { id },
    include: { project: true }
  });
  if (!approval || !(await ensureProjectAccess(user, approval.project))) {
    return NextResponse.json(
      { ok: false, error: "Aprovação não encontrada." },
      { status: 404 }
    );
  }
  const revoked = await prisma.marketplacePriceApproval.update({
    where: { id },
    data: {
      status: "revoked",
      invalidatedAt: new Date()
    }
  });
  return NextResponse.json({ ok: true, approval: revoked });
}
