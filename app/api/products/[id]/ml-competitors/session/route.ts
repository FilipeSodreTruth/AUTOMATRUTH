import { NextResponse } from "next/server";

import { signToken } from "@/lib/auth-token";
import { resolvePricingRoot } from "@/lib/pricing-competitor-set";
import { canAccessProject } from "@/lib/project-context";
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
  if (!product || !product.project || !canAccessProject(user, product.project)) {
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
    sub: user.id,
    projectId: root.projectId,
    productReviewId: root.id,
    flowId,
    exp: Math.floor(Date.now() / 1000) + 600
  });
  const callback = new URL(
    `/api/products/${encodeURIComponent(root.id)}/ml-competitors/browser-select`,
    request.url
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
      select: { mlItemId: true, permalink: true },
      orderBy: { selectedAt: "asc" }
    });
    const selections = savedSelections
      .filter((selection): selection is { mlItemId: string; permalink: string } => isHttpUrl(selection.permalink))
      .map(({ mlItemId, permalink }) => ({ mlItemId, permalink }));
    if (!selections.length) {
      return NextResponse.json(
        { ok: false, error: "Nenhum concorrente ativo para atualizar." },
        { status: 409 }
      );
    }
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

function isHttpUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
