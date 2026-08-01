import { describe, expect, it } from "vitest";
import type { ApparelOpportunityProfile } from "@/lib/opportunities/profile";
import { planResearchQueries } from "@/lib/opportunities/query-planner";

const leggingProfile: ApparelOpportunityProfile = {
  productCode: "6385",
  brand: "Sango's Fitness",
  brandDemandSelected: false,
  garmentType: "LEGGING COM BOLSO",
  audience: "Plus Size",
  fabricLine: "SUPLEX",
  sizes: ["P PLUS", "GG PLUS"],
  colors: ["PRETO", "ROXO"],
  features: [
    { value: "zero transparência", source: "catalog", confidence: "high" },
    { key: "pocket", value: "bolso lateral", source: "photo_observation", confidence: "high" }
  ]
};

describe("planResearchQueries", () => {
  it("gera as quatro buscas pt-BR explicadas do perfil de legging sem keyword stuffing", () => {
    expect(planResearchQueries(leggingProfile)).toEqual([
      { text: "legging feminina plus size", purpose: "tipo_publico" },
      { text: "legging academia plus size bolso", purpose: "segmento_diferencial" },
      { text: "calça legging suplex feminina bolso", purpose: "tecido_linha" },
      { text: "legging zero transparência plus size", purpose: "diferencial_confirmado" }
    ]);
  });

  it("sempre retorna de tres a cinco buscas normalizadas, nao vazias e distintas", () => {
    const queries = planResearchQueries({
      ...leggingProfile,
      garmentType: "  CAMISETA   ",
      audience: "Feminino",
      fabricLine: null,
      features: []
    });

    expect(queries.length).toBeGreaterThanOrEqual(3);
    expect(queries.length).toBeLessThanOrEqual(5);
    expect(queries.every((query) => query.text === query.text.trim().toLowerCase() && query.text.length > 0)).toBe(true);
    expect(new Set(queries.map((query) => query.text))).toHaveLength(queries.length);
    expect(queries.every((query) => !/vendas|unidades|estimativa/.test(query.text))).toBe(true);
  });

  it("nao pesquisa marca propria sem selecao explicita de demanda da marca", () => {
    expect(planResearchQueries(leggingProfile).every((query) => !query.text.includes("sango"))).toBe(true);

    const selected = planResearchQueries({ ...leggingProfile, brandDemandSelected: true });
    expect(selected.some((query) => query.text.includes("sango's fitness"))).toBe(true);
    expect(selected.find((query) => query.text.includes("sango's fitness"))?.purpose).toBe("demanda_marca");
  });

  it("usa somente diferenciais centrais confirmados e ignora observacao de baixa confianca", () => {
    const queries = planResearchQueries({
      ...leggingProfile,
      features: [
        { key: "visible_detail", value: "recorte lateral", source: "photo_observation", confidence: "low" },
        { key: "waist", value: "cintura alta", source: "photo_observation", confidence: "high" }
      ]
    });

    expect(queries.some((query) => query.text.includes("cintura alta"))).toBe(true);
    expect(queries.every((query) => !query.text.includes("recorte lateral"))).toBe(true);
  });

  it("preserva a polaridade sem bolso e nao pesquisa o oposto", () => {
    const queries = planResearchQueries({
      ...leggingProfile,
      garmentType: "LEGGING SEM BOLSO",
      features: [{ key: "pocket", value: "sem bolso", source: "photo_observation", confidence: "high" }]
    });
    expect(queries.some((query) => query.text.includes("sem bolso"))).toBe(true);
    expect(queries.filter((query) => query.text.includes("bolso")).every((query) => query.text.includes("sem bolso"))).toBe(true);
  });

  it("remove a marca normalizada de todos os campos antes de planejar buscas gerais", () => {
    const queries = planResearchQueries({
      ...leggingProfile,
      brand: "Sangó's Fitness",
      garmentType: "LEGGING SANGO\u0301'S FITNESS COM BOLSO",
      audience: "PLUS SIZE SANGÓ'S FITNESS",
      fabricLine: "SUPLEX SANGO\u0301'S FITNESS",
      features: [{ value: "logo Sangó's Fitness", source: "catalog", confidence: "high" }]
    });
    const normalized = queries.map((query) => query.text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase());
    expect(normalized.every((query) => !query.includes("sango's fitness"))).toBe(true);
    expect(queries.length).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ["garmentType", { garmentType: "LEGGING ESTIMATIVA 1000 VENDAS" }],
    ["audience", { audience: "PLUS SIZE PREVISÃO DE VENDAS" }],
    ["fabricLine", { fabricLine: "SUPLEX 500 UNIDADES VENDIDAS" }],
    ["catalog feature", { features: [{ value: "estimativa 1000 vendas", source: "catalog", confidence: "high" }] }]
  ])("remove linguagem de estimativa/vendas vinda de %s", (_source, override) => {
    const queries = planResearchQueries({ ...leggingProfile, ...override } as ApparelOpportunityProfile);
    expect(queries.length).toBeGreaterThanOrEqual(3);
    expect(queries.length).toBeLessThanOrEqual(5);
    expect(queries.every((query) => !/(estimativa|previs[aã]o|vendas?|vendidas?|unidades?)/i.test(query.text))).toBe(true);
  });

  it("nao deixa a marca vazar por diferenciais fora da busca de marca", () => {
    const queries = planResearchQueries({
      ...leggingProfile,
      features: [{ value: "logo Sango's Fitness", source: "catalog", confidence: "high" }]
    });
    expect(queries.every((query) => !query.text.includes("sango"))).toBe(true);
  });

  it("mantem no minimo tres consultas mesmo quando os fallbacks se parecem com a peca", () => {
    const queries = planResearchQueries({
      ...leggingProfile,
      garmentType: "ROUPA",
      audience: "Adulto",
      fabricLine: null,
      features: []
    });
    expect(queries).toHaveLength(3);
    expect(new Set(queries.map((query) => query.text))).toHaveLength(3);
  });
});
