// Diagnostico TEMPORARIO (read-only): ultimos erros de export/chamada Olist no WebhookLog.
import "./_prod-env";
import { prisma } from "../lib/prisma";

async function main() {
  const rows = await prisma.webhookLog.findMany({
    where: { type: { in: ["olist_export_error", "olist_api", "olist_oauth"] }, status: "error" },
    orderBy: { createdAt: "desc" },
    take: 12,
    select: { id: true, type: true, url: true, statusCode: true, error: true, response: true, payload: true, createdAt: true, productReviewId: true }
  });
  for (const r of rows) {
    console.log("—".repeat(70));
    console.log(`${r.createdAt.toISOString()}  ${r.type}  HTTP=${r.statusCode ?? "-"}  product=${r.productReviewId ?? "-"}`);
    if (r.url) console.log(`URL: ${r.url}`);
    if (r.error) console.log(`error: ${r.error.slice(0, 300)}`);
    if (r.response) console.log(`response: ${r.response.slice(0, 500)}`);
    if (r.payload) {
      // payload pode ser enorme (anexos): mostra so o comeco e o tamanho total
      console.log(`payload[${r.payload.length} chars]: ${r.payload.slice(0, 800)}`);
    }
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
