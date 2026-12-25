# Corrigir configuração do assistente atrás do proxy

**Problema confirmado:** produção respondeu `Origem não permitida.` ao salvar o app do São Miguel. A rota compara Origin público HTTPS com request.url interno do Next, antes de salvar credenciais. Nenhuma conexão foi salva para o projeto. Não há evidência de credenciais inválidas.

**Correção:** origem pública centralizada em APP_BASE_URL, sem confiar em headers x-forwarded fornecidos pelo cliente. Aplicar à validação de mutações do assistente, início/callback OAuth de consulta e salvamento de limites administrativos. Manter recusa a origens externas, downgrade HTTP e sec-fetch-site cross-site. Em produção, configuração ausente/inválida falha fechada com 503. Local sem APP_BASE_URL mantém localhost.

**Interface:** distinguir sessão expirada, origem, projeto ativo e falha interna, sem expor resposta bruta nem culpar credenciais. Continuar apagando Client Secret após cada tentativa.

**Plano de validação:** regressões com URL interna http://0.0.0.0:3000 + Origin público HTTPS, headers forjados, callback público, política administrativa pelo proxy, configuração inválida e mensagens seguras. Executar testes completos, TypeScript, build e revisão independente. Sem mudanças no banco ou permissões do Bling. Exige deploy e APP_BASE_URL igual ao domínio de produção.

## Comparação solicitada com o app padrão

- `components/BlingProjectPanel.tsx` envia POST para `/api/bling/app`; essa rota valida sessão/acesso ao projeto e salva credenciais, sem a comparação problemática de Origin com o endereço interno.
- `lib/bling-client.ts::blingRedirectUri()` usa BLING_REDIRECT_URI ou APP_BASE_URL para construir o retorno, enquanto o assistente usava request.url.origin tanto no início quanto no callback.
- A correção alinha o assistente ao endereço público configurado. A conexão de cadastro, credenciais e permissões continuam separadas. A validação contra sites externos permanece ativa.

## Validação concluída

- 3.552 testes aprovados; 26 opcionais não executados. TypeScript e build de produção aprovados.
- Regressões comprovam save, início e callback pelo domínio público atrás do proxy, bloqueio de origens forjadas/externas e salvamento administrativo protegido.
- Revisão independente sem problemas impeditivos.
- Não foi possível fazer a conferência autenticada em produção com as credenciais administrativas disponíveis; nenhuma credencial de app foi enviada ou modificada. O diagnóstico de origem foi confirmado pela resposta de produção fornecida pelo usuário.
