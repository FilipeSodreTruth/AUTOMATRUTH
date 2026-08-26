# Correção do deploy da planilha de precificação

## Problema confirmado

A `main` contém a planilha nova, mas o EasyPanel continua servindo a versão antiga de seis colunas. O deploy novo falha em `next build` porque `app/api/projects/[id]/pricing-sheet/route.ts` exporta `latestResultsForMarketplace`, um campo que o contrato de Route Handlers do Next.js não permite. Como a imagem nova não é criada, o container antigo permanece ativo.

## Objetivo

Fazer a revisão atual da `main` compilar como imagem de produção e preservar integralmente a planilha nova: três abas, fórmulas vivas, cenários, categoria, concorrentes e histórico paginado por produto.

## Desenho aprovado

1. Extrair `latestResultsForMarketplace` para `lib/pricing-sheet-results.ts`.
2. Manter na rota apenas os exports aceitos pelo Next.js: `dynamic` e `GET`.
3. Fazer a rota importar o helper novo sem alterar seu comportamento ou suas consultas.
4. Fazer os testes de paginação importarem o helper pelo módulo `lib/`, preservando as regressões existentes.
5. Adicionar um teste que rejeita exports públicos inesperados na rota.
6. Adicionar `npm run build` à CI, além de TypeScript e testes, para que uma PR que não gera a imagem Docker nunca mais seja mesclada.

## Validação

- O novo teste de exports deve falhar antes da correção e passar depois.
- Os testes da planilha e da rota devem passar.
- A suíte completa deve passar.
- `npm run build` deve terminar com código zero.
- Após merge e deploy, a planilha baixada diretamente da produção deve ter as três abas e as 21 colunas esperadas na aba Mercado Livre, em vez das seis colunas antigas.

## Fora de escopo

- Alterar fórmulas, aparência ou regras financeiras da planilha.
- Restaurar códigos de barras.
- Corrigir a exclusão em lote de produtos; esse é um problema separado já diagnosticado.
