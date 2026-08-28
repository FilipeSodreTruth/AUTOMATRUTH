import { NextResponse } from "next/server";
import { imageBudget } from "@/lib/image-budget";
import { SIZE_CHART_SLOT as SLOT } from "@/lib/image-roles";
import { imageSetOf } from "@/lib/image-sets";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { fromJsonString } from "@/lib/json";
import { pinCardAccent } from "@/lib/card-accent-fixo";
import { renderSizeChartCard } from "@/lib/size-chart-card";
import {
  normalizeSizeChart,
  parseSizeChart,
  sizeChartFromPaste,
  sizeChartSkeleton,
  validateSizeChart,
  type SizeChart
} from "@/lib/size-chart";
import { deleteImage, uploadImage } from "@/lib/supabase-storage";

// TABELA DE MEDIDAS (slot "tabela-medidas"): a unica arte do conjunto roupa que
// NAO passa por IA. O operador digita os centimetros, o servidor desenha na hora
// com o compositor (satori) e publica o slot. Sem fila, sem robo, sem worker
// pago - custo R$0 e numero exato por construcao, que e o ponto: medida errada
// de roupa vira devolucao.
//
// O slot fica FORA de ALL_SLOTS: e imagem extra, nao conta pro "produto pronto"
// nem pro portao de exportacao (mesmo tratamento dos slots de referencia).

// exigeConjuntoRoupa=false so no DELETE: APAGAR tem que funcionar sempre. O
// operador pode trocar o conjunto do projeto de roupa pra padrao a qualquer
// momento (ProjectsBoard) e a tabela ja publicada fica orfa - o painel some da
// tela mas o card continua no ProductImagesPanel, aprovavel e indo pro ERP. Com
// o gate tambem no DELETE nao existia caminho nenhum, de UI ou de API, pra tirar
// a imagem. Criar/editar (GET/PUT) continua so no conjunto roupa.
async function ensureAccess(productId: string, exigeConjuntoRoupa = true) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true, sku: true, originalName: true, relationType: true, sizeChart: true, imageArtDirection: true }
  });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };

  // O projeto vem com owner.clientAccountId porque imageSetOf EXIGE isso no
  // tipo - e a garantia de que conta cliente nunca cai no conjunto roupa.
  const project = product.projectId
    ? await prisma.project.findUnique({
        where: { id: product.projectId },
        select: { id: true, ownerId: true, imageSet: true, owner: { select: { clientAccountId: true } } }
      })
    : null;
  // Produto orfao (projeto apagado deixa projectId null) nao tem projeto pra
  // checar acesso - antes o gate de conjunto barrava por acidente, mas o DELETE
  // nao passa mais por ele. Sem projeto, ninguem mexe.
  if (!project) {
    return { error: NextResponse.json({ ok: false, error: "Produto sem projeto - sem acesso." }, { status: 403 }) };
  }
  if (!(await ensureProjectAccess(user, project))) {
    return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
  }
  if (exigeConjuntoRoupa && imageSetOf(project) !== "roupa") {
    return {
      error: NextResponse.json(
        { ok: false, error: "A tabela de medidas so existe em projeto com conjunto de imagens de roupa." },
        { status: 422 }
      )
    };
  }
  return { product, project };
}

// Nomes das variacoes deste produto, de onde saem os tamanhos do esqueleto.
// Mesma consulta da pagina do produto: so produto PAI tem variacoes.
async function variationNames(product: { sku: string | null; relationType: string | null; projectId: string | null }) {
  if (product.relationType === "variation" || !product.sku) return [];
  const rows = await prisma.productReview.findMany({
    where: {
      parentSku: product.sku,
      relationType: "variation",
      ...(product.projectId ? { projectId: product.projectId } : {})
    },
    select: { originalName: true },
    orderBy: { createdAt: "asc" }
  });
  return rows.map((row) => row.originalName);
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const product = access.product!;
  return NextResponse.json({
    ok: true,
    chart: parseSizeChart(product.sizeChart),
    skeleton: sizeChartSkeleton(await variationNames(product))
  });
}

// PUT: recebe { chart } montado na tela OU { paste } colado do Excel. Valida,
// grava, desenha e publica - tudo no mesmo request.
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const product = access.product!;

  const body = await request.json().catch(() => ({}));
  const recebido: SizeChart | null = typeof body?.paste === "string"
    ? sizeChartFromPaste(body.paste)
    : parseSizeChart(typeof body?.chart === "string" ? body.chart : JSON.stringify(body?.chart ?? null));
  if (!recebido) {
    return NextResponse.json({ ok: false, error: "Tabela vazia ou em formato invalido." }, { status: 400 });
  }
  // Valida ANTES de gravar: tabela ruim nao grava, nao desenha e nao sobe nada.
  const problema = validateSizeChart(recebido);
  if (problema) return NextResponse.json({ ok: false, error: problema }, { status: 400 });
  // Mesma tabela que vai pro banco e pro desenho - sem espaco sobrando em volta.
  const chart = normalizeSizeChart(recebido);

  // Cores da MESMA paleta que pinta os cards 2/3 deste produto (o brief do
  // diretor de arte), pra tabela nao destoar das outras artes do anuncio.
  // Passa pelo pin de cor do projeto (lib/card-accent-fixo) pelo mesmo motivo
  // que os cards de texto passam. Sem brief, o card cai na paleta padrao.
  const brief = pinCardAccent(
    fromJsonString<{ cor_destaque?: { hex?: string }; neutro?: { hex?: string } } | null>(product.imageArtDirection, null),
    product.projectId
  ) as { cor_destaque?: { hex?: string }; neutro?: { hex?: string } } | null;

  const card = await renderSizeChartCard({
    chart,
    title: product.originalName,
    maxBytes: imageBudget(null),
    cores: brief ? { accent: brief.cor_destaque?.hex ?? null, neutral: brief.neutro?.hex ?? null } : null
  });
  const ext = card.format === "jpeg" ? "jpg" : "png";
  const contentType = card.format === "jpeg" ? "image/jpeg" : "image/png";
  const path = `${product.projectId ?? "sem-projeto"}/${product.id}/${SLOT}-${Date.now()}.${ext}`;
  const { publicUrl } = await uploadImage(path, card.bytes, contentType);

  // Caminho do PNG que estava publicado antes deste (o nome leva Date.now(), entao
  // republicar nunca sobrescreve o arquivo anterior - ele viraria lixo eterno no
  // Storage). Mesma convencao de app/api/images/upload/route.ts: apagar o orfao.
  const anterior = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: id, slot: SLOT } },
    select: { storagePath: true }
  });

  await prisma.productReview.update({ where: { id }, data: { sizeChart: JSON.stringify(chart) } });
  await prisma.productImage.upsert({
    where: { productReviewId_slot: { productReviewId: id, slot: SLOT } },
    create: {
      productReviewId: id,
      slot: SLOT,
      label: "Tabela de medidas",
      status: "pending_review",
      storagePath: path,
      publicUrl
    },
    // Republicar limpa o carimbo de aprovacao e o erro/motivo de rejeicao
    // anteriores: o "aprovado por X em Y" so vale enquanto a foto aprovada
    // continua sendo a que esta publicada (invariante de
    // app/api/products/[id]/images/route.ts:62-67).
    update: {
      status: "pending_review", storagePath: path, publicUrl,
      error: null, rejectionReason: null, approvedByEmail: null, approvedAt: null
    }
  });

  // So depois do banco ja apontar pro arquivo novo - se apagasse antes e o
  // update falhasse, o slot ficaria apontando pra um arquivo que nao existe mais.
  if (anterior?.storagePath && anterior.storagePath !== path) await deleteImage(anterior.storagePath);

  return NextResponse.json({ ok: true, chart, publicUrl });
}

// DELETE: tira a tabela do produto - o slot deixa de existir. Sem gate de
// conjunto (ver ensureAccess): e a unica saida pra uma tabela que ficou orfa
// depois de o projeto voltar pro conjunto padrao.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id, false);
  if (access.error) return access.error;

  const atual = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: id, slot: SLOT } },
    select: { storagePath: true }
  });
  await prisma.productReview.update({ where: { id }, data: { sizeChart: null } });
  await prisma.productImage.deleteMany({ where: { productReviewId: id, slot: SLOT } });
  // Apagar a linha sem apagar o arquivo deixaria o PNG orfao no Storage pra sempre.
  if (atual?.storagePath) await deleteImage(atual.storagePath);
  return NextResponse.json({ ok: true });
}
