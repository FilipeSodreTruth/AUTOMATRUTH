# Publicação do assistente no EasyPanel existente

Não exige ambiente novo, hospedagem adicional ou serviço externo de alertas.

## Antes do deploy normal

- Integrar a branch revisada pelo fluxo normal de PR/CI do repositório. Guardar a identificação da versão atualmente publicada para voltar a ela se necessário.
- Fazer o backup habitual do banco de produção e confirmar o procedimento de restauração. O ensaio local separado está documentado no relatório de validação; ele não é um backup de produção.
- Conferir no serviço atual: `ASSISTANT_AI_MODEL=openai/gpt-6-luna`, a mesma `AI_API_KEY` já usada pelo servidor e `AI_BASE_URL=https://openrouter.ai/api/v1`.
- `APP_BASE_URL` deve ser o domínio HTTPS realmente usado no EasyPanel. A chave `BLING_READONLY_ENCRYPTION_SECRET` (ou `AUTH_SECRET`, usada como fallback) precisa ser estável entre deploys e réplicas. Não copiar cookies, banco ou tokens de desenvolvimento.
- Revisar e aplicar migrations commitadas pelo processo normal (`prisma migrate deploy`, nunca `migrate dev/reset`). O Dockerfile atual não migra o banco no boot. Esta branch acrescenta tabelas do assistente, conexão independente e ledger de custo; não executa alterações comerciais no Bling.
- Registrar no aplicativo próprio do Bling o callback `https://SEU_DOMINIO/api/assistant/bling-readonly/callback`. Autorizar a conta no domínio publicado e conferir os mesmos escopos exclusivamente de visualização. Não reinstalar o MCP oficial nem ampliar permissões.

## Conferência após o deploy

1. Abrir `/assistente` com um operador autorizado e consultar um SKU conhecido; comparar nome/preço com o Bling. Confirmar que clientes/usuários sem acesso ao projeto continuam recusados.
2. Abrir `/usage?tab=assistentes` como administrador. Conferir chamada e revisão com modelo, tokens, custo/reserva e usuário/projeto. Operadores não alteram cotas.
3. Conferir os padrões iniciais (100 execuções/pessoa/dia, US$ 5/projeto/dia, US$ 0,25/execução, 5 segundos de intervalo e 3 simultâneas por projeto) e ajustar conforme o uso. Nova conversa não zera cota. Alertas são avisos neste painel, calculados ao abrir/atualizar; não há envio por e-mail/WhatsApp.
4. Confirmar que o proxy não corta a requisição antes da rota de até 180 segundos. Essa configuração externa não é comprovada por um teste local.
5. Começar com uso acompanhado da equipe. Se aparecer falha, conferir a execução/código no painel e as evidências da conversa, sem compartilhar senhas/tokens.

## Se algo falhar

- Pausar o projeto ou todos os assistentes no painel de custo antes de investigar gasto inesperado; chamadas já iniciadas podem terminar.
- Custo desconhecido não é zero: a reserva permanece. Conferir o identificador da geração e o histórico do OpenRouter antes de qualquer conciliação. Não apagar o ledger para reiniciar cotas.
- Conexão revogada/sem permissão: reconectar o aplicativo de consulta correto, preservando os escopos aprovados. Nunca fazer fallback para outra conta para concluir a pergunta.
- Reverter a aplicação à versão anterior no EasyPanel se houver regressão. As migrations do assistente são aditivas; não apagar tabelas/dados como forma de rollback. Restaurar backup somente quando necessário e no procedimento habitual, com a equipe responsável.
