import { NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { reopenOpportunityStudy } from "@/lib/opportunities/reopen-study";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const BODY_MAX_BYTES = 2_048;

function jsonError(error: string, status: number, code?: string) {
  return NextResponse.json({ ok: false, ...(code ? { code } : {}), error }, { status });
}

async function parseBody(request: Request): Promise<{ reason: string; operationId: string } | null> {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return null;
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0 || length > BODY_MAX_BYTES) return null;
  }
  const text = await request.text().catch(() => "");
  if (!text || new TextEncoder().encode(text).byteLength > BODY_MAX_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (Object.keys(record).length !== 2 || typeof record.reason !== "string" ||
      typeof record.operationId !== "string" || !/^[A-Za-z0-9_-]{16,80}$/.test(record.operationId)) return null;
    const reason = record.reason.trim().replace(/\s+/g, " ");
    if (reason.length < 10 || reason.length > 500 || /[\u0000-\u001f\u007f]/u.test(reason)) return null;
    return { reason, operationId: record.operationId };
  } catch {
    return null;
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem reabrir estudos.", 403);
  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);
  const body = await parseBody(request);
  if (!body) return jsonError("Informe exatamente um motivo entre 10 e 500 caracteres.", 400, "reason_invalid");
  const { id } = await context.params;

  try {
    const result = await reopenOpportunityStudy({
      batchId: id,
      projectId: project.id,
      userId: user.id,
      actor: { id: user.id, email: user.email },
      operationId: body.operationId,
      reason: body.reason
    });
    if (result.ok) return NextResponse.json(result);
    return NextResponse.json(result, { status: result.code === "study_not_found" ? 404 : result.code === "reason_invalid" ? 400 : 409 });
  } catch (error) {
    console.error("Falha tecnica ao reabrir estudo de oportunidades.", error);
    return jsonError("Falha ao reabrir o estudo.", 500);
  }
}
