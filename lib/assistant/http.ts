import { requireAssistantAccess } from "./access";
export class AssistantHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Public origin is server configuration, never a client-supplied proxy header. */
export function assistantPublicOrigin(request?: Request): string {
  const configured = process.env.APP_BASE_URL;
  try {
    if (!configured && process.env.NODE_ENV === 'production') throw Error();
    const url = new URL(configured || request?.url || '');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) throw Error();
    return url.origin;
  } catch {
    throw new AssistantHttpError(503, 'Endereço público do assistente não configurado. Avise o administrador.', 'ASSISTANT_ORIGIN_CONFIGURATION');
  }
}

export function assertAssistantOrigin(request: Request, requireHeader = false) {
  const expected = assistantPublicOrigin(request);
  const origin = request.headers.get('origin');
  if ((requireHeader && !origin) || (origin && origin !== expected) || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new AssistantHttpError(403, 'Origem não permitida.', 'ASSISTANT_ORIGIN_DENIED');
  }
}
export async function assistantRoute(
  request: Request,
  mutation: boolean,
  action: (context: { projectId: string; userId: string }) => Promise<Response>,
) {
  try {
    const url = new URL(request.url),
      projectId = url.searchParams.get("projectId");
    if (!projectId) throw new AssistantHttpError(400, "Projeto obrigatório.");
    if (mutation) assertAssistantOrigin(request);
    const { context } = await requireAssistantAccess(projectId);
    return await action(context);
  } catch (error) {
    const status =
      error instanceof Error &&
      "status" in error &&
      typeof error.status === "number"
        ? error.status
        : 500;
    return Response.json(
      {
        ...(error instanceof AssistantHttpError && error.code ? {code:error.code} : {}),
        error:
          status < 500 && error instanceof Error
            ? error.message
            : "Não foi possível concluir a operação.",
      },
      { status },
    );
  }
}
export async function readLimitedBody(
  request: Request,
  limit: number,
): Promise<Uint8Array> {
  if (Number(request.headers.get("content-length") || 0) > limit) {
    await request.body?.cancel();
    throw new AssistantHttpError(413, "Dados excedem o limite.");
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader(),
    chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new AssistantHttpError(413, "Dados excedem o limite.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}
export async function jsonBody(request: Request) {
  const bytes = await readLimitedBody(request, 1000000);
  try {
    const value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw Error();
    return value;
  } catch {
    throw new AssistantHttpError(400, "Dados inválidos.");
  }
}
export async function boundedFormData(request: Request, limit = 5300000) {
  const bytes = await readLimitedBody(request, limit);
  try {
    return await new Response(Uint8Array.from(bytes).buffer, {
      headers: { "content-type": request.headers.get("content-type") || "" },
    }).formData();
  } catch {
    throw new AssistantHttpError(400, "Arquivo inválido.");
  }
}

export function requestKey(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 100)
    throw new AssistantHttpError(400, "Chave da operação obrigatória.");
  return value;
}
