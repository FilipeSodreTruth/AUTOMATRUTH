// Sonda READ-ONLY do caso "produto criado sem imagem no Olist":
// 1) acha o produto exportado mais recente (ou por --sku), lista as imagens
//    aprovadas e as URLs que o export teria enviado;
// 2) testa se cada URL esta acessivel publicamente (o Tiny precisa conseguir baixar);
// 3) busca o produto criado no Tiny (GET /produtos/{id}) e mostra o campo anexos.
import "./_prod-env";
import { prisma } from "../lib/prisma";
import { getOlistAccessToken } from "../lib/olist-client";
import { resolveImageLinks } from "../lib/erp-export-shared";

const API = "https://api.tiny.com.br/public-api/v3";

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

async function main() {
  const sku = arg("sku");
  const product = await prisma.productReview.findFirst({
    where: {
      olistProductId: { not: null },
      ...(sku ? { sku } : {})
    },
    orderBy: { olistExportedAt: "desc" },
    include: {
      images: true,
      project: { select: { id: true, name: true } }
    }
  });
  if (!product?.project) {
    console.log("Nenhum produto exportado para o Olist encontrado" + (sku ? ` com sku=${sku}` : "") + ".");
    return;
  }

  console.log(`Produto: ${product.originalName}  (sku=${product.sku ?? "-"})`);
  console.log(`Projeto: ${product.project.name}  olistProductId=${product.olistProductId}  acao=${product.olistExportAction ?? "-"}  exportado=${product.olistExportedAt?.toISOString() ?? "-"}`);
  console.log(`ownImages: ${product.ownImages ? "SIM" : "nao"}`);
  console.log(`Imagens no app: ${product.images.length} total`);
  for (const img of product.images) {
    console.log(`  slot ${img.slot}: status=${img.status}  publicUrl=${img.publicUrl ? "sim" : "NULO"}`);
  }

  const links = resolveImageLinks(product as never);
  console.log(`\n[1] URLs que o export enviaria como anexos: ${links.length}`);
  for (const url of links) console.log(`  ${url.slice(0, 120)}`);

  console.log(`\n[2] Acessibilidade publica de cada URL (o Tiny precisa baixar):`);
  for (const url of links) {
    try {
      const res = await fetch(url, { method: "HEAD" });
      console.log(`  HTTP ${res.status}  content-type=${res.headers.get("content-type") ?? "-"}  tamanho=${res.headers.get("content-length") ?? "-"}  ${url.slice(0, 80)}`);
    } catch (e) {
      console.log(`  FALHOU (${e instanceof Error ? e.message : e})  ${url.slice(0, 80)}`);
    }
  }

  console.log(`\n[3] Produto no Tiny (GET /produtos/${product.olistProductId}):`);
  const token = await getOlistAccessToken(product.project.id);
  const res = await fetch(`${API}/produtos/${product.olistProductId}`, {
    headers: { accept: "application/json", authorization: `Bearer ${token}` }
  });
  const text = await res.text();
  console.log(`  HTTP ${res.status}`);
  try {
    const body = JSON.parse(text);
    const d = body?.data ?? body ?? {};
    console.log(`  anexos: ${JSON.stringify(d?.anexos ?? "(campo ausente)").slice(0, 800)}`);
    console.log(`  midias/imagens (se houver): ${JSON.stringify(d?.midias ?? d?.imagens ?? d?.imagem ?? "(nenhum)").slice(0, 400)}`);
  } catch {
    console.log(`  corpo nao-JSON: ${text.slice(0, 300)}`);
  }

  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
