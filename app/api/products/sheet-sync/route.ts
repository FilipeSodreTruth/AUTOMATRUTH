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
    select: { id: true, sku: true, cost: true, rawSpreadsheetData: true }
  });
  const bySku = new Map<string, { id: string; cost: number | null; rawSpreadsheetData: string | null }>();
  for (const p of existing) {
    const s = (p.sku ?? "").trim();
    if (s && !bySku.has(s)) bySku.set(s, { id: p.id, cost: p.cost, rawSpreadsheetData: p.rawSpreadsheetData });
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

        // Custo e o unico campo que precisa invalidar aprovacoes de preco aprovadas
        // (foram calculadas com o custo antigo) - mesmo efeito colateral que a
        // edicao manual celula-a-celula (sheet-data/route.ts) ja tem.
        //
        // emptyCanonicalRow() (lib/spreadsheet-grid.ts) inicializa TODA coluna
        // obrigatoria com "", inclusive Custo - entao norm.Custo e sempre uma
        // string, nunca undefined, mesmo pra CSV exportado ANTES desta feature
        // existir. Celula em branco = "nao mexer no custo existente", nunca
        // "zerar o custo": senao reimportar um CSV antigo apaga cost + o
        // espelho em rawSpreadsheetData (derrubando os aliases que
        // readProductCost() le) e invalida toda aprovacao de preco aprovada.
        const hasCusto = String(norm.Custo ?? "").trim() !== "";
        const newCost = hasCusto ? parseBrazilianNumber(norm.Custo) : match.cost;
        const costChanged = hasCusto && match.cost !== newCost;
        if (hasCusto) sheet.Custo = norm.Custo;

        await prisma.$transaction(async (database) => {
          await database.productReview.update({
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
              cost: newCost,
              rawSpreadsheetData: toJsonString(sheet)
            }
          });
          if (costChanged) {
            await database.marketplacePriceApproval.updateMany({
              where: { productReviewId: match.id, status: "approved" },
              data: { status: "stale", invalidatedAt: new Date() }
            });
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
