import { multiAccess } from "@/lib/bling-multi-access";
import { NextResponse } from "next/server";
import {
  BlingPricePushError,
  executeBlingPricePush
} from "@/lib/bling-price-publish";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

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
      { ok: false, error: "batchId é obrigatório." },
      { status: 400 }
    );
  }

  try {
    const result = await executeBlingPricePush({
      projectId: id,
      batchId: body.batchId,
      requestedById: user.id
    });
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    if (error instanceof BlingPricePushError) {
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
          ...(error.result ? { result: error.result } : {})
        },
        { status: error.status }
      );
    }
    throw error;
  }
}

function parseBody(value: unknown): { batchId: string } | null {
  if (!value || typeof value !== "object") return null;
  const batchId = (value as Record<string, unknown>).batchId;
  if (typeof batchId !== "string" || !batchId.trim()) return null;
  return { batchId: batchId.trim() };
}
