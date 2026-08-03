import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createOpportunityStudy, OpportunityStudyInputError } from "@/lib/opportunities/create-study";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import {
  deleteObject,
  OPPORTUNITY_STORAGE_BUCKET,
  uploadPrivateObject
} from "@/lib/supabase-storage";

export const dynamic = "force-dynamic";

const PDF_CONTENT_TYPE = "application/pdf";
const PDF_MAX_BYTES = 52_428_800;
const PDF_MAGIC = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function isUploadedFile(value: FormDataEntryValue | null): value is File {
  return value !== null && typeof value !== "string";
}

function hasPdfMagic(bytes: Uint8Array): boolean {
  return PDF_MAGIC.every((value, index) => bytes[index] === value);
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem criar estudos.", 403);

  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Envie os arquivos em multipart/form-data.", 400);

  const csv = form.get("csv");
  const pdf = form.get("pdf");
  const rawTargetCount = form.get("targetCount");
  if (!isUploadedFile(csv)) return jsonError("Envie o catalogo no campo csv.", 400);
  if (!isUploadedFile(pdf)) return jsonError("Envie o catalogo de origem no campo pdf.", 400);
  if (typeof rawTargetCount !== "string" || rawTargetCount.trim() !== "30") {
    return jsonError("targetCount deve ser exatamente 30.", 400);
  }
  if (csv.size === 0) return jsonError("O arquivo CSV esta vazio.", 400);
  if (pdf.type !== PDF_CONTENT_TYPE) return jsonError("O arquivo PDF deve usar application/pdf.", 400);
  if (pdf.size === 0) return jsonError("O arquivo PDF esta vazio.", 400);
  if (pdf.size > PDF_MAX_BYTES) return jsonError("O arquivo PDF excede o limite de 50 MiB.", 413);

  const pdfBytes = new Uint8Array(await pdf.arrayBuffer());
  if (!hasPdfMagic(pdfBytes)) return jsonError("O arquivo enviado nao possui cabecalho PDF valido.", 400);

  const csvBytes = new Uint8Array(await csv.arrayBuffer());
  const csvText = new TextDecoder().decode(csvBytes);
  const sourceHash = createHash("sha256").update(csvBytes).digest("hex");
  const batchId = randomUUID();
  const storagePath = `opportunities/${project.id}/${batchId}/source.pdf`;
  const seedValue = form.get("seed");
  const nameValue = form.get("name");
  const seed = (typeof seedValue === "string" ? seedValue.trim() : "") || randomUUID();
  const name = (typeof nameValue === "string" ? nameValue.trim() : "") || "Estudo de oportunidades";

  let sourcePdfPath: string;
  try {
    ({ path: sourcePdfPath } = await uploadPrivateObject(
      OPPORTUNITY_STORAGE_BUCKET,
      storagePath,
      pdfBytes,
      PDF_CONTENT_TYPE
    ));
  } catch {
    return jsonError("Falha ao armazenar o PDF de origem.", 502);
  }

  try {
    const study = await createOpportunityStudy({
      batchId,
      projectId: project.id,
      userId: user.id,
      name,
      csvText,
      sourceFileName: csv.name,
      sourceHash,
      // O nome do campo no schema e legado; o valor e um caminho privado.
      sourcePdfUrl: sourcePdfPath,
      seed,
      targetCount: 30
    });
    return NextResponse.json({ ok: true, ...study }, { status: 201 });
  } catch (error) {
    try {
      await deleteObject(storagePath, OPPORTUNITY_STORAGE_BUCKET);
    } catch (cleanupError) {
      console.error("Falha ao limpar PDF apos erro na criacao do estudo.", cleanupError);
    }
    if (error instanceof OpportunityStudyInputError || error instanceof RangeError) {
      return jsonError(error.message, 400);
    }
    return jsonError("Falha ao criar o estudo.", 500);
  }
}
