// Remove os logins do Chaparro e do Brasil (pedido do Filipe, 2026-08-27).
//
// POR QUE NAO E SO UM DELETE: Project.owner tem onDelete: Cascade, entao apagar o
// usuario apagaria os projetos dele e, por cascata, todos os produtos. Chaparro e
// dono de Mafel (13 produtos) e Brasil de Everaldo calcados (96) + Pet City (300)
// - 409 produtos iriam junto. Por isso o script TRANSFERE o dono antes de apagar.
//
// Novo dono escolhido pra PRESERVAR A CONTA QUE PAGA: a lane do worker sai de
// project.owner.teamId, entao cada projeto vai pra um admin do MESMO time do dono
// atual e nenhum produto muda de conta OpenAI.
//
// Uso:
//   npx tsx scripts/fix-remover-logins-chaparro-brasil.ts            # simulacao
//   npx tsx scripts/fix-remover-logins-chaparro-brasil.ts --aplicar  # grava
//
// SEM --aplicar nao escreve nada. Grava o rollback em disco ANTES de escrever.
import { writeFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// email do dono atual -> email do novo dono dos projetos dele
const TRANSFERENCIA: Record<string, string> = {
  "chaparro.truthcommerce@gmail.com": "filipe.truthcommerce@gmail.com",
  "matheus.truthcommerce@gmail.com": "suporte@truthcommerce.com.br"
};
const ATOR = "suporte@truthcommerce.com.br"; // quem pediu a remocao

async function main() {
  const aplicar = process.argv.includes("--aplicar");
  const banco = (process.env.DATABASE_URL || "").replace(/(:\/\/[^:]+:)[^@]+@/, "$1***@");
  console.log(`banco : ${banco}`);
  console.log(`modo  : ${aplicar ? "APLICAR (grava)" : "simulacao (nao grava nada)"}\n`);

  const plano: {
    alvo: { id: string; email: string; name: string | null; role: string; teamId: string | null };
    novoDono: { id: string; email: string; teamId: string | null };
    projetos: { id: string; name: string; produtos: number }[];
  }[] = [];

  for (const [emailAlvo, emailNovoDono] of Object.entries(TRANSFERENCIA)) {
    const alvo = await prisma.user.findUnique({
      where: { email: emailAlvo },
      select: { id: true, email: true, name: true, role: true, teamId: true }
    });
    if (!alvo) throw new Error(`Usuario a remover nao encontrado: ${emailAlvo}`);

    const novoDono = await prisma.user.findUnique({
      where: { email: emailNovoDono },
      select: { id: true, email: true, teamId: true }
    });
    if (!novoDono) throw new Error(`Novo dono nao encontrado: ${emailNovoDono}`);
    if (novoDono.teamId !== alvo.teamId) {
      throw new Error(
        `Novo dono de ${emailAlvo} esta em outro time - a conta que paga mudaria. Aborta.`
      );
    }

    // Nada alem de Project pode cascatear. ProjectCollaborator tambem e Cascade;
    // MarketplacePriceApproval e relacao OBRIGATORIA (Restrict) e travaria o delete.
    const [colaboracoes, aprovacoes] = await Promise.all([
      prisma.projectCollaborator.count({ where: { userId: alvo.id } }),
      prisma.marketplacePriceApproval.count({ where: { approvedById: alvo.id } })
    ]);
    if (colaboracoes) throw new Error(`${emailAlvo} tem ${colaboracoes} colaboracao(oes) - revisar antes.`);
    if (aprovacoes) throw new Error(`${emailAlvo} tem ${aprovacoes} aprovacao(oes) de preco - o delete seria barrado.`);

    const projetos = await prisma.project.findMany({
      where: { ownerId: alvo.id },
      select: { id: true, name: true }
    });
    const comContagem = [];
    for (const p of projetos) {
      comContagem.push({ ...p, produtos: await prisma.productReview.count({ where: { projectId: p.id } }) });
    }
    plano.push({ alvo, novoDono, projetos: comContagem });

    console.log(`${alvo.email} (${alvo.name ?? "-"}, ${alvo.role})`);
    for (const p of comContagem) console.log(`  projeto "${p.name}" (${p.produtos} produto(s)) -> ${novoDono.email}`);
    console.log(`  depois: DELETE do usuario\n`);
  }

  const totalProdutos = plano.flatMap((p) => p.projetos).reduce((s, p) => s + p.produtos, 0);
  console.log(`total: ${plano.length} usuario(s), ${plano.flatMap((p) => p.projetos).length} projeto(s), ${totalProdutos} produto(s) preservado(s).`);

  if (!aplicar) {
    console.log("\nsimulacao - nada foi gravado. Rode com --aplicar pra valer.");
    return;
  }

  const arquivo = `rollback-remover-logins-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  await writeFile(arquivo, JSON.stringify(plano, null, 2), "utf8");
  console.log(`\nrollback salvo em ${arquivo}`);

  for (const item of plano) {
    // Transferencia + delete na MESMA transacao: se o delete falhar, o projeto nao
    // fica com dono trocado por nada.
    await prisma.$transaction(async (tx) => {
      await tx.project.updateMany({ where: { ownerId: item.alvo.id }, data: { ownerId: item.novoDono.id } });
      await tx.user.delete({ where: { id: item.alvo.id } });
      await tx.auditLog.create({
        data: {
          action: "user.delete",
          actorEmail: ATOR,
          targetType: "user",
          targetId: item.alvo.id,
          targetName: `${item.alvo.name ?? "-"} <${item.alvo.email}>`,
          detail: JSON.stringify({
            motivo: "remocao de login a pedido",
            projetosTransferidosPara: item.novoDono.email,
            projetos: item.projetos
          })
        }
      });
    });
    console.log(`OK ${item.alvo.email}: ${item.projetos.length} projeto(s) transferido(s), usuario removido.`);
  }

  // Confere que sobrou tudo de pe.
  for (const item of plano) {
    const aindaExiste = await prisma.user.findUnique({ where: { id: item.alvo.id }, select: { id: true } });
    for (const p of item.projetos) {
      const proj = await prisma.project.findUnique({ where: { id: p.id }, select: { owner: { select: { email: true } } } });
      const n = await prisma.productReview.count({ where: { projectId: p.id } });
      console.log(`  "${p.name}": dono=${proj?.owner.email ?? "SUMIU"} produtos=${n} (era ${p.produtos})`);
    }
    console.log(`  usuario ${item.alvo.email}: ${aindaExiste ? "AINDA EXISTE (erro)" : "removido"}`);
  }
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
