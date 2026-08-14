# Seleção por intervalo (shift+clique) e persistência da seleção

## Objetivo

Hoje, em toda tela do AutomaTruth que tem checkbox de seleção múltipla
(produtos, as 4 tabelas de precificação, revisão de concorrentes, seletor de
fotos de referência, painel de sourcing, campos de enriquecimento), o
usuário só consegue marcar item por item — não existe "clicar no primeiro,
shift+clicar no último, selecionar tudo no meio" como no Bling/Excel/Gmail.
Além disso, a seleção se perde toda vez que o usuário navega pra outra tela
e volta (ex.: abrir um produto e voltar pra lista).

## Escopo confirmado com o usuário

- **Todas as telas com seleção múltipla por checkbox** ganham as duas
  coisas — shift+clique E persistência — não só produtos e precificação:
  - `components/products/ProductsWorklist.tsx` (via
    `components/products/useProductSelection.ts`)
  - `components/pricing/PricingWorkspace.tsx` (Mercado Livre)
  - `components/PricingDecisionTable.tsx`
  - `components/ShopeePricingTable.tsx`
  - `components/TikTokPricingTable.tsx`
  - `components/PricingCompetitorReview.tsx`
  - `components/ReferencePhotoPicker.tsx`
  - `components/SourcingBatchPanel.tsx`
  - `components/EnrichMissingPanel.tsx`
- **Comportamento do shift+clique**: padrão universal (Bling/Excel/Gmail).
  Clique normal marca/desmarca só aquele item e vira a nova referência
  ("último clicado"). Shift+clique aplica o **mesmo estado do clique atual**
  (marcado ou desmarcado) a todo o intervalo entre o último clicado e o
  atual, na ordem em que os itens aparecem na tela no momento do clique.
  "Último clicado" é sempre o item do clique mais recente, veio de um
  shift+clique ou não.
- **Persistência**: seleção sobrevive a navegação (abrir um item e voltar),
  troca de filtro e F5, enquanto a **aba do navegador continuar aberta**.
  Fecha a aba/navegador → some. Via `sessionStorage`, chave por
  tela+projeto onde fizer sentido (evita seleção de um projeto "vazar" pra
  outro).
- **Sem reimplementar a lógica de intervalo 8 vezes**: um utilitário
  pequeno e agnóstico ao formato de estado (cada tela guarda seleção do
  jeito que já guarda hoje — `Set`, array, `Record`, campo embutido no
  objeto). O utilitário só sabe calcular "quais ids ficam no intervalo";
  cada tela aplica esse intervalo do jeito que já sabe fazer.
- **Fora do escopo**: unificar as 4 tabelas de precificação num hook de
  seleção único (mexeria em lógica de negócio que já funciona,
  desnecessário pro pedido); botão de "selecionar tudo" novo em telas que
  não têm hoje; qualquer variação de comportamento do shift+clique (ex.:
  Ctrl+clique) além do próprio shift.

## Abordagem técnica

### 1. `hooks/useShiftClickRange.ts` — cálculo do intervalo

Hook novo, sem nenhuma dependência de como a seleção é guardada:

```ts
export function useShiftClickRange<T extends string>() {
  const lastClickedRef = useRef<T | null>(null);
  const shiftHeldRef = useRef(false);

  // Wire no onClick do checkbox (dispara ANTES do onChange no mesmo
  // clique) - so captura se o shift estava pressionado, nao mexe em nada.
  function onCheckboxClick(event: React.MouseEvent) {
    shiftHeldRef.current = event.shiftKey;
  }

  // Chamado dentro do onChange existente de cada tela. Devolve so
  // [clickedId] no caso normal, ou o intervalo inteiro (na ordem de
  // orderedVisibleIds) quando o clique atual foi com shift E existe um
  // "ultimo clicado" valido dentro da lista atual.
  function resolveRangeIds(clickedId: T, orderedVisibleIds: T[]): T[] {
    const last = lastClickedRef.current;
    const shouldRange = shiftHeldRef.current && last !== null && orderedVisibleIds.includes(last);
    shiftHeldRef.current = false;
    lastClickedRef.current = clickedId;
    if (!shouldRange) return [clickedId];
    const from = orderedVisibleIds.indexOf(last as T);
    const to = orderedVisibleIds.indexOf(clickedId);
    const [start, end] = from <= to ? [from, to] : [to, from];
    return orderedVisibleIds.slice(start, end + 1);
  }

  return { onCheckboxClick, resolveRangeIds };
}
```

Cada checkbox de cada tela ganha `onClick={range.onCheckboxClick}` (novo) e
o `onChange` existente passa a: pegar `resolveRangeIds(id, listaVisívelDeIds)`,
e aplicar o **mesmo `checked`** a cada id do intervalo devolvido, usando o
mecanismo de estado que a tela já tem (uma chamada de `setState` só, não uma
por id, pra não gerar N re-renders).

Teclado (barra de espaço) continua funcionando normal: o navegador dispara
um `click` sintético antes do `change` mesmo por teclado, com `shiftKey`
`false` a menos que fisicamente pressionado — degrada pro comportamento de
clique único, sem quebrar acessibilidade.

### 2. `lib/selection-storage.ts` — persistência

Utilitário puro, sem React, reaproveitado por toda tela:

```ts
export function loadSelectionIds(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveSelectionIds(key: string, ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    if (ids.length) window.sessionStorage.setItem(key, JSON.stringify(ids));
    else window.sessionStorage.removeItem(key);
  } catch {
    // sessionStorage pode falhar (aba anônima, quota) - falha silenciosa,
    // seleção só não persiste, não quebra a tela.
  }
}
```

Cada tela: inicializa o próprio estado de seleção lendo
`loadSelectionIds(key)` (lazy initializer do `useState`), e um `useEffect`
que chama `saveSelectionIds(key, [...idsAtuais])` toda vez que a seleção
muda. Chave sugerida: `automatruth:selecao:<tela>:<projectId>` quando a tela
tem projeto no contexto (produtos, precificação); só `automatruth:selecao:<tela>`
nas telas sem projeto explícito. O plano de implementação confirma, por
arquivo, de onde vem o `projectId` disponível (prop já existente ou cookie).

### 3. Onde aplica

As 9 telas listadas no escopo recebem os dois pontos acima. Cada uma:
- Guarda a própria seleção do jeito que já guarda hoje (nenhuma mudança na
  forma dos dados) — só passa a inicializar de `sessionStorage` e persistir
  a cada mudança.
- Ganha `onClick`/`onChange` novos no checkbox de cada linha/item, usando
  `useShiftClickRange` pra decidir se aplica a 1 id ou ao intervalo.
- A "lista ordenada de ids visíveis" pro cálculo do intervalo é a mesma
  lista que a tela já usa pra renderizar as linhas (ex.: `visible.map(p =>
  p.id)` em `ProductsWorklist`).

## Testes

- `hooks/useShiftClickRange.ts`: clique normal sempre devolve só o id
  clicado e atualiza "último clicado"; shift+clique com último clicado
  dentro da lista devolve o intervalo completo (ida e volta — clicar acima
  ou abaixo do último); shift+clique sem último clicado ainda (primeiro
  clique da tela) devolve só o id atual; shift+clique cujo "último clicado"
  não está mais na lista visível (ex.: foi filtrado) cai pro comportamento
  normal (só o id atual), não quebra.
- `lib/selection-storage.ts`: salva e recupera a lista de ids; lista vazia
  remove a chave em vez de gravar `"[]"`; `sessionStorage` indisponível ou
  lançando erro não derruba a função (falha silenciosa); JSON corrompido no
  `sessionStorage` não quebra `loadSelectionIds` (devolve vazio).
- Sem teste de componente `.tsx` dedicado pra nenhuma das 9 telas (mesma
  decisão de specs anteriores deste repo — sem infraestrutura de teste de
  componente React) — cobertura via `tsc --noEmit` e checagem manual no
  navegador em pelo menos uma tela de cada formato de estado (Set, array,
  Record, campo embutido).

## Fora do escopo desta leva

- Unificar as 4 tabelas de precificação num hook de seleção compartilhado
  (fica cada uma com a própria lógica de seleção, só ganha o intervalo).
- Botão "selecionar tudo" nas telas que não têm hoje.
- Ctrl+clique ou qualquer variação além do shift+clique.
- Sincronizar seleção entre abas/dispositivos diferentes.
- Configurar o tempo de expiração (é sempre "enquanto a aba estiver
  aberta", sem opção de mudar).
