# Precificação multicanal e carrinho multiloja Bling — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar precificação Shopee ao lado do Mercado Livre, aprovação obrigatória por produto-pai e publicação segura do mesmo preço em todos os vínculos das variações no carrinho multiloja Bling, sempre zerando o preço promocional.

**Architecture:** O cálculo Shopee fica em um módulo puro e versionado; configurações e aprovações são persistidas por projeto e marketplace. A publicação é dividida em prévia persistida e envio, relê os vínculos antes de escrever e usa um cliente Bling isolado que preserva o vínculo, altera `preco` e força `precoPromocional: 0`.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript 5.7, Prisma 5/PostgreSQL, Vitest 2, API Bling v3 e Playwright conectado a Chrome visível para validação operacional.

## Global Constraints

- A página usa abas `Mercado Livre` e `Shopee`; a aba Mercado Livre mantém o comportamento atual.
- O tipo Shopee padrão por projeto é `cnpj`; valores aceitos: `cnpj`, `cpf_under_450`, `cpf_over_450`.
- Somente uma aprovação atual, válida e explicitamente confirmada pode ser publicada por produto-pai e marketplace.
- Variações não possuem preço próprio: todas recebem o preço aprovado do pai.
- Não criar vínculos Bling, não alterar o preço geral do produto e não sincronizar diretamente com marketplaces.
- Todo PUT em carrinho multiloja deve definir `precoPromocional: 0`, mesmo quando `preco` já está correto.
- Usar centavos inteiros para novos valores monetários persistidos e calculados.
- Processar lotes Bling com concorrência máxima 2 e resultado individual; uma falha não interrompe os demais itens.
- Preservar `HANDOFF-EASYPANEL-2026-07-26.md` sem adicionar, editar ou commitar.
- A validação operacional com Playwright usa o Chrome visível existente e não fecha o navegador.

---

## Mapa de arquivos

### Novos

- `lib/shopee-pricing.ts` — política Shopee versionada e cálculo puro.
- `lib/marketplace-pricing.ts` — tipos comuns, centavos, hash e validação de aprovação.
- `lib/bling-product-stores.ts` — leitura de lojas/vínculos e PUT seguro do carrinho.
- `lib/bling-price-publish.ts` — montagem da prévia, conflito otimista e execução limitada do lote.
- `components/PricingMarketplaceTabs.tsx` — navegação entre canais.
- `components/ShopeePricingPanel.tsx` — regras da rodada Shopee.
- `components/ShopeePricingTable.tsx` — simulação, detalhamento e aprovação.
- `components/BlingPricePublisher.tsx` — loja, prévia, confirmação e resultado.
- `app/api/projects/[id]/marketplace-config/route.ts` — leitura das configurações.
- `app/api/projects/[id]/marketplace-config/[marketplace]/route.ts` — atualização validada.
- `app/api/projects/[id]/bling-stores/route.ts` — lojas disponíveis na conta Bling.
- `app/api/projects/[id]/generate-shopee-prices/route.ts` — rodada Shopee.
- `app/api/pricing/approvals/route.ts` — criar/substituir aprovação atual.
- `app/api/pricing/approvals/[id]/route.ts` — retirar aprovação.
- `app/api/projects/[id]/bling-prices/preview/route.ts` — prévia persistida.
- `app/api/projects/[id]/bling-prices/push/route.ts` — execução de uma prévia válida.
- `tests/shopee-pricing.test.ts`
- `tests/marketplace-pricing-schema.test.ts`
- `tests/marketplace-config-route.test.ts`
- `tests/generate-shopee-prices-route.test.ts`
- `tests/pricing-approval-route.test.ts`
- `tests/bling-product-stores.test.ts`
- `tests/bling-price-preview-route.test.ts`
- `tests/bling-price-push-route.test.ts`
- `tests/pricing-marketplace-ui.test.ts`
- `prisma/migrations/20260727180000_multimarketplace_pricing_bling/migration.sql`

### Modificados

- `prisma/schema.prisma` — configuração, aprovação, auditoria e identificação do marketplace da rodada.
- `app/precificacao/page.tsx` — seleção do marketplace e dados específicos da aba.
- `components/PricingDecisionTable.tsx` — adicionar seleção/aprovação/publicação ML sem mudar o cálculo atual.
- `lib/bling-client.ts` — nenhuma regra de produto; apenas reutilização pelo novo cliente.

---

### Task 1: Persistência multicanal, aprovação e auditoria

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260727180000_multimarketplace_pricing_bling/migration.sql`
- Create: `tests/marketplace-pricing-schema.test.ts`

**Interfaces:**
- Produces: modelos Prisma `ProjectMarketplaceConfig`, `MarketplacePriceApproval`, `BlingPricePushBatch`, `BlingPricePushItem`.
- Produces: `PricingRun.marketplace`, `PricingRun.policyVersion` e `PricingRun.sellerType`.
- Consumes: relações existentes `Project`, `ProductReview`, `PricingProductResult` e `User`.

- [ ] **Step 1: Escrever o teste de schema que falha**

Criar um teste que leia `prisma/schema.prisma` e a migration e exija:

```ts
expect(schema).toContain("model ProjectMarketplaceConfig");
expect(schema).toContain("@@unique([projectId, marketplace])");
expect(schema).toContain("model MarketplacePriceApproval");
expect(schema).toContain("@@unique([projectId, productReviewId, marketplace])");
expect(schema).toContain("approvedPriceCents Int");
expect(schema).toContain("model BlingPricePushBatch");
expect(schema).toContain("model BlingPricePushItem");
expect(schema).toContain('marketplace String @default("mercado_livre")');
expect(migration).toContain('DEFAULT \\'mercado_livre\\'');
```

- [ ] **Step 2: Executar o teste e confirmar falha**

Run: `npx vitest run tests/marketplace-pricing-schema.test.ts`

Expected: FAIL porque os modelos e a migration ainda não existem.

- [ ] **Step 3: Adicionar os modelos e relações**

Usar estes campos estáveis:

```prisma
model ProjectMarketplaceConfig {
  id            String   @id @default(cuid())
  projectId     String
  marketplace   String
  blingStoreId  String?
  blingStoreName String?
  sellerType    String?  @default("cnpj")
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  project       Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@unique([projectId, marketplace])
  @@index([projectId])
}

model MarketplacePriceApproval {
  id                     String   @id @default(cuid())
  projectId              String
  productReviewId        String
  pricingProductResultId String?
  pricingListingScenarioId String?
  marketplace            String
  approvedPriceCents     Int
  inputHash              String
  policyVersion          String
  calculationSnapshot    String
  status                 String   @default("approved")
  approvedById           String
  approvedAt             DateTime @default(now())
  invalidatedAt          DateTime?
  createdAt              DateTime @default(now())
  updatedAt              DateTime @updatedAt

  @@unique([projectId, productReviewId, marketplace])
  @@index([projectId, marketplace, status])
}
```

Adicionar relações explícitas para projeto, pai, resultado e aprovador. Nos modelos de auditoria, persistir valores anteriores e enviados em centavos, `blingProductId`, `blingProductStoreId`, `status`, `httpStatus`, `errorMessage`, `previewedAt`, `attemptedAt` e `confirmedAt`. O lote deve conter `expiresAt` e status `preview`, `processing`, `partial`, `success`, `failed` ou `expired`.

- [ ] **Step 4: Criar migration aditiva**

A migration deve:

- adicionar as três colunas de `PricingRun`, com `marketplace` default `mercado_livre`;
- criar as quatro tabelas e índices;
- adicionar FKs com `ON DELETE CASCADE` para projeto/lote e `SET NULL` para referências históricas que podem desaparecer;
- não alterar nem remover colunas atuais.

- [ ] **Step 5: Validar Prisma e testes**

Run: `npx prisma validate`

Expected: `The schema at prisma/schema.prisma is valid`

Run: `npx prisma generate`

Expected: geração concluída.

Run: `npx vitest run tests/marketplace-pricing-schema.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/20260727180000_multimarketplace_pricing_bling/migration.sql tests/marketplace-pricing-schema.test.ts
git commit -m "feat(pricing): persistir canais aprovacoes e envios"
```

---

### Task 2: Motor Shopee 2026 em centavos

**Files:**
- Create: `lib/shopee-pricing.ts`
- Create: `lib/marketplace-pricing.ts`
- Create: `tests/shopee-pricing.test.ts`

**Interfaces:**
- Produces: `type ShopeeSellerType = "cnpj" | "cpf_under_450" | "cpf_over_450"`.
- Produces: `calculateShopeeFees(input: ShopeeFeeInput): ShopeeFeeBreakdown`.
- Produces: `evaluateShopeePrice(input: ShopeeScenarioInput): ShopeeScenario`.
- Produces: `findMinimumShopeePrice(input: ShopeeTargetInput): ShopeeScenario`.
- Produces: `SHOPEE_POLICY_VERSION = "shopee-br-2026-03"`.

- [ ] **Step 1: Escrever testes de fronteira e fórmulas**

Cobrir pelo menos:

```ts
expect(calculateShopeeFees({ priceCents: 799, sellerType: "cnpj" }))
  .toMatchObject({ percentBps: 2000, fixedFeeCents: 400 });
expect(calculateShopeeFees({ priceCents: 800, sellerType: "cnpj" }))
  .toMatchObject({ percentBps: 2000, fixedFeeCents: 400 });
expect(calculateShopeeFees({ priceCents: 8000, sellerType: "cnpj" }))
  .toMatchObject({ percentBps: 1400, fixedFeeCents: 1600 });
expect(calculateShopeeFees({ priceCents: 10000, sellerType: "cnpj" }))
  .toMatchObject({ percentBps: 1400, fixedFeeCents: 2000 });
expect(calculateShopeeFees({ priceCents: 20000, sellerType: "cnpj" }))
  .toMatchObject({ percentBps: 1400, fixedFeeCents: 2600 });
expect(calculateShopeeFees({ priceCents: 1000, sellerType: "cpf_over_450" }).cpfExtraCents)
  .toBe(250);
```

Para R$ 7,99, o adicional CNPJ esperado é metade arredondada para centavos, não R$ 4,00. Testar ainda R$ 79,99, R$ 99,99, R$ 199,99, R$ 499,99 e R$ 500,00.

- [ ] **Step 2: Executar e confirmar falha**

Run: `npx vitest run tests/shopee-pricing.test.ts`

Expected: FAIL por módulos ausentes.

- [ ] **Step 3: Implementar os tipos e tarifas puras**

Usar bases points e centavos:

```ts
export const SHOPEE_POLICY_VERSION = "shopee-br-2026-03";

export type ShopeeFeeBreakdown = {
  percentBps: number;
  percentFeeCents: number;
  fixedFeeCents: number;
  cpfExtraCents: number;
  totalFeeCents: number;
  pixSubsidyBps: number;
};
```

Regras:

```text
P < 800: percentual 20%; fixo = round(P / 2)
800 <= P < 8000: 20% + 400
8000 <= P < 10000: 14% + 1600
10000 <= P < 20000: 14% + 2000
P >= 20000: 14% + 2600
CPF acima de 450: extra = min(300, round(P / 4))
```

`cpf_under_450` não acrescenta taxa.

- [ ] **Step 4: Implementar cenário e busca do preço**

`evaluateShopeePrice` retorna custo, taxas, líquido, lucro e margem em basis points. `findMinimumShopeePrice` faz busca binária em centavos e depois varredura curta ao redor da resposta para garantir o menor centavo que atinge a margem mesmo ao atravessar faixas.

- [ ] **Step 5: Testar margem, Pix e arredondamento**

Adicionar assertions de que:

- Pix não reduz `netReceivableCents`;
- R$ 100 gera comissão de R$ 34;
- preço recomendado atinge a margem solicitada;
- um centavo abaixo não atinge;
- custo maior que preço produz margem negativa, sem `NaN`.

Run: `npx vitest run tests/shopee-pricing.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/shopee-pricing.ts lib/marketplace-pricing.ts tests/shopee-pricing.test.ts
git commit -m "feat(pricing): calcular tarifas Shopee 2026"
```

---

### Task 3: Configuração do canal e descoberta das lojas Bling

**Files:**
- Create: `app/api/projects/[id]/marketplace-config/route.ts`
- Create: `app/api/projects/[id]/marketplace-config/[marketplace]/route.ts`
- Create: `app/api/projects/[id]/bling-stores/route.ts`
- Create: `tests/marketplace-config-route.test.ts`
- Create: `lib/bling-product-stores.ts`

**Interfaces:**
- Produces: `listBlingSalesChannels(projectId: string): Promise<BlingSalesChannel[]>`.
- Produces: `type BlingSalesChannel = { id: string; descricao: string; tipo: string; situacao: 1 | 2 }`.
- Consumes: `blingFetch`, `getSessionUser`, `canAccessProject`.

- [ ] **Step 1: Escrever testes de autorização e validação**

Testar 401 sem sessão, 403 sem acesso, 400 para marketplace desconhecido, 400 para seller type desconhecido e sucesso para:

```json
{
  "marketplace": "shopee",
  "blingStoreId": "123",
  "blingStoreName": "Shopee",
  "sellerType": "cnpj"
}
```

Exigir que o ID salvo exista na resposta atual de lojas do Bling.

- [ ] **Step 2: Executar e confirmar falha**

Run: `npx vitest run tests/marketplace-config-route.test.ts`

Expected: FAIL por rotas e cliente ausentes.

- [ ] **Step 3: Implementar listagem de lojas**

Em `lib/bling-product-stores.ts`, chamar `GET /canais-venda` com `pagina`, `limite: 100` e `situacao: 1`, normalizar IDs como string e paginar até uma página incompleta. Uma falha gera `Erro ao listar lojas do Bling (HTTP N)`.

- [ ] **Step 4: Implementar GET e PUT de configuração**

Aceitar apenas `mercado_livre` e `shopee`. Para Shopee, default `cnpj`; para Mercado Livre, `sellerType` fica nulo. Usar `upsert` por `[projectId, marketplace]`.

- [ ] **Step 5: Executar testes**

Run: `npx vitest run tests/marketplace-config-route.test.ts tests/bling-tokens.test.ts`

Expected: PASS sem regressão do OAuth.

- [ ] **Step 6: Commit**

```bash
git add lib/bling-product-stores.ts 'app/api/projects/[id]/marketplace-config/route.ts' 'app/api/projects/[id]/marketplace-config/[marketplace]/route.ts' 'app/api/projects/[id]/bling-stores/route.ts' tests/marketplace-config-route.test.ts
git commit -m "feat(pricing): configurar lojas por marketplace"
```

---

### Task 4: Geração e persistência da rodada Shopee

**Files:**
- Create: `app/api/projects/[id]/generate-shopee-prices/route.ts`
- Create: `tests/generate-shopee-prices-route.test.ts`
- Modify: `lib/marketplace-pricing.ts`

**Interfaces:**
- Consumes: `findMinimumShopeePrice`, configuração Shopee do projeto e produtos-pai.
- Produces: `PricingRun` com `marketplace: "shopee"`, `sellerType` e `policyVersion`.
- Produces: um `PricingProductResult` por pai, nunca por variação.

- [ ] **Step 1: Escrever testes da rota**

Testar:

- somente pais (`relationType != "variation"`) são consultados;
- produto sem custo é pulado com contagem;
- resultado persiste taxa percentual, taxa fixa, sugerido, custo e snapshot;
- seller type vem da configuração do projeto, não do corpo;
- resposta sem autorização não cria rodada.

- [ ] **Step 2: Executar e confirmar falha**

Run: `npx vitest run tests/generate-shopee-prices-route.test.ts`

Expected: FAIL por rota ausente.

- [ ] **Step 3: Implementar rota com transação curta**

Validar no corpo apenas:

```ts
type GenerateShopeeBody = {
  marginPercent: number;
  taxPercent: number;
  extraPercent?: number;
  extraFixedFee?: number;
};
```

Criar a rodada, calcular cada pai fora de uma transação longa e persistir resultados em lotes curtos. `rawMarketplaceFee` deve guardar o breakdown serializado e `rawInput` deve guardar apenas dados não sensíveis.

- [ ] **Step 4: Sincronizar agregado Shopee sem sobrescrever ML**

Não reutilizar `mlSuggestedPrice`. A fonte de verdade Shopee é o resultado da última rodada e a aprovação; não adicionar campos `shopee*` ao `ProductReview`.

- [ ] **Step 5: Rodar testes de rota e regressão ML**

Run: `npx vitest run tests/generate-shopee-prices-route.test.ts tests/generate-ml-prices-route.test.ts tests/ml-pricing-scenarios.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add 'app/api/projects/[id]/generate-shopee-prices/route.ts' lib/marketplace-pricing.ts tests/generate-shopee-prices-route.test.ts
git commit -m "feat(pricing): gerar rodadas Shopee por produto pai"
```

---

### Task 5: Aprovação com hash e invalidação

**Files:**
- Modify: `lib/marketplace-pricing.ts`
- Create: `app/api/pricing/approvals/route.ts`
- Create: `app/api/pricing/approvals/[id]/route.ts`
- Create: `tests/pricing-approval-route.test.ts`

**Interfaces:**
- Produces: `buildMarketplaceApprovalHash(input: ApprovalHashInput): string`.
- Produces: `loadApprovalState(approvalId: string): Promise<ApprovalState>`.
- Consumes: produto-pai, variações, configuração, resultado e preço em centavos.

```ts
type ApprovalHashInput = {
  marketplace: "mercado_livre" | "shopee";
  projectId: string;
  productReviewId: string;
  approvedPriceCents: number;
  costCents: number;
  policyVersion: string;
  storeId: string;
  calculation: Record<string, string | number | boolean | null>;
  variations: Array<{ sku: string | null; blingProductId: string | null }>;
};
```

- [ ] **Step 1: Escrever testes do hash**

O mesmo snapshot deve produzir o mesmo SHA-256 independentemente da ordem das variações. Alterar custo, preço, margem, seller type, política, loja, SKU/ID de uma variação ou parâmetros ML deve mudar o hash.

- [ ] **Step 2: Escrever testes das rotas**

POST aceita:

```json
{
  "pricingProductResultId": "result-1",
  "approvedPriceCents": 9490,
  "pricingListingScenarioId": null
}
```

Para Mercado Livre, `pricingListingScenarioId` é obrigatório e identifica tipo de anúncio e escolha de frete; para Shopee deve ser nulo. O servidor deriva projeto, marketplace, pai, configuração e recalcula o preço informado. Testar rejeição de preço inválido, cenário de outro resultado, resultado sem acesso e produto-variação usado como raiz. DELETE muda o estado para `revoked`.

- [ ] **Step 3: Executar e confirmar falha**

Run: `npx vitest run tests/pricing-approval-route.test.ts`

Expected: FAIL por funções/rotas ausentes.

- [ ] **Step 4: Implementar hash canônico e aprovação**

Ordenar variações por `blingProductId` e serializar um objeto com chaves fixas antes de aplicar SHA-256. Fazer `upsert` pela chave projeto/pai/marketplace e gravar novo snapshot, usuário e data.

- [ ] **Step 5: Implementar validação na leitura**

`loadApprovalState` recalcula o hash atual. Retornar:

```ts
type ApprovalState =
  | { status: "approved"; approval: ValidApproval }
  | { status: "stale"; reason: string }
  | { status: "missing" };
```

Ao detectar diferença, persistir `status: "stale"` e `invalidatedAt`.

- [ ] **Step 6: Executar testes**

Run: `npx vitest run tests/pricing-approval-route.test.ts tests/generate-shopee-prices-route.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/marketplace-pricing.ts app/api/pricing/approvals/route.ts 'app/api/pricing/approvals/[id]/route.ts' tests/pricing-approval-route.test.ts
git commit -m "feat(pricing): exigir aprovacao valida por canal"
```

---

### Task 6: Cliente de vínculos do carrinho multiloja

**Files:**
- Modify: `lib/bling-product-stores.ts`
- Create: `tests/bling-product-stores.test.ts`

**Interfaces:**
- Produces: `findBlingProductStore(projectId, productId, storeId): Promise<ProductStoreLookup>`.
- Produces: `updateBlingProductStorePrice(input: UpdateProductStorePriceInput): Promise<UpdatedProductStore>`.
- Consumes: `blingFetch`.

```ts
type BlingProductStore = {
  id: string;
  codigo: string;
  preco: number;
  precoPromocional: number;
  produto: { id: number };
  loja: { id: number };
  [key: string]: unknown;
};

type ProductStoreLookup =
  | { status: "missing" }
  | { status: "ambiguous"; ids: string[] }
  | { status: "found"; binding: BlingProductStore };

type UpdateProductStorePriceInput = {
  projectId: string;
  binding: BlingProductStore;
  approvedPriceCents: number;
};

type UpdatedProductStore = {
  bindingId: string;
  priceCents: number;
  promotionalPriceCents: 0;
};
```

- [ ] **Step 1: Escrever testes de contrato**

Exigir chamadas:

```ts
blingFetch("/produtos/lojas", {
  query: { idProduto: 11, idLoja: 22 }
}, "project-1");
```

Testar retorno `missing`, `found` e `ambiguous`.

- [ ] **Step 2: Escrever teste do PUT seguro**

Dado um vínculo com `codigo`, `produto`, `loja`, marca e categorias, exigir que o PUT preserve esses campos e sobrescreva somente:

```ts
expect(body).toMatchObject({
  preco: 94.9,
  precoPromocional: 0,
  produto: { id: 11 },
  loja: { id: 22 }
});
```

O teste também deve garantir que nenhuma chamada use método POST.

- [ ] **Step 3: Executar e confirmar falha**

Run: `npx vitest run tests/bling-product-stores.test.ts`

Expected: FAIL.

- [ ] **Step 4: Implementar leitura e atualização**

Normalizar dinheiro da API para centavos antes de comparar. O PUT recebe o vínculo lido e monta o payload compatível com a API, preservando mapeamentos e zerando promoção.

- [ ] **Step 5: Verificar resposta**

Se o PUT não devolver valores suficientes, executar novo GET. Só retornar sucesso confirmado quando preço normal for o aprovado e promocional for zero.

- [ ] **Step 6: Executar testes**

Run: `npx vitest run tests/bling-product-stores.test.ts tests/bling-import.test.ts tests/bling-tokens.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/bling-product-stores.ts tests/bling-product-stores.test.ts
git commit -m "feat(bling): atualizar preco do carrinho e zerar promocao"
```

---

### Task 7: Prévia persistida por pai e variações

**Files:**
- Create: `lib/bling-price-publish.ts`
- Create: `app/api/projects/[id]/bling-prices/preview/route.ts`
- Create: `tests/bling-price-preview-route.test.ts`

**Interfaces:**
- Produces: `createBlingPricePreview(input: PreviewInput): Promise<PricePushPreview>`.
- Consumes: IDs de aprovações selecionadas, configuração da loja e `findBlingProductStore`.
- Produces: lote `preview` com validade de 10 minutos e itens de auditoria.

```ts
type PricePushPreviewItem = {
  id: string;
  parentProductReviewId: string;
  productReviewId: string;
  sku: string | null;
  oldPriceCents: number | null;
  oldPromotionalPriceCents: number | null;
  newPriceCents: number;
  newPromotionalPriceCents: 0;
  status: "ready" | "already_updated" | "missing_link" | "missing_product_id" | "error";
  message: string | null;
};

type PricePushPreview = {
  batchId: string;
  expiresAt: string;
  items: PricePushPreviewItem[];
};
```

- [ ] **Step 1: Escrever testes da composição**

Para um pai com duas variações, exigir três tentativas somente quando os três possuem `blingProductId`. Todos devem usar o mesmo `approvedPriceCents`. Variação sem vínculo vira `missing_link`, sem impedir os itens válidos.

- [ ] **Step 2: Escrever testes de bloqueio**

Rejeitar:

- aprovação de outro projeto/canal;
- aprovação `stale` ou `revoked`;
- loja não configurada;
- projeto não Bling;
- lista vazia;
- preço fora do intervalo monetário aceito.

- [ ] **Step 3: Executar e confirmar falha**

Run: `npx vitest run tests/bling-price-preview-route.test.ts`

Expected: FAIL.

- [ ] **Step 4: Implementar prévia**

Assinatura:

```ts
type PreviewInput = {
  projectId: string;
  marketplace: "mercado_livre" | "shopee";
  approvalIds: string[];
  requestedById: string;
};
```

Persistir preço e promoção anteriores, preço novo, promoção nova zero, IDs Bling, status inicial e `expiresAt = now + 10min`.

- [ ] **Step 5: Implementar rota autorizada**

O corpo contém apenas `marketplace` e `approvalIds`. O servidor resolve loja e preço. A resposta separa `ready`, `already_updated`, `missing_link`, `missing_product_id` e `error`.

- [ ] **Step 6: Executar testes**

Run: `npx vitest run tests/bling-price-preview-route.test.ts tests/pricing-approval-route.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add lib/bling-price-publish.ts 'app/api/projects/[id]/bling-prices/preview/route.ts' tests/bling-price-preview-route.test.ts
git commit -m "feat(bling): criar previa de precos multiloja"
```

---

### Task 8: Envio com conflito, concorrência 2 e sucesso parcial

**Files:**
- Modify: `lib/bling-price-publish.ts`
- Create: `app/api/projects/[id]/bling-prices/push/route.ts`
- Create: `tests/bling-price-push-route.test.ts`

**Interfaces:**
- Produces: `executeBlingPricePush(input: ExecutePushInput): Promise<PricePushResult>`.
- Consumes: `batchId`, aprovador, vínculo relido e `updateBlingProductStorePrice`.

```ts
type ExecutePushInput = {
  projectId: string;
  batchId: string;
  requestedById: string;
};

type PricePushResult = {
  batchId: string;
  status: "success" | "partial" | "failed";
  items: Array<{
    id: string;
    status: "sent" | "already_updated" | "missing_link" | "conflict" | "error";
    message: string | null;
  }>;
};
```

- [ ] **Step 1: Escrever testes de segurança**

Bloquear lote expirado, já executado, de outro projeto/usuário sem acesso ou cujo marketplace/loja mudou. Relendo o vínculo, se preço normal ou promocional diferir da prévia, marcar `conflict` e não chamar PUT.

- [ ] **Step 2: Escrever testes de publicação**

Exigir:

- no máximo duas Promises de atualização em voo;
- `precoPromocional: 0` em todos os PUTs;
- item já correto vira `already_updated`;
- falha de um item não bloqueia o seguinte;
- batch final `success`, `partial` ou `failed`;
- resultado individual por pai e variação.

- [ ] **Step 3: Executar e confirmar falha**

Run: `npx vitest run tests/bling-price-push-route.test.ts`

Expected: FAIL.

- [ ] **Step 4: Implementar executor limitado**

Criar um worker pool simples de tamanho 2, sem dependência nova. Antes de cada PUT:

1. validar aprovação novamente;
2. reler vínculo;
3. comparar com snapshot;
4. atualizar;
5. confirmar preço e promoção;
6. persistir resultado do item.

- [ ] **Step 5: Implementar idempotência**

Transicionar batch `preview -> processing` com `updateMany` condicionado ao status. Uma segunda chamada recebe 409. Itens confirmados nunca são reenviados.

- [ ] **Step 6: Implementar rota**

Body:

```json
{ "batchId": "batch-1" }
```

Retornar 409 para expiração/conflito global, 200 para execução concluída mesmo com falhas individuais e 502 somente quando nenhum item pôde ser processado por indisponibilidade externa global.

- [ ] **Step 7: Executar testes**

Run: `npx vitest run tests/bling-price-push-route.test.ts tests/bling-product-stores.test.ts tests/bling-tokens.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add lib/bling-price-publish.ts 'app/api/projects/[id]/bling-prices/push/route.ts' tests/bling-price-push-route.test.ts
git commit -m "feat(bling): publicar lote de precos com confirmacao"
```

---

### Task 9: Abas e configuração simples na página

**Files:**
- Create: `components/PricingMarketplaceTabs.tsx`
- Create: `components/ShopeePricingPanel.tsx`
- Modify: `app/precificacao/page.tsx`
- Create: `tests/pricing-marketplace-ui.test.ts`

**Interfaces:**
- Consumes: query string `marketplace=mercado_livre|shopee`.
- Produces: aba ativa, formulário Shopee e consulta da última rodada do canal.

- [ ] **Step 1: Escrever teste estrutural da UI**

Exigir links para as duas abas, rótulos `Tipo de vendedor`, `Margem %`, `Imposto %` e botão `Gerar precificação Shopee`. Garantir que o texto Shopee não seja renderizado na aba ML.

- [ ] **Step 2: Executar e confirmar falha**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts`

Expected: FAIL.

- [ ] **Step 3: Implementar abas por query string**

`PricingPage` passa a aceitar:

```ts
type PricingPageProps = {
  searchParams: Promise<{ marketplace?: string }>;
};
```

Normalizar desconhecido para `mercado_livre` e filtrar `pricingRun.findFirst` por `marketplace`, impedindo que uma rodada Shopee substitua visualmente a última ML.

- [ ] **Step 4: Implementar painel Shopee**

Carregar configuração salva. Mudança do tipo de vendedor persiste pela rota de configuração. O botão de gerar envia margem e encargos e mostra contagens de sucesso/pulo/falha.

- [ ] **Step 5: Preservar recursos exclusivos do ML**

Concorrentes, extensão e componentes específicos do Mercado Livre aparecem apenas na aba ML. O importador avulso permanece no final da página.

- [ ] **Step 6: Executar testes**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts tests/pricing-page-competitor-query.test.ts tests/pricing-decision-table-component.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add components/PricingMarketplaceTabs.tsx components/ShopeePricingPanel.tsx app/precificacao/page.tsx tests/pricing-marketplace-ui.test.ts
git commit -m "feat(pricing): separar Mercado Livre e Shopee em abas"
```

---

### Task 10: Simulação e aprovação Shopee na interface

**Files:**
- Create: `components/ShopeePricingTable.tsx`
- Modify: `app/precificacao/page.tsx`
- Modify: `tests/pricing-marketplace-ui.test.ts`

**Interfaces:**
- Consumes: resultados Shopee e aprovação atual.
- Produces: POST/DELETE em `/api/pricing/approvals`.
- Produces: seleção somente de aprovações `approved`.

- [ ] **Step 1: Estender o teste de UI**

Exigir colunas `Custo`, `Preço recomendado`, `Taxas`, `Você recebe`, `Lucro`, `Margem` e `Situação`. Testar que editar o preço recalcula a apresentação e que o botão muda entre `Aprovar preço` e `Retirar aprovação`.

- [ ] **Step 2: Executar e confirmar falha**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts`

Expected: FAIL pelas seções ausentes.

- [ ] **Step 3: Implementar tabela e simulador local**

Usar os breakdowns persistidos para a visão inicial e uma função compartilhada do módulo Shopee para simular no cliente. O servidor recalcula tudo ao aprovar; a simulação do navegador nunca é autoridade.

- [ ] **Step 4: Implementar estados**

Mostrar `Aguardando aprovação`, `Aprovado`, `Aprovação desatualizada`, `Não vinculado no Bling` e `Pronto para enviar`. Uma aprovação stale não pode ser selecionada.

- [ ] **Step 5: Executar testes**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts tests/pricing-approval-route.test.ts tests/shopee-pricing.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add components/ShopeePricingTable.tsx app/precificacao/page.tsx tests/pricing-marketplace-ui.test.ts
git commit -m "feat(pricing): simular e aprovar precos Shopee"
```

---

### Task 11: Prévia e envio Bling na interface

**Files:**
- Create: `components/BlingPricePublisher.tsx`
- Modify: `components/ShopeePricingTable.tsx`
- Modify: `components/PricingDecisionTable.tsx`
- Modify: `app/precificacao/page.tsx`
- Modify: `tests/pricing-marketplace-ui.test.ts`

**Interfaces:**
- Consumes: aprovações selecionadas e marketplace ativo.
- Produces: prévia por pai/variação e confirmação explícita do lote.

- [ ] **Step 1: Escrever teste dos textos críticos**

Exigir:

- `Enviar preços ao Bling`;
- colunas `Preço atual`, `Promocional atual`, `Novo preço`, `Novo promocional`;
- valor visual `R$ 0,00` para nova promoção;
- aviso `A sincronização com o marketplace continua manual no Bling`;
- resultados `Enviado`, `Enviado parcialmente`, `Não vinculado` e `Conflito`.

- [ ] **Step 2: Executar e confirmar falha**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts`

Expected: FAIL.

- [ ] **Step 3: Implementar seleção e prévia**

O botão fica desabilitado sem aprovados. Se a loja do canal ainda não estiver configurada, o componente consulta `/api/projects/:id/bling-stores`, mostra apenas canais habilitados e salva a seleção antes de continuar. A prévia agrupa variações sob o pai, exibe preço/promocional anteriores e exige uma segunda ação `Confirmar envio ao Bling`.

- [ ] **Step 4: Implementar resultado e nova tentativa**

Após o push, atualizar somente itens falhos/pendentes na seleção. Sucessos ficam registrados e não são reenviados. `router.refresh()` atualiza aprovações e estados.

- [ ] **Step 5: Integrar também ao Mercado Livre**

Adicionar o publicador à tabela ML sem mudar o motor ML. A aprovação ML usa o cenário/preço escolhido existente e as mesmas regras de hash e envio.

- [ ] **Step 6: Executar testes**

Run: `npx vitest run tests/pricing-marketplace-ui.test.ts tests/pricing-decision-table-component.test.ts tests/bling-price-preview-route.test.ts tests/bling-price-push-route.test.ts`

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add components/BlingPricePublisher.tsx components/ShopeePricingTable.tsx components/PricingDecisionTable.tsx app/precificacao/page.tsx tests/pricing-marketplace-ui.test.ts
git commit -m "feat(pricing): enviar aprovados ao carrinho multiloja"
```

---

### Task 12: Verificação integrada, build e teste operacional visível

**Files:**
- Modify only if a failure proves necessary: files introduced in Tasks 1–11

**Interfaces:**
- Consumes: aplicação completa.
- Produces: evidência de testes, build e fluxo operacional no Chrome visível.

- [ ] **Step 1: Rodar suíte focada**

Run:

```bash
npx vitest run \
  tests/shopee-pricing.test.ts \
  tests/marketplace-pricing-schema.test.ts \
  tests/marketplace-config-route.test.ts \
  tests/generate-shopee-prices-route.test.ts \
  tests/pricing-approval-route.test.ts \
  tests/bling-product-stores.test.ts \
  tests/bling-price-preview-route.test.ts \
  tests/bling-price-push-route.test.ts \
  tests/pricing-marketplace-ui.test.ts
```

Expected: todos PASS.

- [ ] **Step 2: Rodar regressão de precificação e Bling**

Run:

```bash
npx vitest run \
  tests/generate-ml-prices-route.test.ts \
  tests/generate-ml-prices-route-engine-integration.test.ts \
  tests/ml-pricing-scenarios.test.ts \
  tests/pricing-simulate-route.test.ts \
  tests/bling-import.test.ts \
  tests/bling-tokens.test.ts
```

Expected: todos PASS.

- [ ] **Step 3: Rodar suíte completa**

Run: `npm test`

Expected: zero testes falhando.

- [ ] **Step 4: Rodar build**

Run: `npm run build`

Expected: Prisma gera o cliente e Next.js conclui o build sem erro de tipo ou rota.

- [ ] **Step 5: Aplicar migration no ambiente autorizado**

Antes do deploy, executar no banco correto:

```bash
DIRECT_URL="$DATABASE_URL" npx prisma migrate deploy
```

Expected: migration `20260727180000_multimarketplace_pricing_bling` aplicada. Não executar contra produção sem autorização explícita no turno de implantação.

- [ ] **Step 6: Validar com Playwright não headless**

Conectar ao Chrome visível existente e manter o navegador aberto. Validar um conjunto pequeno:

1. gerar Shopee CNPJ;
2. conferir manualmente um item de R$ 100: comissão R$ 34;
3. aprovar um pai com variações;
4. abrir prévia e confirmar que todas recebem o mesmo preço;
5. confirmar `Novo promocional = R$ 0,00`;
6. enviar para uma loja Bling autorizada;
7. reler os vínculos e confirmar preço normal novo e promocional zero;
8. verificar que nenhuma sincronização direta com marketplace ocorreu;
9. alternar para Mercado Livre e confirmar que a rodada anterior permanece correta.

- [ ] **Step 7: Versionar correções encontradas pela verificação**

Após corrigir somente arquivos deste recurso, executar:

```bash
git status --short
git add app/precificacao/page.tsx 'app/api/projects/[id]/marketplace-config/route.ts' 'app/api/projects/[id]/marketplace-config/[marketplace]/route.ts' 'app/api/projects/[id]/bling-stores/route.ts' 'app/api/projects/[id]/generate-shopee-prices/route.ts' 'app/api/projects/[id]/bling-prices/preview/route.ts' 'app/api/projects/[id]/bling-prices/push/route.ts' app/api/pricing/approvals/route.ts 'app/api/pricing/approvals/[id]/route.ts' components/BlingPricePublisher.tsx components/PricingDecisionTable.tsx components/PricingMarketplaceTabs.tsx components/ShopeePricingPanel.tsx components/ShopeePricingTable.tsx lib/bling-price-publish.ts lib/bling-product-stores.ts lib/marketplace-pricing.ts lib/shopee-pricing.ts tests/shopee-pricing.test.ts tests/marketplace-pricing-schema.test.ts tests/marketplace-config-route.test.ts tests/generate-shopee-prices-route.test.ts tests/pricing-approval-route.test.ts tests/bling-product-stores.test.ts tests/bling-price-preview-route.test.ts tests/bling-price-push-route.test.ts tests/pricing-marketplace-ui.test.ts
git commit -m "fix(pricing): corrigir validacao multicanal"
```

Se `git status --short` não mostrar correções do recurso, não executar `git add` nem criar commit vazio.

---

## Critérios finais de aceite

- Shopee e Mercado Livre aparecem em abas independentes.
- A Shopee calcula as faixas oficiais de 2026 e mostra taxa, líquido, lucro e margem.
- CNPJ é o padrão e CPF é configurável por projeto.
- Uma mudança relevante invalida a aprovação.
- Somente pais são precificados; variações recebem o mesmo preço.
- Produtos sem vínculo são reportados e nenhum vínculo é criado.
- O Bling recebe o preço aprovado em `preco` e zero em `precoPromocional`.
- Preço geral do produto e sincronização do marketplace não são alterados.
- Prévia detecta mudanças concorrentes antes do PUT.
- Auditoria registra valores anterior/novo e resultado por variação.
- Testes focados, regressão, suíte completa e build passam.
- O teste operacional usa Playwright visível e não fecha o navegador.
