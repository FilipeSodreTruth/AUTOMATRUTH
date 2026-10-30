# Comparação autônoma dos catálogos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development; TDD and independent review.

**Goal:** Responder no chat quais SKUs locais não estão na conta Bling sem planilha ou consultas individuais.

**Architecture:** Uma ferramenta MCP interna orquestra leitura local mínima e consultas remotas em lotes/páginas, compara SKUs no servidor e devolve resultado compacto fundamentado.

**Tech Stack:** TypeScript, Prisma, API Bling somente GET, MCP interno, Vitest.

## Global Constraints

- Somente leitura; nenhuma nova permissão, migration, produção ou credencial.
- API própria configurada é exclusiva. Sem fallback silencioso para contas antigas.
- Até 2.000 locais,100SKUs/lote,50requests,40segundos; ritmo400ms e sinais respeitados.
- Comparação SKU textual exata após trim, zeros/caixa preservados, pais/filhas/excluídos incluídos.
- Ausência somente em resposta completa/filtrada/validada; falhas viram não verificado.
- Saída compacta com contagens+exceções, não catálogo bruto;50exceções/grupo e strings limitadas.

### Task 1: Comparação, ferramenta e orientação ao agente

Files create `lib/assistant/catalog-comparison.ts`, `tests/assistant/catalog-comparison.test.ts`; modify `lib/assistant/read-tools.ts`, `lib/assistant/agent.ts`, `components/assistant/AssistantMessageContent.tsx` se necessário; testes de integração/MCP e prompt.

Interface: `compareProjectCatalog(context:AssistantContext,options:{signal?:AbortSignal}={})` retorna `{source:'bling',connection:'bling_readonly',checkedAt,complete,scope,localTotal,uniqueSkus,summary:{present,excludedOnly,missing,ambiguous,unverified},missing,excludedOnly,ambiguous,unverified,listsTruncated,method}`. Ajustes adicionais de nomes permitidos se consistentes em consumidor e testes. Exportar ferramenta `compare_project_catalog` com schema `.object({}).strict()`; execução roteada por `executeReadTool`. Não permitir projeto/URL/método por argumentos.

- [x] Escrever teste antes do módulo:45locais com presentes, um faltante real e um excluído; espera uma consulta remota por lote em vez de45buscas e nenhuma escrita.
- [x] Verificar RED com `npx vitest run tests/assistant/catalog-comparison.test.ts`.
- [x] Implementar leitura local mínima, lotes/páginas, estabilidade da conexão, validação e comparação determinística. Reutilizar `createReadonlyBlingTools`/status/access da conexão existente. Get de status/access para mudança de token pode invalidar por segurança sem permitir mistura de contas. Nenhum raw token retornado.
- [x] Cobrir os casos da especificação, incluindo2páginas para lotes quando há múltiploscadastros e respostas repetidas; fonte de página curta não é total global, é conclusão dos SKUs filtrados.
- [x] Adicionar definição/dispatch e orientar prompt a usar ferramenta para comparação geral. Teste MCP oferece ferramenta, argumentos desconhecidos rejeitados, saída compacta permanece abaixo do limite24k. Preservar tools/max8 e regra de somente leitura.
- [x] Rodar testes de comparação,readtools,agent e TypeScript; commitar arquivos próprios e registrar RED/GREEN no relatório ignorado.

### Task 2: Revisão e aceite real

- [x] Revisão independente do diff com foco em falsos ausentes, paginação, isolamento de conta/projeto, variações/excluídos, cancelamento e limite de saída. Corrigir achados e revisar correção.
- [x] Executar ferramenta em Mega10 sem exibir credenciais e repetir pergunta original no chat; conferir dados e evidências. Teste real não registra/exclui/altera produtos.
- [x] `npx vitest run tests/assistant`, `npx tsc --noEmit --incremental false`, `git diff --check`; registrar resultados/limites. Manter branch e localhost3002.
