import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ideaBriefText } from "@/lib/foto-ideas";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { upsertIdeaSlot } from "@/lib/product-category-images";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

// ACEITA uma sugestao de foto no slot 5 ou 6. A ideia vira TEXTO no slot e o robo
// local gera a partir dele: /api/images/style-brief devolve esse texto no lugar do
// brief extraido da foto de referencia, entao o gerador continua recebendo uma
// string so - exatamente como sempre recebeu.
//
// Teto de 2 aceites por produto porque sao 2 slots (5/6). Aceitar de novo no mesmo
// slot SUBSTITUI a ideia anterior e refaz a imagem (volta pra "queued").
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });

  const product = await prisma.productReview.findUnique({ where: { id }, select: { id: true, projectId: true } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto não encontrado." }, { status: 404 });

  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 });
    }
  }
  const gate = await gateProjectMutation(product.projectId);
  if (gate) return gate;

  const body = await request.json().catch(() => ({}));
  const slotNum = Number(body?.slot);
  if (slotNum !== 1 && slotNum !== 2) {
    return NextResponse.json({ ok: false, error: "Slot inválido (use 1 ou 2)." }, { status: 400 });
  }
  const ideia = body?.ideia as { titulo?: unknown; oQueMostra?: unknown; tipo?: unknown; fotoBase?: unknown } | undefined;
  const titulo = String(ideia?.titulo ?? "").trim();
  const fotoBase = Number(ideia?.fotoBase);
  // Mesma trava do parse (lib/foto-ideas.ts): ideia sem a foto que a sustenta nao
  // entra. Aqui de novo porque o corpo do request vem do navegador, nao do parse.
  if (!titulo || !Number.isInteger(fotoBase) || fotoBase < 1) {
    return NextResponse.json({ ok: false, error: "Ideia inválida (sem título ou sem a foto que a sustenta)." }, { status: 400 });
  }

  const texto = ideaBriefText({ titulo, oQueMostra: String(ideia?.oQueMostra ?? "") });
  const tipo = String(ideia?.tipo ?? "").toLowerCase() === "arte" ? "arte" : "foto";
  await upsertIdeaSlot(id, REFERENCE_SLOTS[slotNum - 1], JSON.stringify({ texto, tipo, fotoBase }));

  return NextResponse.json({ ok: true, slot: REFERENCE_SLOTS[slotNum - 1], texto });
}
