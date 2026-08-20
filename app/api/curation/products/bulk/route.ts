import { NextResponse } from "next/server";
import { checkImportAllowance } from "@/lib/client-account-db";
import { gateProjectMutation } from "@/lib/client-gate";
import { importRow } from "@/lib/import-row";
import { classifyProductCategories } from "@/lib/product-category-import";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { validateSpreadsheetColumns } from "@/lib/spreadsheet";

export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) {
    return NextResponse.json({ ok: false, error: "Selecione um projeto antes de importar." }, { status: 400 });
  }

  const payload = await request.json();
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  if (!rows.length) return NextResponse.json({ ok: false, error: "Nenhuma linha recebida" }, { status: 400 });

  const headers = Object.keys(rows[0] ?? {});
  const missingColumns = validateSpreadsheetColumns(headers);
  if (missingColumns.length) {
    return NextResponse.json({ ok: false, error: "Colunas obrigatorias ausentes", missingColumns }, { status: 400 });
  }

  const gate = await gateProjectMutation(project.id);
  if (gate) return gate;
  const allowance = await checkImportAllowance(project.id, rows.length);
  if (!allowance.allowed) return NextResponse.json({ ok: false, error: allowance.error }, { status: 403 });

  const results = [];
  for (let index = 0; index < rows.length; index++) {
    results.push(await importRow(project.id, rows[index], index + 2));
  }

  const importedIds = results
    .filter((item): item is Extract<typeof item, { ok: true }> => item.ok)
    .map((item) => item.productReviewId);
  await classifyProductCategories(project.id, importedIds);

  return NextResponse.json({
    ok: true,
    total: rows.length,
    imported: results.filter((item) => item.ok).length,
    failed: results.filter((item) => !item.ok).length,
    results
  });
}
