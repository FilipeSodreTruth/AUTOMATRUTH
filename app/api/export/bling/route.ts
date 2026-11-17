import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { manualDescriptionSources, variationPromptIncludesManualDescriptions } from "@/lib/ai-copy";
import { buildBlingCsv } from "@/lib/bling-export";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, type SessionUser } from "@/lib/session";
import type { Project } from "@prisma/client";
import { missingRequiredImages } from "@/lib/erp-export-shared";

// Produtos exportaveis (com descricao gerada/aprovada). `ids` (opcional) limita aos
// produtos SELECIONADOS - so eles, e so os que estiverem prontos.
const EXPORTABLE_OR = [
  { status: "ai_generated" },
  { status: "ai_approved" },
  { status: "ready_to_export" },
  // Produtos PULADOS (sem info p/ titulo/descricao): vao com "REVISAR" no nome.
  { status: "ignored_ml" },
  { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } }
];

const INCLUDE = {
  project: { select: { imageSet: true, owner: { select: { clientAccountId: true } } } },
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
  decisions: { orderBy: { createdAt: "desc" as const }, take: 1 },
  candidates: true,
  images: true,
  webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" as const }, take: 1 }
};

async function buildCsvResponse(user: SessionUser | null, project: Project, ids?: string[], allowIncompleteImages = false) {
  const hasSelection = Boolean(ids && ids.length);
  const exportableProducts = await prisma.productReview.findMany({
    where: {
      projectId: project.id,
      relationType: { not: "variation" },
      // SELECAO (caixinhas): baixa exatamente os selecionados, MESMO sem titulo/
      // descricao (pedido do Filipe). "Baixar tudo" (sem selecao): so os prontos.
      ...(hasSelection ? { id: { in: ids } } : { OR: EXPORTABLE_OR })
    },
    include: INCLUDE,
    orderBy: { createdAt: "asc" }
  });

  if (hasSelection && !exportableProducts.length) {
    return new Response("Nenhum produto valido na selecao (variacoes baixam junto do pai).", { status: 400 });
  }

  const parentSkus = exportableProducts.map((product) => product.sku).filter((sku): sku is string => Boolean(sku));
  const variations = parentSkus.length
    ? await prisma.productReview.findMany({
        where: { projectId: project.id, relationType: "variation", parentSku: { in: parentSkus } },
        include: INCLUDE,
        orderBy: { createdAt: "asc" }
      })
    : [];
  const parentNameBySku = new Map(exportableProducts.filter((p) => p.sku).map((p) => [p.sku!, p.originalName]));
  const variationsNeedingCopy = variations.filter((child) => {
    const manualDescriptions = manualDescriptionSources(child);
    const parentName = child.parentSku ? parentNameBySku.get(child.parentSku) : undefined;
    return manualDescriptions.length > 0 && (
      !parentName || !variationPromptIncludesManualDescriptions(
        child.aiGenerations[0]?.promptUsed,
        parentName,
        manualDescriptions
      )
    );
  });
  if (variationsNeedingCopy.length) {
    const labels = variationsNeedingCopy.map((child) => child.sku || child.originalName).join(", ");
    return new Response(`Gere novamente a descrição combinada destas variações antes de exportar: ${labels}.`, { status: 409 });
  }
  const variationsByParent = new Map<string, typeof variations>();
  for (const variation of variations) {
    if (!variation.parentSku) continue;
    variationsByParent.set(variation.parentSku, [...(variationsByParent.get(variation.parentSku) ?? []), variation]);
  }

  const products = exportableProducts.flatMap((product) => [product, ...(product.sku ? variationsByParent.get(product.sku) ?? [] : [])]);
  // Download explícito da seleção pode servir para completar a planilha fora
  // do app. Nesse caso, mantém todas as linhas e apenas as fotos já aprovadas.
  const blocked = hasSelection && allowIncompleteImages ? [] : products.flatMap((product) => {
    const missing = missingRequiredImages(product as never, project);
    return missing ? [`${product.originalName}: ${missing.join(", ")}`] : [];
  });
  if (blocked.length) {
    return new Response(`Faltam fotos aprovadas para exportar:\n${blocked.join("\n")}`, { status: 409 });
  }
  const csv = buildBlingCsv(products, project.blingTag ?? undefined);
  const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
  const fileName = `bling-${slugify(project.name)}-${stamp}.csv`;

  // Registra a exportacao e guarda uma copia do CSV no volume para re-download.
  let filePath: string | null = null;
  try {
    const baseDir = path.join(path.dirname(String(process.env.DATABASE_URL ?? "file:./dev.db").replace("file:", "")), "exports");
    await mkdir(baseDir, { recursive: true });
    filePath = path.join(baseDir, fileName);
    await writeFile(filePath, csv, "utf-8");
  } catch {
    filePath = null;
  }
  await prisma.exportRecord.create({
    data: { projectId: project.id, userId: user?.id ?? null, productCount: products.length, fileName, filePath }
  });

  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${fileName}"`
    }
  });
}

// GET: baixa TODOS os exportaveis do projeto (compat).
export async function GET() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return new Response("Selecione um projeto antes de exportar.", { status: 400 });
  return buildCsvResponse(user, project);
}

// POST { ids, allowIncompleteImages? }: baixa os selecionados; a opção explícita
// permite que a planilha tenha produtos com fotos incompletas.
export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return new Response("Selecione um projeto antes de exportar.", { status: 400 });
  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body?.ids) ? [...new Set((body.ids as unknown[]).map((x) => String(x)).filter(Boolean))] : [];
  if (!ids.length) return new Response("Selecione ao menos um produto para baixar a planilha.", { status: 400 });
  return buildCsvResponse(user, project, ids, body?.allowIncompleteImages === true);
}

function slugify(value: string) {
  return (
    value
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "projeto"
  );
}
