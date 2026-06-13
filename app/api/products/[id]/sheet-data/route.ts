import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { normalizeName, parseBrazilianNumber, parseInteger } from "@/lib/utils";

// Edicao manual dos dados da planilha de um produto (sem precisar reimportar).
// Atualiza as colunas do ProductReview e os campos correspondentes dentro do
// rawSpreadsheetData (que e o que o export Bling le para pesos/medidas/descricao).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });

  const product = await prisma.productReview.findUnique({ where: { id } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId } });
    if (project && !canAccessProject(user, project)) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
    }
  }

  const body = await request.json().catch(() => ({}));
  const str = (value: unknown) => String(value ?? "").trim();

  const originalName = str(body.originalName) || product.originalName;
  const sku = str(body.sku);
  const gtin = str(body.gtin);
  const brand = str(body.brand);
  const ncm = str(body.ncm);
  const price = parseBrazilianNumber(body.price);
  const stock = parseInteger(body.stock);

  // Atualiza os campos correspondentes dentro do rawSpreadsheetData, preservando o resto.
  const sheet = fromJsonString<Record<string, any>>(product.rawSpreadsheetData, {});
  sheet.Nome = originalName;
  sheet.Codigo = sku;
  sheet.GTIN = gtin;
  sheet.Marca = brand;
  sheet.NCM = ncm;
  sheet["Preço"] = str(body.price);
  sheet.Estoque = str(body.stock);
  sheet.PesoLiquido = str(body.pesoLiquido);
  sheet.PesoBruto = str(body.pesoBruto);
  sheet.Largura = str(body.largura);
  sheet.Altura = str(body.altura);
  sheet.Profundidade = str(body.profundidade);
  sheet.Grupo = str(body.grupo);
  sheet.DescricaoCliente = str(body.descricaoCliente);

  await prisma.productReview.update({
    where: { id },
    data: {
      originalName,
      normalizedName: normalizeName(originalName),
      sku: sku || null,
      gtin: gtin || null,
      brand: brand || null,
      ncm: ncm || null,
      price,
      stock,
      rawSpreadsheetData: toJsonString(sheet)
    }
  });

  return NextResponse.json({ ok: true });
}
