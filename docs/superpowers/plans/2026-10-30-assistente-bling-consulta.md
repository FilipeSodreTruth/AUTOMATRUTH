# Aplicativo próprio Bling de consulta — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Execute TDD and review each deliverable.

**Goal:** Conectar o assistente a um aplicativo próprio de consulta, com escopos verificados na API do Bling.

**Architecture:** OAuth independente cifrado por projeto, adaptador GET com ferramentas explícitas e integração no assistente existente. O MCP oficial não será usado.

**Tech Stack:** Next.js, TypeScript, Prisma, PostgreSQL, Vitest, MCP interno.

## Global Constraints

- Escopos permitidos exclusivamente os 17 IDs da especificação; rejeitar ausentes/desconhecidos/escrita em tokens.
- Nenhuma credencial existente reutilizada; nenhuma alteração de produto, estoque ou produção.
- Conta configurada no aplicativo próprio é exclusiva, inclusive em falhas; nenhuma mistura silenciosa de contas.
- OAuth state de uso único, projeto e iniciador autenticados; cifragem e concorrência equivalentes à conexão anterior.
- Dados somente GET em rotas literais e IDs validados; OAuth POST separado.

### Task 1: OAuth e persistência independentes

Files: `lib/assistant/bling-readonly/auth.ts`, `scopes.ts`, `app/api/assistant/bling-readonly/{route.ts,start/route.ts,callback/route.ts}`, Prisma schema/migration, `tests/assistant/bling-readonly-auth.test.ts`.

Interfaces: `getReadonlyBlingStatus(context)` retorna configured/connected/needsReconnect/connectedAt/grantedScopes; `configureReadonlyBling(context,{clientId,clientSecret})`; `startReadonlyBlingConnection(context,origin)`; `finishReadonlyBlingConnection(context,{state,code,origin})`; `disconnectReadonlyBling(context)`; `getReadonlyBlingAccess(context,{signal?})` retorna token ou null. Status não expõe segredo. `READONLY_BLING_SCOPES` mapeia IDs/nome; `validateReadonlyScopes` rejeita ausente/fora da lista.

- [ ] Escrever testes que falhem para concessão com scope 98309 válida, scope ausente ou 318257556 inválida, callback reutilizado, projeto/iniciador divergente, refresh e disconnect concorrentes.
- [ ] Executar os testes e registrar falha antes de implementar.
- [ ] Implementar módulo e rotas preservando limites/lease/CAS da conexão anterior, callback fixo sem projectId na URL registrada (state associa projeto; query opcional se necessário). GET status seguro; PUT configuração; POST start; DELETE disconnect. Callback recupera projeto do state por identificador público sem expor credenciais, e verifica sessão/projeto ativo.
- [ ] Testar e gerar Prisma; não migrar produção; commitar apenas arquivos da tarefa.

### Task 2: Ferramentas e adaptação do assistente

Files: `lib/assistant/bling-readonly/client.ts`, `tools.ts`, `lib/assistant/{mcp,read-tools}.ts`, `tests/assistant/bling-readonly-tools.test.ts` e testes de adaptação.

Consumes: interfaces de auth da Task 1. Produces: `createReadonlyBlingTools(context,options?)` sessão `{tools,call,callRaw,close}` com nomes `bling_read_*`; leitor de produtos reutilizável para `countBlingProducts`/busca/conferência. Consulta `read` exclusivamente GET fixed origin api.bling.com.br/Api/v3.

- [ ] Consultar contrato oficial das rotas e parâmetros; testes falham para GET permitido, método/rota/ID/query desconhecido bloqueados antes de rede, falha sem fallback, sanitização e limites.
- [ ] Implementar ferramentas com argumentos explícitos, tipos/enum/intervalos; paginação e dados parciais claros, sem alegar total pelo tamanho de página. Filtrar por escopo concedido.
- [ ] Integrar na enumeração MCP interna; nova configuração tem precedência e falhas impedem fallback para contas antigas. Projetos locais e erros permanecem disponíveis.
- [ ] Rodar testes relevantes/TypeScript e commitar arquivos próprios.

### Task 3: Interface, bloqueio do fluxo antigo e aceite

Files: `components/assistant/OfficialBlingConnection.tsx`, `app/assistente/page.tsx`, endpoints antigos de start/callback; testes UI/rotas; README/env example.

- [ ] Testes falham para link de autorização antigo, estado sem configuração, configuração independente e consentimento de nova origem.
- [ ] Usar novos endpoints e status; formulário de clientId/clientSecret apenas se não configurado; nunca repopular segredo. Exibir aplicativo próprio e leitura verificada. Bloquear POST/start/callback do MCP oficial (410), manter desconexão local.
- [ ] Registrar credenciais locais do aplicativo criado sem imprimir segredos; aplicar migration só no banco local. Conferir consentimento antes de autorizar e testar consultas reais de produto, contagem e planilha.
- [ ] Executar `npx vitest run tests/assistant`, `npx tsc --noEmit`, `git diff --check`; revisão independente, corrigir achados. Documentar áreas excluídas por escopo misto e estado real da autorização.
