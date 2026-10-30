import { NextResponse } from "next/server";
import { resolveAiReferenceUrls } from "@/lib/candidate-media";
import { gateProjectMutation } from "@/lib/client-gate";
import { fotosParaSugestao, ideaBriefText } from "@/lib/foto-ideas";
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

  const product = await prisma.productReview.findUnique({
    where: { id },
    select: {
      id: true,
      projectId: true,
      aiReferenceSource: true,
      aiReferenceImages: true,
      referencePhotoUrls: true,
      manualPhotoUrl: true,
      candidates: true,
      decisions: { orderBy: { createdAt: "desc" }, take: 1, select: { candidateId: true } },
    },
  });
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
  const ideia = body?.ideia as { titulo?: unknown; oQueMostra?: unknown; tipo?: unknown; fotoBase?: unknown; evidencia?: unknown } | undefined;
  const titulo = String(ideia?.titulo ?? "").trim();
  const fotoBase = Number(ideia?.fotoBase);
  const evidencia = String(ideia?.evidencia ?? "").trim();
  // Mesma trava do parse (lib/foto-ideas.ts): ideia sem a foto que a sustenta nao
  // entra. Aqui de novo porque o corpo do request vem do navegador, nao do parse.
  if (!titulo || !evidencia || !Number.isInteger(fotoBase) || fotoBase < 1) {
    return NextResponse.json({ ok: false, error: "Ideia inválida (sem título ou sem a foto que a sustenta)." }, { status: 400 });
  }

  // A foto que sustenta a ideia vira URL AQUI, no servidor, pela MESMA lista que a
  // sugestao numerou (fotosParaSugestao). O robo manda essa foto primeiro pro
  // gerador - sem ela, o macro do "filete dourado da foto 3" sai de um detalhe que
  // o gerador nunca viu. A URL vem do banco, nunca do navegador; o navegador so
  // manda a que ele MOSTROU, pra detectar que a lista mudou desde a sugestao.
  const latestDecision = product.decisions[0];
  const linked = latestDecision?.candidateId ? product.candidates.find((c) => c.id === latestDecision.candidateId) : null;
  const fotos = fotosParaSugestao(
    resolveAiReferenceUrls({
      aiReferenceSource: product.aiReferenceSource,
      aiReferenceImages: product.aiReferenceImages,
      referencePhotoUrls: product.referencePhotoUrls,
      manualPhotoUrl: product.manualPhotoUrl,
      candidate: linked,
    })
  );
  const fotoBaseUrl = fotos[fotoBase - 1];
  if (!fotoBaseUrl || fotoBaseUrl !== String(body?.fotoBaseUrl ?? "")) {
    return NextResponse.json(
      { ok: false, error: "As fotos de referência do produto mudaram desde a sugestão. Clique em \"Sugerir de novo\"." },
      { status: 409 }
    );
  }

  const texto = ideaBriefText({ titulo, oQueMostra: String(ideia?.oQueMostra ?? ""), evidencia });
  const tipo = String(ideia?.tipo ?? "").toLowerCase() === "arte" ? "arte" : "foto";
  await upsertIdeaSlot(id, REFERENCE_SLOTS[slotNum - 1], JSON.stringify({ texto, tipo, fotoBase, fotoBaseUrl }));

  return NextResponse.json({ ok: true, slot: REFERENCE_SLOTS[slotNum - 1], texto });
}
