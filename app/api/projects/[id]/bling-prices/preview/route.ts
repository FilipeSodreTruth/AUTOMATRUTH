import { multiAccess } from "@/lib/bling-multi-access";
import { NextResponse } from "next/server";
import {
  BlingPricePreviewError,
  createBlingPricePreview
} from "@/lib/bling-price-publish";
import { type Marketplace } from "@/lib/marketplace-pricing";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

type PreviewBody = {
  marketplace: Marketplace;
  approvalIds: string[];
};

export async function POST(
  request: Request,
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
  const project = await prisma.project.findUnique({
    where: { id },
    select: { id: true, ownerId: true }
  });
  if (!project) {
    return NextResponse.json(
      { ok: false, error: "Projeto não encontrado." },
      { status: 404 }
    );
  }
  if (!(await ensureProjectAccess(user, project))) {
    return NextResponse.json(
      { ok: false, error: "Sem acesso a este projeto." },
      { status: 403 }
    );
  }

  if (multiAccess(id) !== "off") {
    return NextResponse.json({ ok: false, error: "Use a conferência por loja deste projeto." }, { status: 409 });
  }

  const body = parseBody(await request.json().catch(() => null));
  if (!body) {
    return NextResponse.json(
      {
        ok: false,
        error: "Marketplace e aprovações são obrigatórios."
      },
      { status: 400 }
    );
  }

  try {
    const preview = await createBlingPricePreview({
      projectId: id,
      marketplace: body.marketplace,
      approvalIds: body.approvalIds,
      requestedById: user.id
    });
    return NextResponse.json({ ok: true, preview });
  } catch (error) {
    if (error instanceof BlingPricePreviewError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status }
      );
    }
    throw error;
  }
}

function parseBody(value: unknown): PreviewBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const marketplace = body.marketplace;
  if (
    marketplace !== "mercado_livre" &&
    marketplace !== "shopee" &&
    marketplace !== "tiktok"
  ) {
    return null;
  }
  if (
    !Array.isArray(body.approvalIds) ||
    body.approvalIds.length === 0
  ) {
    return null;
  }
  const approvalIds = body.approvalIds.map((value) =>
    typeof value === "string" ? value.trim() : ""
  );
  if (approvalIds.some((value) => !value)) return null;
  return { marketplace, approvalIds };
}
