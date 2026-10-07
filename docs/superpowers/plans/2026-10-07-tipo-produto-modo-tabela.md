# Tipo de produto no modo tabela — plano

**Objetivo:** corrigir tipo e associação ao pai na tabela de produtos.

**Arquitetura:** acrescentar os dados à projeção da página, editar no componente existente e enviar payloads parciais à rota sheet-data existente. React, Next.js, TypeScript e Vitest/happy-dom.

## Etapas

- [x] Escrever e executar testes de interação em `tests/product-sheet-relations.test.ts`: simples vira pai; variação aguarda pai; troca de pai envia tipo; conversão limpa pai; colagem normaliza tipos e envia pares; erros aparecem; pais colados são salvos antes dos filhos.
- [x] Atualizar `app/products/(lista)/page.tsx`: fornecer `relationType` normalizado e `parentSku`; mencionar os novos campos na ajuda.
- [x] Atualizar `components/ProductSheetEditor.tsx`: duas colunas no início (ajuste solicitado pelo usuário), seleção de tipo, campo de pai condicionado ao tipo, salvamento conjunto e colagem com normalização e ordem de pais antes das variações. Manter a ordem e o salvamento das demais colunas existentes.
- [x] Executar `npm test -- tests/product-sheet-relations.test.ts tests/product-sheet-data-route.test.ts tests/product-sheet-column-resize.test.ts tests/sheet-sync-route.test.ts` e `npx tsc --noEmit --incremental false`; revisar o diff e reportar limitações reais.

## Revisão

Preservar o bloco inteiro até a persistência, inclusive quando a relação está pendente ou é rejeitada. Converter pais antigos somente após desassociar/reassociar filhos. Espelhar a cascata de renomeação de SKU nos dados exibidos, salvos e ainda pendentes da tabela e no snapshot da colagem, inclusive em reenvios de uma renomeação pendente. Casos cobertos pelos testes de interação.
