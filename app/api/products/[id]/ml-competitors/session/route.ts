import { NextResponse } from "next/server";

import { signToken } from "@/lib/auth-token";
import { isSafeMercadoLivrePermalink } from "@/lib/ml-competitor-url";
import { resolvePricingRoot } from "@/lib/pricing-competitor-set";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  }

  const mode = await readMode(request);
  if (!mode) {
    return NextResponse.json({ ok: false, error: "Modo invalido." }, { status: 400 });
  }

  const { id } = await context.params;
  const product = await prisma.productReview.findUnique({
    where: { id },
    include: { project: true }
  });
  if (!product || !product.project || !(await ensureProjectAccess(user, product.project))) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  }

  let root;
  try {
    root = await resolvePricingRoot(product);
  } catch {
    return NextResponse.json({ ok: false, error: "Produto pai da variacao nao encontrado." }, { status: 404 });
  }
  if (!root.projectId || root.projectId !== product.projectId) {
    return NextResponse.json({ ok: false, error: "Produto pai da variacao nao encontrado." }, { status: 404 });
  }

  const flowId = crypto.randomUUID();
  const token = await signToken({
    scope: "extension_pricing_competitors",
    competitorMode: mode,
    sub: user.id,
    projectId: root.projectId,
    productReviewId: root.id,
    flowId,
    exp: Math.floor(Date.now() / 1000) + 600
  });
  const callbackRoute = mode === "refresh" ? "browser-refresh" : "browser-select";
  const callback = new URL(
    `/api/products/${encodeURIComponent(root.id)}/ml-competitors/${callbackRoute}`,
    publicRequestOrigin(request)
  );
  callback.searchParams.set("token", token);
  const callbackUrl = callback.toString();
  const productLabel = root.originalName.trim() || root.sku?.trim() || "Produto";
  const extensionState = { rootProductId: root.id, flowId, productLabel, callbackUrl };

  let searchUrl: string;
  if (mode === "refresh") {
    const savedSelections = await prisma.productMlCompetitorSelection.findMany({
      where: {
        competitorSet: { rootProductReviewId: root.id },
        isActive: true,
        permalink: { not: null }
      },
      select: { id: true, competitorSetId: true, mlItemId: true, permalink: true },
      orderBy: { selectedAt: "asc" }
    });
    const refreshSelections = savedSelections
      .filter((selection): selection is typeof selection & { permalink: string } =>
        isSafeMercadoLivrePermalink(selection.permalink)
      );
    if (!refreshSelections.length) {
      return NextResponse.json(
        { ok: false, error: "Nenhum concorrente ativo para atualizar." },
        { status: 409 }
      );
    }
    const competitorSetId = refreshSelections[0].competitorSetId;
    const targetedSelections = refreshSelections.filter(
      (selection) => selection.competitorSetId === competitorSetId
    );
    const targetedIds = targetedSelections.map((selection) => selection.id);
    await prisma.$transaction([
      prisma.productMlCompetitorSet.update({
        where: { id: competitorSetId },
        data: {
          status: "refreshing",
          refreshFlowId: flowId,
          refreshExpectedCount: targetedSelections.length,
          refreshCompletedCount: 0
        }
      }),
      prisma.productMlCompetitorSelection.updateMany({
        where: { id: { in: targetedIds } },
        data: { refreshFlowId: flowId }
      })
    ]);
    const selections = targetedSelections.map(({ mlItemId, permalink }) => ({ mlItemId, permalink }));
    searchUrl = withExtensionHash(selections[0].permalink, "tmMlCompetitorRefreshInit", {
      ...extensionState,
      selections
    });
  } else {
    searchUrl = withExtensionHash(
      `https://lista.mercadolivre.com.br/${encodeURIComponent(productLabel)}`,
      "tmMlCompetitorInit",
      extensionState
    );
  }

  return NextResponse.json({
    ok: true,
    rootProductId: root.id,
    flowId,
    callbackUrl,
    searchUrl
  });
}

function publicRequestOrigin(request: Request) {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (!forwardedHost) return new URL(request.url).origin;
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  return `${forwardedProto}://${forwardedHost}`;
}

async function readMode(request: Request): Promise<"select" | "refresh" | null> {
  const text = await request.text();
  if (!text.trim()) return "select";
  try {
    const payload = JSON.parse(text) as { mode?: unknown };
    if (payload.mode === undefined || payload.mode === "select") return "select";
    if (payload.mode === "refresh") return "refresh";
    return null;
  } catch {
    return null;
  }
}

function withExtensionHash(baseUrl: string, key: string, payload: unknown) {
  const url = new URL(baseUrl);
  url.hash = `${key}=${encodeURIComponent(JSON.stringify(payload))}`;
  return url.toString();
}
