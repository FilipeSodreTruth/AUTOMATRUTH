import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { normalizeRelationType, renomearParentSkuDasVariacoes } from "@/lib/relation-type";
import { getSessionUser } from "@/lib/session";
import { normalizeName, parseBrazilianNumber, parseInteger } from "@/lib/utils";
import { BLING_ATTRIBUTES_KEY, normalizeBlingAttributes } from "@/lib/bling-variation-attributes";

class RelationUpdateError extends Error {}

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

  if (has("blingAttributes")) {
    try {
      const attributes = normalizeBlingAttributes(str(body.blingAttributes));
      const type = normalizeRelationType(body.relationType ?? product.relationType ?? product.productType);
      if (attributes && type !== "variation") {
        return NextResponse.json({ ok: false, error: "Atributos do Bling só se aplicam a variações." }, { status: 400 });
      }
      if (attributes) sheet[BLING_ATTRIBUTES_KEY] = attributes;
      else delete sheet[BLING_ATTRIBUTES_KEY];
    } catch (error) {
      return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Atributos inválidos." }, { status: 400 });
    }
  }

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

  const relationType = has("relationType") ? normalizeRelationType(body.relationType) : null;
  if (has("relationType") && !relationType) {
    return NextResponse.json({ ok: false, error: "Tipo inválido. Use Produto Simples, Produto Principal ou Variação." }, { status: 400 });
  }
  const requestedParentSku = has("parentSku") ? str(body.parentSku) : String(product.parentSku ?? "").trim();
  if (relationType) {
    data.relationType = relationType;
    sheet["Tipo de Produto"] = relationType === "parent" ? "Produto Principal" : relationType === "variation" ? "Variação" : "Produto Simples";
    if (relationType === "variation") {
      if (!requestedParentSku) {
        return NextResponse.json({ ok: false, error: "Informe o SKU do produto principal para esta variação." }, { status: 400 });
      }
      data.parentSku = requestedParentSku;
      sheet.CodigoPai = requestedParentSku;
    } else {
      data.parentSku = null;
      delete sheet.CodigoPai;
      delete sheet["Código Pai"];
    }
  } else if (has("parentSku")) {
    return NextResponse.json({ ok: false, error: "Altere o tipo para Variação antes de informar um SKU pai." }, { status: 400 });
  }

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

  try {
    await prisma.$transaction(async (database) => {
      if (relationType === "variation") {
        const parent = await database.productReview.findFirst({
          where: {
            sku: requestedParentSku,
            relationType: "parent",
            projectId: product.projectId,
            id: { not: id }
          },
          select: { id: true }
        });
        if (!parent) throw new RelationUpdateError("O SKU pai informado não corresponde a um Produto Principal deste projeto.");
      }
      if (relationType && relationType !== "parent" && product.sku) {
        const children = await database.productReview.count({
          where: { projectId: product.projectId, relationType: "variation", parentSku: product.sku }
        });
        if (children > 0) {
          throw new RelationUpdateError(`Este produto tem ${children} variação(ões) vinculada(s). Reassocie-as antes de mudar o tipo.`);
        }
      }
      await database.productReview.update({ where: { id }, data });
      if (has("sku") && product.projectId) {
        await renomearParentSkuDasVariacoes(database, product.projectId, product.sku, str(body.sku));
      }
      if (costChanged) {
        await database.marketplacePriceApproval.updateMany({
          where: { productReviewId: id, status: "approved" },
          data: { status: "stale", invalidatedAt: new Date() }
        });
      }
    });
  } catch (error) {
    if (error instanceof RelationUpdateError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    }
    throw error;
  }

  return NextResponse.json({ ok: true });
}
