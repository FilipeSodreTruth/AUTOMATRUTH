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

## Falha conhecida
- [ ] Foto servida como `application/octet-stream` é recusada (`lib/image-rehost.ts`).
- [ ] "Preencher dados faltantes" grava peso com ponto (`0.325`) e `parseBrazilianNumber` (`lib/utils.ts`) lê 325 kg quando há três casas. Sem `Peso (g)` no cadastro, o frete do Mercado Livre sai calculado com esse peso.
