import { NextResponse } from "next/server";
import { checkImportAllowance } from "@/lib/client-account-db";
import { gateProjectMutation } from "@/lib/client-gate";
import { importRow } from "@/lib/import-row";
import { classifyProductCategories } from "@/lib/product-category-import";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { validarRelacoes } from "@/lib/relation-type";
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

  // Recusa a planilha INTEIRA quando a coluna de relacao esta errada: tipo fora
  // de Produto Simples/Principal/Variacao (inclusive em branco), ou "Produto
  // Principal" sem nenhuma variacao apontando pra ele. E o unico ponto que ve
  // todas as linhas de uma vez - as demais rotas importam linha a linha e nao
  // teriam como saber se a filha existe. Antes disso o valor entrava como
  // viesse, e pai sem filha travava o codigo de barra em massa (249 produtos
  // corrigidos na mao em 2026-08-24).
  const errosRelacao = validarRelacoes(
    rows.map((row: Record<string, unknown>, index: number) => ({
      linha: index + 2, // +2: cabecalho e linha 1, e a planilha comeca na 2
      sku: skuDaLinha(row),
      tipo: row.RelationType ?? row["Tipo de Produto"] ?? row.TipoProduto,
      parentSku: skuSemHifen(row.CodigoPai ?? row.ParentSku)
    }))
  );
  if (errosRelacao.length) {
    return NextResponse.json({ ok: false, error: errosRelacao.join(" "), errosRelacao }, { status: 400 });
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

// Mesma normalizacao de SKU do curation-engine (stripHyphens): sem isso um pai
// "AB-01" nao casaria com a variacao que aponta pra "AB01".
function skuSemHifen(value: unknown) {
  return String(value ?? "").replace(/-/g, "").trim();
}

function skuDaLinha(row: Record<string, unknown>) {
  return skuSemHifen(row.Codigo ?? row["Código SKU"] ?? row.SKU);
}
