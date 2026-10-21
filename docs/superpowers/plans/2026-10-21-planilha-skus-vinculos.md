# SKUs e vínculos pela planilha — plano de implementação

**Goal:** Atualizar o SKU de pais/variações e o vínculo SKU do pai pelo CSV exportado, preservando a identidade.

**Architecture:** Colunas opcionais ao final do CSV, planejador puro de identidade/vínculos e gravação transacional dos registros existentes. A rota preserva o fluxo de criação e invalidação de custo atual.

**Tech Stack:** Next.js, React, Prisma/Postgres, Vitest.

## Restrições

- Desenho aprovado em `../specs/2026-10-21-planilha-skus-vinculos-design.md`.
- Branch isolada sobre main; preservar outros trabalhos locais e dados reais.
- Sem migração e sem chamadas externas nos testes.
- Ausência/branco em SKU do pai mantém o vínculo; mudança explícita prevalece sobre cascata.
- IDs imutáveis, renomeações independentes da ordem das linhas, gravação atômica.

## 1. Contrato do CSV

- [x] Testar exportação de ID/ID Bling/SKU do pai, parser de aliases e round trip com SKU editado.
- [x] Executar `npx vitest run tests/sheet-csv.test.ts` e confirmar falhas por ausência das colunas.
- [x] Atualizar `lib/spreadsheet.ts`, `lib/spreadsheet-grid.ts`, `lib/sheet-csv.ts`, `lib/curation-engine.ts` e `app/api/products/sheet-export/route.ts`.
- [x] Reexecutar testes até passarem. ID e ID Bling ficam no fim; SKU do pai fica ao lado de Código SKU, e cabeçalhos antigos continuam válidos.

## 2. Planejamento e persistência

- [x] Criar `tests/sheet-sync-plan.test.ts` para identidades, renomeação de pai/variação, reassociação, preservação de campos vazios, permutação de SKUs e rejeições.
- [x] Confirmar testes falhando antes de criar `lib/sheet-sync-plan.ts`.
- [x] Planejar destinos por ID e resolver o estado final de pais e filhos antes de gravar. Exemplo: pai A→B e filha F→G, com pai original A, termina como pai B e filha G vinculada a B em qualquer ordem.
- [x] Criar regressões na rota em `tests/sheet-sync-route.test.ts` para gravação conjunta, filhos fora do arquivo, rollback de validação e conflito serializável.
- [x] Executar testes vermelhos e integrar o planejador em `app/api/products/sheet-sync/route.ts`, com transação serializável e erro de conflito recuperável.
- [x] Manter custo e invalidação existentes, atualizar o espelho Codigo/CodigoPai e preservar imagens/textos/decisões/rowId.

## 3. Orientação e revisão

- [x] Atualizar `components/products/SheetToolbar.tsx` com instrução e erros de linha, `lib/patch-notes.ts` e `HANDOFF.md`.
- [x] Testar a apresentação dos erros reais de vínculo e mensagens da importação na barra, com APIs simuladas.
- [x] Rodar suíte completa, TypeScript e build com banco dummy; revisar o diff e solicitar revisão independente.
- [x] Corrigir achados com regressão vermelha/verde, renovar verificações necessárias e reportar o resultado sem deploy ou alteração de cadastro real.

## Verificacao concluida

- Baseline main `97cd377`: 276 arquivos / 2884 testes passaram.
- Branch: suite completa com 278 arquivos / 2929 testes passou; TypeScript, build de producao e diff sem erros.
- Foco: 5 arquivos / 59 testes passaram. Regressoes vermelhas/verdes para CSV, identidade/vinculo, erros de upload, ID de criacao e normalizacao dos codigos.
- Revisao independente encontrou tres casos de compatibilidade/identidade; corrigidos e revisados novamente sem achados materiais restantes.
- Aplicacao ao checkout local preservou outros trabalhos; 7 arquivos / 82 testes passaram nesse checkout.
- Sem migracao, alteracao de dados reais, consulta externa de catalogo, PR ou deploy. Branch preservada para integracao.
