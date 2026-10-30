# MCP oficial do Bling no assistente

Escopo autorizado na conversa: integrar as consultas do MCP oficial ao assistente por projeto, preservar erros locais e conferência de planilhas, bloquear qualquer alteração no Bling. O modelo e a chave OpenRouter permanecem os existentes. A implementação continua na branch isolada `feat/assistente-projeto-consulta`.

## Decisão

Conexão oficial em `https://mcp.bling.com.br/mcp`, Streamable HTTP. Metadados oficiais consultados em 29/10/2026 anunciam `/register`, `/authorize`, `/token`, PKCE S256, cliente público e escopos `bling:read` e `bling:write`. Pedir exclusivamente `bling:read`, sem aproveitar os tokens REST existentes. Autorizações de empresas diferentes nunca compartilham credenciais nem sessões MCP.

Uma conexão por projeto em tabela própria, credenciais cifradas com AES-GCM e associação autenticada ao projeto. Estado OAuth temporário com nonce, iniciador, projeto, PKCE, URL de retorno e validade de dez minutos; uso único. Operações de conexão/renovação serializadas por lease e atualizações condicionais para impedir callback/requisição antiga de restaurar uma conexão removida. Não executar migração na produção.

O backend descobre as ferramentas do servidor oficial e expõe somente consultas conhecidas, com nomes isolados. Não confiar só no nome ou na anotação readOnlyHint: usar lista explícita de operações de consulta, rejeitar ferramentas genéricas capazes de escrever e revalidar autorização/contexto em cada chamada. Expor recursos de contexto do MCP de forma limitada, sem permitir URI arbitrária. Respostas limitadas e sanitizadas; nenhum token, cliente OAuth ou erro bruto entra na conversa. Manter identificação da origem, horário e falhas explícitas.

O agente combina as consultas oficiais com as ferramentas locais. A busca/detalhe de produtos, contagens e conferência devem funcionar com a conexão MCP, sem depender da conexão REST separada. Preservar contagem determinística quando o contrato oficial permitir; não inferir total por tamanho de página. Quando necessário, manter o adaptador REST anterior como compatibilidade explícita, sem alegar que dados do REST vieram do MCP ou misturar contas silenciosamente. Após conectar MCP, preferir exclusivamente sua conta para consultas Bling.

A interface do assistente oferece conectar, estado da conexão e desconectar. O início da conexão é uma ação autenticada por POST; o retorno valida sessão, projeto ativo e iniciador, impede reuso e retorna à página do assistente com mensagem legível. Login/consentimento do usuário no Bling é a última etapa externa, não substituível pelo código.

## Validação

Testes de isolamento por projeto, PKCE/state/expiração/reuso, concorrência e remoção; escopo exclusivamente leitura; bloqueio de ferramentas de escrita mesmo com anotação falsa; paginação, timeouts, limites e sanitização. Integração real com metadados oficiais e inicialização autenticada quando a autorização do usuário estiver disponível. UI local de desktop e celular. Sem escrita em produtos, pedidos, estoque ou produção.
