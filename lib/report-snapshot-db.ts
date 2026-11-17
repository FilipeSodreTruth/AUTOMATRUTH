// Monta o Snapshot lendo o banco, com CACHE de 60s.
//
// Separado de report-snapshot.ts de proposito: la fica so funcao pura (testavel
// sem Prisma), aqui fica o acesso a dados. A leitura pesada (7 mil produtos com
// geracoes e imagens) acontece no maximo uma vez por minuto; trocar de semana no
// relatorio vira filtro em memoria sobre ~30 mil numeros.
import { imageSetOf } from "@/lib/image-sets";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  chaveDe,
  diaBrt,
  ehFotoQueConta,
  finalizadoParaSnapshot,
  type Snapshot,
  type SnapshotProjeto
} from "@/lib/report-snapshot";
import {
  deletedToFinalized,
  finalizeProduct,
  lastActivityAt,
  type DeletedProduct,
  type ReportProduct
} from "@/lib/product-report";

export const CACHE_SEGUNDOS = 60;

async function montar(): Promise<Snapshot> {
  const [rows, comTexto, apagados, projetosAtivos] = await Promise.all([
    prisma.productReview.findMany({
      where: { relationType: { not: "variation" }, project: { deletedAt: null } },
      select: {
        id: true,
        projectId: true,
        createdAt: true,
        updatedAt: true,
        ownImages: true,
        project: { select: { name: true, imageSet: true, requiredPhotoCount: true, baseOnly: true, owner: { select: { clientAccountId: true } } } },
        aiGenerations: {
          orderBy: { createdAt: "desc" },
          select: { id: true, status: true, approvedByEmail: true, approvedAt: true, createdAt: true, updatedAt: true }
        },
        images: { select: { slot: true, status: true, updatedAt: true, approvedAt: true } }
      }
    }),
    // O teste "a geracao tem texto?" roda NO BANCO e volta so como lista de ids:
    // trazer titleSeo/descriptionHtml junto custava 7,4 MB por carga.
    prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "AiGeneration"
      WHERE status = 'ai_approved'
        AND (COALESCE(TRIM("titleSeo"), '') <> '' OR COALESCE(TRIM("descriptionHtml"), '') <> '')
    `,
    // Tolera a tabela nao existir: migration aqui e job MANUAL, separado do deploy
    // (ver Dockerfile e CLAUDE.md), entao ha uma janela em que o codigo novo esta
    // no ar e a tabela ainda nao.
    prisma.deletedProductLog
      .findMany({
        select: {
          projectId: true, projectName: true, wasFinalized: true,
          finalizedAt: true, workStartedAt: true, importedAt: true,
          creditedEmail: true, deletedAt: true
        }
      })
      .catch((e: unknown) => {
        console.error(`[relatorios] DeletedProductLog indisponivel (rode prisma migrate deploy): ${e instanceof Error ? e.message : String(e)}`);
        return [] as DeletedProduct[];
      }),
    prisma.project.findMany({ where: { deletedAt: null }, select: { id: true, name: true, owner: { select: { email: true } } } })
  ]);

  const idsComTexto = new Set(comTexto.map((g) => g.id));
  const donoDoProjeto = new Map(projetosAtivos.map((p) => [p.id, p.owner?.email ?? null]));

  const finalizados: Snapshot["finalizados"] = [];
  const fotos: Snapshot["fotos"] = [];
  const descricoes: Snapshot["descricoes"] = [];
  const atividade: Snapshot["atividade"] = [];
  // dia -> contagem das duas pontas do fluxo (ver Snapshot.eventosPorDia)
  const eventos = new Map<string, { descricoes: number; fotosAprov: number }>();
  const conta = (dia: string, campo: "descricoes" | "fotosAprov") => {
    let e = eventos.get(dia);
    if (!e) { e = { descricoes: 0, fotosAprov: 0 }; eventos.set(dia, e); }
    e[campo] += 1;
  };

  // Devolve o projeto E o indice dele na lista final — as Marcas guardam o indice,
  // nao a chave (ver comentario de Marca: cuid repetido custava ~1s por navegacao).
  const ordem: SnapshotProjeto[] = [];
  const indices = new Map<string, number>();
  const garante = (id: string | null, nome: string | null): { p: SnapshotProjeto; i: number } => {
    const chave = chaveDe(id, nome);
    let i = indices.get(chave);
    if (i === undefined) {
      i = ordem.length;
      indices.set(chave, i);
      ordem.push({
        chave, id, nome: nome || "(sem projeto)",
        dono: id ? donoDoProjeto.get(id) ?? null : null,
        importados: 0, apagados: 0
      });
    }
    return { p: ordem[i], i };
  };

  for (const r of rows) {
    const nome = r.project?.name ?? null;
    const { p, i: idx } = garante(r.projectId, nome);
    p.importados += 1;

    const produto: ReportProduct = {
      id: r.id,
      projectId: r.projectId,
      projectName: nome,
      imageSet: imageSetOf(r.project),
      requiredPhotoCount: r.project?.requiredPhotoCount,
      baseOnly: r.project?.baseOnly,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      ownImages: r.ownImages,
      aiGenerations: r.aiGenerations.map((g) => ({ ...g, hasContent: idsComTexto.has(g.id) })),
      images: r.images
    };

    atividade.push({ p: idx, t: lastActivityAt(produto).getTime() });

    // Descricao GERADA: o dia em que a IA escreveu o texto (createdAt da geracao),
    // que e quando o trabalho comeca no produto — nao quando alguem aprova.
    for (const g of r.aiGenerations) {
      descricoes.push({ p: idx, t: g.createdAt.getTime() });
      conta(diaBrt(g.createdAt.getTime()), "descricoes");
    }

    // Foto APROVADA: a outra ponta. approvedAt so existe a partir da migration que
    // criou o campo; foto aprovada antes disso cai no updatedAt.
    for (const i of r.images) {
      if (!ehFotoQueConta(i.slot, i.status, r.project?.requiredPhotoCount ?? 4, produto.imageSet)) continue;
      const quando = i.approvedAt ?? i.updatedAt;
      fotos.push({ p: idx, t: quando.getTime() });
      conta(diaBrt(quando.getTime()), "fotosAprov");
    }

    const f = finalizeProduct(produto);
    if (f) finalizados.push(finalizadoParaSnapshot(f));
  }

  // Produtos ja apagados (ProductReview e hard-delete). Projeto excluido de vez
  // nao volta a aparecer. Apagado nao tem foto: o cascade levou junto.
  for (const d of apagados) {
    if (!d.projectId || !donoDoProjeto.has(d.projectId)) continue;
    const { p, i: idx } = garante(d.projectId, d.projectName);
    p.importados += 1;
    p.apagados += 1;
    atividade.push({ p: idx, t: (d.finalizedAt ?? d.deletedAt).getTime() });
    const f = deletedToFinalized(d);
    if (f) finalizados.push(finalizadoParaSnapshot(f));
  }

  const eventosPorDia = [...eventos.entries()]
    .map(([dia, e]) => ({ dia, ...e }))
    .sort((a, b) => a.dia.localeCompare(b.dia));

  return { projetos: ordem, finalizados, fotos, descricoes, atividade, eventosPorDia };
}

export const carregarSnapshot = unstable_cache(montar, ["relatorio-produtos-snapshot"], {
  revalidate: CACHE_SEGUNDOS,
  tags: ["relatorio-produtos"]
});
