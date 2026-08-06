import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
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
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
    }
  }

  const body = await request.json().catch(() => ({}));
  const str = (value: unknown) => String(value ?? "").trim();
  // PARCIAL: so toca os campos PRESENTES no body. Assim a planilha editavel pode
  // salvar 1 celula sem zerar as demais. O painel do produto manda o form inteiro
  // (todos presentes) -> comportamento identico ao anterior.
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);

  const sheet = fromJsonString<Record<string, any>>(product.rawSpreadsheetData, {});
  const data: Record<string, unknown> = {};

  if (has("originalName")) {
    const name = str(body.originalName) || product.originalName;
    data.originalName = name;
    data.normalizedName = normalizeName(name);
    sheet.Nome = name;
  }
  if (has("sku")) { const v = str(body.sku); data.sku = v || null; sheet.Codigo = v; }
  if (has("gtin")) { const v = str(body.gtin); data.gtin = v || null; sheet.GTIN = v; }
  if (has("brand")) { const v = str(body.brand); data.brand = v || null; sheet.Marca = v; }
  if (has("ncm")) { const v = str(body.ncm); data.ncm = v || null; sheet.NCM = v; }
  if (has("price")) { data.price = parseBrazilianNumber(body.price); sheet["Preço"] = str(body.price); }
  if (has("stock")) { data.stock = parseInteger(body.stock); sheet.Estoque = str(body.stock); }
  if (has("pesoLiquido")) sheet.PesoLiquido = str(body.pesoLiquido);
  if (has("pesoBruto")) sheet.PesoBruto = str(body.pesoBruto);
  if (has("largura")) sheet.Largura = str(body.largura);
  if (has("altura")) sheet.Altura = str(body.altura);
  if (has("profundidade")) sheet.Profundidade = str(body.profundidade);
  if (has("grupo")) sheet.Grupo = str(body.grupo);
  if (has("descricaoCliente")) sheet.DescricaoCliente = str(body.descricaoCliente);

  // Custo e o unico campo desta rota que precisa invalidar aprovacoes de
  // preco aprovadas - foram calculadas com o custo antigo. Os demais campos
  // (nome, preco de venda, peso, etc.) nao afetam a conta de margem/recebivel
  // e continuam sem esse efeito colateral.
  let costChanged = false;
  if (has("cost")) {
    const newCost = parseBrazilianNumber(body.cost);
    costChanged = product.cost !== newCost;
    data.cost = newCost;
    if (newCost == null) {
      // Limpeza genuina do custo: remove a chave principal e os aliases que
      // readProductCost() tambem le (lib/product-cost.ts), senao um valor
      // fantasma de import antigo volta a aparecer (ver Finding 1/2 da revisao).
      delete sheet.Custo;
      delete sheet.custo;
      delete sheet["Custo (R$)"];
      delete sheet["Custo do produto"];
      delete sheet["Preço de Custo"];
    } else {
      sheet.Custo = newCost;
    }
  }

  data.rawSpreadsheetData = toJsonString(sheet);

  await prisma.$transaction(async (database) => {
    await database.productReview.update({ where: { id }, data });
    if (costChanged) {
      await database.marketplacePriceApproval.updateMany({
        where: { productReviewId: id, status: "approved" },
        data: { status: "stale", invalidatedAt: new Date() }
      });
    }
  });

  return NextResponse.json({ ok: true });
}
