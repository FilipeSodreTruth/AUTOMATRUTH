// Modelo de IA por TAREFA, pras chamadas auxiliares que antes usavam o AI_MODEL
// (Gemini 3 Flash, descontinuado). Cada tarefa tem a propria env pra rollback
// independente, sem deploy: ex. AI_MODEL_FIDELIDADE="google/gemini-3-flash-preview".
// Comparativo e armadilhas: docs/superpowers/specs/2026-09-23-modelo-copy-glm-design.md.
export const MODELO_PADRAO = "z-ai/glm-5.3-flash";

export function modeloDaTarefa(env: string, padrao: string = MODELO_PADRAO): string {
  return process.env[env] || padrao;
}

// GLM e modelo de RACIOCINIO: o raciocinio sai do MESMO max_tokens da resposta.
// Com o orcamento antigo (150-2000) ele gasta tudo pensando e devolve vazio - e
// varias destas chamadas sao fail-safe silenciosas (fidelidade vira "ok",
// validacao de catalogo vira lista vazia), entao a quebra nao apareceria como erro.
// "minimal" e o piso (ele nao aceita desligar); o gargalo de tempo e o provedor,
// dai o sort por vazao. Modelo sem raciocinio (rollback pro Gemini) ignora os dois.
export const PARAMS_RACIOCINIO = {
  reasoning: { effort: "minimal" },
  provider: { sort: "throughput" },
} as const;

// max_tokens = o que a resposta precisa + folga pro raciocinio.
export function orcamentoTokens(resposta: number): number {
  return resposta + 2000;
}
