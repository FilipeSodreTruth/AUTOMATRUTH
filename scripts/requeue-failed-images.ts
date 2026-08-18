#!/usr/bin/env tsx
// Recoloca na fila os produtos que o worker PAUSOU por erro: reconfirma
// (imageGenApproved=true) e limpa o imageGenError, pra o worker gerar de novo no
// proximo ciclo. So mexe nos pausados COM erro — pausa manual do usuario (botao
// Pausar, que deixa o erro null) nunca e desfeita.
//
// IMPORTANTE: resolva a CAUSA antes de rodar --apply, senao os produtos falham
// de novo pelo mesmo motivo (e, no caso de billing, sem gerar nada).
//   - "hard limit"/quota  -> liberar o limite na conta OpenAI do time.
//   - safety_violations   -> subir o worker com moderation=low (redeploy) OU
//                            trocar a foto de referencia do produto.
//
// SEMPRE rode primeiro SEM --apply (so conta/lista, nao altera nada):
//   $env:DATABASE_URL="...(copie do env do EasyPanel)..."
//   npx tsx scripts/requeue-failed-images.ts --project "Eli Limpa"
// Para aplicar de verdade, repita o comando com --apply.
//
// Escopo (informe UM dos dois):
//   --project <id ou nome>   um projeto
//   --owner <email>          TODOS os projetos daquele dono (a conta do cliente)
//
// Opcoes:
//   --apply                  aplica de verdade (sem isso e dry-run, so conta)
//   --error "<texto>"        trecho do erro a casar (default "hard limit")
//   --all-errors             qualquer erro, seja qual for (ignora --error)
//
// Exemplos:
//   # recusa de politica por conteudo sensivel (moda intima), num projeto
//   npx tsx scripts/requeue-failed-images.ts --project "Loja X" --error sexual --apply
//   # tudo que travou na conta do cliente, qualquer erro
//   npx tsx scripts/requeue-failed-images.ts --owner cliente@email.com --all-errors --apply

import "./_prod-env";
import { prisma } from "../lib/prisma";
import { buildRequeueWhere } from "../lib/requeue-scope";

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

async function resolveProject(idOrName: string) {
  const byId = await prisma.project.findUnique({ where: { id: idOrName } });
  if (byId) return byId;
  return prisma.project.findFirst({ where: { name: idOrName } });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const apply = Boolean(args.apply);
  const projectArg = args.project ? String(args.project) : "";
  const ownerArg = args.owner ? String(args.owner) : "";
  const allErrors = Boolean(args["all-errors"]);
  const errorNeedle = allErrors ? null : (args.error ? String(args.error) : "hard limit");

  if (!projectArg && !ownerArg) {
    console.error('Informe o escopo: --project "<id ou nome>"  OU  --owner <email>');
    process.exitCode = 1;
    return;
  }

  // Escopo: um projeto, ou todos os projetos do dono (a "conta" do cliente).
  let projects: Array<{ id: string; name: string }> = [];
  let escopo = "";
  if (ownerArg) {
    const owner = await prisma.user.findFirst({
      where: { email: { equals: ownerArg, mode: "insensitive" } },
      select: { id: true, email: true },
    });
    if (!owner) {
      console.error(`Usuario nao encontrado: "${ownerArg}"`);
      process.exitCode = 1;
      return;
    }
    // deletedAt: projeto na lixeira nao volta a gastar imagem paga.
    projects = await prisma.project.findMany({
      where: { ownerId: owner.id, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!projects.length) {
      console.error(`O usuario ${owner.email} nao tem nenhum projeto.`);
      process.exitCode = 1;
      return;
    }
    escopo = `conta ${owner.email} — ${projects.length} projeto(s): ${projects.map((p) => p.name).join(", ")}`;
  } else {
    const project = await resolveProject(projectArg);
    if (!project) {
      console.error(`Projeto nao encontrado: "${projectArg}"`);
      process.exitCode = 1;
      return;
    }
    projects = [{ id: project.id, name: project.name }];
    escopo = `projeto ${project.name} (${project.id})`;
  }

  const where = buildRequeueWhere({ projectIds: projects.map((p) => p.id), errorNeedle });

  const affected = await prisma.productReview.findMany({
    where,
    select: { originalName: true, projectId: true, imageGenError: true },
    orderBy: { updatedAt: "desc" },
  });

  const nomeDoProjeto = new Map(projects.map((p) => [p.id, p.name] as const));
  console.log(`Escopo: ${escopo}`);
  console.log(`Filtro de erro: ${errorNeedle === null ? "QUALQUER erro" : `contendo "${errorNeedle}"`}`);
  console.log(`Pausados que casam: ${affected.length}`);
  for (const p of affected.slice(0, 30)) {
    // projectId e nullable no schema (SetNull quando o projeto e apagado).
    const prefixo = projects.length > 1 ? `[${(p.projectId && nomeDoProjeto.get(p.projectId)) || "?"}] ` : "";
    console.log(`  - ${prefixo}${p.originalName}`);
    console.log(`      ${(p.imageGenError || "").slice(0, 120)}`);
  }
  if (affected.length > 30) console.log(`  ... e mais ${affected.length - 30}.`);

  if (!apply) {
    console.log(`\n(DRY-RUN) Nada foi alterado. Repita o comando com --apply para recolocar na fila.`);
    console.log(`Lembre: resolva a CAUSA antes de aplicar, senao eles falham de novo.`);
    return;
  }

  const res = await prisma.productReview.updateMany({
    where,
    data: { imageGenApproved: true, imageGenError: null },
  });
  console.log(`\nOK: ${res.count} produto(s) recolocado(s) na fila (imageGenApproved=true, erro limpo).`);
  console.log(`O worker vai gerar no proximo ciclo. Acompanhe os logs do worker no EasyPanel.`);
}

main()
  .catch((e) => { console.error(`FALHOU: ${e?.message || e}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
