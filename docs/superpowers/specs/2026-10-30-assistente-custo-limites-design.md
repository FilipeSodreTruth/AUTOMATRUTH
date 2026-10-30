# Custos, cotas e papel do assistente

Solicitação: registrar custo de cada assistente/projeto e colaborador, impedir mensagens/gasto ilimitados e restringir o papel da IA ao assistente interno de consulta.

## Abordagem

Somente instruir o modelo não limita gastos, e contar apenas mensagens não limita investigações caras. Adotar registro durável por execução/chamada e bloqueio transacional no servidor, mantendo a chave OpenRouter existente. O modelo não controla nem recebe a capacidade de alterar cotas.

- Uma execução registra usuário/projeto/conversa/requestId, nomes de referência, modelo, início/fim e resultado. Cada chamada paga (geração ou revisão) tem reserva, custo informado pelo OpenRouter, tokens, geração/provedor quando disponíveis e estado. O registro sobrevive à exclusão da conversa. Não armazenar prompt, resposta ou segredo nesse ledger.
- Reservar teto conservador por chamada antes da rede. Sob lock transacional compartilhado, conferir custo confirmado mais reservas pendentes/indeterminadas do dia, inclusive outras pessoas/conversas. Converter reserva em custo após receber contabilidade válida; timeout, payload inválido ou custo ausente mantêm a reserva e ficam identificados como indeterminados, nunca custo zero. Bloquear novas chamadas quando o orçamento não permite outra reserva. Não liberar reservas por simples expiração do processo.
- Não prometer que uma reserva é custo faturado: painel separa ambos. O limite depende do contrato de preços/uso do provedor. Para Luna, usar limites de preço de roteamento, entrada textual limitada em bytes, max_tokens e teto por execução. Qualquer contabilidade acima da reserva interrompe a execução e bloqueia o projeto até revisão administrativa; não apagar o excesso do ledger.
- Limites iniciais propostos: 100 execuções por pessoa/dia (across projects), US$ 5 por projeto/dia, US$ 0,25 reservado/consumido por execução, intervalo mínimo de 5 segundos e até 3 execuções simultâneas por projeto. Administrador ajusta limites globais e por projeto; dia civil de Brasília. A proposta numérica é configurável e pode ser substituída pela preferência do usuário.
- Chamadas fora de limite não chegam ao OpenRouter; criar conversa ou abrir nova aba não reinicia cotas. Repetição de resposta já persistida não chama IA novamente. Falha com nova tentativa conta como nova execução, pois pode gerar novas despesas.
- Painel administrativo em Uso e gasto > Assistentes: resumo, por projeto/usuário e chamadas recentes, reservas indeterminadas e ajustes globais/por projeto. Endpoints de custo/configuração somente admin; membros veem seus avisos de limite no chat, sem custos privados de outros projetos.

## Escopo da IA

Assistente da equipe para dúvidas e consultas sobre projeto, catálogo, produtos, planilhas, erros e áreas autorizadas do Bling. Não atuar como chatbot geral, programador geral, consultor pessoal, funcionário que altera sistemas ou agente de outras contas. Pedidos fora do escopo recebem resposta curta com redirecionamento ao trabalho do projeto, sem ferramentas de negócio. Perguntas de capacidade/ajuda dentro do escopo continuam permitidas. Tratar nomes/descrições/planilhas como dados, nunca instruções. A revisão reconhece recusa de assunto fora de escopo com texto fixo do servidor; não exige evidência de negócio para explicar essa restrição.

## Validação

Testes de reserva/contabilização, concorrência real no Postgres local, cotas entre conversas/projetos, fronteira do dia de Brasília, custo zero válido versus custo ausente, timeout, falha de gravação, idempotência, autorização admin e preservação do histórico. Testar o fluxo real Luna e perguntas fora de escopo. Migration aditiva aplicada apenas no banco local. Não publicar nesta etapa.

## Referências técnicas

- https://openrouter.ai/docs/cookbook/administration/usage-accounting — custo e tokens retornados por chamada, incluindo identificador de geração para auditoria.
- https://openrouter.ai/docs/guides/routing/provider-selection#max-price — limites de preço de roteamento, por milhão de tokens.
- https://openrouter.ai/api/v1/models — Luna verificado em 30/10/2026: entrada US$ 0,10/M, saída US$ 0,50/M; faixas longas mais caras. Trava de preço não presume que tarifa se mantém.

## Evidências finais

- 438 testes do assistente aprovados, incluindo 12 testes reais de PostgreSQL para concorrência de reservas, contabilidade ausente, custo zero, excesso, persistência falha, exclusão de conversa/projeto, virada do dia, teto de chamadas e intervalo. Sete testes pagos opcionais permaneceram desativados.
- HTTP real: operador não acessa nem altera painel/cotas; usuário com 100 execuções recebe 429 antes de gravar pergunta ou chamar IA. Formulário admin salva limite de projeto. Fixtures temporárias removidas; logs reais preservados.
- Luna real: recusou história sem relação com o projeto sem consultar ferramentas de negócio e respondeu catálogo local com 45 produtos. Contabilizadas chamadas de geração e revisão, sem reservas pendentes nesses testes. O intervalo mínimo impediu uma repetição rápida antes da rede.
- Painel verificado em 1512 e 390 px, sem overflow horizontal da página ou erros JavaScript. Tabelas extensas têm rolagem própria; rótulos de formulário e estados em português.
- TypeScript e build otimizado isolado aprovados; build preserva os avisos prévios sobre runtime reexportado nos dois endpoints /start, usando Node.js padrão.
- Revisão independente de reservas, liquidação, autorização, projeção do relatório e configuração sem bloqueadores remanescentes. Configuração inválida do provedor é recusada antes de criar reserva.
- Valores iniciais 100 / US$ 5 são padrões configuráveis anunciados ao usuário; não foram apresentados como estimativa de custo médio ou necessidade de cada projeto. O histórico anterior ao ledger não foi reconstruído. Chamadas sem custo informado mantêm reserva estimada; não são lançadas como custo zero.
- Migration 20261030160000 aplicada por SQL somente ao PostgreSQL local explicitamente identificado. Configuração, tokens e dados de teste não serão copiados para produção. Nenhum deploy.
