# Assistente do projeto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** entregar consultas e diagnósticos por chat e conferência determinística de planilhas para a equipe interna.

**Architecture:** autenticação existente, ferramentas MCP em transporte em memória e adaptador Bling somente GET. Persistência Prisma por autor e projeto. Conferência independente da IA, executada em lotes retomáveis pelo navegador.

**Tech Stack:** Next.js, TypeScript, Prisma/PostgreSQL, ExcelJS, JSZip, MCP SDK, Zod, Vitest.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-10-29-assistente-projeto-consulta-design.md`, aprovada pelo usuário.
- Somente `admin` e `operador`, com acesso ao projeto ativo; nunca confiar em projeto fornecido pelo modelo.
- Nenhuma escrita comercial no Bling ou nos produtos locais. Persistência técnica de histórico, conferência e tokens é permitida.
- CSV/XLSX: 5 MB, 2.000 linhas, 100 colunas, 50.000 células preenchidas; checar expansão XLSX.
- 8 ferramentas e 60 segundos por resposta; uma geração e uma conferência ativa por usuário/projeto.
- Não usar banco de produção para testes ou migrations. Não incorporar checkout sujo.

### Task 1: Ferramentas de consulta e isolamento

**Files:** `lib/assistant/access.ts`, `lib/assistant/read-tools.ts`, `tests/assistant-read-tools.test.ts`.

**Interfaces:**

```ts
type AssistantContext = { projectId: string; userId: string };
type AssistantProduct = { id: string; source: 'local'|'bling'; sku: string|null; gtin: string|null; name: string; status?: string; url?: string; fields?: Record<string, unknown> };
type ProductLookup = { products: AssistantProduct[]; complete: boolean; checkedAt: string; error?: string };
// lookupProducts(context, {sku?, gtin?, name?, source:'local'|'bling'}) => Promise<ProductLookup>
// executeReadTool(context, name, args) => Promise<unknown>
// requireAssistantAccess(requestedProjectId?) => Promise<{user, project, context}>
```

- [x] Escrever testes primeiro e observar falha: negar cliente/papel desconhecido; filtrar por projeto; não aceitar projeto/URL/método nos argumentos; consulta Bling só GET; erro e paginação incompleta não são ausência; logs sem vínculo não são expostos; segredos são removidos.
- [x] Implementar autorização com sessão e projeto ativo, e registro fechado `project_summary`, `search_products`, `get_product`, `get_product_errors`, `get_comparison_result` (última integrada no Task 3).
- [x] Consultar Bling paginado até limite conservador de 5 páginas; marcar incompleto ao atingir limite. Filtrar SKU/GTIN exatos após API. Selecionar campos permitidos, nunca objetos integrais de credenciais/logs.
- [x] Rodar `npx vitest run tests/assistant-read-tools.test.ts`, revisar e registrar resultado.

### Task 2: Parser e comparador determinístico

**Files:** `lib/assistant/spreadsheet.ts`, `lib/assistant/comparison.ts`, `tests/assistant-spreadsheet.test.ts`, `tests/assistant-comparison.test.ts`.

**Interfaces:**

```ts
type SheetPreview = { sheets: {name:string; headers:string[]; rows:string[][]; rowNumbers:number[]}[] };
// parseAssistantSpreadsheet(buffer:Buffer, filename:string):Promise<SheetPreview>
type ComparisonInput = {row:number; sku:string; gtin:string; name:string};
type ComparisonResult = ComparisonInput & { status:'encontrado'|'ausente'|'ambiguo'|'conflito'|'identificador_invalido'|'nao_verificado'; duplicate:boolean; matches:AssistantProduct[]; reason:string; checkedAt:string };
// compareRow(input, lookup:(query:{sku?:string;gtin?:string})=>Promise<ProductLookup>):Promise<ComparisonResult>
// comparisonCsv(results:ComparisonResult[]):string
```

- [x] Testes RED: preservar zeros/SKU case-sensitive; GTIN alternativo; conflito; ambiguidade; exceção e incompletude => não verificado; fórmulas e CSV injection; limites de arquivo/expansão.
- [x] Implementar parser com CSV delimitado e citado, BOM, CRLF, abas XLSX, fórmulas rejeitadas nas colunas identificadoras no mapeamento. A função de mapeamento deve validar índices, pelo menos SKU/GTIN e linhas numéricas suspeitas.
- [x] Implementar comparação exata, completar consulta dos identificadores antes de declarar ausência; nomes nunca confirmam; exportar CSV com escape seguro.
- [x] Rodar `npx vitest run tests/assistant-spreadsheet.test.ts tests/assistant-comparison.test.ts` e revisar.

### Task 3: Persistência, MCP e APIs

**Files:** `prisma/schema.prisma`, `prisma/migrations/20261029120000_project_assistant/migration.sql`, `lib/assistant/mcp.ts`, `lib/assistant/agent.ts`, `lib/assistant/store.ts`, `app/api/assistant/**/route.ts`, `tests/assistant-agent.test.ts`, `tests/assistant-routes.test.ts`.

**Interfaces:** rotas sob `/api/assistant`, projeto explícito autenticado no query `projectId`. Conversas privadas do autor. Operações: listar/criar/excluir conversa; ler/enviar mensagem; preview de arquivo; criar/retomar/ler/exportar conferência.

- [x] Testes RED para isolamento/CSRF, idempotência, orçamento, ferramentas não autorizadas, falhas do provedor sem perda de resultado determinístico.
- [x] Adicionar modelos de conversa, mensagem, conferência e lease técnico com cascade. Gravar migration sem aplicá-la à produção. Usar lease transacional e chave idempotente para impedir execução duplicada entre processos.
- [x] MCP SDK `Client`, `Server`, `InMemoryTransport`: tools/list e tools/call usando catálogo fechado e contexto autenticado. Orquestrador consome as ferramentas via cliente MCP, não endpoints genéricos.
- [x] IA via `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` existentes, com override `ASSISTANT_AI_MODEL`; tools function calling, AbortSignal e contagem máxima. Persistir chamadas e evidências estruturadas, não dumps.
- [x] Conferência: checkpoints de no máximo 5 identificadores por request; cache por identificador dentro da operação; status/progresso e retomada após falha. Validar autorização a cada lote.
- [x] Rodar testes de APIs e agente; gerar Prisma e checar TypeScript.

### Task 4: Interface e verificação integrada

**Files:** `app/assistente/page.tsx`, `components/assistant/ProjectAssistant.tsx`, `components/AppShell.tsx`, `tests/assistant-ui.test.ts`, `README.md`.

- [x] Testes RED de menu somente equipe, contexto explícito na requisição e estados de erro/retomada.
- [x] Página com histórico privado, perguntas, evidências e produtos; UI React renderiza texto escapado. Upload/aba/mapeamento, prévia, comparação, progresso, pausa/retomada e relatório CSV autenticado.
- [x] Troca de projeto remonta o componente; invalidar respostas tardias de outra conversa. Permitir consulta local quando Bling não conectado; informar indisponibilidade em ERP Olist.
- [x] Documentar configuração, migration pendente, limites e operação do piloto.
- [x] Rodar testes novos, suíte existente, `npx tsc --noEmit`, `git diff --check`; distinguir problemas prévios de regressões. Solicitar revisão independente de segurança e aderência ao escopo; corrigir problemas antes de concluir.

## Registro de execução

Atualizar o ledger ignorado em `.superpowers/sdd/2026-10-29-assistente-projeto-consulta/progress.md` com testes, revisão e commits de cada tarefa. Não fazer merge ou deploy nesta execução.


## Verificação da implementação — 2026-10-29

- Oito arquivos de testes do assistente: 84 testes aprovados.
- Suíte completa: 2.708 aprovados e duas falhas anteriores à implementação em `tests/codex-home-isolado.test.ts`, reproduzidas no baseline (expectativas de modelo do robô Codex). Não houve alteração nesses testes ou no robô.
- Revisão independente: problemas importantes corrigidos e reavaliados; inclui isolamento, redaction de segredos, resposta incompleta, GTIN, cache, cancelamento e ZIP malformado.
- Prisma gerado/validado offline; migração SQL criada, sem aplicar em banco real.
- Build de produção executado com URLs sintéticas apontando a localhost sem serviço de banco. Piloto com conta Bling e teste manual após migração permanecem etapas de implantação, descritas no README.
- Branch mantida separada, sem merge, push ou deploy; checkout principal preservado.
