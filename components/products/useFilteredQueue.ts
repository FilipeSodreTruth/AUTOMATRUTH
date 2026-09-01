"use client";

import { useEffect, useState } from "react";
import { loadFilteredQueue, posicaoNaFila, type QueuePosition } from "@/lib/filtered-queue";

export type { QueuePosition };

// Posicao do produto atual: usa a FILA FILTRADA quando o produto esta nela,
// senao cai na fila do projeto que o servidor calculou.
//
// A leitura fica em useEffect de proposito: localStorage nao existe no
// servidor, entao ler durante o render daria hydration mismatch. O primeiro
// paint mostra o fallback do servidor e troca no mount - so muda numero, nao
// muda layout. A regra de posicao mora em posicaoNaFila (lib/filtered-queue.ts),
// que e pura e testada.
export function useFilteredQueue(
  projectId: string | null | undefined,
  productId: string,
  fallback: QueuePosition
): QueuePosition {
  const [fila, setFila] = useState<string[] | null>(null);

  useEffect(() => {
    setFila(projectId ? loadFilteredQueue(projectId) : []);
  }, [projectId]);

  return posicaoNaFila(fila, productId, fallback);
}
