import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildBlingCsv } from "@/lib/bling-export";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export async function GET() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return new Response("Selecione um projeto antes de exportar.", { status: 400 });
  }

  const exportableProducts = await prisma.productReview.findMany({
    where: {
      projectId: project.id,
      OR: [
        { status: "ai_generated" },
        { status: "ai_approved" },
        { status: "ready_to_export" },
        { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } }
      ]
    },
    include: {
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true,
      images: true
    },
    orderBy: { createdAt: "asc" }
  });

  const parentSkus = exportableProducts.map((product) => product.sku).filter((sku): sku is string => Boolean(sku));
  const variations = parentSkus.length
    ? await prisma.productReview.findMany({
        where: {
          projectId: project.id,
          relationType: "variation",
          parentSku: { in: parentSkus }
        },
        include: {
          aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
          decisions: { orderBy: { createdAt: "desc" }, take: 1 },
          candidates: true,
          images: true
        },
        orderBy: { createdAt: "asc" }
      })
    : [];
  const variationsByParent = new Map<string, typeof variations>();
  for (const variation of variations) {
    if (!variation.parentSku) continue;
    variationsByParent.set(variation.parentSku, [...(variationsByParent.get(variation.parentSku) ?? []), variation]);
  }

  const products = exportableProducts.flatMap((product) => [product, ...(product.sku ? variationsByParent.get(product.sku) ?? [] : [])]);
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
    data: {
      projectId: project.id,
      userId: user?.id ?? null,
      productCount: products.length,
      fileName,
      filePath
    }
  });

  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename=\"${fileName}\"`
    }
  });
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "projeto";
}
