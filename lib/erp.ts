// Conceito de ERP de destino de um projeto. Fonte unica de verdade para o valor
// de Project.erp, usada pela criacao de projeto, guarda de export e teto de imagem.
export type Erp = "bling" | "olist";

export const ERPS: readonly Erp[] = ["bling", "olist"];

// Normaliza qualquer entrada para um Erp valido; default "bling" (garante zero
// regressao: qualquer caminho sem erp se comporta como Bling, o padrao de hoje).
export function normalizeErp(value: string | null | undefined): Erp {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "olist" ? "olist" : "bling";
}
