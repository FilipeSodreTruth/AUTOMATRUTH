# Plano de integracao: contas conectadas Mercado Livre + Shopee

## Objetivo

Evoluir o projeto de uma central focada em curadoria para Mercado Livre e exportacao para Bling para uma central multi-marketplace por projeto, com as contas reais dos clientes conectadas.

A ideia nao e apenas conectar o Bling do cliente. O projeto deve tambem conectar as contas vendedoras de Mercado Livre e Shopee para acessar dados operacionais da conta, como vendas, anuncios, estoque, pedidos, perguntas, reputacao, taxas e informacoes especificas de performance.

## Pesquisa e referencias

Fontes consultadas:

- JoomPulse: https://joompulse.com/
- JoomPulse Chrome Extension: https://joompulse.com/chrome-extension
- Shopee Open Platform: https://open.shopee.com/
- Mercado Livre Developers: https://developers.mercadolivre.com.br/

Pelo material publico encontrado, a JoomPulse parece combinar autenticacao propria do produto com uma extensao de navegador para analisar dados visiveis nas paginas dos marketplaces. Nao encontrei evidencias publicas suficientes de que ela use OAuth/API oficial para acessar dados privados de contas seller, como pedidos e vendas internas.

Para este projeto, o caminho correto deve ser:

- Usar API oficial para dados privados da conta do cliente.
- Usar extensao apenas como apoio para dados publicos, concorrencia e captura visual quando a API nao cobrir.
- Evitar depender da sessao do navegador do cliente para dados sensiveis ou operacionais.

## Modelo de integracao desejado

### Bling por projeto

O Bling continua sendo a integracao de ERP/cadastro/exportacao por projeto. Ele serve para enviar ou sincronizar produtos, mas nao deve ser a unica fonte operacional da loja.

Estado atual do projeto:

- Ja existe `ProjectBlingApp`.
- Cada projeto pode cadastrar seu proprio app Bling.
- O fluxo OAuth do Bling ja esta no padrao correto para conta por projeto.

### Mercado Livre por projeto

O Mercado Livre hoje esta conectado como credencial global em `MlCredential`. Para o objetivo novo, isso precisa virar conta conectada por projeto.

A conta ML conectada deve permitir:

- Identificar o vendedor conectado.
- Ler dados da conta e perfil.
- Sincronizar anuncios ativos/pausados.
- Consultar estoque e preco.
- Consultar pedidos/vendas.
- Consultar perguntas e respostas.
- Consultar envios/logistica quando disponivel.
- Usar dados reais da conta na precificacao e na curadoria.

### Shopee por projeto

A Shopee deve ser integrada via Shopee Open Platform.

Pontos importantes:

- Exige cadastro no Shopee Open Platform.
- Exige app aprovado/configurado.
- Usa `partner_id` e `partner_key`.
- As chamadas usam assinatura HMAC-SHA256.
- A autorizacao e por loja/merchant, com `shop_id` ou `merchant_id`.
- Tokens devem ser armazenados por projeto.

A conta Shopee conectada deve permitir, conforme permissoes liberadas:

- Identificar a loja conectada.
- Ler produtos/anuncios.
- Ler variacoes/modelos.
- Consultar estoque e preco.
- Consultar pedidos/vendas.
- Consultar logistica/envios.
- Apoiar precificacao e curadoria com dados reais da loja.

## Arquitetura proposta

### Nova modelagem de contas conectadas

Criar uma modelagem unica para contas de marketplace por projeto, em vez de tratar cada marketplace como credencial global.

Modelo sugerido:

```prisma
model ProjectMarketplaceAccount {
  id           String   @id @default(cuid())
  projectId    String
  marketplace  String   // mercadolivre | shopee
  accountId    String?
  accountName  String?
  sellerId     String?
  shopId       String?
  merchantId   String?
  clientId     String?
  clientSecret String?
  partnerId    String?
  partnerKey   String?
  accessToken  String?
  refreshToken String?
  expiresAt    DateTime?
  scope        String?
  status       String   @default("configured")
  lastSyncAt   DateTime?
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
  project      Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@unique([projectId, marketplace])
  @@index([marketplace, accountId])
}
```

Observacao: tambem e possivel manter tabelas separadas por marketplace, como `ProjectMeliAccount` e `ProjectShopeeAccount`. A tabela unica facilita a UI e o painel de contas, mas exige campos opcionais.

### Clientes de API

Criar clientes separados por marketplace:

- `lib/meli-client.ts`
  - Migrar para receber `projectId`.
  - Buscar credencial da conta ML daquele projeto.
  - Manter refresh automatico e single-flight.
  - Manter retry, backoff, rate limit e logs.

- `lib/shopee-client.ts`
  - Implementar assinatura HMAC-SHA256.
  - Montar URL com `partner_id`, `timestamp`, `sign`, `access_token` e `shop_id` quando necessario.
  - Implementar troca de codigo por token.
  - Implementar refresh token.
  - Implementar status/check da loja.
  - Registrar chamadas em `WebhookLog` sem vazar segredos.

### Rotas de API internas

Adicionar rotas para contas conectadas:

- `GET /api/marketplaces/status`
- `POST /api/marketplaces/:marketplace/app`
- `GET /api/marketplaces/:marketplace/oauth/start`
- `GET /api/marketplaces/:marketplace/oauth/callback`
- `POST /api/marketplaces/:marketplace/disconnect`
- `POST /api/marketplaces/:marketplace/sync`

Ou, se for mais simples no inicio, criar rotas separadas:

- `GET /api/ml/oauth/start?projectId=...`
- `GET /api/ml/oauth/callback`
- `GET /api/ml/status?projectId=...`
- `GET /api/shopee/oauth/start?projectId=...`
- `GET /api/shopee/oauth/callback`
- `GET /api/shopee/status?projectId=...`

### UI

Criar um painel "Contas do projeto" com cards:

- Mercado Livre
- Shopee
- Bling

Cada card deve mostrar:

- Status: nao configurado, configurado, conectado, erro ou token expirado.
- Nome/ID da conta conectada.
- Data da ultima sincronizacao.
- Botoes: configurar, conectar, reconectar, testar conexao, desconectar.

O painel pode aparecer:

- No dashboard do projeto.
- Na pagina de configuracoes.
- No card do projeto dentro de `/projects`, como o Bling ja faz.

## Sincronizacao de dados

### Dados comuns

Criar tabelas/snapshots para dados sincronizados, sem misturar diretamente com `ProductReview`, que hoje representa a fila de curadoria/importacao.

Sugestoes:

- `MarketplaceListing`
- `MarketplaceOrder`
- `MarketplaceOrderItem`
- `MarketplaceQuestion`
- `MarketplaceSyncRun`

Campos comuns para `MarketplaceListing`:

- `projectId`
- `marketplace`
- `externalId`
- `title`
- `sku`
- `gtin`
- `status`
- `price`
- `stock`
- `permalink`
- `thumbnailUrl`
- `rawData`
- `syncedAt`

Campos comuns para `MarketplaceOrder`:

- `projectId`
- `marketplace`
- `externalId`
- `status`
- `buyerName`
- `totalAmount`
- `paidAt`
- `createdAtMarketplace`
- `rawData`
- `syncedAt`

### Fase 1: conexao e identidade

Implementar:

- Conta ML por projeto.
- Conta Shopee por projeto.
- Status/check de conexao.
- Tela de contas conectadas.
- Migracao da credencial ML global para projeto atual, quando possivel.

### Fase 2: catalogo/anuncios

Implementar:

- Sync manual de anuncios ML.
- Sync manual de produtos Shopee.
- Tela simples de anuncios sincronizados por marketplace.
- Relacao opcional entre `ProductReview` e `MarketplaceListing`.

### Fase 3: vendas e pedidos

Implementar:

- Sync manual de pedidos/vendas ML.
- Sync manual de pedidos/vendas Shopee.
- Snapshots por periodo.
- Dashboard com vendas por marketplace, ticket medio, itens vendidos e status.

### Fase 4: automacao e webhooks

Implementar:

- Jobs periodicos.
- Webhooks/notificacoes oficiais quando disponiveis.
- Historico de sync.
- Alertas de erro/token expirado.

## Uso na curadoria e precificacao

Com contas conectadas, a curadoria pode usar dados mais ricos:

- Detectar se o produto ja existe na conta do cliente.
- Comparar planilha com anuncio real.
- Evitar duplicidade de SKU.
- Usar preco e estoque reais.
- Usar vendas historicas para priorizar produtos.
- Separar oportunidades por marketplace.

Na precificacao:

- Mercado Livre continua com motor atual, mas usando a conta do projeto.
- Shopee ganha motor proprio.
- Taxas da Shopee devem ser confirmadas por API, Seller Center ou configuracao manual por projeto.
- Quando a taxa nao vier por API, salvar como estimativa e mostrar isso na UI.

## Papel da extensao estilo JoomPulse

A extensao pode ser util, mas deve ficar em um papel auxiliar.

Usar extensao para:

- Capturar concorrentes visiveis em paginas publicas.
- Ler trechos de paginas quando a API nao retorna dados suficientes.
- Apoiar pesquisa manual no Mercado Livre/Shopee.
- Validar visualmente anuncios e imagens.

Nao usar extensao para:

- Puxar vendas privadas.
- Puxar pedidos privados.
- Operar estoque ou preco.
- Depender da sessao logada do cliente para informacoes sensiveis.
- Substituir OAuth/API oficial.

## Cuidados de seguranca

- Nunca logar `access_token`, `refresh_token`, `client_secret` ou `partner_key`.
- Redigir segredos em `WebhookLog`.
- Guardar credenciais por projeto.
- Validar permissao do usuario antes de acessar conta conectada.
- Evitar usar credencial global para dados de clientes diferentes.
- Criar botao de desconectar/revogar localmente.
- Registrar erro de API sem expor payload sensivel.

## Testes e validacao

### Testes unitarios

- Assinatura Shopee HMAC-SHA256.
- Refresh token ML por projeto.
- Refresh token Shopee por projeto.
- Redaction de segredos.
- Parser de links Shopee.
- Parser de links Mercado Livre.

### Testes de integracao

- Status desconectado/conectado.
- OAuth ML por projeto.
- OAuth Shopee por projeto.
- Sync mockado de anuncios.
- Sync mockado de pedidos.
- Importacao atual sem regressao.
- Exportacao Bling sem regressao.

### Validacao manual

- Criar projeto teste.
- Conectar Bling.
- Conectar Mercado Livre.
- Conectar Shopee.
- Rodar teste de conexao em cada conta.
- Sincronizar anuncios.
- Sincronizar pedidos.
- Confirmar que dados aparecem separados por marketplace.
- Confirmar que o fluxo atual de importacao/curadoria continua funcionando.

## Decisoes adotadas

- A conta de marketplace deve ser por projeto, nao global.
- O Bling continua por projeto.
- Mercado Livre deve sair de `MlCredential` global para conta por projeto.
- Shopee deve entrar ja no modelo por projeto.
- Dados privados devem vir por API oficial.
- Extensao deve ser apoio, nao fonte principal de dados privados.
- A primeira implementacao deve focar em conexao, status e sincronizacao inicial, antes de publicar produtos ou operar pedidos automaticamente.

## Pendencias antes de implementar

- Confirmar se cada projeto representa sempre um cliente/loja.
- Confirmar se um projeto pode ter mais de uma conta por marketplace no futuro.
- Criar/validar app Shopee Open Platform.
- Confirmar permissoes liberadas pela Shopee para pedidos, produtos e logistica.
- Definir se o modelo sera tabela unica `ProjectMarketplaceAccount` ou tabelas separadas por marketplace.
- Definir se a migracao do ML global deve copiar a credencial existente para o projeto atual automaticamente ou exigir reconexao.
