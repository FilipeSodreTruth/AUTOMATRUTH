# Pendências de operação

Tiradas do `HANDOFF.md` em 2026-12-25. Não dá para confirmar pelo código se já foram feitas: confira antes de agir e apague a linha quando resolver.

## Segurança
- [ ] Trocar as credenciais expostas em diagnósticos antigos: Postgres/Supabase, chaves de IA, Mercado Livre, Bling, `AUTH_SECRET`, senha administrativa, service role do Supabase, chaves de time e `CRON_SECRET`.

## Produção
- [ ] Conferir se o worker e o site usam `connection_limit=5` e `pool_timeout=30` (`connection_limit=1` já derrubou o banco).
- [ ] Criar volume em `/app/.next/cache/images` no EasyPanel.
- [ ] Definir excedente e limite de gasto do Supabase.
- [ ] As imagens podem estar em dois projetos Supabase (`hdscprcplumxjfhbdnap` e `inqbllocxmihtnveijzc`). Não apagar nenhum sem conferir.

## Dados
- [ ] Preencher a identidade de 833 produtos vindos do Bling, em 8 projetos.
- [ ] Rodar o backfill de fotos e descrições do Bling.
- [ ] Corrigir 57 produtos pai da Kosmetique.
- [ ] Gerar as fotos pendentes de Mauricio Quimica e Oba Oba.
- [ ] Apagar o produto de teste no Bling.
- [ ] Cadastrar os e-mails de cobrança dos times 1 e 2.

## Verificações de 25/12

- A equipe instala a Truth Vendas pela Pré-venda. O download acompanha a última versão estável de [truth-vendas](https://github.com/FilipeSodreTruth/truth-vendas/releases/latest). Remover a antiga Truth Capture de cada perfil do Chrome.
- Para verificar o site com sessão administrativa, abrir `/api/admin/runtime-diagnostics?infra=1`. Conferir os limites efetivos e se o volume de imagens está montado. O worker tem ambiente próprio.
- O servidor reconhece JPEG, PNG, WebP e GIF enviados como `application/octet-stream` após decodificar o arquivo.
- A [tabela de preços da Amazon](https://venda.amazon.com.br/precos) confirma R$ 6,50 no DBA para preço de R$ 30,00. Há testes em R$ 29,99 e R$ 30,00.

## Retomar depois

- [ ] CRM e Google Drive. Usar um projeto de homologação para confirmar a leitura de uma foto pela conta de serviço e sua chegada como referência da IA. Repetir a importação sem duplicação. Uma resposta de sucesso pode conter aviso de falha no Drive.
- [ ] Discutir a precificação interna e o link do cliente com fotos, título e preço por plataforma. Delimitar quais custos e margens podem ser exibidos externamente. A comparação em Excel fica adiada.
- [ ] Validar permissões de canais e vínculos do Bling por aplicativo antes de ampliar a sincronização de SKUs. Alterar escopos de um aplicativo pode exigir nova autorização dos usuários.
