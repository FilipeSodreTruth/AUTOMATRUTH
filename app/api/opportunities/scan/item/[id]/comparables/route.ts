import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { getCurrentProject } from "@/lib/project-context";
import { CENARIOS } from "@/lib/opportunities/competitiveness";
import { recalculateScanSelection } from "@/lib/opportunities/scan-selection";
import { resumirProdutos, type ProdutoCompetitividade } from "@/lib/opportunities/competitiveness-view";

export const dynamic = "force-dynamic";

const error = (message: string, status: number) => NextResponse.json({ ok: false, error: message }, { status });

async function selectionBody(request: Request): Promise<{ selectedIds: string[]; expectedRevision: string } | null> {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return null;
  const text = await request.text().catch(() => "");
  if (Buffer.byteLength(text, "utf8") > 32_768) return null;
  try {
    const body = JSON.parse(text);
    if (!body || Array.isArray(body) || Object.keys(body).length !== 2 || !Array.isArray(body.selectedIds) || body.selectedIds.length > 500) return null;
    if (typeof body.expectedRevision !== "string" || !body.expectedRevision.length || body.expectedRevision.length > 128) return null;
    if (!body.selectedIds.every((id: unknown) => typeof id === "string" && /^[A-Za-z0-9_-]{1,191}$/.test(id))) return null;
    if (new Set(body.selectedIds).size !== body.selectedIds.length) return null;
    return { selectedIds: body.selectedIds, expectedRevision: body.expectedRevision };
  } catch { return null; }
}

type Snapshot = {
  produtos: ProdutoCompetitividade[];
  resumo: ReturnType<typeof resumirProdutos>;
  categoriasSemDimensao: string[];
  calculadoEm: string;
  revisao?: string;
};

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return error("Nao autenticado.", 401);
  if (isCliente(user)) return error("Sem acesso a competitividade.", 403);
  const project = await getCurrentProject(user);
  if (!project) return error("Selecione um projeto.", 400);
  const body = await selectionBody(request);
  if (!body) return error("Envie os IDs dos anuncios escolhidos sem repeticoes e a versao do resultado exibido.", 400);
  const { selectedIds, expectedRevision } = body;
  const { id } = await context.params;
  const item = await prisma.sourcingItem.findFirst({
    where: { id, batch: { projectId: project.id, studyType: "market_scan" } },
    select: {
      id: true, inputName: true, sourceCode: true, cost: true, categoryId: true, categoryStatus: true,
      researchStatus: true,
      batch: { select: { id: true, updatedAt: true, competitivenessJson: true } },
      comparables: {
        orderBy: [{ position: "asc" }, { capturedAt: "desc" }, { id: "asc" }],
        select: { id: true, title: true, price: true, permalink: true, position: true, included: true,
          fullShipping: true, freeShipping: true, sponsored: true, sellerId: true, rawData: true, reviewedAt: true }
      }
    }
  });
  if (!item) return error("Produto nao encontrado nesta varredura.", 404);
  if (item.researchStatus !== "done") return error("Aguarde a coleta deste produto terminar antes de revisar os anuncios.", 409);
  const validIds = new Set(item.comparables.filter(c => typeof c.price === "number" && Number.isFinite(c.price) && c.price > 0).map(c => c.id));
  if (selectedIds.some(id => !validIds.has(id))) return error("Escolha apenas anuncios deste produto com preco valido.", 400);
  let snapshot: Snapshot;
  try { snapshot = JSON.parse(item.batch.competitivenessJson ?? ""); }
  catch { return error("Calcule a rodada antes de selecionar os anuncios.", 409); }
  if (!snapshot || !Array.isArray(snapshot.produtos) || !snapshot.calculadoEm) return error("Recalcule a rodada antes de selecionar os anuncios.", 409);
  if (expectedRevision !== (snapshot.revisao ?? snapshot.calculadoEm)) {
    return error("O resultado foi alterado em outra aba. Recarregue a pagina antes de revisar os anuncios.", 409);
  }
  const previous = snapshot.produtos.find(p => p.id === item.id);
  if (!previous || !CENARIOS.every(({ chave }) => {
    const c = previous.cenarios?.[chave];
    return c && (c.precoAlvo === null || (Number.isFinite(c.precoAlvo) && c.precoAlvo > 0));
  })) return error("Recalcule a rodada antes de selecionar os anuncios.", 409);
  if (previous.custo !== item.cost || previous.categoryId !== item.categoryId) {
    return error("Custo ou categoria mudaram. Recalcule a rodada antes de revisar os anuncios.", 409);
  }

  const reviewedAt = new Date(Math.max(Date.now(), item.batch.updatedAt.getTime() + 1));
  const produto = { ...recalculateScanSelection(item, previous, selectedIds), comparacaoAtualizadaEm: reviewedAt.toISOString() };
  const produtos = snapshot.produtos.map(p => p.id === item.id ? produto : p);
  const resumo = resumirProdutos(produtos);
  const revisao = randomUUID();
  const saved = await prisma.$transaction(async tx => {
    // A versao protege o snapshot completo contra edicoes e recalculos concorrentes.
    const commit = await tx.sourcingBatch.updateMany({
      where: { id: item.batch.id, projectId: project.id, studyType: "market_scan", updatedAt: item.batch.updatedAt },
      data: { competitivenessJson: JSON.stringify({ ...snapshot, produtos, resumo, revisao }), updatedAt: reviewedAt }
    });
    if (commit.count !== 1) return false;
    const review = { reviewedAt, reviewedByEmail: user.email, comparisonConfidence: "high" };
    if (selectedIds.length) await tx.sourcingComparable.updateMany({
      where: { itemId: item.id, id: { in: selectedIds } },
      data: { ...review, included: true, inclusionReasons: "Selecionado manualmente para comparar este produto.", exclusionReasons: null }
    });
    await tx.sourcingComparable.updateMany({
      where: { itemId: item.id, id: { notIn: selectedIds } },
      data: { ...review, included: false, inclusionReasons: null, exclusionReasons: "Retirado manualmente da comparacao deste produto." }
    });
    return true;
  });
  if (!saved) return error("A rodada mudou durante a selecao. Recarregue a pagina e tente novamente.", 409);
  return NextResponse.json({ ok: true, produto, resumo, revisao });
}
