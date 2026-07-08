// Backfill (roda UMA vez, idempotente) do ledger PaidImageLog a partir do
// ProductImage existente: 1 linha por slot de TEXTO ja gerado (PISO — o upsert
// do ProductImage descartou regeneracoes antigas; daqui pra frente o worker
// grava o valor real). Atribuicao usa o dono/time ATUAL do projeto (melhor
// aproximacao disponivel para o historico).
//
// Uso (precisa do DATABASE_URL de PRODUCAO):
//   npx tsx scripts/backfill-paid-image-log.ts --dry     (conferir antes)
//   npx tsx scripts/backfill-paid-image-log.ts
//   (opcional) --model gpt-image-1.5 --quality medium
import { prisma } from "../lib/prisma";
import { estimateImageUsd } from "../lib/image-cost";
import { TEXT_SLOTS } from "../lib/image-roles";
import { buildPaidImageLog } from "../lib/paid-image-log";

const PAID_STATUS = ["pending_review", "approved", "rejected"];

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}

async function main() {
  const model = arg("model", "gpt-image-1.5")!;
  const quality = arg("quality", "medium")!;
  const dry = process.argv.includes("--dry");
  const costUsd = estimateImageUsd(model, quality, true);

  const images = await prisma.productImage.findMany({
    where: { slot: { in: [...TEXT_SLOTS] }, status: { in: PAID_STATUS } },
    select: {
      id: true, slot: true, tokensTotal: true, tokensInput: true, tokensOutput: true, createdAt: true,
      productReview: {
        select: {
          id: true, originalName: true, sku: true, projectId: true,
          project: {
            select: {
              name: true, ownerId: true,
              owner: { select: { email: true, team: { select: { id: true, name: true, keyEnvVar: true } } } },
            },
          },
        },
      },
    },
  });

  const data = images.map((img) =>
    buildPaidImageLog({
      source: "backfill",
      backfillKey: img.id,
      productReviewId: img.productReview.id,
      productName: img.productReview.originalName,
      sku: img.productReview.sku,
      slot: img.slot,
      projectId: img.productReview.projectId,
      projectName: img.productReview.project?.name ?? null,
      userId: img.productReview.project?.ownerId ?? null,
      userEmail: img.productReview.project?.owner?.email ?? null,
      team: img.productReview.project?.owner?.team ?? null,
      model,
      quality,
      costUsd,
      tokens: { total: img.tokensTotal, input: img.tokensInput, output: img.tokensOutput },
      createdAt: img.createdAt,
    })
  );

  console.log(`Imagens pagas encontradas no ProductImage: ${data.length} (custo estimado por img: $${costUsd.toFixed(3)})`);
  if (dry) {
    console.log("(dry) nada gravado. Rode sem --dry para importar.");
    return;
  }
  const res = await prisma.paidImageLog.createMany({ data, skipDuplicates: true });
  console.log(`>>> ${res.count} registro(s) criado(s) no ledger (${data.length - res.count} ja existiam — pulados).`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
