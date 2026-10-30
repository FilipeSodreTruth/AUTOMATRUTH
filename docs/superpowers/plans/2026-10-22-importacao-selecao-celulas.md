# Importação com seleção de células — Implementation Plan

> **For agentic workers:** Execute this plan task-by-task in the current session. Steps use checkbox syntax for tracking. The user authorized implementation of the existing design.

**Goal:** Editar a grade de importação como uma planilha, com seleção retangular, clipboard, navegação e histórico.

**Architecture:** Manter as linhas no formulário e os recursos existentes da grade. Separar operações puras sobre intervalos e TSV em `lib/spreadsheet-selection.ts`, e interação e histórico em `components/useSpreadsheetSelection.ts`. Integrar as células ao componente existente sem dependências novas.

**Tech Stack:** React 19, TypeScript, Vitest e happy-dom.

## Global Constraints

- Preservar SKU/GTIN como texto, células vazias, acentos e quebras de linha no clipboard.
- Blocos podem criar linhas; excesso de colunas deve recusar toda a operação com aviso.
- Edição de texto mantém atalhos nativos; colar e limpar intervalos são operações únicas no histórico.
- Preservar CSV, mapeamento por projeto, Tipo, SKU do pai e gerador de variações.
- Preservar alterações locais já existentes; executar no workspace atual a pedido do usuário.

### Task 1: Operações de intervalo e clipboard

**Files:** Create `lib/spreadsheet-selection.ts`, `tests/spreadsheet-selection.test.ts`; modify `lib/spreadsheet-grid.ts` only to expose preservation of empty rows in its existing parser.

**Interfaces:** `CellPosition`, `CellSelection`, `selectionBounds(selection)`, `selectionToTsv(rows, columns, selection)`, `parseClipboard(text)`, `pasteSelection(rows, columns, selection, matrix)`, `clearSelection(rows, columns, selection)`.

- [x] Escrever testes para seleção invertida, TSV com aspas/linhas vazias, zeros iniciais, preenchimento, expansão e rejeição de excesso de colunas.
- [x] Executar os testes para verificar a falha inicial.
- [x] Implementar helpers imutáveis, reaproveitando o parser existente.
- [x] Executar testes dos helpers e regressões do parser.

### Task 2: Interação e integração da grade

**Files:** Create `components/useSpreadsheetSelection.ts`, `tests/spreadsheet-selection-ui.test.ts`; modify `components/SpreadsheetGrid.tsx`.

**Interfaces:** Hook recebe `rows`, `columns`, `onChange` e `onNotice`; fornece seleção, editor, handlers de célula/teclado/clipboard e `changeRows` para registrar alterações da grade no histórico.

- [x] Escrever testes de UI para arraste, Shift, clipboard, preenchimento, navegação, edição/Escape e desfazer/refazer.
- [x] Verificar falha inicial; implementar seleção com pointer events, foco e semântica ARIA de grade.
- [x] Integrar edição explícita por duplo clique, F2 ou digitação e comandos de teclado.
- [x] Incluir todas as mutações da grade no histórico, limitando-o a 100 operações; descartar histórico ao receber conteúdo externo.
- [x] Verificar CSV, Tipo, SKU do pai, texto e variações com testes existentes e novos.

### Task 3: Verificação e entrega

- [x] Executar testes novos e regressões de importação/planilha.
- [x] Executar TypeScript e revisar o diff limitado aos arquivos desta tarefa.
- [x] Atualizar o status da proposta e deste plano; relatar resultado e limitações reais.

## Resultado da validação

- 90 testes passaram em 10 arquivos, incluindo 22 novos testes dos helpers e da interface.
- Chrome headless com o componente real: seleção por arraste/Shift, clipboard nativo, preenchimento, limpeza, histórico, edição/Escape, Tab, Tipo, expansão de linhas e modo texto passaram.
- `git diff --check` passou.
- No workspace original, `npx tsc --noEmit --incremental false` não conclui sem erros por problemas existentes em `scripts/diag-products-count-snapshot.ts`, `scripts/diag-products-packed-query.ts`, `scripts/diag-products-latency.ts` e `scripts/diag-products-runtime.ts`. Nenhum diagnóstico nos arquivos desta implementação.

## Validação para o PR

A mudança foi isolada em uma branch a partir de `origin/main` (`b3488ef`), com apenas os oito arquivos desta funcionalidade. As alterações locais de outros trabalhos foram preservadas.

- Suíte completa: 3.000 testes passaram em 287 arquivos.
- Dependências instaladas pelo lockfile com `npm ci` e Prisma Client gerado com o schema da branch.
- TypeScript: `npx tsc --noEmit --incremental false` passou na branch isolada.
