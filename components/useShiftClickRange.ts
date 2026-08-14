"use client";

import React, { useRef } from "react";

// Funcao pura: dado o "ultimo clicado" e o id clicado agora, dentro da lista
// ordenada de ids visiveis na tela no momento do clique, devolve os ids do
// intervalo (inclusive, nas duas direcoes - clicar acima ou abaixo do
// ultimo). Sem "ultimo clicado" ainda, ou se ele nao esta mais na lista
// visivel (ex.: foi filtrado da tela), devolve so o id atual - nao da pra
// montar intervalo com uma ponta que sumiu.
export function computeRangeIds<T extends string>(
  lastClickedId: T | null,
  clickedId: T,
  orderedVisibleIds: T[]
): T[] {
  if (
    lastClickedId === null ||
    !orderedVisibleIds.includes(lastClickedId) ||
    !orderedVisibleIds.includes(clickedId)
  ) {
    return [clickedId];
  }
  const from = orderedVisibleIds.indexOf(lastClickedId);
  const to = orderedVisibleIds.indexOf(clickedId);
  const [start, end] = from <= to ? [from, to] : [to, from];
  return orderedVisibleIds.slice(start, end + 1);
}

// Selecao por intervalo com shift+clique (Bling/Excel/Gmail): clique normal
// marca so aquele item e vira a nova referencia; shift+clique aplica o
// MESMO estado do clique atual a todo o intervalo entre a referencia
// anterior e o item atual. `onCheckboxClick` vai no onClick nativo do
// checkbox (dispara ANTES do onChange no mesmo clique, inclusive via
// teclado) so pra capturar se o shift estava pressionado; `resolveRangeIds`
// e chamado dentro do onChange existente de cada tela pra decidir se aplica
// a 1 id so ou ao intervalo inteiro.
export function useShiftClickRange<T extends string>() {
  const lastClickedRef = useRef<T | null>(null);
  const shiftHeldRef = useRef(false);

  function onCheckboxClick(event: React.MouseEvent) {
    shiftHeldRef.current = event.shiftKey;
  }

  function resolveRangeIds(clickedId: T, orderedVisibleIds: T[]): T[] {
    const ids = shiftHeldRef.current
      ? computeRangeIds(lastClickedRef.current, clickedId, orderedVisibleIds)
      : [clickedId];
    shiftHeldRef.current = false;
    lastClickedRef.current = clickedId;
    return ids;
  }

  return { onCheckboxClick, resolveRangeIds };
}
