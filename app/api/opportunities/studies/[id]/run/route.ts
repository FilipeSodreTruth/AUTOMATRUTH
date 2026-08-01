import { NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import {
  defaultRunItemDependencies,
  runItemStudy,
  type RunItemHttpResult,
  type RunItemInput
} from "@/lib/opportunities/run-item";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const BODY_MAX_BYTES = 4_096;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,191}$/;

type RouteUser = { id: string; role?: string | null };
type RouteProject = { id: string };
type RouteContext = { params: Promise<{ id: string }> };

type OpportunityRunPostDependencies<TUser extends RouteUser> = {
  getUser: () => Promise<TUser | null>;
  isAdmin: (user: TUser | null) => boolean;
  getProject: (user: TUser) => Promise<RouteProject | null>;
  run: (input: RunItemInput) => Promise<RunItemHttpResult>;
};

function response(result: RunItemHttpResult) {
  return NextResponse.json(result.body, { status: result.status });
}

function error(code: string, message: string, status: number) {
  return response({ status, body: { ok: false, code, error: message } });
}

async function parseExactBody(request: Request): Promise<{ itemId: string } | null> {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return null;
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length < 0 || length > BODY_MAX_BYTES) return null;
  }
  const text = await request.text().catch(() => "");
  if (!text || new TextEncoder().encode(text).byteLength > BODY_MAX_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || typeof record.itemId !== "string" || !ID_PATTERN.test(record.itemId)) {
    return null;
  }
  return { itemId: record.itemId };
}

export function createOpportunityRunPost<TUser extends RouteUser>(dependencies: OpportunityRunPostDependencies<TUser>) {
  return async function POST(request: Request, context: RouteContext) {
    const user = await dependencies.getUser();
    if (!user) return error("not_authenticated", "Nao autenticado.", 401);
    if (!dependencies.isAdmin(user)) {
      return error("admin_required", "Apenas administradores podem executar pesquisas.", 403);
    }
    const project = await dependencies.getProject(user);
    if (!project) return error("project_required", "Selecione um projeto.", 400);
    const body = await parseExactBody(request);
    if (!body) return error("body_invalid", "Envie exatamente { itemId } em JSON.", 400);
    const { id: batchId } = await context.params;
    if (!ID_PATTERN.test(batchId)) return error("batch_invalid", "Estudo invalido.", 400);
    return response(await dependencies.run({
      batchId,
      itemId: body.itemId,
      projectId: project.id,
      userId: user.id
    }));
  };
}

export const POST = createOpportunityRunPost({
  getUser: getSessionUser,
  isAdmin,
  getProject: getCurrentProject,
  run: (input) => runItemStudy(input, defaultRunItemDependencies)
});
