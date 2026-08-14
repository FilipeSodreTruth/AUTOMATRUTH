import { NextResponse } from "next/server";
import { normalizeSpreadsheetRow } from "@/lib/curation-engine";
import { importRow } from "@/lib/import-row";
import { fromJsonString, toJsonString } from "@/lib/json";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { validateSpreadsheetColumns } from "@/lib/spreadsheet";
import { normalizeName, parseBrazilianNumber, parseInteger } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Sincroniza uma planilha reimportada: casa por SKU e ATUALIZA os produtos que ja
// existem; linhas sem SKU correspondente viram produtos NOVOS (via importRow, com
// lookup no ML). Operador + admin, nao cliente. Body: { rows: [ {colunas canonicas...} ] }.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 });
  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const payload = await request.json().catch(() => ({}));
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  if (!rows.length) return NextResponse.json({ ok: false, error: "Nenhuma linha recebida." }, { status: 400 });

  const missing = validateSpreadsheetColumns(Object.keys(rows[0] ?? {}));
  if (missing.length) return NextResponse.json({ ok: false, error: "Colunas obrigatorias ausentes", missingColumns: missing }, { status: 400 });

  // Mapa SKU -> produto (SKU nao vazio; duplicado fica com o primeiro).
  const existing = await prisma.productReview.findMany({
    where: { projectId: project.id },
    select: { id: true, sku: true, rawSpreadsheetData: true }
  });
  const bySku = new Map<string, { id: string; rawSpreadsheetData: string | null }>();
  for (const p of existing) {
    const s = (p.sku ?? "").trim();
    if (s && !bySku.has(s)) bySku.set(s, { id: p.id, rawSpreadsheetData: p.rawSpreadsheetData });
  }

  let updated = 0;
  let created = 0;
  let failed = 0;
  const results: Array<Record<string, unknown>> = [];

  for (let i = 0; i < rows.length; i++) {
    const line = i + 2;
    const norm = normalizeSpreadsheetRow({ ...rows[i], LinhaPlanilha: line });
    const sku = (norm.Codigo ?? "").trim();
    const match = sku ? bySku.get(sku) : undefined;

    if (match) {
      try {
        // Atualiza os campos do produto + espelha no rawSpreadsheetData (usado pelo
        // export Bling/Olist para pesos/medidas/descricao).
        const sheet = fromJsonString<Record<string, unknown>>(match.rawSpreadsheetData, {});
        sheet.Nome = norm.Nome;
        sheet.Codigo = norm.Codigo;
        sheet.GTIN = norm.GTIN;
        sheet.Marca = norm.Marca;
        sheet.NCM = norm.NCM;
        sheet["Preço"] = norm["Preço"];
        sheet.Estoque = norm.Estoque;
        sheet.PesoLiquido = norm.PesoLiquido;
        sheet.PesoBruto = norm.PesoBruto;
        sheet.Largura = norm.Largura;
        sheet.Altura = norm.Altura;
        sheet.Profundidade = norm.Profundidade;
        sheet.DescricaoCliente = norm.DescricaoCliente;
        sheet.Grupo = norm.Grupo;

        await prisma.productReview.update({
          where: { id: match.id },
          data: {
            originalName: norm.Nome || undefined,
            normalizedName: norm.Nome ? normalizeName(norm.Nome) : undefined,
            sku: norm.Codigo || null,
            gtin: norm.GTIN || null,
            brand: norm.Marca || null,
            ncm: norm.NCM || null,
            price: parseBrazilianNumber(norm["Preço"]),
            stock: parseInteger(norm.Estoque),
            rawSpreadsheetData: toJsonString(sheet)
          }
        });
        updated += 1;
        results.push({ ok: true, action: "updated", sku, name: norm.Nome });
      } catch (e) {
        failed += 1;
        results.push({ ok: false, action: "update", sku, name: norm.Nome, error: e instanceof Error ? e.message : "Falha ao atualizar." });
      }
    } else {
      const r = await importRow(project.id, rows[i], line);
      if (r.ok) {
        created += 1;
        results.push({ ...r, action: "created" });
      } else {
        failed += 1;
        results.push({ ...r, action: "create" });
      }
    }
  }

  return NextResponse.json({ ok: true, total: rows.length, updated, created, failed, results });
}
