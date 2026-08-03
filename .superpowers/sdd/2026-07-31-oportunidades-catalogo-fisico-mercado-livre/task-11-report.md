# Task 11 — Interface administrativa de Oportunidades

## Resultado

Implementada a bancada administrativa completa em `/oportunidades`, conectada às tabelas Prisma e às APIs de oportunidades existentes. `/sourcing` agora apenas redireciona para a rota canônica. O build bloqueado pelo named export da route foi corrigido na origem, movendo a factory para um módulo de biblioteca.

## Arquivos

- `components/AppShell.tsx` — menu único de Oportunidades.
- `app/sourcing/page.tsx` — redirecionamento legado para `/oportunidades`.
- `app/oportunidades/page.tsx` — página server-side da lista, com gates e consultas escopadas.
- `app/oportunidades/[id]/page.tsx` — página server-side do detalhe, sem seleção de payload raw.
- `components/opportunities/OpportunityWorkbench.tsx` — upload CSV/PDF, seleção de estudo, manifesto, progresso das fotos e execução.
- `components/opportunities/OpportunityResultsTable.tsx` — lista densa, cinco filtros e sete colunas auditáveis.
- `components/opportunities/OpportunityItemDetail.tsx` — foto, perfil, evidências, capturas, comparáveis, dados raw opt-in e próxima ação.
- `lib/opportunities/run-route.ts` — factory testável do handler de execução.
- `app/api/opportunities/studies/[id]/run/route.ts` — route reduzida a exports aceitos pelo Next.
- `tests/opportunity-ui.test.ts` — contrato estático da UI, escopo, segurança e acessibilidade adjacente.
- `tests/opportunity-ui-interactions.test.ts` — comportamento de foco, estado vazio, tones por métrica e agrupamento semântico.
- `tests/opportunity-run-route.test.ts` — regressão de exports permitidos e import da factory fora da route.

## Decisões

- As páginas exigem sessão, administrador e projeto atual; operador recebe `notFound()`. As queries incluem simultaneamente `projectId`, `userId` e `studyType: "catalog_opportunity"`.
- A UI preserva os identifiers técnicos persistidos e aplica rótulos apenas na apresentação.
- Campos ausentes ou incompletos são mostrados como `Ausente`, `Pendente` ou `Análise inconclusiva`; nenhum score ou métrica sintética foi criado.
- O detalhe seleciona somente metadados de evidência. `rawPayload` e `rawData` não entram no payload inicial. Dados brutos de comparáveis só são buscados por ação explícita via `GET .../comparables?includeRawData=true`, usando a sanitização existente da API.
- Upload, confirmação de foto/perfil, execução, abertura de captura e revisão de comparáveis reutilizam exclusivamente as APIs existentes.
- A UI usa `Panel`, `Chip`, `Button`/`Input`/`Select`, `.focus-ring`, tokens CSS e tabelas responsivas com overflow; não há cores hex hard-coded.
- A factory `createOpportunityRunPost` foi movida para `lib/opportunities/run-route.ts`; o arquivo `route.ts` exporta somente `dynamic` e `POST`.

## TDD — RED

1. `npx vitest run tests/opportunity-ui.test.ts`
   - Exit 1.
   - 6/6 contratos falharam porque rota, componentes, filtros, ações e gates ainda não existiam.
2. `npx vitest run tests/opportunity-run-route.test.ts`
   - Exit 1.
   - 26 testes existentes passaram; a nova regressão falhou mostrando o export extra `createOpportunityRunPost`.
3. `npm run build` com rede
   - Exit 1.
   - Erro reproduzido: `createOpportunityRunPost is not a valid Route export field`.

## TDD — GREEN e verificação final

- `npx vitest run tests/opportunity-ui.test.ts tests/theme.test.ts tests/hud.test.ts tests/opportunity-run-route.test.ts`
  - Exit 0; 4 arquivos, 56 testes aprovados.
- `npx vitest run tests/opportunity-*.test.ts`
  - Exit 0; 17 arquivos, 377 testes aprovados.
- `npm test`
  - Exit 0; 115 arquivos, 1311 testes aprovados.
  - Os logs de stderr são cenários fail-safe intencionais já cobertos por testes verdes.
- `npx tsc --noEmit`
  - Exit 0; sem saída.
- `npm run build`
  - Exit 0; compilação, types, 32 páginas e traces concluídos.
  - Rotas confirmadas no output: `/oportunidades`, `/oportunidades/[id]`, `/sourcing` e `/api/opportunities/studies/[id]/run`.
- `git diff --check`
  - Exit 0; sem whitespace errors.

## Self-review

- Cobertura conferida requisito a requisito contra o brief e as decisões vinculantes.
- Segurança: nenhum bypass de escopo, nenhum secret/raw por padrão e links externos usam nova aba sem opener.
- Dados: nenhum mock em produção, nenhum endpoint paralelo e ausência explícita em vez de valores inventados.
- Acessibilidade: controles semânticos, labels, estados `aria-pressed`, `role="status"`, headers de tabela e `.focus-ring`.
- Responsividade: grids por breakpoint, wrapping de ações e tabelas com scroll horizontal.
- Manutenibilidade: responsabilidades separadas nos três componentes do brief; cartões de comparáveis extraídos em unidade própria dentro do detalhe.
- Fluxo: após confirmação de foto/perfil ou execução, a página solicita refresh do snapshot server-side.

## Concerns

- O build mantém um warning preexistente do Next sobre múltiplos `package-lock.json` e inferência do workspace root; não bloqueia a compilação e não foi alterado por esta tarefa.
- A pesquisa/captura depende das credenciais, extensão e serviços externos já exigidos pelas APIs existentes; esta tarefa não adiciona fallback nem dados simulados.

## Fix round 1/5 — revisão de acessibilidade e semântica

### Correções

- `Revisar comparáveis` agora rola e move o foco programaticamente para o primeiro cartão com `included=null`. O cartão recebe `tabIndex=-1` e `.focus-ring`, sem entrar na ordem natural de tabulação. Sem pendências, a ação publica `Nenhum comparável pendente para revisar.` no status acessível existente.
- Os tones da tabela foram separados por domínio: concorrência `high=danger`, `medium=warn`, `low=ok`; confiança `high=ok`, `medium=warn`, `low=danger`; ausente/desconhecido usa `muted`.
- Os filtros por decisão agora usam `fieldset` com `legend` visualmente oculta, preservando os botões e seus estados `aria-pressed`.

### TDD — RED/GREEN

- RED: `npx vitest run tests/opportunity-ui-interactions.test.ts`
  - Exit 1; 4/4 testes falharam pelos comportamentos reportados: tones incorretos, `fieldset` ausente, foco no `body` e ausência de mensagem vazia específica.
- GREEN: `npx vitest run tests/opportunity-ui-interactions.test.ts`
  - Exit 0; 4/4 testes aprovados.
- Focados: `npx vitest run tests/opportunity-ui.test.ts tests/opportunity-ui-interactions.test.ts tests/theme.test.ts tests/hud.test.ts tests/opportunity-run-route.test.ts`
  - Exit 0; 5 arquivos, 60 testes aprovados.
- `npx tsc --noEmit`
  - Exit 0; sem saída.
- `npm run build`
  - Exit 0; compilação, typecheck, geração das 32 páginas e traces concluídos.
  - Warning preexistente de múltiplos lockfiles permanece sem impacto no resultado.
