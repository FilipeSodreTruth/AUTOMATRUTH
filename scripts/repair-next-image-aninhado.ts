// TEMPORARIO. Corrige o UNICO registro achado pela varredura de 2026-09-09
// (scripts/diag-invalid-image-urls.ts): um ProductImage cujo publicUrl e um
// /_next/image duplamente aninhado por cima da URL boa do Storage.
//
// Desaninha lendo o parametro `url` ate sobrar a URL do Supabase, CONFERE que
// ela responde imagem de verdade e so entao grava. Imprime o valor antigo antes
// (reversao = gravar ele de volta). Uso: npx tsx scripts/repair-next-image-aninhado.ts
import { prisma } from "../lib/prisma";

const ID = "cmtizcfg300q2ef6fjqfoqttu";

function desaninhar(url: string): string {
  let atual = url;
  for (let i = 0; i < 5; i++) {
    const parsed = new URL(atual);
    if (parsed.pathname !== "/_next/image") return atual;
    const interna = parsed.searchParams.get("url");
    if (!interna) return atual;
    atual = interna;
  }
  return atual;
}

async function main() {
  const imagem = await prisma.productImage.findUnique({ where: { id: ID } });
  if (!imagem?.publicUrl) throw new Error("Registro nao encontrado ou sem publicUrl.");

  const alvo = desaninhar(imagem.publicUrl);
  console.log(JSON.stringify({ antes: imagem.publicUrl, depois: alvo }, null, 2));

  if (alvo === imagem.publicUrl) {
    console.log("Nada a fazer: ja nao esta aninhado.");
    await prisma.$disconnect();
    return;
  }

  const res = await fetch(alvo, { method: "GET", headers: { range: "bytes=0-0" } });
  const tipo = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (!res.ok || !tipo.startsWith("image/")) {
    throw new Error(`A URL desaninhada nao responde imagem (status ${res.status}, tipo "${tipo}"). Nada foi gravado.`);
  }

  await prisma.productImage.update({ where: { id: ID }, data: { publicUrl: alvo } });
  const conferencia = await prisma.productImage.findUnique({ where: { id: ID }, select: { publicUrl: true } });
  console.log(JSON.stringify({ gravado: conferencia?.publicUrl, contentType: tipo }, null, 2));
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
