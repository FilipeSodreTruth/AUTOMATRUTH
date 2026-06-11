# Handoff - Central de Curadoria e Precificacao Mercado Livre

Data: 2026-06-11 (substitui o handoff de 2026-06-10)

## Contexto

Aplicacao Next.js/Prisma para curadoria e precificacao de produtos usando dados do Mercado Livre, planilhas e revisao humana. Nesta sessao o app saiu de "local + n8n como proxy" para "producao com OAuth proprio".

## Estado Atual (producao)

- **URL**: https://automatruth-automatruth.wflubn.easypanel.host
- **Infra**: EasyPanel no VPS 31.97.29.83 (mesmo do n8n/chatwoot), projeto `automatruth`, build via Dockerfile
- **GitHub**: https://github.com/FilipeSodreTruth/AUTOMATRUTH (branch `main`)
- **Banco**: SQLite em volume persistente `/data` (`DATABASE_URL=file:/data/prod.db`); migracoes rodam automaticamente no boot (CMD do Dockerfile: `prisma migrate deploy && npm run start`)
- **OAuth ML**: conectado com a conta vendedora **MEGAAR** (user 3260845918), escopos `read` + `offline_access`; refresh automatico
- **App ML (DevCenter)**: ID 6759517410771026, redirect URI `https://automatruth-automatruth.wflubn.easypanel.host/api/ml/oauth/callback`

### Como publicar mudancas

```bash
git add -A && git commit -m "..." && git push
# depois: EasyPanel -> servico automatruth -> Implantar
# (verificar se Auto Deploy foi ativado; se sim, o push basta)
```

Validar TypeScript antes: `npx tsc --noEmit`.

## Decisoes Principais (com evidencia)

### Diagnostico real dos endpoints (rota /api/ml/diagnostics)

Testado em 2026-06-11 com token OAuth valido:

- `/sites/MLB/search` -> **403 forbidden mesmo autenticado**. O ML nao libera busca de anuncios para apps novos. NAO construir nada sobre esse endpoint sem a permissao (pedido em andamento, ver Pendencias).
- `/products/search` (catalogo) -> 200, mas ranking ruim para termos genericos (retorna autopecas para "acabamento ar condicionado"). Exige validacao pos-busca.
- `/products/{id}/items` -> 200 autenticado; **404 "No winners found" = produto de catalogo sem anuncios ativos** (tratado como vazio, nao erro).
- `domain_discovery` e `listing_prices` -> funcionam.

### Arquitetura de busca de concorrentes

1. **Catalogo via API** (automatico): `domain_discovery` -> `products/search` (GTIN exato quando ha; nome + variantes genericas) -> ranking com validacao de titulo + **penalidade de conflito de marca** -> `products/{id}/items` (ate 50 vendedores).
2. **Anuncios reais via extensao Chrome em modo lote** (semiautomatico): para produtos nichados sem catalogo. O navegador do usuario e a unica "credencial" que o ML nao bloqueia.
3. n8n ficou apenas como **fallback legado** da precificacao (usado so se o token OAuth nao existir) e como caminho atual da **curadoria** (ainda nao migrada).

## Arquivos Importantes (novos/alterados nesta sessao)

### Cliente ML e OAuth

- `lib/meli-client.ts`
  - `meliFetch`/`meliFetchCached`: fila com max 2 requisicoes simultaneas, retry com backoff em 429/5xx (respeita Retry-After), cache em memoria p/ categoria e taxas, auditoria em `WebhookLog` (type `ml_api`);
  - tokens em `MlCredential` (tabela), refresh single-flight (refresh token do ML e de uso unico).
- `app/api/ml/oauth/start|callback/route.ts`: fluxo de autorizacao.
- `app/api/ml/status/route.ts`: estado da conexao + teste do token.
- `app/api/ml/diagnostics/route.ts`: bateria de testes dos endpoints (`?q=...&gtin=...`).

### Precificacao

- `lib/pricing-engine.ts`
  - `executeMlLookup`: executa as requests direto na API ML (fallback webhook n8n);
  - variantes de busca genericas por tokens (removidos os hacks hardcoded por produto);
  - `brandMatchAdjustment`: conflito de marca derruba o candidato de catalogo;
  - 404 "No winners" -> resultado vazio; concorrentes ate 50 por catalogo.
- `app/api/pricing/process/route.ts`: nao exige mais webhook; grava `TrackedProduct` + `PriceSnapshot` a cada run.
- `app/api/pricing/competitors/queue/route.ts`: fila p/ busca em lote (`?mode=pending|all`).
- `components/PricingBatchBrowserSearch.tsx`: botao "Buscar no navegador (pendentes)" na pagina de precificacao.
- `components/PricingImportForm.tsx`: recarrega a pagina ao concluir a rodada (corrige "Ultima rodada" vazia).

### Extensao Chrome (v1.1.0 - modo lote)

- `tools/ml-pricing-extension/` (`manifest.json` com permissao `storage`, `content.js` reescrito)
- Fluxo: botao no app monta a fila -> abre 1 aba -> a extensao percorre os produtos sozinha (banner de progresso + botao Parar), captura os anuncios da busca real e envia para `/api/pricing/competitors/browser-search` -> concorrentes entram como `pending` no modal de revisao.
- Estado da fila em `chrome.storage.local` (sobrevive a navegacao lista.mercadolivre <-> www.mercadolivre).
- Apos editar os arquivos, recarregar em `chrome://extensions`.

## Prisma (novas tabelas)

- `MlCredential`: tokens OAuth (id fixo "default").
- `TrackedProduct`: vinculo persistente SKU/produto <-> `catalogProductId` (chave `key` = sku ou nome normalizado).
- `PriceSnapshot`: serie temporal de precos por concorrente (preco, seller, frete, capturedAt; index por produto+data). Gravado a cada run de precificacao. **Ainda nao ha UI para consultar o historico.**

Migracoes novas: `20260611182252_ml_credentials`, `20260611190358_price_history_tracked_products`.

## Variaveis de ambiente (EasyPanel, aba Ambiente)

```env
DATABASE_URL=file:/data/prod.db
APP_BASE_URL=https://automatruth-automatruth.wflubn.easypanel.host
ML_CLIENT_ID=6759517410771026
ML_CLIENT_SECRET=(chave secreta do DevCenter)
N8N_WEBHOOK_ML_LOOKUP_URL=https://n8n-n8n.wflubn.easypanel.host/webhook/ml-lookup
N8N_WEBHOOK_PRICING_URL=https://n8n-n8n.wflubn.easypanel.host/webhook/ml-pricing-lookup
AI_API_KEY=... / AI_BASE_URL=https://openrouter.ai/api/v1 / AI_MODEL=google/gemini-2.5-flash
```

Volume obrigatorio: `automatruth-data` montado em `/data` (sem ele o banco zera a cada deploy). Porta interna: 3000.

## Fluxo operacional de precificacao

1. Importar planilha na pagina Precificacao -> "Precificar N linhas".
2. Pipeline automatico preenche categoria, taxa ML, preco sugerido e concorrentes de catalogo (suspeitos ficam fora da media).
3. Pagina recarrega; clicar **"Buscar no navegador (pendentes)"** -> extensao captura anuncios reais dos produtos sem concorrente valido.
4. Recarregar e revisar em "Revisar concorrentes (N)" -> selecionar corretos -> "Salvar e recalcular".

## Problemas Conhecidos / Pendencias

1. **Teste do modo lote da extensao ainda nao confirmado pelo usuario** (implementado em 2026-06-11; rodada com 6 produtos pendentes pronta para teste).
2. **Pedido de permissao ao ML** para `/sites/MLB/search`: texto pronto (na conversa de 2026-06-11), falta enviar pelo DevCenter. Se aprovado, ligar o endpoint no pipeline (o cliente ja suporta).
3. **Curadoria (`lib/curation-engine.ts`) ainda usa n8n** como proxy; migrar para `meliFetch` (mesmo padrao do pricing-engine).
4. **Repo GitHub publico e no usuario pessoal** (`FilipeSodreTruth`); recomendado tornar privado e/ou transferir para a organizacao da empresa (Settings -> Transfer; depois `git remote set-url`). HANDOFF antigo expunha URL de webhook n8n sem autenticacao.
5. **Historico de precos sem UI** (`PriceSnapshot` ja grava; falta tela/graficos).
6. Fase 4 parcial: estados de vazio mais claros nas telas, falha por request com warnings.
7. Preco sugerido continua sendo "minimo com margem"; estrategias por media concorrente seguem pendentes (item antigo).
8. Frete gratis automatico por tarifa real do ML segue pendente (aproximacao atual: `listing_prices` + tabela manual por peso).

## Comandos Uteis

```bash
PORT=3001 npm run dev          # rodar local
npx tsc --noEmit               # validar TypeScript
npx prisma migrate dev --name x
curl https://automatruth-automatruth.wflubn.easypanel.host/api/ml/status        # conexao ML
curl ".../api/ml/diagnostics?q=produto&gtin=789..."                              # testar endpoints
```
