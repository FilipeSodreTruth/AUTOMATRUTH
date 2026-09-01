// scripts/import-mecanica-forte-93.ts
//
// Importacao pontual (2026-09-01): le a planilha "mecanica-forte-93-produtos-modelo.xlsx"
// (ja convertida em JSON) + o resultado da raspagem Playwright dos LinkAnuncio
// (final.json: fotos validadas e descricao da pagina do fornecedor) e cria os 93
// ProductReview no projeto "Mecanica Forte".
//
// Estado em que o produto FICA (de proposito, nada confirmado):
//   - fotos da pagina rehospedadas no Storage como referencia PROPRIA da IA
//     (aiReferenceImages / aiReferenceSource="own") - NAO confirmadas:
//     imageGenApproved fica false, entao o robo nao pega o produto.
//   - descricao da pagina salva como fonte manual (descricao_do_link), igual ao
//     que a rota /manual-ml-description grava - NAO gera nem aprova copy.
//
// NAO chama o lookup do ML: os links sao de fornecedor (mahle, tecfil, karhub...),
// nao de anuncio, e o n8n nao esta mais no caminho.
//
// Uso: npx tsx scripts/import-mecanica-forte-93.ts --dry | (sem flag = grava)
import fs from "node:fs";
import { buildPersistenceFromResolvedPayload, normalizeSpreadsheetRow, resolveMlLookupToImportPayload } from "../lib/curation-engine";
import { fetchImageBytes, normalizeImageUrl } from "../lib/image-rehost";
import { toJsonString } from "../lib/json";
import { prisma } from "../lib/prisma";
import { checkProhibitedProduct, prohibitedMarketplacesOf } from "../lib/prohibited-products";
import { uploadImage } from "../lib/supabase-storage";

const PROJECT_ID = "cmtabtcbb02g6fhu1embqhawa"; // "Mecanica Forte"
// Entradas: MF93_ROWS = a planilha convertida em JSON (uma linha por produto, com
// os nomes de coluna originais); MF93_SCRAPED = o resultado da raspagem, por SKU
// ({ fotos: string[], description, url }). Os dois ficaram fora do repo.
const ROWS = JSON.parse(fs.readFileSync(process.env.MF93_ROWS ?? "mf93.json", "utf8")) as Record<string, string>[];
const SCRAPED = JSON.parse(fs.readFileSync(process.env.MF93_SCRAPED ?? "final.json", "utf8")) as Record<string, { fotos: string[]; description: string; url: string; morta: boolean; motivo: string }>;
const DRY = process.argv.includes("--dry");
const DESC_MIN = 120; // abaixo disso a "descricao" da pagina e so chamada de marketing

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// A pagina do fornecedor as vezes devolve texto institucional ("A Br Distribuidora
// trabalha em parceria...", "No Canal da Peca voce encontra as melhores ofertas")
// em vez da descricao do item. So aceita se o texto citar a marca ou 2+ palavras
// do nome do produto - senao usa a descricao da planilha, que e curada.
function descreveOProduto(texto: string, nome: string, marca: string) {
  const d = semAcento(texto);
  if (marca && d.includes(semAcento(marca))) return true;
  const tokens = semAcento(nome).split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
  return tokens.filter((t) => d.includes(t)).length >= 2;
}

async function rehost(productReviewId: string, links: string[]) {
  const urls: string[] = [];
  for (const [i, raw] of links.entries()) {
    const url = normalizeImageUrl(raw);
    const got = await fetchImageBytes(url);
    if (!got) { console.warn(`    [foto] falhou baixar: ${url}`); continue; }
    const up = await uploadImage(`${PROJECT_ID}/${productReviewId}/airef/${i}.${got.ext}`, got.bytes, got.contentType);
    urls.push(up.publicUrl);
  }
  return urls;
}

async function processRow(row: Record<string, string>, index: number) {
  const sku = row["Código SKU"];
  const scraped = SCRAPED[sku] ?? { fotos: [], description: "", url: row.LinkAnuncio, morta: true, motivo: "nao raspado" };
  const normalized = normalizeSpreadsheetRow(row, index);
  const label = `[${index + 1}/${ROWS.length}] ${sku} ${normalized.Nome.slice(0, 45)}`;

  // Descricao: a da pagina do fornecedor quando for descricao de verdade; senao a
  // coluna "Principais informacoes do produto" da propria planilha.
  const daPagina = (scraped.description || "").trim();
  const daPlanilha = (normalized.DescricaoCliente || "").trim();
  const usaPagina = daPagina.length >= DESC_MIN && descreveOProduto(daPagina, normalized.Nome, normalized.Marca);
  const descricao = usaPagina ? daPagina : daPlanilha;

  const prohibited = checkProhibitedProduct(normalized.Nome, normalized.DescricaoCliente, normalized.TipoProduto);
  const resolved = resolveMlLookupToImportPayload(row, {});
  const { productData } = buildPersistenceFromResolvedPayload(resolved);

  console.log(`${label} | fotos=${scraped.fotos.length} | desc=${descricao.length}ch (${usaPagina ? "pagina" : "planilha"})${prohibited.length ? " | PROIBIDO" : ""}`);
  if (DRY) return { fotos: scraped.fotos.length, desc: descricao.length };

  const base = {
    ...productData,
    project: { connect: { id: PROJECT_ID } },
    ...(prohibited.length
      ? { status: "prohibited", prohibitedMarketplaces: prohibitedMarketplacesOf(prohibited).join(","), prohibitedReason: prohibited.map((m) => `${m.category}: "${m.term}"`).join("; ") }
      : {})
  };
  const product = await prisma.productReview.upsert({
    where: { projectId_rowId: { projectId: PROJECT_ID, rowId: productData.rowId } },
    create: base,
    update: base
  });

  await prisma.webhookLog.create({
    data: {
      productReviewId: product.id, type: "ml_lookup_skipped", direction: "internal", status: "success",
      payload: toJsonString({ reason: "link_de_fornecedor", link: row.LinkAnuncio, row: normalized })
    }
  });

  // Fonte da descricao, no mesmo formato de /api/products/[id]/manual-ml-description.
  if (!prohibited.length && descricao.length >= 40) {
    await prisma.webhookLog.create({
      data: {
        productReviewId: product.id, type: "curation_resolved", direction: "internal", status: "success",
        payload: toJsonString({
          ...resolved,
          dados_planilha: normalized,
          descricao_do_link: descricao,
          descricao_do_link_origem: usaPagina ? "link_fornecedor" : "planilha",
          descricao_do_link_url: usaPagina ? scraped.url : ""
        })
      }
    });
    await prisma.reviewDecision.create({
      data: {
        productReviewId: product.id, candidateId: null, decision: "manual_source",
        useTechnicalMl: "nao", useQuestionsMl: false,
        operatorNote: usaPagina ? `Descricao capturada de ${scraped.url}` : "Descricao da planilha (link do fornecedor sem descricao util)."
      }
    });
    await prisma.productReview.update({ where: { id: product.id }, data: { status: "manual_source" } });
  }

  // Fotos da pagina como referencia PROPRIA da IA. imageGenApproved fica false -
  // o produto NAO entra na fila do robo ate o operador confirmar na tela.
  if (scraped.fotos.length) {
    const urls = await rehost(product.id, scraped.fotos);
    if (urls.length) {
      await prisma.productReview.update({
        where: { id: product.id },
        data: { aiReferenceImages: toJsonString(urls), aiReferenceSource: "own", imageGenApproved: false }
      });
      console.log(`    [foto] ${urls.length} salva(s) como referencia`);
    }
  }
  return { fotos: scraped.fotos.length, desc: descricao.length };
}

async function main() {
  console.log(`${ROWS.length} linhas | projeto ${PROJECT_ID} | ${DRY ? "DRY-RUN" : "GRAVANDO"}`);
  let ok = 0, falhas = 0, comFoto = 0;
  for (const [i, row] of ROWS.entries()) {
    try {
      const r = await processRow(row, i);
      ok++; if (r.fotos) comFoto++;
    } catch (e) {
      falhas++;
      console.error(`[${i + 1}] ERRO ${row["Código SKU"]}:`, e instanceof Error ? e.message : e);
    }
  }
  console.log(`\nOK ${ok} | falhas ${falhas} | com foto ${comFoto}`);
  const semFoto = Object.values(SCRAPED).filter((s) => !s.fotos.length);
  console.log(`SEM foto (${semFoto.length}): link morto/bloqueado ou sem imagem utilizavel na pagina.`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
