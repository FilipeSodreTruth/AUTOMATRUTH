import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { resolveAiReferenceUrls } from "@/lib/candidate-media";
import { fromJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { pendingReferenceSlots } from "@/lib/text-image-eligibility";
import { imageSetOf, pendingRoboSlots, readyFurnitureBase } from "@/lib/image-sets";
import { furnitureStyleReferences } from "@/lib/furniture-style-guides";

export const dynamic = "force-dynamic";

// "generating" so segura o slot por este tempo (robo que morreu libera o slot).
const STALE_MS = 10 * 60 * 1000;

function stripHtml(html: string | null | undefined) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Lista produtos do projeto que tem anuncio vinculado COM foto e ainda nao tem
// imagens geradas. O robo (PC do cliente) consome esta rota para saber o que gerar.
// Auth: token scope "robot" na query (validado tambem no middleware).
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  // Conta cliente: as 4 fotos saem do worker pago no servidor. O robo local nao
  // se aplica - responde 403 para ele nao ficar varrendo a fila em vao.
  const project = await prisma.project.findUnique({
    where: { id: payload.projectId },
    select: { imageSet: true, owner: { select: { clientAccountId: true } } },
  });
  if (project?.owner?.clientAccountId) {
    return NextResponse.json(
      { ok: false, error: "Projetos de contas cliente geram as 4 fotos no servidor - o robô local não se aplica." },
      { status: 403 }
    );
  }

  // Conjunto de imagens do projeto decide QUAIS slots o robo pega. Conta cliente
  // ja foi recusada acima; imageSetOf e a segunda camada da mesma regra.
  const conjunto = imageSetOf(project);

  // Papel (roles) e motor (conjunto) sao eixos diferentes - ver roboSlots. Os dois
  // parametros sao lidos separados de proposito: `slots=` explicito manda em
  // qualquer conjunto; `roles=` so filtra no conjunto padrao.
  const rolesParam = request.nextUrl.searchParams.get("roles");
  const slotsParam = request.nextUrl.searchParams.get("slots");

  const products = await prisma.productReview.findMany({
    // Variacoes entram na fila igual aos pais: quem decide e o portao
    // imageGenApproved (o usuario confirma na aba Imagens daquela variacao).
    where: { projectId: payload.projectId, imageGenApproved: true, useOwnImages: false },
    select: {
      id: true,
      sku: true,
      brand: true,
      originalName: true,
      ownImages: true,
      imageGenApproved: true,
      useOwnImages: true,
      aiReferenceSource: true,
      aiReferenceImages: true,
      referencePhotoUrls: true,
      manualPhotoUrl: true,
      plainPrintMode: true,
      sensitiveSceneLevel: true,
      ...(conjunto === "moveis" ? { rawSpreadsheetData: true } : {}),
      decisions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { candidateId: true }
      },
      // So os 2 campos usados: sem select vinha a linha inteira, incluindo
      // rawResponse (JSON bruto da IA, dezenas de KB) - por produto, por poll.
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { titleSeo: true, descriptionHtml: true } },
      images: { select: { slot: true, status: true, updatedAt: true, rejectionReason: true, correctionHistory: true, publicUrl: true, refImageUrl: true, styleReferenceUrl: true, ideaBrief: true } }
    },
    orderBy: { createdAt: "asc" }
  });

  // Busca so os candidatos realmente vinculados (1 por produto, deduplicado) em
  // vez de deixar o Prisma resolver "decisions.candidate" pela relacao aninhada -
  // essa relacao batia o lote inteiro de candidatos de CADA produto pendente (nao
  // so o escolhido) e devolvia o JSON pesado de `pictures` (fotos brutas do ML)
  // varias vezes por produto. Isso inflava MUITO a banda de saida do Postgres
  // quando o robo fica consultando esta rota o dia inteiro (ver HANDOFF).
  const candidateIds = [...new Set(products.map((p) => p.decisions[0]?.candidateId).filter((id): id is string => Boolean(id)))];
  const candidates = candidateIds.length
    ? await prisma.mercadoLivreCandidate.findMany({
        where: { id: { in: candidateIds } },
        select: { id: true, imageUrl: true, pictures: true }
      })
    : [];
  const candidateById = new Map(candidates.map((c) => [c.id, c]));

  const now = Date.now();
  const pending = [];
  for (const product of products) {
    // "Ja tenho minhas fotos": se o modo esta ligado (ou ja ha fotos proprias),
    // o produto NAO entra na fila da IA - mesmo antes de subir as fotos.
    if (product.useOwnImages) continue;
    if (fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim()).length) continue;

    // Portao: so gera depois que o usuario confirmou as fotos de referencia
    // ("Confirmar e gerar imagens" na aba Imagens).
    if (!product.imageGenApproved) continue;

    // Um slot esta "ocupado" se: aprovado, aguardando revisao, ou generating recente
    // (reivindicado por um robo). Rejeitado ou generating abandonado voltam a faltar.
    const missingSlots = pendingRoboSlots(conjunto, product.images, now, rolesParam, slotsParam, STALE_MS);

    // Slots EXTRAS 5/6 (fotos de referencia da categoria / manuais). Regra propria
    // (pendingReferenceSlots): nunca nascem do zero, so entram quando ja existe uma
    // linha com styleReferenceUrl. Ficam FORA do filtro `roles`/`slots`: "referencia"
    // nao e um papel (photographic/text) e o robo roda com --roles photographic - se
    // respeitassem o filtro, nunca chegariam nele.
    const refSlots = conjunto === "moveis" ? [] : pendingReferenceSlots(product.images, now);
    const styleReferences: Record<string, string> = {};
    // Slots 5/6 cuja fonte e uma IDEIA DE FOTO aceita pelo operador (lib/foto-ideas.ts)
    // em vez de uma foto de referencia. Lista propria porque nao ha URL nenhuma -
    // o robo busca o texto no /style-brief, igual faz com a foto.
    const ideaSlots: string[] = [];
    for (const image of product.images) {
      if (!refSlots.includes(image.slot)) continue;
      if (image.styleReferenceUrl) styleReferences[image.slot] = image.styleReferenceUrl;
      else if (image.ideaBrief) ideaSlots.push(image.slot);
    }
    // Sem foto de estilo NEM ideia nao da pra gerar: o slot nao tem o que pedir.
    const refSlotsComEstilo = refSlots.filter((s) => styleReferences[s] || ideaSlots.includes(s));
    if (missingSlots.length === 0 && refSlotsComEstilo.length === 0) continue; // nada a fazer

    const latestDecision = product.decisions[0];
    const linked = latestDecision?.candidateId ? candidateById.get(latestDecision.candidateId) ?? null : null;
    // Fotos de referencia: proprias do usuario (se escolheu "minhas fotos") OU as
    // do anuncio vinculado (respeitando a selecao) OU a foto manual. Sem nenhuma -> pula.
    const refImageUrls = resolveAiReferenceUrls({
      aiReferenceSource: product.aiReferenceSource,
      aiReferenceImages: product.aiReferenceImages,
      referencePhotoUrls: product.referencePhotoUrls,
      manualPhotoUrl: product.manualPhotoUrl,
      candidate: linked
    }).slice(0, 6);
    const refImageUrl = refImageUrls[0] || null; // compat: primeira foto (capa)
    if (!refImageUrl) continue;

    const ai = product.aiGenerations[0];
    // So entra na fila depois que a descricao foi gerada (produto "pronto").
    const hasDescription = Boolean((ai?.descriptionHtml || ai?.titleSeo || "").trim());
    if (!hasDescription) continue;
    const title = (ai?.titleSeo || product.originalName || "Produto").trim();
    // 4000 (era 800): esta desc vai no prompt da imagem do robo (slots 1/4). A
    // descricao tem 4 secoes e o corte caia no meio da Ficha Tecnica, levando junto
    // o MODO DE USO - que e justamente o que a foto 4 (ambientada) precisa pra saber
    // como o produto e usado. Sem isso o modelo inventava o funcionamento (embalagem
    // aberta pelo lado errado, produto operado de um jeito que nao existe).
    const sheet = conjunto === "moveis" ? fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {}) : {};
    const furnitureSource = conjunto === "moveis" ? String(sheet.DescricaoCliente || sheet["Principais informações do produto"] || "") : "";
    const desc = (stripHtml(furnitureSource || ai?.descriptionHtml) || [product.brand, product.sku].filter(Boolean).join(" ")).slice(0, 4000);

    const slots: string[] = [...missingSlots, ...refSlotsComEstilo];

    // Motivo de rejeicao por slot (mini-prompt de correcao) para os slots que
    // vao ser refeitos. O robo injeta no prompt daquele slot - inclusive nos 5/6,
    // que tambem passam por Aprovar/Rejeitar na galeria.
    const corrections: Record<string, string> = {};
    for (const image of product.images) {
      if (image.status === "rejected" && image.rejectionReason && slots.includes(image.slot)) {
        corrections[image.slot] = image.rejectionReason;
      }
    }

    // Modo "sem estampa" (produto de marca licenciada): o robo repassa pro prompt.
    pending.push({ id: product.id, sku: product.sku, title, desc, refImageUrl, refImageUrls, slots, corrections, styleReferences, ideaSlots, ...(conjunto === "moveis" ? {
      hoverBaseUrl: readyFurnitureBase(product.images)?.publicUrl ?? null,
      furnitureStyleReferences: furnitureStyleReferences(process.env.APP_BASE_URL || request.nextUrl.origin),
    } : {}), plainPrint: product.plainPrintMode, sensitiveLevel: product.sensitiveSceneLevel });
  }

  return NextResponse.json({ ok: true, imageEditVersion: 2, projectId: payload.projectId, imageSet: conjunto, count: pending.length, products: pending });
}
