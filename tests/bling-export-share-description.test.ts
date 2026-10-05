import { describe, it, expect } from "vitest";
import { buildBlingCsv, BLING_COLUMNS } from "../lib/bling-export";

// Monta um par pai+variacao minimo no formato que buildBlingCsv espera.
function parImpl(opts: { cloneParentData?: boolean; shareParentDescription?: boolean }) {
  const pai = {
    relationType: "parent",
    originalName: "Faca Chef 8pol",
    sku: "PAI-1",
    status: "ai_generated",
    cloneParentData: opts.cloneParentData ?? false,
    shareParentDescription: opts.shareParentDescription ?? false,
    aiGenerations: [{ titleSeo: "Faca Chef 8pol Inox", descriptionHtml: "<p>DESCRICAO_DO_PAI</p>" }],
    decisions: [],
    candidates: [],
    images: [],
  };
  const variacao = {
    relationType: "variation",
    originalName: "Faca Chef 8pol - Preta",
    sku: "VAR-1",
    status: "ai_generated",
    cloneParentData: false,
    shareParentDescription: false,
    aiGenerations: [{ titleSeo: "Faca Preta", descriptionHtml: "<p>DESCRICAO_DA_VARIACAO</p>" }],
    decisions: [],
    candidates: [],
    images: [],
  };
  return [pai, variacao] as any;
}

// Extrai a celula "Descricao Complementar" da linha da variacao (2a linha de dados).
function descricaoComplementarDaVariacao(csv: string) {
  const idx = BLING_COLUMNS.indexOf("Descrição Complementar");
  const linhas = csv.replace(/^﻿/, "").split("\n");
  const linhaVariacao = linhas[2]; // 0 = cabecalho, 1 = pai, 2 = variacao
  // celulas separadas por ";" (nenhum campo do teste contem ";", entao split simples serve)
  return linhaVariacao.split(";")[idx];
}

describe("buildBlingCsv — herdar descricao do pai nas variacoes", () => {
  it("shareParentDescription ligado: variacao usa a descricao do PAI", () => {
    const csv = buildBlingCsv(parImpl({ shareParentDescription: true }));
    const cell = descricaoComplementarDaVariacao(csv);
    expect(cell).toContain("DESCRICAO_DO_PAI");
    expect(cell).not.toContain("DESCRICAO_DA_VARIACAO");
  });

  it("shareParentDescription desligado: variacao usa a PROPRIA descricao", () => {
    const csv = buildBlingCsv(parImpl({ shareParentDescription: false }));
    const cell = descricaoComplementarDaVariacao(csv);
    expect(cell).toContain("DESCRICAO_DA_VARIACAO");
    expect(cell).not.toContain("DESCRICAO_DO_PAI");
  });

  it("cloneParentData ligado: descricao da variacao fica vazia (herda no Bling)", () => {
    const csv = buildBlingCsv(parImpl({ cloneParentData: true, shareParentDescription: true }));
    const cell = descricaoComplementarDaVariacao(csv);
    expect(cell).toBe("");
  });

  it("texto manual da variação usa a copy combinada mesmo quando o pai compartilha sua descrição", () => {
    const [parent, variation] = parImpl({ shareParentDescription: true });
    variation.rawSpreadsheetData = JSON.stringify({ DescricaoCliente: "Modelagem feminina com gola redonda." });
    variation.aiGenerations[0].promptUsed =
      'ESTE PRODUTO E UMA VARIACAO de "Faca Chef 8pol". Descricao manual enviada especificamente para esta variacao: Modelagem feminina com gola redonda.';

    const cell = descricaoComplementarDaVariacao(buildBlingCsv([parent, variation]));

    expect(cell).toContain("DESCRICAO_DA_VARIACAO");
    expect(cell).not.toContain("DESCRICAO_DO_PAI");
  });

  it("nao exporta copy de variação com texto manual sem contexto do pai", () => {
    const [parent, variation] = parImpl({ shareParentDescription: true });
    variation.rawSpreadsheetData = JSON.stringify({ DescricaoCliente: "Modelagem feminina com gola redonda." });

    const cell = descricaoComplementarDaVariacao(buildBlingCsv([parent, variation]));

    expect(cell).toBe("");
  });
});
