// Diagnostico TEMPORARIO (read-only): estado da conexao Olist de cada projeto
// + ultimos eventos OAuth. Serve para conferir se a RECONEXAO pos-mudanca de
// permissao realmente aconteceu e se o clientId bate com o app editado no Tiny.
import "./_prod-env";
import { prisma } from "../lib/prisma";

async function main() {
  const apps = await prisma.projectOlistApp.findMany({
    include: { project: { select: { name: true } } },
    orderBy: { updatedAt: "desc" }
  });
  for (const app of apps) {
    console.log("—".repeat(70));
    console.log(`Projeto: ${app.project?.name ?? app.projectId}`);
    console.log(`clientId (10 primeiros chars): ${String(app.clientId ?? "").slice(0, 10)}...`);
    console.log(`conta: ${app.accountName ?? "-"}  scope: ${app.scope ?? "-"}`);
    console.log(`tokens salvos em (updatedAt): ${app.updatedAt.toISOString()}`);
    console.log(`accessToken expira: ${app.expiresAt?.toISOString() ?? "-"}`);
    console.log(`refreshToken expira: ${app.refreshTokenExpiresAt?.toISOString() ?? "-"}`);
  }

  const oauth = await prisma.webhookLog.findMany({
    where: { type: "olist_oauth" },
    orderBy: { createdAt: "desc" },
    take: 6,
    select: { createdAt: true, status: true, statusCode: true, payload: true }
  });
  console.log("=".repeat(70));
  console.log("Ultimos eventos OAuth (autorizacao/refresh):");
  for (const o of oauth) {
    console.log(`  ${o.createdAt.toISOString()}  ${o.status}  HTTP=${o.statusCode ?? "-"}  ${o.payload?.slice(0, 60) ?? ""}`);
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
