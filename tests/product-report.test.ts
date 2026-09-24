import { describe, it, expect } from "vitest";
import { approvedPhotosInWindow, buildProductReport, tallyByPerson, deletedToFinalized, lastActivityAt, finalizeProduct, listFinalized, filterFinalized, tallyByUser, tallyByProject, SEM_DONO, type DeletedProduct, type ReportProduct } from "@/lib/product-report";

const t = (iso: string) => new Date(iso);
const jan = (de: string, ate: string) => ({ de: t(de), ate: t(ate) });

function prod(over: Partial<ReportProduct> = {}): ReportProduct {
  return {
    id: over.id ?? "p1",
    projectId: over.projectId ?? "proj1",
    projectName: over.projectName ?? "Projeto A",
    requiredPhotoCount: over.requiredPhotoCount,
    createdAt: over.createdAt ?? t("2026-07-01T10:00:00Z"),
    updatedAt: over.updatedAt ?? t("2026-07-01T12:00:00Z"),
    ownImages: over.ownImages,
    aiGenerations: over.aiGenerations ?? [],
    images: over.images ?? []
  };
}

const APROVADO = {
  status: "ai_approved",
  hasContent: true, // o TRIM de titleSeo/descriptionHtml roda no banco (ver app/relatorios)
  approvedByEmail: "ana@x.com",
  approvedAt: t("2026-07-01T11:00:00Z"),
  createdAt: t("2026-07-01T10:30:00Z"), // descricao gerada 1h antes de finalizar (foto 11:30)
  updatedAt: t("2026-07-01T11:00:00Z")
};
const QUATRO_FOTOS = [
  { slot: "1-fundo-branco", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "2-especificacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "3-avaliacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "4-ambientada", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
];

describe("finalizeProduct", () => {
  it("finaliza com texto aprovado + 4 fotos aprovadas", () => {
    const f = finalizeProduct(prod({ aiGenerations: [APROVADO], images: QUATRO_FOTOS }));
    expect(f).not.toBeNull();
    expect(f!.creditedEmail).toBe("ana@x.com");
    // finalizadoEm = foto mais recente (11:30) > texto (11:00)
    expect(f!.finalizedAt.toISOString()).toBe("2026-07-01T11:30:00.000Z");
    // esforco = finalizadoEm (11:30) - descricao gerada (10:30) = 1h
    expect(f!.processingMs).toBe(3600 * 1000);
  });

  it("NAO finaliza sem texto aprovado (so gerado)", () => {
    const gerado = { ...APROVADO, status: "ai_generated" };
    expect(finalizeProduct(prod({ aiGenerations: [gerado], images: QUATRO_FOTOS }))).toBeNull();
  });

  it("NAO finaliza com so 3 fotos aprovadas", () => {
    expect(finalizeProduct(prod({ aiGenerations: [APROVADO], images: QUATRO_FOTOS.slice(0, 3) }))).toBeNull();
  });

  it("fotos rejeitadas nao contam", () => {
    const mix = [...QUATRO_FOTOS.slice(0, 3), { slot: "4-ambientada", status: "rejected", updatedAt: t("2026-07-01T11:30:00Z") }];
    expect(finalizeProduct(prod({ aiGenerations: [APROVADO], images: mix }))).toBeNull();
  });

  it("NAO finaliza com 3 fotos de IA + tabela de medidas aprovada (conjunto roupa)", () => {
    const comTabela = [
      ...QUATRO_FOTOS.slice(0, 3),
      { slot: "tabela-medidas", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
    ];
    expect(finalizeProduct(prod({ aiGenerations: [APROVADO], images: comTabela }))).toBeNull();
  });

  it("modo 'minhas fotos' com 4+ fotos proprias finaliza sem imagens de IA", () => {
    const f = finalizeProduct(
      prod({ aiGenerations: [APROVADO], images: [], ownImages: JSON.stringify(["a", "b", "c", "d"]) })
    );
    expect(f).not.toBeNull();
  });

  it("historico sem approvedByEmail cai em (sem dono)", () => {
    const semDono = { ...APROVADO, approvedByEmail: null, approvedAt: null };
    const f = finalizeProduct(prod({ aiGenerations: [semDono], images: QUATRO_FOTOS }));
    expect(f!.creditedEmail).toBe(SEM_DONO);
    // sem approvedAt -> usa updatedAt da geracao como base do texto
    expect(f).not.toBeNull();
  });

  it("NAO finaliza contando slots extras (5/6) no lugar dos 4 principais", () => {
    const tresPrincipaisMaisDoisExtras = [
      { slot: "1-fundo-branco", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "2-especificacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "3-avaliacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "5-referencia-1", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "6-referencia-2", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
    ];
    expect(
      finalizeProduct(prod({ aiGenerations: [APROVADO], images: tresPrincipaisMaisDoisExtras }))
    ).toBeNull();
  });

  it("projeto novo exige 6 fotos; referencias aprovadas completam a meta", () => {
    const seisFotos = [
      ...QUATRO_FOTOS,
      { slot: "5-referencia-1", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "6-referencia-2", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
    ];
    expect(finalizeProduct(prod({ requiredPhotoCount: 6, aiGenerations: [APROVADO], images: seisFotos }))).not.toBeNull();
    expect(finalizeProduct(prod({ requiredPhotoCount: 6, aiGenerations: [APROVADO], images: QUATRO_FOTOS }))).toBeNull();
  });

  it("tabela de medidas nao completa as 6 fotos do projeto novo", () => {
    const comTabela = [
      ...QUATRO_FOTOS,
      { slot: "tabela-medidas", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "5-referencia-1", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
    ];
    expect(finalizeProduct(prod({ requiredPhotoCount: 6, aiGenerations: [APROVADO], images: comTabela }))).toBeNull();
  });
});

const B_PROD = {
  id: "b",
  projectName: "Projeto A",
  createdAt: t("2026-07-01T09:00:00Z"),
  aiGenerations: [{ ...APROVADO, approvedByEmail: "bia@x.com", approvedAt: t("2026-07-02T09:00:00Z"), createdAt: t("2026-07-02T08:00:00Z") }],
  images: QUATRO_FOTOS.map((i) => ({ ...i, updatedAt: t("2026-07-02T09:00:00Z") }))
};

describe("buildProductReport", () => {
  it("por projeto: importados, finalizados, %, tempo e media", () => {
    const products = [
      prod({ id: "a", projectName: "Projeto A", aiGenerations: [APROVADO], images: QUATRO_FOTOS }),
      prod(B_PROD),
      prod({ id: "c", projectId: "proj2", projectName: "Projeto B", aiGenerations: [], images: [] }) // importado, nao finalizado
    ];
    const r = buildProductReport(products);
    expect(r.totalImported).toBe(3);
    expect(r.totalFinalized).toBe(2);

    const projA = r.byProject.find((p) => p.projectName === "Projeto A")!;
    expect(projA.imported).toBe(2);
    expect(projA.finalized).toBe(2);
    expect(projA.pct).toBe(100);

    // Projeto B aparece com importados=1, finalizados=0, 0%.
    const projB = r.byProject.find((p) => p.projectName === "Projeto B")!;
    expect(projB.imported).toBe(1);
    expect(projB.finalized).toBe(0);
    expect(projB.pct).toBe(0);
  });
});

describe("buildProductReport com periodo (projetos MEXIDOS, nao finalizados)", () => {
  const DENTRO = t("2026-07-20T10:00:00Z");
  const FORA = t("2026-01-05T10:00:00Z");
  const JAN = { de: t("2026-07-15T00:00:00Z"), ate: t("2026-07-22T00:00:00Z") };

  it("mostra projeto em que so MEXERAM no periodo, sem nenhuma finalizacao", () => {
    const r = buildProductReport([
      // trabalho no periodo (geracao criada), mas nao finalizou: tem que aparecer
      prod({
        id: "x", projectId: "pX", projectName: "Mexido",
        createdAt: FORA, updatedAt: FORA,
        aiGenerations: [{ hasContent: true, status: "ai_pending", approvedByEmail: null, approvedAt: null, createdAt: DENTRO, updatedAt: DENTRO }],
        images: []
      }),
    ], { janela: JAN });
    const linha = r.byProject.find((p) => p.projectName === "Mexido")!;
    expect(linha).toBeDefined();
    expect(linha.finalized).toBe(0);
    expect(linha.cadastros).toBe(0);
  });

  it("esconde projeto sem nenhuma atividade no periodo", () => {
    const r = buildProductReport([
      prod({ id: "y", projectId: "pY", projectName: "Parado", createdAt: FORA, updatedAt: FORA, aiGenerations: [], images: [] }),
    ], { janela: JAN });
    expect(r.byProject.find((p) => p.projectName === "Parado")).toBeUndefined();
    // ...mas o total do topo continua contando ele como importado
    expect(r.totalImported).toBe(1);
  });

  it("finalizedInPeriod conta so o que fechou dentro; finalized segue acumulado", () => {
    const antigo = prod({ id: "a", projectId: "pZ", projectName: "Z", aiGenerations: [APROVADO], images: QUATRO_FOTOS });
    const r = buildProductReport([antigo], { janela: JAN });
    // APROVADO finaliza em 07-01, antes do since (07-15), mas a ATIVIDADE tambem e
    // de 07-01 -> o projeto nem aparece na lista do periodo.
    expect(r.byProject).toHaveLength(0);
    // sem periodo, aparece normal
    const todos = buildProductReport([antigo]);
    expect(todos.byProject[0].finalized).toBe(1);
    expect(todos.byProject[0].cadastros).toBe(1);
  });
});

describe("o que foi feito NO PERIODO (cadastros, fotos, evolucao)", () => {
  const foto = (slot: string, quando: string, status = "approved") => ({ slot, status, updatedAt: t(quando) });
  const JAN = { de: t("2026-07-15T00:00:00Z"), ate: t("2026-07-22T00:00:00Z") };     // semana atual
  const JAN_ANT = { de: t("2026-07-08T00:00:00Z"), ate: t("2026-07-15T00:00:00Z") }; // semana anterior

  it("conta so foto APROVADA, fora dos slots de referencia, dentro da janela", () => {
    const p = prod({
      id: "a",
      images: [
        foto("1-fundo-branco", "2026-07-20T10:00:00Z"),
        foto("2-especificacoes", "2026-07-20T10:00:00Z"),
        foto("3-avaliacoes", "2026-07-20T10:00:00Z", "pending_review"), // nao aprovada
        foto("5-referencia-1", "2026-07-20T10:00:00Z"),                 // referencia nao conta
        foto("tabela-medidas", "2026-07-20T10:00:00Z"),                 // tabela de medidas nao conta
        foto("4-ambientada", "2026-07-01T10:00:00Z")                    // fora da janela
      ]
    });
    expect(approvedPhotosInWindow(p, JAN.de.getTime(), JAN.ate.getTime())).toBe(2);
  });

  it("separa o periodo atual do anterior", () => {
    const p = prod({
      id: "a", projectId: "pA", projectName: "A",
      images: [
        foto("1-fundo-branco", "2026-07-20T10:00:00Z"), // atual
        foto("2-especificacoes", "2026-07-10T10:00:00Z") // anterior
      ]
    });
    const r = buildProductReport([p], { janela: JAN, janelaAnterior: JAN_ANT });
    expect(r.byProject[0].fotos).toBe(1);
    expect(r.byProject[0].fotosAnterior).toBe(1);
  });

  it("cadastros do periodo x do anterior, com o progresso seguindo acumulado", () => {
    const atual = prod({
      id: "n", projectId: "pA", projectName: "A",
      aiGenerations: [{ ...APROVADO, approvedAt: t("2026-07-20T10:00:00Z"), updatedAt: t("2026-07-20T10:00:00Z"), createdAt: t("2026-07-20T09:00:00Z") }],
      images: QUATRO_FOTOS.map((f) => ({ ...f, updatedAt: t("2026-07-20T10:00:00Z") }))
    });
    const velho = prod({
      id: "v", projectId: "pA", projectName: "A",
      aiGenerations: [{ ...APROVADO, approvedAt: t("2026-07-10T10:00:00Z"), updatedAt: t("2026-07-10T10:00:00Z"), createdAt: t("2026-07-10T09:00:00Z") }],
      images: QUATRO_FOTOS.map((f) => ({ ...f, updatedAt: t("2026-07-10T10:00:00Z") }))
    });
    const r = buildProductReport([atual, velho], { janela: JAN, janelaAnterior: JAN_ANT });
    const a = r.byProject[0];
    expect(a.cadastros).toBe(1);          // so o do periodo
    expect(a.cadastrosAnterior).toBe(1);  // o da janela anterior
    expect(a.finalized).toBe(2);          // acumulado
    expect(a.pct).toBe(100);              // barra = progresso do projeto, nao do periodo
  });

  it("sem periodo: cadastros = acumulado e nao ha anterior pra comparar", () => {
    const r = buildProductReport([prod({ id: "a", projectId: "pA", projectName: "A", aiGenerations: [APROVADO], images: QUATRO_FOTOS })]);
    expect(r.byProject[0].cadastros).toBe(1);
    expect(r.byProject[0].cadastrosAnterior).toBe(0);
  });

  it("com periodo, ordena por quem mais produziu", () => {
    const feito = (id: string, projectId: string, nome: string, quando: string) => prod({
      id, projectId, projectName: nome,
      aiGenerations: [{ ...APROVADO, approvedAt: t(quando), updatedAt: t(quando), createdAt: t(quando) }],
      images: QUATRO_FOTOS.map((f) => ({ ...f, updatedAt: t(quando) }))
    });
    const r = buildProductReport(
      [
        feito("g1", "grande", "Grande", "2026-07-01T10:00:00Z"), // projeto maior, mas parado
        feito("g2", "grande", "Grande", "2026-07-02T10:00:00Z"),
        feito("a1", "ativo", "Ativo", "2026-07-20T10:00:00Z")    // menor, mas produziu agora
      ],
      { janela: JAN, janelaAnterior: JAN_ANT }
    );
    expect(r.byProject[0].projectName).toBe("Ativo");
  });
});

describe("produtos APAGADOS entram no relatorio (DeletedProductLog)", () => {
  const apagado = (over: Partial<DeletedProduct> = {}): DeletedProduct => ({
    projectId: "pD", projectName: "Adelso Costa", wasFinalized: true,
    finalizedAt: t("2026-07-20T10:00:00Z"), workStartedAt: t("2026-07-20T08:00:00Z"),
    importedAt: t("2026-07-19T00:00:00Z"), creditedEmail: "ana@x.com",
    deletedAt: t("2026-07-21T00:00:00Z"), ...over
  });

  it("cria a linha do projeto mesmo se TODOS os produtos foram apagados", () => {
    const r = buildProductReport([], { deleted: [apagado(), apagado({ wasFinalized: false })] });
    const linha = r.byProject.find((p) => p.projectName === "Adelso Costa")!;
    expect(linha.imported).toBe(2);
    expect(linha.deleted).toBe(2);
    expect(linha.finalized).toBe(1);
    expect(r.totalImported).toBe(2);
    expect(r.totalFinalized).toBe(1);
  });

  it("soma com os vivos no mesmo projeto", () => {
    const vivo = prod({ id: "v", projectId: "pD", projectName: "Adelso Costa", aiGenerations: [APROVADO], images: QUATRO_FOTOS });
    const r = buildProductReport([vivo], { deleted: [apagado()] });
    const linha = r.byProject.find((p) => p.projectName === "Adelso Costa")!;
    expect(linha.imported).toBe(2);
    expect(linha.deleted).toBe(1);
    expect(linha.finalized).toBe(2);
    expect(linha.pct).toBe(100);
  });

  it("apagado sem finalizar conta como importado, nunca como finalizado", () => {
    expect(deletedToFinalized(apagado({ wasFinalized: false }))).toBeNull();
  });

  it("apagado sem dono cai em (sem dono), nao some do ranking", () => {
    const f = deletedToFinalized(apagado({ creditedEmail: null }))!;
    expect(f.creditedEmail).toBe(SEM_DONO);
  });

  it("respeita o filtro de periodo pela data de finalizacao/exclusao", () => {
    const JAN = { de: t("2026-07-15T00:00:00Z"), ate: t("2026-07-22T00:00:00Z") };
    const dentro = buildProductReport([], { janela: JAN, deleted: [apagado()] });
    expect(dentro.byProject).toHaveLength(1);
    const fora = buildProductReport([], { janela: JAN, deleted: [apagado({ finalizedAt: t("2026-01-02T00:00:00Z"), deletedAt: t("2026-01-03T00:00:00Z") })] });
    expect(fora.byProject).toHaveLength(0);
  });
});

describe("lastActivityAt", () => {
  it("pega o instante mais recente entre produto, geracao e foto", () => {
    const p = prod({
      id: "a", createdAt: t("2026-07-01T00:00:00Z"), updatedAt: t("2026-07-02T00:00:00Z"),
      aiGenerations: [{ hasContent: true, status: "ai_pending", approvedByEmail: null, approvedAt: null, createdAt: t("2026-07-03T00:00:00Z"), updatedAt: t("2026-07-04T00:00:00Z") }],
      images: [{ slot: "1-fundo-branco", status: "approved", updatedAt: t("2026-07-09T00:00:00Z") }]
    });
    expect(lastActivityAt(p)).toEqual(t("2026-07-09T00:00:00Z"));
  });
});

describe("produtividade por periodo/usuario", () => {
  const products = [
    prod({ id: "a", projectName: "Projeto A", aiGenerations: [APROVADO], images: QUATRO_FOTOS }), // ana, finalizado 07-01 11:30
    prod(B_PROD) // bia, finalizado 07-02 09:00
  ];
  const finalized = listFinalized(products);

  it("filtra por janela fechada (finalizedAt dentro de [de, ate))", () => {
    // dia 2 inteiro -> so o produto b (bia, finalizado dia 2 as 09:00) passa
    const f = filterFinalized(finalized, { janela: { de: t("2026-07-02T00:00:00Z"), ate: t("2026-07-03T00:00:00Z") } });
    expect(f.map((x) => x.creditedEmail)).toEqual(["bia@x.com"]);
  });

  it("janela EXCLUI o fim: finalizado exatamente no `ate` fica de fora", () => {
    // ana finalizou 07-01 11:30; janela que termina 11:30 nao pode inclui-la
    const f = filterFinalized(finalized, { janela: { de: t("2026-07-01T00:00:00Z"), ate: t("2026-07-01T11:30:00Z") } });
    expect(f).toEqual([]);
  });

  it("tallyByPerson: cadastros, projetos distintos e a janela anterior", () => {
    const p = tallyByPerson(finalized, [finalized[0]]);
    expect(p[0].projetos).toBe(1);
    expect(p.find((x) => x.email === "ana@x.com")!.cadastrosAnterior).toBe(1);
    expect(p.find((x) => x.email === "bia@x.com")!.cadastrosAnterior).toBe(0);
  });

  it("filtra por usuario", () => {
    expect(filterFinalized(finalized, { email: "ana@x.com" }).length).toBe(1);
  });

  it("tallyByUser e tallyByProject", () => {
    expect(tallyByUser(finalized)).toEqual([
      { email: "ana@x.com", finalized: 1 },
      { email: "bia@x.com", finalized: 1 }
    ]);
    const bia = filterFinalized(finalized, { email: "bia@x.com" });
    expect(tallyByProject(bia)).toEqual([{ projectId: "proj1", projectName: "Projeto A", finalized: 1 }]);
  });

});
