import { getSessionUser, isCliente } from "@/lib/session";
import { CatalogError, readCatalog } from "@/lib/meeting-catalog-reader";
export const runtime = "nodejs";
const maxSize = 10 * 1024 * 1024;
const error = (error: string, status = 400) => Response.json({ ok: false, error }, { status });
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user || isCliente(user)) return error("Acesso restrito.", user ? 403 : 401);
  if (Number(request.headers.get("content-length")) > maxSize + 65536) return error("Use até 10 MB.", 413);
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file === "string" || !file.size || !/\.(pdf|xlsx|csv|docx|jpe?g|png)$/i.test(file.name))
      return error("Escolha um arquivo PDF, XLSX, CSV, DOCX, JPG ou PNG.");
    if (file.size > maxSize) return error("Use até 10 MB.", 413);
    const ai = form.get("ai");
    return Response.json(
      { ok: true, ...(await readCatalog(file, ai === "auto" ? "auto" : ai === "1", request.signal)) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    return error(
      e instanceof CatalogError
        ? e.message
        : "Não foi possível abrir o arquivo. Confira o formato e se há senha."
    );
  }
}
