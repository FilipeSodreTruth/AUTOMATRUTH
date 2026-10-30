# MCP oficial do Bling — plano de implementação

> Execução na sessão atual com subagent-driven-development, testes antes da implementação e revisão independente. Escopo aprovado pelo usuário em “então faça isso”.

## Contratos

`lib/assistant/bling-mcp/auth.ts` exporta:
- `getOfficialBlingStatus(context): Promise<{connected:boolean; needsReconnect:boolean; connectedAt:string|null}>`.
- `startOfficialBlingConnection(context, origin: string): Promise<{authorizationUrl:string}>`.
- `finishOfficialBlingConnection(context, input:{state:string;code:string;origin:string}): Promise<void>`.
- `disconnectOfficialBling(context): Promise<void>`.
- `getOfficialBlingAccess(context, options?:{signal?:AbortSignal}): Promise<string|null>`. Null apenas quando não existe conexão autorizada; token expirado sem renovação deve falhar de forma segura, sem retornar à conta REST silenciosamente.

Tabela `ProjectBlingMcpConnection`: projectId chave primária/relação com Project; credentials String cifrada; revision Int default0; lockToken String?; lockExpiresAt DateTime?; createdAt/updatedAt. O conteúdo cifrado é privado do módulo auth. Só o agente responsável pela autenticação altera schema/migração/Prisma.

Rotas sob `/api/assistant/bling-mcp`: GET status, POST start (`{authorizationUrl}`), GET callback e DELETE conexão. Todas exigem projeto explícito, sessão e papel interno; callback tem `projectId` no redirectUri cadastrado e valida state. Redirecionar callback para `/assistente?blingMcp=connected` ou erro genérico legível, sem refletir mensagens/tokens.

`lib/assistant/bling-mcp/client.ts` usa SDK Client/StreamableHTTPClientTransport e autenticação do contrato acima. Expõe conexão/sessão limitada com ferramentas de consulta filtradas e chamadas validadas; não substitui nem modifica o conteúdo cifrado. Integração do agente/MCP, contagens e busca fica com o responsável por esse módulo.

## Tarefas

- [x] 1. Autenticação OAuth por projeto, armazenamento cifrado, migração e rotas. Testar estado/PKCE/escopo/isolamento/refresh/disconnect com fetch e banco controlados; RED antes do código. Gerar Prisma somente; aplicar schema apenas ao banco local explicitamente verificado.
- [x] 2. Cliente MCP oficial, política estrita de consultas, contexto/recursos e integração das ferramentas no agente. Testar escrita bloqueada, respostas limitadas, cancelamento e conta isolada. Adaptar busca/detalhe/contagem/conferência para MCP quando conectado, com erros explícitos para contrato insuficiente.
- [x] 3. Estado e ações de conexão na interface do assistente, preservar chat e planilhas. Testar iniciar/desconectar e mensagens de erro. Validar desktop/celular e deixar fluxo de autorização pronto para o usuário.
- [x] 4. Revisão independente, testes do assistente, TypeScript e documentação. Testar metadados/transport real; concluir login/consentimento apenas se a sessão Bling permitir, sem pedir ou expor senha.

## Evidência externa observada

Metadados do endpoint oficial anunciam escopos read/write separados. POST initialize sem token retorna 401 com recurso oficial. A autorização MCP é independente dos tokens REST do sistema, que não devem ser copiados ou renovados para essa integração. Documentação: https://developer.bling.com.br/mcp-server.

## Aceitação em 29/10/2026

O usuário concluiu o login da Mega10 e alertou que a tela do Bling incluía permissões de escrita/exclusão. A solicitação enviada foi `bling:read`, mas o token é opaco e o endpoint omitiu o escopo concedido, inclusive ao renovar explicitamente com leitura. O status conserva essa informação como não confirmada; a interface descreve o bloqueio do assistente, não promete privilégio externo exclusivamente de leitura.

O catálogo real anunciou 48 ferramentas: 26 consultas revisadas foram disponibilizadas. As 20 operações de mutação foram excluídas e rejeitadas antes de fetch em 40 verificações controladas (URL/init e Request). Exclusão desconhecida, JSON-RPC genérico/batch e argumentos de roteamento não declarados também são bloqueados. Nenhuma tentativa real de escrita foi feita para testar permissões.

A resposta oficial de produtos contém JSON seguido de notas textuais. No filtro Todos, retornou 44 atuais e avisou que 6 registros foram omitidos. A correção trata omissões como incompletude, inclusive quando há structuredContent, e mede os filtros explícitos ativos/inativos/excluídos para o agregado. Os dados reais confirmaram 44 ativos, 0 inativos, 6 excluídos; a pergunta normal no chat retornou 44 atuais e 50 com excluídos. Contagens preservam tipo, limites, estabilidade observada e componentes medidos; não são snapshot atômico.

A planilha de três linhas conferiu duas ocorrências do SKU 259 e um código inexistente: dois encontrados, um ausente e duplicação sinalizada; CSV retornou HTTP 200 com cabeçalho e três linhas. A consulta real dos detalhes do SKU 259 retornou nome, preço e NCM, com limitação explícita para o conteúdo restante parcialmente exposto ao modelo. Desktop 1512×900 e celular 390×844 sem overflow horizontal, campo de conversa e conexão visíveis.

`npx vitest run tests/assistant`: 214 passaram; sete avaliações pagas optativas ficaram desativadas. `npx tsc --noEmit` e `git diff --check` passaram. Revisões independentes dos limites, metadados, firewall, agregação e cancelamento não deixaram achados importantes abertos. A migração foi aplicada somente ao PostgreSQL local `automatruth_assistant` na porta 54324; nenhuma migração de produção foi executada.
