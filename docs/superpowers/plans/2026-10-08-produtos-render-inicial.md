# Produtos: resposta inicial leve - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans para executar este ajuste em sequencia; revisao independente antes do merge.

**Goal:** Reduzir o trabalho e o HTML da carga completa de Produtos sem retirar linhas da fila.

**Architecture:** Wrapper de montagem em `ProductsWorklist`, usando estado inicial falso e o skeleton existente. A implementacao atual e seus hooks passam ao componente interno; a pagina e as consultas continuam iguais.

**Tech Stack:** Next.js 15, React 19, Vitest e happy-dom.

## Global Constraints

- Texto pt-BR, skeleton acessivel existente, props publicas iguais.
- Todos os produtos permanecem no RSC e disponiveis apos montar.
- Nenhuma escrita no banco durante diagnostico ou verificacao.
- Resultado exige medicao no site publicado.

## Task 1: retirar tabela completa do HTML inicial

**Files:** `components/products/ProductsWorklist.tsx`, `tests/products-worklist-rendering.test.ts`, `HANDOFF.md`.

**Interface:** `ProductsWorklist(props)` conserva `products`, papeis, projeto, filtros iniciais, ERP, fotos necessarias e categorias.

- [ ] Escrever teste SSR com 1000 produtos que exige HTML menor que 20KB e mensagem de carregamento. Executar e observar falha no HTML atual.
- [ ] Escrever teste de hidratacao com produtos reais de fixture, exigindo todas as linhas, ordem, filtro e selecao em massa; capturar erros de hidratacao.
- [ ] Aplicar somente o wrapper abaixo, renomeando o corpo atual para `ProductsWorklistContent` e extraindo seu tipo de props:

```tsx
export function ProductsWorklist(props: ProductsWorklistProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted
    ? <ProductsWorklistContent {...props} />
    : <ProductsViewSkeleton view="list" />;
}
```

- [ ] Executar `npx vitest run tests/products-worklist-rendering.test.ts tests/products-view.test.ts tests/product-queue-payload.test.ts`.
- [ ] Executar `npm test`, `npx tsc --noEmit` e `npm run build`; atualizar HANDOFF com evidencias.
- [ ] Solicitar revisao somente leitura, corrigir problemas importantes, criar PR e aguardar CI antes do merge.
- [ ] Publicar no fluxo existente. Confirmar BUILD_ID e health; repetir os diagnosticos HTTP e navegador nos mesmos projetos, verificar editor sem salvar e registrar limites que persistirem.
