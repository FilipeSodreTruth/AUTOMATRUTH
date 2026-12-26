// Revisao do cadastro: gestor analisa, analista corrige, cliente aprova.
import type { Prisma } from "@prisma/client";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { fromJsonString } from "@/lib/json";
import { verifyToken } from "@/lib/auth-token";
import { imageSetOf } from "@/lib/image-sets";
import { finalizeProduct } from "@/lib/product-report";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { activeProject } from "@/lib/portal-access";
import { reviewPhase, type ReviewNoteView, type ReviewState } from "@/lib/review-phase";

// O rascunho fica salvo entre visitas, mas só vira um pedido interno no envio da lista.
const draft = "cliente_rascunho";
export const submittedNote = { origin: { not: draft } };
export const REVIEW_COOKIE = "truth_revisao";
export type Actor = { role: "gestor" | "equipe" | "cliente"; name: string };

// Quem esta revisando: gestor (admin do app, ou acesso assinado que o CRM emite
// depois de conferir o cargo la) ou equipe (quem ja tem acesso ao projeto).
export async function reviewActor(projectId: string): Promise<Actor | null> {
  const token = await verifyToken((await cookies()).get(REVIEW_COOKIE)?.value || "");
  if (token?.scope === "review" && token.projectId === projectId) return { role: "gestor", name: token.sub || "Gestor" };
  const user = await getSessionUser();
  if (!user || isCliente(user)) return null;
  const project = await prisma.project.findFirst({ where: { id: projectId, ...activeProject }, select: { id: true, ownerId: true } });
  if (!project || !(await ensureProjectAccess(user, project))) return null;
  return { role: isAdmin(user) ? "gestor" : "equipe", name: user.name || user.email };
}

// Andamento e fase de cada projeto. Variacao e produto proibido nao contam: a
// primeira segue o pai (mesma regra do relatorio), o segundo nunca finaliza.
export async function projectProgress(ids: string[], db: Prisma.TransactionClient = prisma) {
  const [projects, rows, withText, notes] = await Promise.all([
    db.project.findMany({
      where: { id: { in: ids }, ...activeProject },
      select: { id: true, name: true, reviewStage: true, reviewStageAt: true, imageSet: true, requiredPhotoCount: true,
        baseOnly: true, owner: { select: { clientAccountId: true } } }
    }),
    db.productReview.findMany({
      // `not` descarta NULL no SQL: produto antigo sem tipo tambem conta.
      where: { projectId: { in: ids }, status: { not: "prohibited" }, OR: [{ relationType: null }, { relationType: { not: "variation" } }] },
      select: {
        id: true, projectId: true, createdAt: true, updatedAt: true, ownImages: true,
        aiGenerations: { orderBy: { createdAt: "desc" },
          select: { id: true, status: true, approvedByEmail: true, approvedAt: true, createdAt: true, updatedAt: true } },
        images: { select: { slot: true, status: true, updatedAt: true, approvedAt: true } }
      }
    }),
    // Mesmo teste de "tem texto?" do relatorio, feito no banco para nao trazer o HTML.
    db.$queryRaw<Array<{ id: string }>>`
      SELECT g.id FROM "AiGeneration" g JOIN "ProductReview" p ON p.id = g."productReviewId"
      WHERE p."projectId" = ANY(${ids}) AND g.status = 'ai_approved'
        AND (COALESCE(TRIM(g."titleSeo"), '') <> '' OR COALESCE(TRIM(g."descriptionHtml"), '') <> '')`,
    db.reviewNote.groupBy({ by: ["projectId"], where: { projectId: { in: ids }, resolvedAt: null, ...submittedNote }, _count: true })
  ]);
  const text = new Set(withText.map((g) => g.id));
  const open = new Map(notes.map((n) => [n.projectId, n._count]));

  return projects.map((project) => {
    const mine = rows.filter((r) => r.projectId === project.id);
    let withTextCount = 0;
    const finalized = mine.flatMap((r) => {
      const aiGenerations = r.aiGenerations.map((g) => ({ ...g, hasContent: text.has(g.id) }));
      if (aiGenerations.some((g) => g.hasContent)) withTextCount++;
      return finalizeProduct({
        ...r, projectName: project.name, imageSet: imageSetOf(project),
        requiredPhotoCount: project.requiredPhotoCount, baseOnly: project.baseOnly, aiGenerations,
        // Data da APROVACAO da foto: o updatedAt anda por qualquer motivo e
        // devolveria para revisao um projeto que ninguem alterou.
        images: r.images.map((i) => ({ ...i, updatedAt: i.approvedAt ?? i.updatedAt }))
      }) ?? [];
    });
    const state: ReviewState = {
      total: mine.length, finalized: finalized.length, openNotes: open.get(project.id) ?? 0,
      stage: project.reviewStage, stageAt: project.reviewStageAt,
      lastFinalizedAt: finalized.reduce<Date | null>((max, f) => (!max || f.finalizedAt > max ? f.finalizedAt : max), null)
    };
    return { id: project.id, name: project.name, total: state.total, finalized: state.finalized,
      withText: withTextCount, openNotes: state.openNotes, phase: reviewPhase(state) };
  });
}

export async function reviewView(projectId: string, role: Actor["role"]) {
  const [[progress], notes] = await Promise.all([
    projectProgress([projectId]),
    prisma.reviewNote.findMany({
      // O cliente nunca ve o que o gestor escreveu para a equipe.
      where: { projectId, ...(role === "cliente" ? { origin: { in: ["cliente", draft] } } : submittedNote) },
      orderBy: { createdAt: "asc" }
    })
  ]);
  const view: ReviewNoteView[] = notes.map((n) => ({
    id: n.id, productId: n.productReviewId, origin: n.origin === draft ? "cliente" : n.origin, target: n.target, photoUrl: n.photoUrl, text: n.text,
    author: n.author, createdAt: n.createdAt.toISOString(), resolved: !!n.resolvedAt
  }));
  return { role, projectId, phase: progress?.phase ?? "vazio", total: progress?.total ?? 0, finalized: progress?.finalized ?? 0, notes: view };
}
export type ReviewView = Awaited<ReturnType<typeof reviewView>>;

function hasPhoto(product: { ownImages: string | null; images: { publicUrl: string | null }[] }, url: string) {
  const own = fromJsonString<string[]>(product.ownImages, []);
  return /^https?:\/\//i.test(url) && (own.length ? own : product.images.map(i => i.publicUrl)).includes(url);
}

const photoSelection = {
  ownImages: true,
  images: { where: { status: { in: ["approved", "pending_review"] } }, select: { publicUrl: true } }
};
const TARGETS = ["titulo", "descricao", "foto", "geral"];
const fail = (error: string, status = 400) => Response.json({ ok: false, error }, { status });

// Todas as acoes da revisao passam por aqui, venham da equipe ou da vitrine do cliente.
export async function handleReview(projectId: string, actor: Actor | null, request: Request) {
  if (!actor) return fail("Sem acesso a esta revisão. Abra de novo pelo link.", 401);
  // Cookie + JSON obrigatorio: formulario de outro site nao consegue mandar.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return fail("Formato inválido.", 415);
  const body = await request.json().catch(() => null);
  const action = String(body?.action ?? "");
  const result = await prisma.$transaction(async db => {
    // Serializa o envio, a edição da lista e a aprovação para o mesmo projeto.
    await db.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
    const [progress] = await projectProgress([projectId], db);
    if (!progress) return fail("Projeto não encontrado.", 404);
    const { phase } = progress;
    const isClient = actor.role === "cliente";
    const reviewer = actor.role !== "equipe";
    if (isClient && phase !== "aprovado") return fail("Este cadastro não está aguardando a sua aprovação agora.", 409);
    const mine = { projectId, origin: isClient ? { in: [draft, "cliente"] } : "gestor", resolvedAt: null };
    const decide = (reviewStage: string | null) =>
      db.project.update({ where: { id: projectId }, data: { reviewStage, reviewStageAt: new Date() } });

    if (action === "note" && reviewer) {
      const text = String(body.text ?? "").trim();
      const target = String(body.target ?? "");
      if (!text || text.length > 2000 || !TARGETS.includes(target)) return fail("Escreva o que precisa mudar (até 2000 caracteres).");
      const product = await db.productReview.findFirst({
        where: { id: String(body.productId ?? ""), projectId },
        select: { id: true, ...photoSelection }
      });
      if (!product) return fail("Produto não encontrado.", 404);
      const photoUrl = target === "foto" ? String(body.photoUrl ?? "") : null;
      if (photoUrl !== null && !hasPhoto(product, photoUrl)) {
        return fail("Essa foto mudou. Atualize a página e aponte de novo.", 409);
      }
      await db.reviewNote.create({ data: { projectId, origin: isClient ? draft : "gestor", productReviewId: product.id, target, photoUrl, text, author: actor.name } });
      // Rodada nova: sem isto a devolucao ANTERIOR ainda gravada faria a fase virar
      // "ajustes" no primeiro apontamento, com o gestor ainda no meio da analise.
      if (phase === "revisao") await decide(null);
    } else if (action === "remove" && reviewer) {
      await db.reviewNote.deleteMany({ where: { ...mine, id: String(body.id ?? "") } });
    } else if ((action === "resolve" || action === "reopen") && !isClient) {
      const changed = await db.reviewNote.updateMany({
        where: { id: String(body.id ?? ""), projectId, ...submittedNote },
        data: action === "resolve" ? { resolvedAt: new Date(), resolvedBy: actor.name } : { resolvedAt: null, resolvedBy: null }
      });
      if (!changed.count) return fail("Ajuste não encontrado.", 404);
    } else if (action === "return" && reviewer) {
      const notes = await db.reviewNote.findMany({ where: mine, select: { id: true, productReviewId: true, photoUrl: true } });
      if (!notes.length) return fail("Aponte ao menos um ajuste antes de devolver.", 409);
      if (isClient && body.ids !== undefined) {
        const ids = new Set(Array.isArray(body.ids) ? body.ids : []);
        if (ids.size !== notes.length || notes.some(n => !ids.has(n.id))) {
          return fail("A lista mudou. Atualize a vitrine e confira os ajustes antes de enviar.", 409);
        }
      }
      const photos = notes.filter(n => n.photoUrl);
      if (isClient && photos.length) {
        const products = await db.productReview.findMany({
          where: { projectId, id: { in: photos.map(n => n.productReviewId) } },
          select: { id: true, ...photoSelection }
        });
        const byId = new Map(products.map(p => [p.id, p]));
        for (const note of photos) {
          const product = byId.get(note.productReviewId);
          if (!product || !hasPhoto(product, note.photoUrl!)) {
            return fail("Uma foto da lista mudou. Atualize a página, remova o pedido antigo e selecione a nova foto.", 409);
          }
        }
      }
      if (isClient) await db.reviewNote.updateMany({
        where: { projectId, origin: draft, resolvedAt: null }, data: { origin: "cliente" }
      });
      await decide(isClient ? "cliente_ajustes" : "ajustes");
    } else if (action === "approve" && reviewer) {
      if (!isClient && phase !== "revisao") return fail("Este cadastro ainda não está pronto para aprovar.", 409);
      if (progress.openNotes || (isClient && await db.reviewNote.count({ where: mine }))) return fail("Ainda há apontamentos em aberto.", 409);
      await decide(isClient ? "cliente_aprovado" : "aprovado");
    } else return fail("Ação não permitida.", 403);

    return progress;
  });
  if (result instanceof Response) return result;
  if (action === "return" || action === "approve") {
    // actorEmail guarda quem decidiu mesmo quando nao e usuario do app (gestor do CRM, cliente).
    await prisma.auditLog.create({ data: { action: `review.${action}`, actorEmail: actor.name, targetType: "project",
      targetId: projectId, targetName: result.name, detail: JSON.stringify({ papel: actor.role }) } })
      .catch((e: unknown) => console.error("[audit] falha ao gravar revisao", e));
  }
  return Response.json({ ok: true, review: await reviewView(projectId, actor.role) });
}
