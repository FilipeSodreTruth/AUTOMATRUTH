import { describe, it, expect } from "vitest";
import {
  calendarioPorDia,
  eventosDaJanela,
  chaveDe,
  ehFotoQueConta,
  finalizadosDe,
  pessoasDaJanela,
  projetosDaJanela,
  totaisDaJanela,
  type Snapshot
} from "@/lib/report-snapshot";

const t = (iso: string) => new Date(iso).getTime();
const JAN = { de: new Date("2026-08-17T03:00:00Z"), ate: new Date("2026-08-24T03:00:00Z") }; // seg 17 -> seg 24 BRT
const ANT = { de: new Date("2026-08-10T03:00:00Z"), ate: new Date("2026-08-17T03:00:00Z") };

const snap: Snapshot = {
  projetos: [
    { chave: "p1", id: "p1", nome: "Alfa", dono: "ana@x.com", importados: 10, apagados: 0 },
    { chave: "p2", id: "p2", nome: "Beta", dono: "bia@x.com", importados: 4, apagados: 2 },
    { chave: "p3", id: "p3", nome: "Parado", dono: null, importados: 5, apagados: 0 }
  ],
  finalizados: [
    { p: "p1", nome: "Alfa", email: "ana@x.com", t: t("2026-08-19T15:00:00Z") }, // na janela
    { p: "p1", nome: "Alfa", email: "ana@x.com", t: t("2026-08-20T15:00:00Z") }, // na janela
    { p: "p2", nome: "Beta", email: "ana@x.com", t: t("2026-08-21T15:00:00Z") }, // na janela, outro projeto
    { p: "p1", nome: "Alfa", email: "bia@x.com", t: t("2026-08-12T15:00:00Z") } // janela ANTERIOR
  ],
  fotos: [
    { p: 0, t: t("2026-08-19T15:00:00Z") },
    { p: 0, t: t("2026-08-19T16:00:00Z") },
    { p: 1, t: t("2026-08-12T10:00:00Z") } // fora da janela
  ],
  descricoes: [
    { p: 0, t: t("2026-08-18T09:00:00Z") }, // gerada ANTES da foto ser aprovada
    { p: 0, t: t("2026-08-19T09:00:00Z") },
    { p: 1, t: t("2026-08-21T09:00:00Z") },
    { p: 1, t: t("2026-08-11T09:00:00Z") } // fora da janela
  ],
  atividade: [
    { p: 0, t: t("2026-08-12T15:00:00Z") }, // Alfa tambem foi mexido na semana anterior
    { p: 0, t: t("2026-08-19T15:00:00Z") },
    { p: 1, t: t("2026-08-21T15:00:00Z") },
    { p: 2, t: t("2026-06-01T15:00:00Z") } // parado ha meses
  ],
  // 18: so gerou descricao. 19: gerou e aprovou foto (e fechou 1). 21: so foto.
  eventosPorDia: [
    { dia: "2026-08-18", descricoes: 12, fotosAprov: 0 },
    { dia: "2026-08-19", descricoes: 3, fotosAprov: 40 },
    { dia: "2026-08-21", descricoes: 0, fotosAprov: 8 }
  ]
};

describe("chaveDe / ehFotoQueConta", () => {
  it("usa o id quando existe e cai no nome quando nao", () => {
    expect(chaveDe("abc", "Alfa")).toBe("abc");
    expect(chaveDe(null, "Alfa")).toBe("name:Alfa");
    expect(chaveDe(null, null)).toBe("name:(sem projeto)");
  });

  it("so foto aprovada conta, e slot de referencia nunca", () => {
    expect(ehFotoQueConta("1-fundo-branco", "approved")).toBe(true);
    expect(ehFotoQueConta("1-fundo-branco", "pending_review")).toBe(false);
    expect(ehFotoQueConta("5-referencia-1", "approved")).toBe(false);
  });
});

describe("projetosDaJanela", () => {
  it("so aparecem os projetos com movimento na janela", () => {
    expect(projetosDaJanela(snap, JAN).map((l) => l.nome)).toEqual(["Alfa", "Beta"]); // "Parado" fora
  });

  // O ponto central: a barra e o progresso NAQUELA semana, nao o de hoje.
  it("a barra volta no tempo: semana passada mostra o que era, nao o de agora", () => {
    // Alfa: 1 cadastro fechou em 12/08 (semana ANT) e 2 em 19-20/08 (semana JAN).
    const naAnterior = projetosDaJanela(snap, ANT).find((l) => l.nome === "Alfa")!;
    expect(naAnterior.acumulado).toBe(1); // ate o fim da semana passada, so 1
    expect(naAnterior.pct).toBe(10); // 1 de 10 importados

    const naAtual = projetosDaJanela(snap, JAN).find((l) => l.nome === "Alfa")!;
    expect(naAtual.acumulado).toBe(3); // acumulou os 3
    expect(naAtual.pct).toBe(30);
    expect(naAtual.cadastros).toBe(2); // o quanto a barra andou nesta semana
  });

  it("descricao gerada e foto aprovada sao contadas na data de cada uma", () => {
    const alfa = projetosDaJanela(snap, JAN).find((l) => l.nome === "Alfa")!;
    expect(alfa.descricoes).toBe(2);
    expect(alfa.fotos).toBe(2);
    const beta = projetosDaJanela(snap, JAN).find((l) => l.nome === "Beta")!;
    expect(beta.descricoes).toBe(1); // a de 21/08; a de 11/08 esta fora
    expect(beta.fotos).toBe(0); // foto do Beta foi aprovada em 12/08, fora da janela
  });

  it("sem janela: acumulado e o total e todos os projetos aparecem", () => {
    const todos = projetosDaJanela(snap, null);
    expect(todos).toHaveLength(3);
    expect(todos.find((l) => l.nome === "Alfa")!.acumulado).toBe(3);
  });

  it("ordena por quem mais fechou na janela", () => {
    expect(projetosDaJanela(snap, JAN)[0].nome).toBe("Alfa"); // 2 x 1 do Beta
  });

  it("leva dono e apagados junto", () => {
    const beta = projetosDaJanela(snap, JAN).find((l) => l.nome === "Beta")!;
    expect(beta.dono).toBe("bia@x.com");
    expect(beta.apagados).toBe(2);
  });
});

describe("pessoasDaJanela", () => {
  it("conta cadastros, projetos DISTINTOS e a janela anterior", () => {
    const p = pessoasDaJanela(snap, JAN, ANT);
    const ana = p.find((x) => x.email === "ana@x.com")!;
    expect(ana.cadastros).toBe(3);
    expect(ana.projetos).toBe(2); // p1 e p2
    expect(ana.anterior).toBe(0);
    // bia nao produziu na janela atual, entao nem aparece
    expect(p.find((x) => x.email === "bia@x.com")).toBeUndefined();
  });

  it("quem produziu na anterior aparece com o numero certo pra comparar", () => {
    const p = pessoasDaJanela(snap, ANT, { de: new Date("2026-08-03T03:00:00Z"), ate: ANT.de });
    expect(p[0]).toEqual({ email: "bia@x.com", cadastros: 1, projetos: 1, anterior: 0 });
  });
});

describe("totaisDaJanela", () => {
  it("soma cadastros, fotos, projetos e pessoas da janela", () => {
    expect(totaisDaJanela(snap, JAN)).toEqual({ cadastros: 3, fotos: 2, projetos: 2, pessoas: 1 });
  });

  it("janela vazia devolve tudo zero", () => {
    expect(totaisDaJanela(snap, { de: new Date("2026-01-01"), ate: new Date("2026-01-08") }))
      .toEqual({ cadastros: 0, fotos: 0, projetos: 0, pessoas: 0 });
  });
});

describe("calendarioPorDia (gerar x aprovar x fechar)", () => {
  it("separa as duas pontas do fluxo no mesmo dia", () => {
    const c = calendarioPorDia(snap);
    // 18/08: so gerou descricao, nenhuma foto aprovada, nada fechou
    expect(c.get("2026-08-18")).toEqual({ descricoes: 12, fotosAprov: 0, fecharam: 0 });
    // 19/08: gerou pouco, aprovou muita foto e fechou 1 cadastro
    expect(c.get("2026-08-19")).toEqual({ descricoes: 3, fotosAprov: 40, fecharam: 1 });
  });

  it("dia que so fechou (trabalho de antes) aparece com as pontas zeradas", () => {
    expect(calendarioPorDia(snap).get("2026-08-20")).toEqual({ descricoes: 0, fotosAprov: 0, fecharam: 1 });
  });

  it("dia sem nenhum evento nem fechamento nao entra no mapa", () => {
    expect(calendarioPorDia(snap).get("2026-08-17")).toBeUndefined();
  });
});

describe("eventosDaJanela", () => {
  it("soma as duas pontas dentro da janela", () => {
    expect(eventosDaJanela(snap, JAN)).toEqual({ descricoes: 15, fotosAprov: 48 });
  });

  it("janela fora do periodo devolve zero", () => {
    expect(eventosDaJanela(snap, { de: new Date("2026-01-01"), ate: new Date("2026-01-08") }))
      .toEqual({ descricoes: 0, fotosAprov: 0 });
  });

  it("respeita a borda: o dia do `ate` (exclusivo) nao entra", () => {
    // janela 18 -> 19 (exclusivo) pega so o dia 18
    const so18 = { de: new Date("2026-08-18T03:00:00Z"), ate: new Date("2026-08-19T03:00:00Z") };
    expect(eventosDaJanela(snap, so18)).toEqual({ descricoes: 12, fotosAprov: 0 });
  });
});

describe("finalizadosDe", () => {
  it("filtra por pessoa, com e sem janela", () => {
    expect(finalizadosDe(snap, "ana@x.com", JAN)).toHaveLength(3);
    expect(finalizadosDe(snap, "ana@x.com", null)).toHaveLength(3);
    expect(finalizadosDe(snap, "bia@x.com", null)).toHaveLength(1);
  });
});
