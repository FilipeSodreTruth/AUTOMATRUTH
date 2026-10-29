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

- [ ] 1. Autenticação OAuth por projeto, armazenamento cifrado, migração e rotas. Testar estado/PKCE/escopo/isolamento/refresh/disconnect com fetch e banco controlados; RED antes do código. Gerar Prisma somente; aplicar schema apenas ao banco local explicitamente verificado.
- [ ] 2. Cliente MCP oficial, política estrita de consultas, contexto/recursos e integração das ferramentas no agente. Testar escrita bloqueada, respostas limitadas, cancelamento e conta isolada. Adaptar busca/detalhe/contagem/conferência para MCP quando conectado, com erros explícitos para contrato insuficiente.
- [ ] 3. Estado e ações de conexão na interface do assistente, preservar chat e planilhas. Testar iniciar/desconectar e mensagens de erro. Validar desktop/celular e deixar fluxo de autorização pronto para o usuário.
- [ ] 4. Revisão independente, testes do assistente, TypeScript e documentação. Testar metadados/transport real; concluir login/consentimento apenas se a sessão Bling permitir, sem pedir ou expor senha.

## Evidência externa observada

Metadados do endpoint oficial anunciam escopos read/write separados. POST initialize sem token retorna 401 com recurso oficial. A autorização MCP é independente dos tokens REST do sistema, que não devem ser copiados ou renovados para essa integração. Documentação: https://developer.bling.com.br/mcp-server.
