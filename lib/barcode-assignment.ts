import { fromJsonString, toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";

export type BarcodeAssignOutcome =
  | { kind: "assigned"; code: string }
  | { kind: "empty" }
  | { kind: "race" };

// Atribui manualmente o proximo codigo de barra disponivel do pool interno a
// um produto sem GTIN. Permanente: o codigo NUNCA volta pro pool, mesmo que o
// GTIN do produto seja trocado depois por um valor real do fornecedor -
// EXCETO no caso de corrida tecnica abaixo, onde o codigo nunca chegou a ser
// gravado de verdade em nenhum produto. Compartilhado pela rota individual
// (app/api/products/[id]/barcode/assign) e pela rota em massa
// (app/api/products/barcode/assign-bulk) — as checagens de sessao/role/GTIN
// ja preenchido ficam por conta de quem chama.
export async function assignBarcodeToProduct(
  product: { id: string; sku: string | null; projectId: string | null; rawSpreadsheetData: string | null },
  projectName: string | null,
  user: { id: string; email: string }
): Promise<BarcodeAssignOutcome> {
  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});

  return prisma.$transaction(async (database) => {
    // Compare-and-swap: findFirst + updateMany condicional no status. Se dois
    // operadores clicarem ao mesmo tempo, o updateMany do segundo casa 0 linhas
    // (o Postgres re-avalia o WHERE apos esperar o lock do primeiro) e o loop
    // tenta o proximo codigo disponivel - nunca os dois saem com o mesmo codigo.
    for (let attempt = 0; attempt < 5; attempt++) {
      const next = await database.barcodePoolCode.findFirst({
        where: { status: "available" },
        orderBy: { importedAt: "asc" }
      });
      if (!next) return { kind: "empty" };

      const result = await database.barcodePoolCode.updateMany({
        where: { id: next.id, status: "available" },
        data: {
          status: "assigned",
          assignedAt: new Date(),
          assignedProductReviewId: product.id,
          assignedProductSku: product.sku,
          assignedProjectId: product.projectId,
          assignedProjectName: projectName,
          assignedByUserId: user.id,
          assignedByUserEmail: user.email
        }
      });
      if (result.count !== 1) continue;

      // Grava o GTIN so se o produto continuar sem GTIN neste instante - cobre
      // a corrida de duas requisicoes concorrentes pro MESMO produto (cada uma
      // ja passou pela checagem de GTIN vazio ANTES da transacao comecar).
      const productUpdate = await database.productReview.updateMany({
        where: { id: product.id, gtin: null },
        data: { gtin: next.code, rawSpreadsheetData: toJsonString({ ...sheet, GTIN: next.code }) }
      });
      if (productUpdate.count === 1) {
        return { kind: "assigned", code: next.code as string };
      }

      // Perdeu a corrida: outra requisicao gravou o GTIN entre a atribuicao
      // do codigo e esta gravacao. O codigo nunca foi usado de verdade -
      // devolve pro pool (unico caso em que isso e permitido).
      await database.barcodePoolCode.update({
        where: { id: next.id },
        data: {
          status: "available",
          assignedAt: null,
          assignedProductReviewId: null,
          assignedProductSku: null,
          assignedProjectId: null,
          assignedProjectName: null,
          assignedByUserId: null,
          assignedByUserEmail: null
        }
      });
      return { kind: "race" };
    }
    return { kind: "empty" };
  });
}

export type BarcodeWithdrawalResult = { codes: string[]; requested: number; failed: boolean };

// Retira uma quantidade de codigos do pool pra uso FORA do AutomaTruth -
// mesmo compare-and-swap por codigo de assignBarcodeToProduct, mas sem
// produto: grava so assignedProjectName (texto livre digitado no form).
// assignedProjectId/assignedProductReviewId/assignedProductSku ficam null -
// e assim que o log em /settings distingue isso de uma atribuicao a produto.
// Para assim que o pool esgota, mesmo que nao tenha atendido a quantidade
// inteira pedida - nunca falha tudo por causa do resto.
//
// Cada iteracao e um round-trip de $transaction PROPRIO (nao um transaction
// unico pro lote inteiro) - cada codigo retirado fica commitado e permanente
// assim que sai do loop, o pool e append-only. Se uma dessas transacoes
// estourar (ex.: instabilidade do pooler em lote grande), NAO propaga a
// excecao pra quem chamou: para o loop e devolve o que ja foi retirado ate
// ali, com failed=true. Diferente de poolExhausted (retirada normal, pool so
// acabou) - failed sinaliza uma falha tecnica no meio do caminho, pra quem
// chama nao tratar como "deu tudo certo, so acabou o pool" nem tentar de
// novo sem avisar que ja gastou codigos permanentemente.
export async function withdrawBarcodesForExternalUse(
  quantity: number,
  projectName: string,
  user: { id: string; email: string }
): Promise<BarcodeWithdrawalResult> {
  const codes: string[] = [];
  let failed = false;

  for (let i = 0; i < quantity; i++) {
    let code: string | null;
    try {
      code = await prisma.$transaction(async (database) => {
        for (let attempt = 0; attempt < 5; attempt++) {
          const next = await database.barcodePoolCode.findFirst({
            where: { status: "available" },
            orderBy: { importedAt: "asc" }
          });
          if (!next) return null;

          const result = await database.barcodePoolCode.updateMany({
            where: { id: next.id, status: "available" },
            data: {
              status: "assigned",
              assignedAt: new Date(),
              assignedProjectName: projectName,
              assignedByUserId: user.id,
              assignedByUserEmail: user.email
            }
          });
          if (result.count === 1) return next.code as string;
        }
        return null;
      });
    } catch {
      // Transacao estourou de verdade (nao "pool vazio") - os codigos ja em
      // `codes` foram commitados individualmente antes disso e sao reais.
      // Para o loop, nao tenta o resto, nao propaga - quem chama precisa do
      // que ja foi gasto, nao de um 500 generico.
      failed = true;
      break;
    }

    if (!code) break;
    codes.push(code);
  }

  return { codes, requested: quantity, failed };
}

export type BarcodeUnassignOutcome =
  | { kind: "unassigned" }
  | { kind: "not-pool-code" };

// Desfaz a atribuicao de um codigo do pool interno a um produto - devolve o
// codigo como disponivel pra outro produto usar. So funciona pra codigo que
// veio do pool (rastreado por assignedProductReviewId) E cujo `code` ainda
// bate com o GTIN ATUAL do produto; quem chama ja confirmou isso (ver rota
// unassign - 400 se nao achar). O filtro por `code` cobre o caso de o
// operador ter editado o GTIN a mao depois da atribuicao (ex.: em "Editar
// dados da planilha") sem isso limpar o vinculo antigo em BarcodePoolCode -
// sem o filtro, remover devolveria o codigo antigo do pool E apagaria um
// GTIN real do fornecedor. Diferente de assignBarcodeToProduct, nao precisa
// do loop de compare-and-swap: aqui e uma operacao sobre UM registro ja
// identificado, nao uma disputa pelo "proximo disponivel" do pool.
export async function unassignBarcodeFromProduct(
  product: { id: string; rawSpreadsheetData: string | null; gtin: string | null }
): Promise<BarcodeUnassignOutcome> {
  if (!product.gtin) return { kind: "not-pool-code" };
  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});

  return prisma.$transaction(async (database) => {
    const code = await database.barcodePoolCode.findFirst({
      where: { assignedProductReviewId: product.id, status: "assigned", code: product.gtin as string }
    });
    if (!code) return { kind: "not-pool-code" };

    await database.barcodePoolCode.update({
      where: { id: code.id },
      data: {
        status: "available",
        assignedAt: null,
        assignedProductReviewId: null,
        assignedProductSku: null,
        assignedProjectId: null,
        assignedProjectName: null,
        assignedByUserId: null,
        assignedByUserEmail: null
      }
    });

    await database.productReview.update({
      where: { id: product.id },
      data: { gtin: null, rawSpreadsheetData: toJsonString({ ...sheet, GTIN: undefined }) }
    });

    return { kind: "unassigned" };
  });
}
