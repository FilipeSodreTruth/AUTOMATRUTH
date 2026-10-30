# Plano de integração: Olist ERP (Tiny) como segundo ERP

## Objetivo

Adicionar a Olist como segunda plataforma de ERP ao lado do Bling, mantendo exatamente o mesmo fluxo já existente: o usuário cria/cura os cadastros (produtos) dentro do AUTOMATRUTH e depois envia DIRETAMENTE para o ERP do projeto — agora podendo ser Bling ou Olist.

## Contexto: o que é a "API da Olist"

O ERP da Olist é o antigo **Tiny ERP** (adquirido e rebatizado). A API relevante é a **Tiny API v3**:

- Base URL: `https://api.tiny.com.br/public-api/v3`
- Swagger oficial: `https://erp.tiny.com.br/public-api/v3/swagger/index.html` (spec em `swagger.json` no mesmo path)
- Autenticação: **OAuth 2.0 (authorization code)** via Keycloak da Tiny:
  - Authorize: `https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth`
  - Token: `https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/token`
- A API v2 (token simples) ainda existe mas está congelada — usar somente a v3.

A percepção do usuário está correta: o funcionamento é muito parecido com o Bling v3 (REST + OAuth2 + busca de produto por `codigo`/SKU + criação/atualização de produto com variações + movimentação de estoque).

## Diferenças importantes vs Bling (impactam o desenho)

### 1. O app OAuth é criado NA CONTA DO CLIENTE

No Bling temos dois modos: app próprio por projeto OU app único da empresa (`BLING_CLIENT_ID`/`SECRET` no env). Na Tiny/Olist, o aplicativo é criado **dentro da conta Tiny do cliente** (menu > configurações > aba geral > Aplicativos, máx. 5 apps por conta). Não há, publicamente, um modelo de "app único multi-tenant" como no Bling.

**Consequência:** o modo padrão da integração Olist é o equivalente ao modo `"own"` do Bling — cada projeto cadastra o `clientId`/`clientSecret` do app criado na conta Tiny do cliente. A UI de onboarding precisa instruir o cliente a:
1. Criar o aplicativo no Tiny com a nossa URL de redirect (`{APP_BASE_URL}/api/olist/oauth/callback`).
2. Colar `clientId` e `clientSecret` no painel do projeto.
3. Clicar em "Conectar" para autorizar via OAuth.

### 2. Vida curta dos tokens (Keycloak)

Relatos da comunidade indicam access_token de ~4h e **refresh_token de ~24h com rotação a cada uso**. ⚠️ A confirmar na prática no primeiro sandbox (ler `expires_in` e `refresh_expires_in` da resposta do token).

**Consequência:** diferente do Bling (refresh de longa duração), se ninguém usar a integração por mais de ~1 dia o refresh token expira e a conexão cai. Mitigação obrigatória:
- **Job keep-alive**: cron (Vercel Cron ou script em `scripts/`) que a cada ~6–12h percorre todos os `ProjectOlistApp` conectados e faz refresh, persistindo o novo par access/refresh.
- UI de status precisa detectar "token expirado — reconectar" e oferecer botão de reconexão.
- Como o refresh token rotaciona, o single-flight por projeto (padrão já usado em `bling-client.ts`/`meli-client.ts`) é ainda mais crítico: dois refreshes concorrentes com o mesmo refresh token invalidam a sessão.

### 3. Rate limit por plano do cliente

Limites por minuto conforme o plano Tiny do cliente: 60 req/min (30 escrita) no plano básico, 120 (60 escrita) e 240 (100 escrita) nos maiores.

**Consequência:** o modelo atual de envio (loop client-side, 1 produto por requisição, sequencial — `BlingApiExportButton`) já respeita isso naturalmente. Manter tratamento de HTTP 429 com `Retry-After`/backoff no cliente HTTP (mesmo padrão do `blingFetch`).

### 4. Peculiaridades do payload de produto

No schema `CriarProdutoRequestModel` da v3:

- **`descricao` é o NOME do produto** (herança do Tiny). A descrição longa vai em `descricaoComplementar`. Erro clássico de integração — atenção no mapeamento.
- **Imagens** são sincronizadas pelo endpoint `PUT /produtos/{id}/anexos`, com `[{ url, externo: false }]` e URLs públicas para o Tiny baixar. O corpo de criação/atualização do produto não basta para persistir as imagens.
- **Fotos das variações** usam o ID de cada variação nesse mesmo endpoint. Após criar/atualizar o pai, consultar suas variações e identificar cada uma por SKU exato e único. Fotos próprias têm prioridade sobre as aprovadas da IA; não enviar as pendentes. Sem links, manter os anexos existentes. Falhas de consulta/envio ou correspondências ambíguas retornam aviso na exportação. Para corrigir cadastros já enviados sem fotos, reexportar com a opção **atualizar** após publicar a correção.
- **`marca` e `categoria` são objetos por ID** (`{ id }`), não strings como no Bling. É preciso resolver a marca via `GET /marcas` e criá-la via `POST /marcas` se não existir (cache por projeto recomendado). Categoria: opcional na fase 1 (deixar sem categoria ou mapear depois).
- **SEO nativo**: `seo.titulo`, `seo.descricao`, `seo.keywords`, `seo.linkVideo`, `seo.slug` — encaixa perfeitamente com o conteúdo de `aiGenerations` (titleSeo etc.).
- **`tipo`**: `"S"` (simples), `"V"` (com variações), `"K"` kit, `"F"` fabricado, `"M"` matéria-prima. Equivalente ao `formato` do Bling.
- **Variações inline** no POST: `variacoes: [{ sku, gtin, precos, estoque: { inicial }, grade: [{ chave, valor }] }]`. A `grade` chave/valor substitui o formato `"Atributo:Valor"` do Bling.
- **Grade do pai no POST**: quando `tipo: "V"`, enviar também `grade: ["Modelo"]` (ou as outras chaves presentes nas variações). Essa lista de strings é obrigatória em `CriarProdutoRequestModel`; a grade de cada variação continua sendo chave/valor. Não enviar a definição do pai no PUT de atualização.
- **A resposta do `POST /produtos` retorna os IDs do pai e de cada variação** (`CriarProdutoComVariacoesResponseModel`) — melhor que o Bling, dispensa a reconciliação `attachVariationIds` no create. No update, variações têm endpoints próprios (`POST/PUT /produtos/{id}/variacoes[/{idVariacao}]`).
- **Estoque**: pode ir inline no create (`estoque.inicial` / `variacoes[].estoque.inicial`) — mais simples que o fluxo do Bling. Para update, `POST /estoque/{idProduto}` com `{ deposito: { id }, tipo: "B", quantidade }` (B = balanço; depósitos via `GET /depositos`).
- Demais campos com correspondência direta: `sku` (= `codigo` do Bling), `gtin`, `ncm`, `unidade`, `precos.preco/precoPromocional/precoCusto`, `dimensoes.{largura,altura,comprimento,pesoLiquido,pesoBruto}` (Bling usa `profundidade`; Tiny usa `comprimento`).
- Busca por SKU: `GET /produtos?codigo=<sku>` — idêntico ao Bling. Também aceita `gtin`, `nome`, `situacao`, paginação `limit/offset`.
- Erros: `ErrorDTO { mensagem, detalhes }` — parser mais simples que a árvore recursiva do Bling.

## Mapeamento de campos (interno → Bling → Olist)

| Interno (`ProductReview` + planilha + IA) | Bling v3 | Olist/Tiny v3 |
|---|---|---|
| `aiGenerations[0].titleSeo` \|\| `originalName` | `nome` | `descricao` |
| `sku` \|\| planilha "Código SKU" | `codigo` | `sku` |
| `price` \|\| planilha "Preço" | `preco` | `precos.preco` |
| `gtin` \|\| planilha GTIN | `gtin` | `gtin` |
| `ncm` \|\| planilha NCM | `tributacao.ncm` | `ncm` |
| `brand` \|\| planilha "Marca do produto" | `marca` (string) | `marca.id` (resolver/criar via `/marcas`) |
| descrição HTML da IA | `descricaoCurta` + `descricaoComplementar` | `descricaoComplementar` (+ `seo.descricao` texto puro) |
| pesos/dimensões da planilha | `pesoLiquido/pesoBruto`, `dimensoes.{largura,altura,profundidade}` | `dimensoes.{pesoLiquido,pesoBruto,largura,altura,comprimento}` |
| imagens (`ownImages` \|\| aprovadas) | `midia.imagens.imagensURL[{link}]` | `anexos[{url, externo:true}]` |
| formato simples/variações | `formato: "S"/"V"` | `tipo: "S"/"V"` |
| variação "Atributo:Valor" | `variacao.nome` | `grade: [{chave, valor}]` |
| estoque | `POST /estoques` pós-create | `estoque.inicial` inline (create) / `POST /estoque/{id}` (update) |

## Arquitetura proposta (espelhar o padrão Bling)

O projeto já tem o padrão consolidado (`bling-client.ts` espelha `meli-client.ts`). A integração Olist segue o mesmo formato — duplicação disciplinada com helpers comuns extraídos, sem criar uma abstração genérica de ERP agora.

### Banco (Prisma)

```prisma
model ProjectOlistApp {
  id           String    @id @default(cuid())
  projectId    String    @unique
  clientId     String?
  clientSecret String?
  accessToken  String?
  refreshToken String?
  expiresAt    DateTime?
  refreshTokenExpiresAt DateTime?   // novo vs Bling: refresh curto do Keycloak
  scope        String?
  accountName  String?
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt
  project      Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)
}
```

Em `ProductReview` (espelhando os campos Bling da migração `20260627190000_product_bling_export`):
- `olistExportedAt DateTime?`
- `olistProductId String?`
- `olistExportAction String?`

`ExportStatus.target` já é string — passa a aceitar `"olist"`. `Setting.defaultExportTarget` idem.

### Código (`lib/`)

1. **`lib/olist-client.ts`** — espelho de `bling-client.ts`:
   - Constantes de URL (authorize/token Keycloak + base `public-api/v3`).
   - `getOlistCredentials(projectId)` — somente modo "app do projeto" (sem modo empresa).
   - `buildOlistAuthorizationUrl`, `exchangeOlistAuthorizationCode`, `refreshAccessToken` (persistindo o NOVO refresh token a cada refresh — rotação), single-flight por projeto.
   - `getOlistAccessToken(projectId)` com margem de 2 min.
   - `olistFetch<T>(path, options, projectId)` — retry/backoff, 429/`Retry-After`, ≥500, logs em `WebhookLog` com `redactTokens`.
   - `getOlistConnectionStatus(projectId)` — incluir estado `refresh_expired` (reconectar).
   - `fetchOlistAccountName` via `GET /info`.

2. **`lib/olist-products.ts`** — espelho de `bling-products.ts`:
   - `findOlistProductIdByCode(sku, projectId)` → `GET /produtos?codigo=`.
   - `resolveOlistBrandId(nome, projectId)` → `GET /marcas` (+ `POST /marcas`), com cache em memória por projeto.
   - `upsertOlistProduct(payload, mode, projectId)` → `POST /produtos` / `PUT /produtos/{id}` (update de variações via endpoints próprios).
   - `setOlistStock(...)` → `POST /estoque/{id}` `{ tipo: "B" }` (best-effort, como no Bling).
   - Parser de `ErrorDTO`.

3. **`lib/olist-api-export.ts`** — espelho de `bling-api-export.ts`:
   - `OlistProductPayload` + `buildOlistProductPayload(parent, variations)`.
   - **Refatoração prévia:** extrair de `bling-api-export.ts` os helpers neutros (`sharedFields`, `brNumber`, `approvedImageLinks`, `normalizeDescriptionHtml`, resolução título/SKU/preço/GTIN a partir de `ProductReview`+planilha+IA) para um módulo comum, ex. `lib/erp-export-shared.ts`. Os dois builders consomem os mesmos dados e só divergem na forma do payload.

### Rotas (`app/api/`)

Espelhando as rotas Bling:
- `app/api/olist/status/route.ts`
- `app/api/olist/app/route.ts` (POST salva clientId/secret; DELETE desconecta)
- `app/api/olist/oauth/start/route.ts` (state = projectId)
- `app/api/olist/oauth/callback/route.ts`
- `app/api/export/olist-api/route.ts` (GET lista exportáveis + status; POST exporta 1 produto; `finalize` grava `ExportRecord`)
- `app/api/cron/olist-token-refresh/route.ts` (keep-alive — ver abaixo)

### UI (`components/`)

- `OlistProjectPanel.tsx` — espelho de `BlingProjectPanel.tsx`, com instruções de criação do app no Tiny. Aparece lado a lado com o card Bling em settings/dashboard/projects.
- `OlistApiExportButton.tsx` — espelho de `BlingApiExportButton.tsx` (loop sequencial client-side, progresso, parar, modos update/skip/create).
- Alternativa (avaliar na implementação): generalizar os dois componentes com prop `erp: "bling" | "olist"` se a duplicação ficar grande — os endpoints e textos são a única diferença real.

### Envs

- `APP_BASE_URL` já cobre o redirect (`/api/olist/oauth/callback`).
- `OLIST_REDIRECT_URI` (opcional, override).
- `CRON_SECRET` para proteger a rota de keep-alive.
- Não há `OLIST_CLIENT_ID/SECRET` globais (sem modo empresa).

### Keep-alive de tokens (novo vs Bling)

Vercel Cron (ex.: a cada 6h) chamando `app/api/cron/olist-token-refresh`:
1. Busca todos `ProjectOlistApp` com `refreshToken` não nulo.
2. Para cada um, tenta refresh (respeitando single-flight) e persiste o novo par.
3. Falhou com `invalid_grant` → marca conexão como expirada (limpa tokens, mantém clientId/secret) e loga em `WebhookLog` para o painel exibir "reconectar".

## Fases de implementação

### Fase 1 — Conexão e identidade
- Migração Prisma (`ProjectOlistApp` + campos em `ProductReview`).
- `lib/olist-client.ts` completo (OAuth, refresh com rotação, olistFetch, status, logs).
- Rotas `api/olist/{status,app,oauth/*}`.
- `OlistProjectPanel` nos mesmos lugares do painel Bling.
- Validar num projeto de teste com conta Tiny real: conectar, ler `GET /info`, medir `expires_in`/`refresh_expires_in` reais.

### Fase 2 — Exportação de produtos
- Extração dos helpers comuns de `bling-api-export.ts` (sem mudança de comportamento — exportação Bling não pode regredir).
- `lib/olist-api-export.ts` + `lib/olist-products.ts`.
- Rota `api/export/olist-api` + `OlistApiExportButton`.
- Gravação de `olistExportedAt/olistProductId/olistExportAction`, `ExportRecord`, `WebhookLog` de erros (`olist_export_error`).
- Testar: produto simples, produto com variações (create e update), imagens, marca nova, estoque inicial.

### Fase 3 — Robustez e operação
- Cron keep-alive de tokens + estado "reconectar" na UI.
- Tratamento fino de 429 conforme plano do cliente.
- (Opcional) Export CSV no layout de importação da Tiny, espelhando `bling-export.ts`, como fallback manual.
- Testes unitários: builder de payload Olist (nome→descricao, grade, anexos), rotação de refresh token, parser de erros; integração mockada do fluxo OAuth.

## Riscos e pendências

1. **Confirmar na prática** as durações de token (`expires_in`/`refresh_expires_in`) e a rotação do refresh token — todo o desenho do keep-alive depende disso.
2. **Confirmar se `descricao` é obrigatório** e o comportamento de update de variações (o swagger não marca `required`).
3. **Verificar se existe programa de parceiros Olist** que permita app único multi-tenant (reduziria o atrito de onboarding). Por padrão, plano assume app criado na conta do cliente.
4. **GTIN/validações fiscais**: a Tiny pode validar NCM/GTIN de forma diferente do Bling — mapear mensagens de erro reais na fase 2.
5. Produto pode ser exportado para os DOIS ERPs no mesmo projeto? O modelo com campos separados (`blingProductId` / `olistProductId`) permite; a UI deve deixar claro qual ERP está conectado/ativo (usar `Setting.defaultExportTarget` se preciso escolher).

## Fontes

- Swagger oficial Tiny v3: https://erp.tiny.com.br/public-api/v3/swagger/index.html
- Criação de aplicativos API v3 (client_id/secret, redirect, limites por plano): https://ajuda.olist.com/hubs-e-plataformas-via-api/aplicativos-api-v3-configuracoes-e-utilizacao
- Portal de docs da API Tiny/Olist: https://tiny.com.br/api-docs/api
- URLs OAuth (Keycloak accounts.tiny.com.br): https://socket.dev/npm/package/n8n-nodes-tiny-erp-v3
- Referência de pedidos da API Olist ERP: https://api-docs.erp.olist.com/api-reference/pedidos/criar-pedido
