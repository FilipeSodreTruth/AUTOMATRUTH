import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { signToken } from "@/lib/auth-token";
import { normalizeErp } from "@/lib/erp";
import { importRow } from "@/lib/import-row";
import { classifyProductCategories } from "@/lib/product-category-import";
import { checkImportAllowance } from "@/lib/client-account-db";
import { gateProjectMutation } from "@/lib/client-gate";
import { normalizeForUpload } from "@/lib/image-normalize";
import { uploadImage } from "@/lib/supabase-storage";
import { toJsonString } from "@/lib/json";
import { activeProject } from "@/lib/portal-access";
import { projectProgress } from "@/lib/review";

export const dynamic = "force-dynamic";

// Porta do CRM, servidor a servidor (edge function `automatruth`). Quem pode o
// que e decidido LA, pelo cargo do usuario; aqui so entra quem tem o segredo.
function authorized(request: Request) {
  const secret = process.env.CRM_API_SECRET;
  if (!secret) return false;
  const hash = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`));
}

const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const internal = { role: { in: ["admin", "operador"] } };

export async function POST(request: Request) {
  if (!authorized(request)) return fail("Nao autorizado.", 401);
  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) return importProduct(await request.formData());
  const body = await request.json().catch(() => ({}));

  switch (body.action) {
    // Andamento dos projetos pedidos. O que nao voltar foi apagado ou arquivado.
    case "status": {
      const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 300) : [];
      return NextResponse.json({ ok: true, projects: ids.length ? await projectProgress(ids) : [] });
    }
    // Para o dialogo de criar/vincular.
    case "options": {
      const [projects, users] = await Promise.all([
        prisma.project.findMany({ where: activeProject, orderBy: { updatedAt: "desc" },
          select: { id: true, name: true, owner: { select: { name: true, email: true } }, _count: { select: { products: true } } } }),
        prisma.user.findMany({ where: internal, orderBy: { email: "asc" }, select: { id: true, name: true, email: true } })
      ]);
      return NextResponse.json({ ok: true, users, projects: projects.map((p) => ({
        id: p.id, name: p.name, owner: p.owner.name || p.owner.email, products: p._count.products })) });
    }
    case "create": {
      const name = String(body.name ?? "").trim();
      if (!name || name.length > 200) return fail("Informe o nome do projeto.");
      const owner = await prisma.user.findFirst({ where: { ...internal, id: String(body.ownerId ?? "") }, select: { id: true } });
      if (!owner) return fail("Escolha quem vai cuidar do projeto no AutomaTruth.");
      const project = await prisma.project.create({
        data: { name, ownerId: owner.id, erp: normalizeErp(body.erp), baseOnly: body.baseOnly === true }, select: { id: true, name: true }
      });
      return NextResponse.json({ ok: true, project });
    }
    // Entrada do gestor sem login no app: vale 2 minutos e so serve para trocar
    // pelo cookie da revisao daquele projeto.
    case "review-link": {
      const project = await prisma.project.findFirst({ where: { ...activeProject, id: String(body.projectId ?? "") }, select: { id: true } });
      if (!project) return fail("Projeto nao encontrado no AutomaTruth.", 404);
      const token = await signToken({ scope: "review", projectId: project.id, sub: String(body.name || "Gestor").slice(0, 120),
        exp: Math.floor(Date.now() / 1000) + 120 });
      return NextResponse.json({ ok: true, path: `/revisao/${project.id}/entrar?t=${encodeURIComponent(token)}` });
    }
  }
  return fail("Acao desconhecida.");
}

// UM produto por chamada, com as fotos: cada um entra inteiro ou nao entra, e
// repetir a importacao so completa o que faltou.
async function importProduct(form: FormData) {
  const projectId = String(form.get("projectId") ?? "");
  const row = JSON.parse(String(form.get("row") ?? "null")) as Record<string, string> | null;
  if (!row?.RowId || !row.Nome) return fail("Produto sem nome ou sem identificador.");
  const project = await prisma.project.findFirst({ where: { ...activeProject, id: projectId }, select: { id: true } });
  if (!project) return fail("Projeto nao encontrado no AutomaTruth.", 404);
  const gate = await gateProjectMutation(projectId);
  if (gate) return gate;

  const existing = await prisma.productReview.findFirst({
    where: { projectId, OR: [{ rowId: row.RowId }, ...(row.Codigo ? [{ sku: { equals: row.Codigo, mode: "insensitive" as const } }] : [])] },
    select: { id: true, rowId: true, aiReferenceImages: true }
  });
  let id = existing?.id;
  if (!id) {
    const allowance = await checkImportAllowance(projectId, 1);
    if (!allowance.allowed) return fail(allowance.error, 403);
    const line = (await prisma.productReview.count({ where: { projectId } })) + 2;
    const result = await importRow(projectId, row, line, { preserveSkus: true, decimalNumbers: true });
    if (!result.ok) return fail(result.error, 502);
    id = result.productReviewId;
    await classifyProductCategories(projectId, [id]);
  }

  // Foto do cliente vira REFERENCIA da IA, nunca foto final. Produto que ja tem
  // referencia (ou que veio de outra importacao, casado so pelo SKU) nao e mexido.
  const files = form.getAll("photos").filter((f): f is File => f instanceof File);
  const addPhotos = files.length > 0 && !existing?.aiReferenceImages && (!existing || existing.rowId === row.RowId);
  if (addPhotos) {
    try {
      const urls: string[] = [];
      for (const file of files) {
        const img = await normalizeForUpload(await file.arrayBuffer(), file.type || "image/jpeg", "jpg");
        // O upsert repete o mesmo objeto após uma falha parcial, mesmo se a ordem mudar.
        const digest = createHash("sha256").update(img.bytes).digest("hex");
        const path = `${projectId}/${id}/airef/import-${digest}.${img.ext}`;
        urls.push((await uploadImage(path, img.bytes, img.contentType)).publicUrl);
      }
      const saved = await prisma.productReview.updateMany({
        where: { id, projectId, aiReferenceImages: existing?.aiReferenceImages ?? null },
        data: { aiReferenceImages: toJsonString(urls), aiReferenceSource: "own" }
      });
      if (!saved.count) return NextResponse.json({ ok: true, created: !existing, photos: 0,
        warning: "As referências mudaram durante a importação. Confira as fotos no cadastro." });
    } catch (error) {
      console.error("[crm] foto do produto nao salva", id, error);
      return NextResponse.json({ ok: true, created: !existing, photos: 0, warning: "Produto entrou, mas as fotos não. Importe de novo para completar." });
    }
  }
  return NextResponse.json({ ok: true, created: !existing, photos: addPhotos ? files.length : 0 });
}
