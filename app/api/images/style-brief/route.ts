import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { extractReferenceStyle } from "@/lib/image-reference-style";
import { fromJsonString } from "@/lib/json";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Cache por URL de referencia, nao por produto: a MESMA foto de estilo vale pra
// todo produto da categoria, entao sem isto um projeto de 100 produtos pagaria 200
// extracoes da mesma imagem.
//
// ponytail: Map em memoria do processo - reinicio do container ou segunda replica
// re-extrai. E dado derivado e barato de refazer (1 chamada de texto), entao nao
// vale coluna nova no banco. Se o custo aparecer no /usage, persistir por URL.
const briefPorUrl = new Map<string, string>();

// Devolve (e cacheia) o BRIEF DE COMPOSICAO da foto de referencia de estilo de um
// slot 5/6: uma IA de texto LE a foto e descreve so o layout dela, com proibicao
// explicita de citar marca, logo ou qualquer texto legivel. So esse resumo vai pro
// prompt de geracao - o gerador nunca ve a foto, e por isso nao tem como copiar a
// marca da referencia (ver lib/image-reference-style.ts).
//
// O robo chama 1x por slot 5/6, antes de gerar. Falha aqui derruba so aquele slot.
// Auth: token scope "robot" na query.
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const productId = String(body?.productId || "");
  const slot = String(body?.slot || "");
  if (!productId || !(REFERENCE_SLOTS as readonly string[]).includes(slot)) {
    return NextResponse.json({ ok: false, error: "Informe productId e um slot de referencia (5/6)." }, { status: 400 });
  }

  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { projectId: true, images: { where: { slot }, select: { styleReferenceUrl: true, ideaBrief: true } } }
  });
  if (!product || product.projectId !== payload.projectId) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
  }

  // IDEIA DE FOTO aceita pelo operador (lib/foto-ideas.ts): ja e texto, entao sai
  // daqui sem chamar IA nenhuma. O robo continua recebendo uma string so - o que
  // muda e a FONTE dela e o "tipo", que diz qual prompt montar (foto x arte).
  const idea = product.images[0]?.ideaBrief;
  if (idea) {
    const { texto, tipo, fotoBaseUrl } = fromJsonString<{ texto?: string; tipo?: string; fotoBaseUrl?: string }>(idea, {});
    // fotoBaseUrl: a foto de referencia que SUSTENTA a ideia. O robo manda ela
    // primeiro pro gerador. Ausente so em ideia aceita antes desse campo existir.
    if (texto) return NextResponse.json({ ok: true, cached: true, styleBrief: texto, tipo: tipo === "arte" ? "arte" : "foto", fotoBaseUrl: fotoBaseUrl || null });
  }

  // A url vem do BANCO, nunca do corpo do request: o robo roda na maquina do
  // operador e nao pode escolher qual imagem a IA vai ler.
  const imageUrl = product.images[0]?.styleReferenceUrl;
  if (!imageUrl) {
    return NextResponse.json({ ok: false, error: "Slot sem referencia de estilo nem ideia definida." }, { status: 422 });
  }

  const cached = briefPorUrl.get(imageUrl);
  if (cached) return NextResponse.json({ ok: true, cached: true, styleBrief: cached, tipo: "arte" });

  try {
    const { styleBrief } = await extractReferenceStyle({ imageUrl });
    briefPorUrl.set(imageUrl, styleBrief);
    return NextResponse.json({ ok: true, cached: false, styleBrief, tipo: "arte" });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
