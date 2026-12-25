#!/usr/bin/env tsx
// Worker de SERVIDOR: gera os cards de texto (2/3) via OpenAI API (chave paga,
// SO no env do servidor). Varre produtos aprovados com slots de texto pendentes,
// reivindica, gera (1 referencia) e sobe pro Supabase. Roda via: tsx scripts/text-image-worker.ts
//
// Contas CLIENTE (project.owner.clientAccountId): o robo Codex local nao se
// aplica, entao este worker gera as 4 fotos (1/4 fotograficas + 2/3 de texto),
// cada slot com o seu modelo/qualidade (ver modelForSlot em lib/image-roles).
//
// Envs: OPENAI_BILLING_KEY (obrigatoria), OPENAI_BILLING_BASE_URL,
//       OPENAI_IMAGE_MODEL_TEXT (gpt-image-2.5-sunburst), OPENAI_IMAGE_QUALITY_TEXT (medium),
//       OPENAI_IMAGE_MODEL_PHOTO (gpt-image-2.5-sunburst), OPENAI_IMAGE_QUALITY_PHOTO (medium),
//       OPENAI_IMAGE_MODERATION (low=padrao | auto=filtro cheio da OpenAI),
//       TEXT_CARD_MODE (ai=IA desenha o card inteiro | composite=texto por codigo),
//       WORKER_CONCURRENCY (5 = gerações em voo; 1 = serial),
//       WORKER_IMAGES_PER_MIN (5 = ritmo/rate limit; 0 = sem ritmo),
//       BRL_PER_USD (5.5), IMAGE_COST_CAP_BRL (aviso), AI_API_KEY (diretor de arte).
//       Chaves por TIME: uma env por time (nome em Team.keyEnvVar, ex.: TEAM_1_KEY).
//       WORKER_CONCURRENCY e WORKER_IMAGES_PER_MIN valem POR LANE (por time).

import { randomUUID } from "node:crypto";
import { buildImageEditContext, imageCorrectionText, buildImageGenerationContext } from "./image-edit-context.mjs";
import { ImageRevisionError, saveGeneratedImage } from "../lib/image-revisions";
import { prisma } from "../lib/prisma";
import { uploadImage } from "../lib/supabase-storage";
import { resolveAiReferenceUrls, orderReferencesForSlot } from "../lib/candidate-media";
import { pendingWorkerSlots } from "../lib/text-image-eligibility";
import { explicarImageGenError } from "../lib/image-error-humano";
import { imageSetOf } from "../lib/image-sets";
import { modelForSlot, slotRole } from "../lib/image-roles";
import { estimateImageUsd, imageUsdFromTokens, usdToBrl } from "../lib/image-cost";
import { generateOpenAiImage, ReferenceDownloadError } from "../lib/openai-image";
import { generateArtDirection } from "../lib/image-art-direction";
import { fromJsonString } from "../lib/json";
import { claimSlotDirect, releaseSlotDirect } from "../lib/image-claim";
import { renderInfoCard, finalizeAiCard } from "../lib/card-compositor";
import { pinCardAccent, pinProjectPhotoAccent } from "../lib/card-accent-fixo";
import { imageBudget } from "../lib/image-budget";
import { interleaveByOwner, runPool, withRateLimitRetry, isPermanentError, isQuotaExhaustedError, createRateLimiter, planTeamLanes, splitByClientAccountState } from "../lib/worker-scheduling";
import { getAccountUsage } from "../lib/client-account-db";
import { recordPaidImage } from "../lib/paid-image-log";
// @ts-expect-error -- .mjs sem .d.mts no escopo do tsc; resolvido em runtime pelo tsx
import { buildPrompt, imageSetFor } from "./image-prompt.mjs";

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const watch = Boolean(args.watch);
const interval = Math.max(15, Number(args.interval || 60));
const limit = Number(args.limit || 0);
const projectFilter = args.project ? String(args.project) : null;
const dry = Boolean(args.dry);
const brlPerUsd = Number(args["brl-per-usd"] || process.env.BRL_PER_USD || 5.5);
const costCapBrl = Number(args["cost-cap-brl"] || process.env.IMAGE_COST_CAP_BRL || 0);

const billingBaseUrl = process.env.OPENAI_BILLING_BASE_URL || "https://api.openai.com/v1";
const { model, quality } = modelForSlot("2-especificacoes");
// Filtro de conteudo da OpenAI: "low" (padrao daqui) ou "auto" (default da API,
// mais restritivo — barra moda intima como safety_violations=[sexual]). Env para
// dar meia-volta sem redeploy de codigo, so reiniciando o worker.
// Comparacao tolerante (trim+lowercase): "Auto" ou " auto " digitado no painel do
// EasyPanel tem que reverter de verdade — senao o operador acha que deu meia-volta
// e o worker segue com o filtro afrouxado, em silencio.
const moderation = String(process.env.OPENAI_IMAGE_MODERATION || "").trim().toLowerCase() === "auto" ? "auto" : "low";
// Modo dos cards 2/3 de texto:
//  - "ai" (padrao): a IA (gpt-image-2.5-sunburst) desenha o card INTEIRO com texto.
//  - "composite": a IA gera so a cena; o compositor por codigo desenha o texto
//    (acento 100% garantido) - reserva caso a IA erre acento.
const textCardMode = (process.env.TEXT_CARD_MODE || "ai").toLowerCase();
const sceneOnly = textCardMode === "composite";
// Paralelismo: nº de gerações EM VOO ao mesmo tempo (deixa a CPU do compositor
// de um card sobrepor a espera de rede de outro). WORKER_CONCURRENCY=1 = serial.
const concurrency = Math.max(1, Number(process.env.WORKER_CONCURRENCY || 5));
// RITMO (diferente de concorrência): no máx. N imagens/min, espaçadas, p/ casar
// com o rate limit da OpenAI (hoje 5/min, tier 1) e evitar burst -> 429.
// WORKER_IMAGES_PER_MIN=0 desliga o ritmo. Global (persiste entre ciclos).
const imagesPerMin = Number(process.env.WORKER_IMAGES_PER_MIN ?? 5);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleTimeString();
const stripHtml = (h?: string | null) =>
  String(h || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

async function runCycle(): Promise<number> {
  const now = Date.now();
  // FASE 1 - varredura LEVE de elegibilidade. imageGenApproved fica true para
  // sempre (produto completo continua casando no where), entao o conjunto so
  // cresce com o historico: buscar os dados pesados de TODOS a cada 60s foi um
  // dos vazamentos que estourou a cota de egress do Supabase (3.9TB, ago/2026).
  // Aqui vem so o minimo para decidir quem ainda tem slot pendente.
  const scan = await prisma.productReview.findMany({
    where: {
      // Variacoes tambem geram: o portao e o imageGenApproved, confirmado
      // pelo usuario na aba Imagens da propria variacao.
      imageGenApproved: true,
      useOwnImages: false,
      ...(projectFilter ? { projectId: projectFilter } : {}),
    },
    select: {
      id: true,
      ownImages: true,
      images: { select: { slot: true, status: true, updatedAt: true } },
      project: { select: { imageSet: true, owner: { select: { clientAccountId: true } } } },
    },
  });
  const eligibleIds = scan
    .filter((p) => {
      if (fromJsonString<string[]>(p.ownImages, []).some((u) => typeof u === "string" && u.trim())) return false;
      const isClient = Boolean(p.project?.owner?.clientAccountId);
      return pendingWorkerSlots(p.images, now, { allSlots: isClient, imageSet: imageSetOf(p.project) }).length > 0;
    })
    .map((p) => p.id);

  // FASE 2 - dados completos SO dos elegiveis, com selects magros (sem
  // rawSpreadsheetData/linkParse/rawResponse etc., que vinham no include).
  const products = eligibleIds.length
    ? await prisma.productReview.findMany({
        where: { id: { in: eligibleIds } },
        select: {
          id: true,
          sku: true,
          brand: true,
          originalName: true,
          ownImages: true,
          aiReferenceSource: true,
          aiReferenceImages: true,
          referencePhotoUrls: true,
          manualPhotoUrl: true,
          imageArtDirection: true,
          plainPrintMode: true,
          sensitiveSceneLevel: true,
          blockRetryCount: true,
          projectId: true,
          createdAt: true,
          decisions: { orderBy: { createdAt: "desc" as const }, take: 1, select: { candidateId: true } },
          aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1, select: { titleSeo: true, descriptionHtml: true } },
          images: { select: { slot: true, status: true, updatedAt: true, rejectionReason: true, correctionHistory: true } },
          project: { select: { name: true, ownerId: true, erp: true, imageSet: true, owner: { select: { email: true, teamId: true, clientAccountId: true } } } },
        },
        orderBy: { createdAt: "asc" },
      })
    : [];

  // FASE 3 - so os candidatos VINCULADOS, deduplicados (mesmo fix do
  // /api/images/pending): a relacao aninhada trazia o lote inteiro de
  // candidatos de cada produto, com o JSON pesado de `pictures`.
  const candidateIds = [...new Set(products.map((p) => p.decisions[0]?.candidateId).filter((id): id is string => Boolean(id)))];
  const candidates = candidateIds.length
    ? await prisma.mercadoLivreCandidate.findMany({
        where: { id: { in: candidateIds } },
        select: { id: true, imageUrl: true, pictures: true },
      })
    : [];
  const candidateById = new Map(candidates.map((c) => [c.id, c]));

  type P = (typeof products)[number];
  // Processa os slots pendentes de UM produto. Devolve o custo somado ($).
  async function processProduct(
    product: P,
    lane: { apiKey: string; rateLimit: () => Promise<void>; team: { id: string; name: string; keyEnvVar: string } }
  ): Promise<{ usd: number }> {
    let usd = 0;
    if (fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim()).length) return { usd };

    // Conta cliente: o robo Codex local nao se aplica, entao o worker pago gera
    // as 4 fotos (1/4 fotograficas + 2/3 de texto). Conta interna: so 2/3.
    const isClient = Boolean(product.project?.owner?.clientAccountId);
    const conjuntoDoProduto = imageSetOf(product.project);
    const slots = pendingWorkerSlots(product.images, now, { allSlots: isClient, imageSet: conjuntoDoProduto });
    if (!slots.length) return { usd };

    const ai = product.aiGenerations[0];
    const hasDescription = Boolean((ai?.descriptionHtml || ai?.titleSeo || "").trim());
    if (!hasDescription) return { usd };

    const latestDecision = product.decisions[0];
    const linked = latestDecision?.candidateId
      ? (candidateById.get(latestDecision.candidateId) ?? null)
      : null;
    // TODAS as referencias, em ordem: se a primeira estiver num host que bloqueia
    // o IP do servidor (403/444 de WAF), a geracao tenta a proxima em vez de
    // travar o produto para sempre.
    const referenceUrls = resolveAiReferenceUrls({
      aiReferenceSource: product.aiReferenceSource,
      aiReferenceImages: product.aiReferenceImages,
      referencePhotoUrls: product.referencePhotoUrls,
      manualPhotoUrl: product.manualPhotoUrl,
      candidate: linked,
    }).slice(0, 6);
    if (!referenceUrls.length) return { usd };

    const title = (ai?.titleSeo || product.originalName || "Produto").trim();
    // 4000 chars (era 800): a descricao e a UNICA fonte de dado real do diretor de
    // arte (buildArtDirectionPrompt diz isso literalmente) e tem 4 secoes fixas -
    // geral, Ficha Tecnica, Conteudo da Embalagem, Modo de Uso. Em 800 o corte caia
    // no meio da Ficha Tecnica (medido: descricao real de 1408 chars perdia 43%,
    // TODA a ficha + embalagem + modo de uso), entao os cards 2/3 sobravam so com a
    // prosa de marketing e generalizavam. O limite continua existindo so como
    // protecao contra entrada anomala - custo da diferenca: ~$0.00008 por produto.
    const desc = (stripHtml(ai?.descriptionHtml) || [product.brand, product.sku].filter(Boolean).join(" ")).slice(0, 4000);

    // Direcao de arte: usa o cache se houver, senao gera (mesmo modelo do app).
    let artDirection: unknown = fromJsonString<unknown>(product.imageArtDirection, null);
    if (!artDirection) {
      try {
        const gen = await generateArtDirection({ title, desc, photoUrls: referenceUrls.slice(0, 5) });
        artDirection = gen.artDirection;
        await prisma.productReview.update({
          where: { id: product.id },
          data: { imageArtDirection: JSON.stringify(artDirection), imageArtDirectionAt: new Date() },
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        // ATENCAO: sem brief o produto gera no modo antigo (cada imagem decide
        // pela base de conhecimento) - ignora paleta, copy e layout decididos.
        // Nao quebra a geracao, so degrada silenciosamente pra imagem generica,
        // entao o aviso precisa ser barulhento pra nao passar batido no log.
        console.error(`[${stamp()}] ⚠️  ${product.id}: SEM DIRECAO DE ARTE (${msg}) - as 4 imagens vao sair no modo generico (sem paleta/copy/layout decididos).`);
        artDirection = null;
      }
    }

    artDirection = pinProjectPhotoAccent(artDirection, product.projectId);
    console.log(`\n[${stamp()}] ${title} (${product.id}) - cards: ${slots.join(", ")}`);
    for (const slot of slots) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const img = (imageSetFor(conjuntoDoProduto) as any[]).find((i: any) => i.key === slot);
      if (!img) continue;

      // Modelo/qualidade POR SLOT: foto (1/4) e texto (2/3) tem envs proprias.
      const { model: slotModel, quality: slotQuality } = modelForSlot(slot);
      // Fotografico (1/4) NUNCA passa pelo compositor de texto: o TEXT_CARD_MODE
      // (sceneOnly) so faz sentido para os cards de texto.
      const isTextSlot = slotRole(slot) === "text";
      const slotSceneOnly = sceneOnly && isTextSlot;
      // Projeto com cor de destaque travada muda a paleta so dos cards 2/3
      // (ver lib/card-accent-fixo) - foto 1/4 segue a paleta decidida pela IA.
      const slotArtDirection = isTextSlot ? pinCardAccent(artDirection, product.projectId) : artDirection;

      if (dry) {
        console.log(`  - ${slot}: (dry) geraria com ${slotModel}/${slotQuality} (modo ${isTextSlot ? textCardMode : "foto"}), 1 ref`);
        continue;
      }
      const claim = await claimSlotDirect(product.id, slot);
      if (!claim.claimed) {
        console.log(`  - ${slot}: pulado (${claim.reason})`);
        continue;
      }

      try {
        const maxBytes = imageBudget(product.project?.erp);
        // O contexto é lido DEPOIS do claim, evitando usar o pedido de um poll antigo.
        const orderedReferences = orderReferencesForSlot(referenceUrls, artDirection, slot);
        const edit = buildImageEditContext({ image: claim.image, referenceUrls: orderedReferences });
        const generationContext = buildImageGenerationContext({ image: claim.image, referenceUrls: orderedReferences });
        const correction = imageCorrectionText(claim.image);
        const prompt: string = edit?.prompt || [generationContext?.prompt, (buildPrompt as any)(img, {
          title, desc, imageCount: generationContext?.referenceUrls.length || 1, artDirection: slotArtDirection, correction,
          target: "openai", sceneOnly: slotSceneOnly, imageSet: conjuntoDoProduto,
          plainPrint: product.plainPrintMode, sensitiveLevel: product.sensitiveSceneLevel,
        })].filter(Boolean).join("\n\n");
        const t0 = Date.now();
        // Ritmo: espera a vez p/ não estourar N imagens/min (evita burst -> 429).
        await lane.rateLimit();
        // Retry com backoff é a rede de segurança caso ainda venha 429 (ex.: outro
        // processo compartilhando a chave) - respeita Retry-After.
        const result = await withRateLimitRetry(() => generateOpenAiImage({
          apiKey: lane.apiKey,
          baseUrl: billingBaseUrl,
          model: slotModel,
          quality: slotQuality,
          prompt,
          moderation,
          referenceUrl: orderedReferences,
          editReferenceUrls: edit?.referenceUrls || (generationContext?.referenceUrls.length ? generationContext.referenceUrls : undefined),
        }));
        // Conta o custo IMEDIATAMENTE apos a chamada paga, antes de qualquer
        // null-guard, para nao perder a contabilidade se o card for pulado.
        const imgUsd = imageUsdFromTokens(slotModel, result.usage) ?? estimateImageUsd(slotModel, slotQuality, true);
        usd += imgUsd;
        // Ledger de cobranca: 1 linha por chamada paga (inclui regeneracoes).
        // recordPaidImage nunca lanca — falha de log nao pode causar retry pago.
        await recordPaidImage({
          productReviewId: product.id,
          productName: product.originalName,
          sku: product.sku,
          slot,
          projectId: product.projectId,
          projectName: product.project?.name ?? null,
          userId: product.project?.ownerId ?? null,
          userEmail: product.project?.owner?.email ?? null,
          team: lane.team,
          model: slotModel,
          quality: slotQuality,
          costUsd: imgUsd,
          tokens: result.usage,
        });
        // Modo "ai": a IA ja desenhou o card inteiro -> so normaliza p/ 1200².
        // Modo "composite": a IA gerou so a cena -> o codigo desenha o texto.
        // Slots fotograficos (1/4) nunca compoem texto: sempre finalizeAiCard.
        const card = slotSceneOnly && !edit
          ? await renderInfoCard({ scene: result.pngBytes, artDirection: slotArtDirection as import("@/lib/image-art-direction").ArtDirection, slot: slot as "2-especificacoes" | "3-avaliacoes", maxBytes })
          : await finalizeAiCard(result.pngBytes, maxBytes);
        if (!card) {
          // Ex.: card 3 sem avaliacoes (so no modo composite) -> nao fabrica; libera e segue.
          console.log(`  - ${slot}: sem dados p/ o card (pulado)`);
          await releaseSlotDirect(product.id, slot, claim.generationId);
          continue;
        }
        const ext = card.format === "jpeg" ? "jpg" : "png";
        const contentType = card.format === "jpeg" ? "image/jpeg" : "image/png";
        const storagePath = `${product.projectId}/${product.id}/${slot}-${randomUUID()}.${ext}`;
        const { publicUrl } = await uploadImage(storagePath, card.bytes, contentType);
        await saveGeneratedImage({
          productId: product.id, slot, generationId: claim.generationId,
          referenceUrls: result.referenceUrls, appliedCorrections: edit?.corrections || generationContext?.corrections,
          data: { label: img.label, storagePath, publicUrl, refImageUrl: result.referenceUrl, promptUsed: prompt,
            tokensTotal: result.usage.total, tokensInput: result.usage.input, tokensOutput: result.usage.output },
        });
        // Sucesso zera a contagem de recusas: so interessa recusa CONSECUTIVA.
        if (product.blockRetryCount !== 0) {
          await prisma.productReview.update({ where: { id: product.id }, data: { blockRetryCount: 0 } });
          product.blockRetryCount = 0;
        }
        console.log(
          `    OK ${slot} em ${Math.round((Date.now() - t0) / 1000)}s (~$${imgUsd.toFixed(3)}): ${publicUrl}`
        );
      } catch (e: unknown) {
        await releaseSlotDirect(product.id, slot, claim.generationId);
        if (e instanceof ImageRevisionError) { console.error(`    ${slot}: ${e.message}`); continue; }
        const err = e as { status?: number; message?: string; code?: string };
        const status = Number(err?.status) || 0;
        const message = String(err?.message || "");
        if (e instanceof ReferenceDownloadError) {
          // Nenhuma foto de referencia baixa (host com WAF barrando o servidor).
          // Re-tentar nunca resolve: pausa e AVISA no app, senao o produto ficaria
          // preso em silencio para sempre.
          console.error(`    ⛔ ${slot}: ${e.attempts.length} foto(s) de referencia sem download - pausando o produto.`);
          await prisma.productReview.update({
            where: { id: product.id },
            data: {
              imageGenApproved: false,
              imageGenError: `Nao foi possivel baixar nenhuma das ${e.attempts.length} foto(s) de referencia (o site bloqueia o servidor). Escolha outra foto de referencia ou suba a sua em "Minhas fotos".`.slice(0, 300),
            },
          });
          break; // proximo produto
        }
        // COTA (sem creditos / teto de gasto): a OpenAI responde 429, que era
        // tratado como transiente - a fila inteira ficava "gerando" em silencio
        // para sempre (incidente 2026-08-12). Agora TRANCA o produto com aviso
        // claro; depois de recarregar, scripts/requeue-failed-images.ts
        // --error "sem creditos" re-libera tudo de uma vez.
        if (isQuotaExhaustedError(status, message)) {
          console.error(`    ⛔ ${slot}: conta OpenAI do time ${lane.team.name} SEM CREDITOS - pausando o produto.`);
          await prisma.productReview.update({
            where: { id: product.id },
            data: {
              imageGenApproved: false,
              imageGenError: `Conta OpenAI do time ${lane.team.name} sem creditos (recarregue e re-libere a geracao): ${message}`.slice(0, 300),
            },
          });
          break; // proximo produto (a lane inteira pausa em 1 ciclo)
        }
        if (isPermanentError(status)) {
          // Erro determinístico: 4xx (exceto 429) nunca melhora com retry — pausamos
          // o produto para evitar re-cobranças desnecessárias na API paga. O 429 (rate
          // limit) já foi re-tentado com backoff e cai no ramo transiente abaixo.
          const isSafety =
            (status === 400 && /safety|moderation|content[\s_-]?policy|pol[íi]tica/i.test(message)) ||
            err?.code === "moderation_blocked";
          // PRIMEIRA recusa consecutiva: re-tenta IGUAL, sem degradar nada. O
          // filtro e probabilistico (o pijama da Mulher-Maravilha gerou as 4
          // artes; o dos Simpsons foi recusado uma vez), e degradar no primeiro
          // "nao" fazia um azar condenar o produto a sair sem estampa ou sem
          // modelo para sempre. So a segunda recusa seguida liga o contorno.
          if (isSafety && product.blockRetryCount === 0) {
            console.error(`    ⚠ ${slot}: recusado pela politica - tentando DE NOVO igual antes de degradar.`);
            await prisma.productReview.update({
              where: { id: product.id },
              data: { blockRetryCount: 1, imageGenError: null },
            });
            break; // proximo produto; este volta na fila sem mudar nada
          }

          // CONTEUDO SENSIVEL (safety_violations=[sexual]): camisola/moda intima
          // adulta. Nao adianta trocar a foto de referencia - o filtro e
          // probabilistico e depende da CENA (a mesma referencia gera 3 slots e
          // e recusada no 4o), e moderation ja esta em "low", o nivel menos
          // restritivo da API. A escada tenta cena neutra e depois peca sem
          // modelo antes de desistir. Reusa o classificador da UI pra nao
          // duplicar o regex de safety_violations.
          if (explicarImageGenError(message)?.tipo === "sexual" && product.sensitiveSceneLevel < 3) {
            const proximo = product.sensitiveSceneLevel + 1;
            const oQue = proximo === 1 ? "CENA NEUTRA (sem cama/pose deitada/close)"
              : proximo === 2 ? "OUTRA MODELO (a peca nao muda, so a pessoa)"
              : "PECA SEM MODELO (manequim invisivel)";
            console.error(`    ⚠ ${slot}: recusado por conteudo sensivel - subindo para ${oQue} e re-tentando no proximo ciclo.`);
            await prisma.productReview.update({
              where: { id: product.id },
              data: { sensitiveSceneLevel: proximo, blockRetryCount: 0, imageGenError: null },
            });
            break; // proximo produto; este volta na fila no degrau seguinte
          }

          // Recusa por politica quase sempre e estampa de marca licenciada
          // (Minnie, Snoopy, Simpsons). Antes o produto ficava pausado SEM
          // nenhuma foto. Agora a primeira recusa liga o modo "sem estampa" e
          // deixa o produto na fila: o proximo ciclo gera a mesma peca com a
          // area da estampa lisa, pro operador compor a arte real por cima.
          // Se recusar DE NOVO ja sem estampa, ai sim pausa - o problema e outro.
          const ehSensivel = explicarImageGenError(message)?.tipo === "sexual";
          if (isSafety && !ehSensivel && !product.plainPrintMode) {
            console.error(`    ⚠ ${slot}: recusado pela politica da OpenAI - ligando o modo SEM ESTAMPA e re-tentando no proximo ciclo.`);
            await prisma.productReview.update({
              where: { id: product.id },
              data: { plainPrintMode: true, blockRetryCount: 0, imageGenError: null },
            });
            break; // proximo produto; este volta na fila ja sem estampa
          }
          if (isSafety) {
            console.error(
              ehSensivel
                ? `    ⛔ ${slot}: recusado por conteudo sensivel mesmo esgotando a escada (cena neutra, outra modelo, sem modelo) - pausando o produto.`
                : `    ⛔ ${slot}: recusado pela politica da OpenAI mesmo SEM ESTAMPA - pausando o produto.`
            );
          } else {
            console.error(`    ⛔ ${slot}: erro permanente (4xx), pausando o produto (${status}).`);
          }
          await prisma.productReview.update({
            where: { id: product.id },
            data: {
              imageGenApproved: false,
              imageGenError: `OpenAI ${status}: ${message}`.slice(0, 300),
            },
          });
          break; // proximo produto
        }
        // Erro transiente (sem status ou 5xx): rede / servidor - retry no proximo ciclo.
        console.error(`    ✗ ${slot}: ${message}`);
      }
    }

    return { usd };
  }

  // Elegibilidade ja foi decidida na FASE 1 (products so contem elegiveis).
  const eligible = products;

  // Conta cliente fora de "ativa" (grace/bloqueada) nao gera foto paga: 1
  // lookup por CONTA por ciclo (nao por produto). Projeto interno: intocado.
  const clientAccountIds = [...new Set(
    eligible.map((p) => p.project?.owner?.clientAccountId).filter((id): id is string => Boolean(id))
  )];
  const activeAccounts = new Set<string>();
  for (const accountId of clientAccountIds) {
    const usage = await getAccountUsage(accountId);
    if (usage?.state === "ativa") activeAccounts.add(accountId);
  }
  const { generatable, blocked } = splitByClientAccountState(
    eligible,
    (p) => p.project?.owner?.clientAccountId,
    (accountId) => activeAccounts.has(accountId)
  );
  if (blocked.length) {
    console.warn(`[${stamp()}] ${blocked.length} produto(s) de conta cliente fora de ativa - pulados.`);
  }

  // Uma lane por TIME (cada time = uma conta OpenAI, chave via env do servidor).
  const teams = await prisma.team.findMany({
    where: { active: true },
    select: { id: true, name: true, keyEnvVar: true, active: true },
  });
  const { lanes, notGenerated, skippedNoKey } = planTeamLanes(
    generatable,
    teams,
    (p) => p.project?.owner?.teamId ?? null,
    (envVar) => process.env[envVar]
  );

  if (notGenerated.length) {
    console.warn(`[${stamp()}] ${notGenerated.length} produto(s) SEM TIME (nao gerados) - atribua o dono a um time.`);
  }
  for (const t of skippedNoKey) {
    console.error(`[${stamp()}] [time ${t.name}] SEM CHAVE (${t.keyEnvVar}) - pulando a lane. Configure a env no servidor.`);
  }

  // Cada lane: seu proprio ritmo (createRateLimiter), fila justa por dono
  // (interleaveByOwner) e pool de concorrencia. Lanes rodam em PARALELO.
  const laneUsd = await Promise.all(
    lanes.map(async (lane) => {
      const laneRate = createRateLimiter(imagesPerMin);
      const ordered = interleaveByOwner(lane.items, (p) => p.project?.ownerId ?? "sem-dono");
      const limited = limit > 0 ? ordered.slice(0, limit) : ordered;
      const outcomes = await runPool(limited, concurrency, (p) =>
        processProduct(p, { apiKey: lane.apiKey, rateLimit: laneRate, team: lane.team })
      );
      const usd = outcomes.reduce((s, o) => s + (o?.usd ?? 0), 0);
      console.log(`[${stamp()}] [time ${lane.team.name}] ${limited.length} produto(s) processado(s) (~$${usd.toFixed(3)}).`);
      return usd;
    })
  );
  const totalUsd = laneUsd.reduce((s, u) => s + u, 0);

  const brl = usdToBrl(totalUsd, brlPerUsd);
  if (totalUsd > 0) {
    console.log(`[${stamp()}] ciclo: ~$${totalUsd.toFixed(3)} (~R$${brl.toFixed(2)}) em cards pagos (${lanes.length} time(s)).`);
    if (costCapBrl > 0 && brl > costCapBrl) {
      console.warn(`[${stamp()}] AVISO: custo do ciclo (R$${brl.toFixed(2)}) passou do teto R$${costCapBrl}.`);
    }
  }
  return products.length;
}

async function main() {
  if (watch) {
    const photo = modelForSlot("1-fundo-branco");
    console.log(`Worker de texto ligado: a cada ${interval}s. Texto ${model}/${quality} (modo ${textCardMode}), foto ${photo.model}/${photo.quality} (so contas cliente), concorrência ${concurrency}, ritmo ${imagesPerMin || "off"}/min. Ctrl+C para parar.`);
    // eslint-disable-next-line no-constant-condition
    while (true) {
      try {
        await runCycle();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`[${stamp()}] ${msg}`);
      }
      await sleep(interval * 1000);
    }
  } else {
    try {
      await runCycle();
      await prisma.$disconnect();
      process.exit(0);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(msg);
      await prisma.$disconnect();
      process.exit(2);
    }
  }
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(msg);
  process.exit(2);
});
