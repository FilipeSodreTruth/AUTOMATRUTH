# Performance de produtos — plano

- [x] Testar e implementar fila de duas cargas de miniatura em `lib/thumbnail-queue.ts` e componente com IntersectionObserver em `components/ProductThumbnail.tsx`.
- [x] Aplicar o componente às miniaturas de `components/products/ProductsWorklist.tsx` e impedir prefetch dos links de produto da lista e da planilha que geravam consultas antecipadas.
- [x] Testar a projeção da página e trocar `include` por `select` em `app/products/(lista)/page.tsx`, conservando os dados usados pela planilha.
- [x] Testar e implementar páginas de 50 linhas em `components/ProductSheetEditor.tsx`; conservar rascunhos e índice absoluto para colagem atravessando páginas.
- [ ] Rodar testes completos, TypeScript e build; revisão independente; commit, push, PR, acompanhar CI e merge; medir o servidor publicado após a implantação.

Revisão: imagens que saem da área visível enquanto estão aguardando devem ser retiradas da fila; observar até a carga começar e permitir nova entrada. Caso reproduzido por teste e corrigido.

Comparação de renderização com 998 produtos sintéticos: HTML caiu de 6.244.761 para 317.693 bytes; controles de 14.970 para 750. Renderização estática: antes 529–763 ms, depois 25–43 ms. Estes valores são locais e não substituem a medição após implantação.
