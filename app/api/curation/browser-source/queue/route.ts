import { NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Fila de produtos da curadoria para a busca de descricao em lote da extensao Chrome.
// mode=pending (padrao): produtos pendentes de revisao sem prova forte de identidade
// (baixa confianca ou score baixo) - os que hoje exigem colar descricao manualmente.
// mode=all: todos os pendentes de revisao + os ja capturados pela extensao
// (manual_source), permitindo recapturar (exceto variacoes).
export async function GET(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de montar a fila." }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") === "all" ? "all" : "pending";

  const products = await prisma.productReview.findMany({
    where: {
      projectId: project.id,
      NOT: { relationType: "variation" },
      ...(mode === "pending"
        ? {
            status: "pending_review",
            OR: [{ confidenceLevel: "baixa" }, { confidenceLevel: null }, { scoreChosen: { lt: 65 } }, { scoreChosen: null }]
          }
        : { status: { in: ["pending_review", "manual_source"] } })
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, originalName: true, normalizedName: true, brand: true }
  });

  const items = products.map((product) => ({
    id: product.id,
    name: product.normalizedName || product.originalName,
    brand: product.brand || ""
  }));

  return NextResponse.json({ ok: true, mode, total: items.length, items });
}
