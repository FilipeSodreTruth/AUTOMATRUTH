import { NextResponse } from "next/server";
import { resolveAiReferenceUrls } from "@/lib/candidate-media";
import { fotosParaSugestao, generateFotoIdeas } from "@/lib/foto-ideas";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

function stripHtml(html: string | null | undefined) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// SUGESTOES DE FOTO deste produto: ate 10 ideias do nicho, olhando a descricao e
// as fotos reais (lib/foto-ideas.ts). So sugere - quem aceita e o operador, pela
// rota /aceitar.
//
// Rota de SESSAO (nao e rota de robo, ao contrario de /api/images/art-direction):
// o operador pede isso na tela do produto, inclusive pra produto que ja tem as 4
// fotos e mesmo assim esta pobre - que e o caso que dói.
//
// ponytail: a lista NAO e persistida. Regerar custa 1 chamada de texto barata e o
// operador age na mesma sessao. Se aparecer no /usage, guardar junto do
// imageArtDirection.
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Sem permissão." }, { status: 403 });

  const product = await prisma.productReview.findUnique({
    where: { id },
    include: {
      candidates: true,
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!product) return NextResponse.json({ ok: false, error: "Produto não encontrado." }, { status: 404 });

  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 });
    }
  }

  // Mesmas fontes de foto do diretor de arte (anuncio vinculado, fotos proprias
  // ou foto manual) - a sugestao tem que olhar exatamente o que o gerador vai ver.
  const latestDecision = product.decisions[0];
  const linked = latestDecision?.candidateId ? product.candidates.find((c) => c.id === latestDecision.candidateId) : null;
  const photoUrls = resolveAiReferenceUrls({
    aiReferenceSource: product.aiReferenceSource,
    aiReferenceImages: product.aiReferenceImages,
    referencePhotoUrls: product.referencePhotoUrls,
    manualPhotoUrl: product.manualPhotoUrl,
    candidate: linked,
  });
  if (!photoUrls.length) {
    return NextResponse.json({ ok: false, error: "Produto sem foto de referência — a sugestão precisa ver as fotos." }, { status: 422 });
  }

  const ai = product.aiGenerations[0];
  const title = (ai?.titleSeo || product.originalName || "Produto").trim();
  const desc = (stripHtml(ai?.descriptionHtml) || [product.brand, product.sku].filter(Boolean).join(" ")).slice(0, 4000);

  try {
    const ideias = await generateFotoIdeas({ title, desc, photoUrls });
    // `fotos` na MESMA ordem que o modelo numerou (foto_base): a tela mostra a foto
    // de cada ideia por ela e devolve a URL no aceite, que confere contra a lista atual.
    return NextResponse.json({ ok: true, ideias, fotos: fotosParaSugestao(photoUrls) });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 502 });
  }
}
