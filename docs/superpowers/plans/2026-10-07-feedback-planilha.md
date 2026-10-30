# Feedback ao trocar Lista e Planilha

> **For agentic workers:** Execute inline using executing-plans, with a review before merge.

**Goal:** Dar retorno imediato e uma prévia visual enquanto a aba Planilha carrega.

**Architecture:** `ProductsView` recebe `view: "list" | "sheet"` e conteúdo React do servidor. Links chamam `router.push` dentro de `useTransition` pelo `onNavigate`; `ProductsViewSkeleton` desenha a prévia do destino. A página continua buscando seus dados e passa o conteúdo para esse componente.

**Tech Stack:** Next.js 15, React 19, Tailwind, Vitest/happy-dom e Playwright.

## Constraints

- Só mudar a navegação entre Lista e Planilha.
- Preservar conteúdo montado durante espera e a semântica de links.
- Não adicionar consultas, bibliotecas ou temporizadores de carregamento.
- Não escrever dados de produção durante verificações.

## Task 1: Retorno imediato e integração

Files: criar `components/products/ProductsView.tsx`, `components/products/ProductsViewSkeleton.tsx` e `tests/products-view.test.ts`; modificar `app/products/(lista)/page.tsx`.

- [x] Testar uma transição pendente: destino destacado, anúncio de carregamento, prévia correspondente e conteúdo antigo oculto mas preservado. Ao concluir, verificar remoção dos indicadores e exibição dos dados reais. Testar a direção inversa e links modificados.
- [x] Verificar o teste falhando antes da implementação.
- [x] Implementar `onNavigate` com `event.preventDefault(); setTarget(next); startTransition(() => router.push(href));`, mantendo os links nativos para cliques modificados.
- [x] Integrar cada ramo da página: `<ProductsView view="sheet">` envolvendo toolbar/editor e `<ProductsView view="list">` envolvendo header/worklist. Cliente sem permissão mantém a lista atual.
- [x] Rodar testes de comportamento e TypeScript.
- [x] Verificar em navegador com uma resposta RSC retida antes e depois de liberar, em ambas as direções.
- [ ] Fazer revisão, PR e merge após CI verde; validar o deploy em produção.

## Evidências locais

- Vitest: 254 arquivos, 2.699 testes aprovados. Os dois cenários pendentes falharam antes da implementação.
- TypeScript e build de produção aprovados com URLs fictícias de banco.
- Next 15.5.18 real, com respostas RSC retidas: feedback em 93 ms (Planilha) e 35 ms (Lista), removido ao finalizar.
- Enter ativa a navegação e a prévia; largura móvel de 390 px sem estouro horizontal da página.
