import { NextResponse } from "next/server";
import { multiAction, MultiError } from "@/lib/bling-multi-service";
import { LinkError } from "@/lib/bling-multi";
import { BlingExternalError } from "@/lib/bling-product-stores";
import { MarketplaceApprovalError } from "@/lib/marketplace-pricing";
import { getSessionUser, isCliente } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Acesso restrito à equipe." }, { status: 403 });
  const { id } = await context.params;
  const project = await getCurrentProject(user);
  if (!project || project.id !== id || project.erp !== "bling") {
    return NextResponse.json({ ok: false, error: "Confira o projeto Bling selecionado." }, { status: 403 });
  }
  try {
    const result = await multiAction(project.id, user.id, await request.json().catch(() => null), user.role === "admin");
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof MultiError || error instanceof LinkError || error instanceof MarketplaceApprovalError) {
      return NextResponse.json({ ok: false, error: error.message,
        ...(error instanceof MultiError && { recoveryId: error.recoveryId, priceChange: error.priceChange })
      }, { status: 409 });
    }
    if (error instanceof BlingExternalError) {
      return NextResponse.json({ ok: false, error: "Não foi possível conferir a loja e os vínculos no Bling." }, { status: 502 });
    }
    return NextResponse.json({ ok: false, error: "Operação sem confirmação. Confira o Bling antes de tentar novamente." }, { status: 503 });
  }
}
