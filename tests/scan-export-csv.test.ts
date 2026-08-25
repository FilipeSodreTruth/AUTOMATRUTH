import { describe, expect, it } from "vitest";
import { vereditoParaCsv, COLUNAS_DA_PLANILHA } from "@/lib/opportunities/scan-export-csv";

const CENARIOS_VAZIOS = {
  classico_comprador: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null },
  classico_gratis: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null },
  premium_comprador: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null },
  premium_gratis: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null }
};

const anuncio = (id: string, preco: number, piso: number | null, vendedor: string | null) => ({
  id, titulo: `Anuncio ${id}`, preco, permalink: `https://ml/${id}`, vendedor,
  vendas: piso === null ? null : { piso, aproximado: true }, naFaixa: true
});

const COMPLETO = {
  id: "p1", nome: "Baby Look Juvenil", codigo: "SKU-1", custo: 9.5,
  veredito: "competitivo", bloqueio: null, bloqueioDetalhe: null,
  cenarioUsado: "classico_comprador",
  cenarios: {
    classico_comprador: { precoAlvo: 27.43, veredito: "competitivo", motivos: [], indisponivelPor: null },
    classico_gratis: { precoAlvo: 38.93, veredito: "nao_competitivo", motivos: [], indisponivelPor: null },
    premium_comprador: { precoAlvo: 29.93, veredito: "competitivo", motivos: [], indisponivelPor: null },
    premium_gratis: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: "frete grátis obrigatório" }
  },
  mercado: { min: 28, mediana: 33.95, max: 90 },
  anuncios: [
    anuncio("a", 28, 500, "LOJA-A"),
    anuncio("b", 33, 900, null),
    anuncio("c", 90, 100, "LOJA-C"),
    { ...anuncio("d", 12, 9999, "PATROCINADO"), naFaixa: false }
  ]
};

const BLOQUEADO = {
  id: "p2", nome: "Vestido Sem Custo", codigo: null, custo: null,
  veredito: null, bloqueio: "custo_ausente", bloqueioDetalhe: null,
  cenarioUsado: null, cenarios: CENARIOS_VAZIOS, mercado: null, anuncios: []
};

const CURTO = {
  id: "p3", nome: "Short Canelado", codigo: "SKU-3", custo: 12,
  veredito: "sem_dados", bloqueio: null, bloqueioDetalhe: null,
  cenarioUsado: "classico_comprador",
  cenarios: { ...CENARIOS_VAZIOS, classico_comprador: { precoAlvo: 31.43, veredito: "sem_dados", motivos: ["amostra:abaixo_do_minimo"], indisponivelPor: null } },
  mercado: { min: 40, mediana: 40, max: 40 },
  anuncios: [anuncio("x", 40, 10, "LOJA-X"), { ...anuncio("y", 55, 5, null), naFaixa: false }]
};

const linhas = (csv: string) => csv.split("\r\n");
const celulas = (linha: string) => linha.split(";");

describe("vereditoParaCsv", () => {
  it("cabecalho tem as 26 colunas e o separador do Excel BR", () => {
    const csv = vereditoParaCsv({ produtos: [COMPLETO] } as never);
    expect(COLUNAS_DA_PLANILHA).toHaveLength(26);
    expect(linhas(csv)[0]).toBe(COLUNAS_DA_PLANILHA.join(";"));
    expect(celulas(linhas(csv)[1])).toHaveLength(26);
  });

  it("um cenario por par de colunas, com virgula decimal", () => {
    const c = celulas(linhas(vereditoParaCsv({ produtos: [COMPLETO] } as never))[1]);
    expect(c[0]).toBe("1");
    expect(c[1]).toBe("Baby Look Juvenil");
    expect(c[2]).toBe("SKU-1");
    expect(c[3]).toBe("9,50");
    expect(c[4]).toBe("27,43");
    expect(c[5]).toBe("Competitivo");
    expect(c[6]).toBe("38,93");
    expect(c[7]).toBe("Não competitivo");
    expect(c[8]).toBe("29,93");
    // Cenario sem cotacao: celula vazia, nunca um numero inventado.
    expect(c[10]).toBe("");
    expect(c[11]).toBe("");
  });

  it("top 3 sai por vendas, so da faixa, e ignora patrocinado fora dela", () => {
    const c = celulas(linhas(vereditoParaCsv({ produtos: [COMPLETO] } as never))[1]);
    expect(c[16]).toBe("33,00");        // Top1 preco - 900 vendas
    expect(c[17]).toBe("");             // Top1 vendedor - o ML nao publicou
    expect(c[18]).toBe("https://ml/b");
    expect(c[19]).toBe("28,00");        // Top2 - 500 vendas
    expect(c[22]).toBe("90,00");        // Top3 - 100 vendas
    expect(c.join(";")).not.toContain("PATROCINADO");
  });

  it("produto bloqueado nao some: sai com o motivo e sem preco", () => {
    const c = celulas(linhas(vereditoParaCsv({ produtos: [BLOQUEADO] } as never))[1]);
    expect(c[1]).toBe("Vestido Sem Custo");
    expect(c[3]).toBe("");
    expect(c[4]).toBe("");
    expect(c[25]).toBe("Custo ausente na planilha");
  });

  it("faixa curta deixa as colunas do top vazias, sem quebrar a linha", () => {
    const c = celulas(linhas(vereditoParaCsv({ produtos: [CURTO] } as never))[1]);
    expect(c).toHaveLength(26);
    expect(c[16]).toBe("40,00");
    expect(c[19]).toBe("");
    expect(c[22]).toBe("");
    expect(c[25]).toContain("1 de 2");
  });

  it("celula com ponto e virgula no nome sai escapada", () => {
    const csv = vereditoParaCsv({ produtos: [{ ...COMPLETO, nome: 'Kit 2; "promo"' }] } as never);
    expect(linhas(csv)[1]).toContain('"Kit 2; ""promo"""');
  });

  it("produto no formato antigo (sem cenarios) sai com 26 celulas e motivo de recalculo", () => {
    const antigo = {
      id: "p-antigo", nome: "Produto Legado", codigo: "SKU-OLD", custo: 15.0,
      veredito: null, bloqueio: null, bloqueioDetalhe: null,
      cenarioUsado: null, cenarios: undefined,
      mercado: null, anuncios: []
    };
    const c = celulas(linhas(vereditoParaCsv({ produtos: [antigo] } as never))[1]);
    expect(c).toHaveLength(26);
    expect(c[1]).toBe("Produto Legado");
    expect(c[3]).toBe("15,00");
    expect(c[25]).toBe("Rodada calculada antes dos quatro cenários — recalcule para gerar a planilha");
  });

  it("produto com cenarioUsado lê o cenário correto para amostra insuficiente", () => {
    const comGratis = {
      id: "p-gratis", nome: "Sem Comprador", codigo: "SKU-GRATIS", custo: 20.0,
      veredito: "sem_dados", bloqueio: null, bloqueioDetalhe: null,
      cenarioUsado: "classico_gratis",
      cenarios: {
        classico_comprador: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null },
        classico_gratis: { precoAlvo: 35.0, veredito: "sem_dados", motivos: [], indisponivelPor: null },
        premium_comprador: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null },
        premium_gratis: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null }
      },
      mercado: null, anuncios: [anuncio("z", 40, 5, "LOJA-Z")]
    };
    const c = celulas(linhas(vereditoParaCsv({ produtos: [comGratis] } as never))[1]);
    expect(c[25]).toContain("Amostra insuficiente: só 1 de 1 anúncios comparáveis");
  });
});
