// FILA FIXA de revisao: a foto (snapshot) dos produtos que estavam na tela
// quando o operador saiu da lista, na ordem em que apareciam.
//
// Existe porque a pagina do produto navegava pela fila do PROJETO INTEIRO: com o
// filtro "Falta revisar" mostrando 5 produtos, entrar no 3o e clicar "Proximo"
// levava pro 4o do projeto, nao pro proximo dos 5. Pra chegar no seguinte era
// passar 97 produtos ou voltar pra lista a cada item (reclamacao do dono,
// 2026-09-01).
//
// FIXA, nao viva (decisao do dono): revisar um produto NAO o tira da fila. O
// contador nao encolhe embaixo do operador e da pra usar o "Anterior" pra
// conferir o que acabou de aprovar.
//
// localStorage e nao sessionStorage: abrir o produto em outra aba e habito
// comum, e sessionStorage nao atravessa aba. Fila velha nao atrapalha - quem le
// so a usa quando o produto atual esta DENTRO dela (ver useFilteredQueue).

const chave = (projectId: string) => `automatruth:fila:${projectId}`;

export function saveFilteredQueue(projectId: string, ids: string[]): void {
  if (!projectId) return;
  try {
    window.localStorage.setItem(chave(projectId), JSON.stringify(ids));
  } catch {
    /* modo anonimo / storage cheio: a fila e conveniencia, nunca bloqueia */
  }
}

export function loadFilteredQueue(projectId: string): string[] {
  if (!projectId) return [];
  try {
    const cru = JSON.parse(window.localStorage.getItem(chave(projectId)) || "[]");
    return Array.isArray(cru) ? cru.filter((id): id is string => typeof id === "string" && !!id) : [];
  } catch {
    return [];
  }
}

export type QueuePosition = {
  prevId: string | null;
  nextId: string | null;
  /** 1-based, pra exibir "Revisao X de Y". 0 = produto fora da fila. */
  posicao: number;
  total: number;
  /** true = navegando na fila filtrada, nao na do projeto inteiro. */
  filtrada: boolean;
};

// Parte PURA do useFilteredQueue: dada a fila guardada, onde o produto atual
// esta. Separada do hook pra ser testavel sem React (os testes do repo rodam em
// ambiente node).
//
// `fila` null = ainda nao leu o storage (primeiro render, no servidor).
export function posicaoNaFila(
  fila: string[] | null,
  productId: string,
  fallback: QueuePosition
): QueuePosition {
  if (!fila) return fallback;
  const i = fila.indexOf(productId);
  // Produto fora da fila = link direto, busca, ou fila de outro filtro. A fila
  // do projeto e a resposta honesta nesse caso - navegacao nunca fica sem saida.
  if (i < 0) return fallback;
  return {
    prevId: i > 0 ? fila[i - 1] : null,
    nextId: i < fila.length - 1 ? fila[i + 1] : null,
    posicao: i + 1,
    total: fila.length,
    filtrada: fila.length < fallback.total
  };
}
