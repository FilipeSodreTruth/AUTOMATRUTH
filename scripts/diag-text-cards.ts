#!/usr/bin/env tsx
// Diz POR QUE um produto especifico nao esta gerando os cards de texto (2/3).
// Repete, na mesma ordem, cada filtro que o text-image-worker aplica e imprime
// onde o produto cai fora. So leitura, nao altera nada.
//
//   $env:DATABASE_URL="...(do EasyPanel)..."
//   npx tsx scripts/diag-text-cards.ts --sku 025
//   npx tsx scripts/diag-text-cards.ts --nome "Furadeira e Parafusadeira"
//   npx tsx scripts/diag-text-cards.ts --id <productReviewId>

import "./_prod-env";
import { prisma } from "../lib/prisma";
import { fromJsonString } from "../lib/json";
import { pendingTextSlots, pickPaidReference } from "../lib/text-image-eligibility";
import { resolveAiReferenceUrls } from "../lib/candidate-media";
import { TEXT_SLOTS } from "../lib/image-roles";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : undefined;
}

const OK = "  OK ";
const NO = "  -> BLOQUEIA:";

async function main() {
  const id = arg("id");
  const sku = arg("sku");
  const nome = arg("nome");
  if (!id && !sku && !nome) {
    console.error('Use: --sku 025  |  --nome "parte do nome"  |  --id <productReviewId>');
    process.exitCode = 1;
    return;
  }

  const products = await prisma.productReview.findMany({
    where: id ? { id } : sku ? { sku } : { originalName: { contains: nome!, mode: "insensitive" } },
    include: {
      images: { orderBy: { slot: "asc" } },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      candidates: true,
      project: { select: { name: true, erp: true, owner: { select: { email: true, teamId: true } } } }
    }
  });

  if (!products.length) {
    console.error("Nenhum produto encontrado com esse filtro.");
    process.exitCode = 1;
    return;
  }

  const now = Date.now();
  console.log("AGORA:", new Date(now).toISOString());
  console.log("TEXT_SLOTS (cards pagos):", TEXT_SLOTS.join(", "));

  for (const p of products) {
    console.log("\n" + "=".repeat(72));
    console.log(`${p.originalName}`);
    console.log(`id=${p.id} | sku=${p.sku ?? "-"} | projeto=${p.project?.name ?? "-"} (${p.project?.erp ?? "-"})`);
    console.log(`relationType=${p.relationType ?? "-"} | status=${p.status}`);
    console.log("\n-- imagens no banco --");
    if (!p.images.length) console.log("  (nenhuma linha)");
    for (const i of p.images) {
      const idadeMin = Math.round((now - i.updatedAt.getTime()) / 60000);
      console.log(`  ${i.slot} | ${i.status} | ha ${idadeMin} min | arquivo=${i.publicUrl ? "sim" : "NAO"}${i.error ? ` | erro=${i.error.slice(0, 80)}` : ""}${i.rejectionReason ? ` | rejeicao=${i.rejectionReason.slice(0, 60)}` : ""}`);
    }

    console.log("\n-- checagens do worker, na ordem --");
    let bloqueado = false;

    // 1) Portao do usuario (botao "Confirmar e gerar imagens").
    if (!p.imageGenApproved) {
      console.log(`${NO} imageGenApproved=false. ${p.imageGenError ? `Foi PAUSADO por erro: ${p.imageGenError}` : "O usuario nunca clicou em 'Confirmar e gerar imagens' (ou clicou em Pausar)."}`);
      bloqueado = true;
    } else {
      console.log(`${OK} imageGenApproved=true${p.imageGenError ? ` (mas tem imageGenError antigo: ${p.imageGenError.slice(0, 120)})` : ""}`);
    }

    // 2) Modo "ja tenho minhas fotos" tira o produto da fila da IA.
    const own = fromJsonString<string[]>(p.ownImages, []).filter((u) => typeof u === "string" && u.trim());
    if (p.useOwnImages || own.length) {
      console.log(`${NO} modo fotos proprias (useOwnImages=${p.useOwnImages}, ${own.length} foto(s) propria(s)). O worker pula o produto inteiro.`);
      bloqueado = true;
    } else {
      console.log(`${OK} nao esta em "ja tenho minhas fotos"`);
    }

    // 3) Slots de texto que ainda faltam.
    const slots = pendingTextSlots(p.images, now);
    if (!slots.length) {
      const textSlots: string[] = [...TEXT_SLOTS];
      const ocupados = p.images.filter((i) => textSlots.includes(i.slot)).map((i) => `${i.slot}=${i.status}`);
      console.log(`${NO} nenhum card de texto pendente (${ocupados.join(", ") || "sem linhas"}). aprovado/pending_review/generating recente seguram o slot.`);
      bloqueado = true;
    } else {
      console.log(`${OK} cards pendentes: ${slots.join(", ")}`);
    }

    // 4) Descricao gerada (o card se baseia nela).
    const ai = p.aiGenerations[0];
    const hasDescription = Boolean((ai?.descriptionHtml || ai?.titleSeo || "").trim());
    if (!hasDescription) {
      console.log(`${NO} sem titulo/descricao de IA. Gere a descricao antes.`);
      bloqueado = true;
    } else {
      console.log(`${OK} tem descricao (titulo=${ai?.titleSeo ? "sim" : "nao"}, html=${ai?.descriptionHtml?.length ?? 0} chars)`);
    }

    // 5) Foto de referencia (o card e gerado a partir de 1 foto).
    const linked = p.decisions[0]?.candidateId
      ? (p.candidates.find((c) => c.id === p.decisions[0]!.candidateId) ?? null)
      : null;
    const todasRefs = resolveAiReferenceUrls({
      aiReferenceSource: p.aiReferenceSource,
      aiReferenceImages: p.aiReferenceImages,
      referencePhotoUrls: p.referencePhotoUrls,
      manualPhotoUrl: p.manualPhotoUrl,
      candidate: linked
    }).slice(0, 6);
    const referenceUrl = pickPaidReference({
      aiReferenceSource: p.aiReferenceSource,
      aiReferenceImages: p.aiReferenceImages,
      referencePhotoUrls: p.referencePhotoUrls,
      manualPhotoUrl: p.manualPhotoUrl,
      candidate: linked
    });
    if (!referenceUrl) {
      console.log(`${NO} sem foto de referencia (fonte=${p.aiReferenceSource ?? "-"}, anuncio vinculado=${linked ? "sim" : "nao"}, foto manual=${p.manualPhotoUrl ? "sim" : "nao"}).`);
      bloqueado = true;
    } else {
      console.log(`${OK} ${todasRefs.length} foto(s) de referencia (o worker tenta em ordem ate uma baixar):`);
      for (const u of todasRefs) console.log(`       ${u.slice(0, 110)}`);
    }

    // 6) Lane de time: sem time (ou time sem chave no env) o produto nao gera.
    const teamId = p.project?.owner?.teamId ?? null;
    if (!teamId) {
      console.log(`${NO} o dono do projeto (${p.project?.owner?.email ?? "?"}) NAO tem time. O worker so gera dentro de uma lane de time (cada time = uma chave OpenAI). Atribua o dono a um time.`);
      bloqueado = true;
    } else {
      const team = await prisma.team.findUnique({ where: { id: teamId }, select: { name: true, keyEnvVar: true, active: true } });
      if (!team) {
        console.log(`${NO} teamId=${teamId} nao existe mais.`);
        bloqueado = true;
      } else if (!team.active) {
        console.log(`${NO} time "${team.name}" esta INATIVO.`);
        bloqueado = true;
      } else if (!(process.env[team.keyEnvVar] || "").trim()) {
        console.log(`${NO} time "${team.name}" usa a env ${team.keyEnvVar}, que nao esta definida NESTE processo. Confira o env do servidor onde o worker roda.`);
        bloqueado = true;
      } else {
        console.log(`${OK} time "${team.name}" com chave em ${team.keyEnvVar}`);
      }
    }

    // 7) Historico de cobranca: houve chamada paga para este produto?
    const pagos = await prisma.paidImageLog.findMany({
      where: { productReviewId: p.id },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { createdAt: true, slot: true, costUsd: true, model: true }
    });
    console.log("\n-- chamadas pagas ja feitas p/ este produto --");
    if (!pagos.length) console.log("  NENHUMA (o worker nunca chegou a chamar a OpenAI para ele)");
    for (const g of pagos) {
      console.log(`  ${g.createdAt.toISOString()} | ${g.slot} | $${g.costUsd.toFixed(3)} | ${g.model}`);
    }

    console.log("\n-- veredito --");
    if (bloqueado) {
      console.log("  Ha bloqueio(s) acima. Resolva o primeiro NO e o produto volta pra fila.");
    } else if (pagos.length) {
      console.log("  Nada bloqueia e ja houve chamada paga: a geracao esta falhando DEPOIS da chamada (veja o log do worker: 4xx pausa o produto, 5xx/rede tenta de novo).");
    } else {
      console.log("  Nada bloqueia e nunca houve chamada paga: o worker provavelmente NAO esta rodando. Suba `npm run image-worker -- --watch` no servidor.");
    }
  }
}

main()
  .catch((e) => { console.error(`FALHOU: ${e?.message || e}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
