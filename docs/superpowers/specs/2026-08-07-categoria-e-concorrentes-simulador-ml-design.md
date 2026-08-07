# Categoria mais rica + concorrentes via extensão no simulador ML

## Objetivo

Duas melhorias no simulador de produto de teste do Mercado Livre
(`components/MlSimulateProductModal.tsx`, feature já em produção):

1. A categoria escolhida hoje aparece só como `Nome final · ID`, sem o
   caminho completo, tanto no estado confirmado quanto na lista de
   sugestões de busca — fica difícil confirmar visualmente que é a
   categoria certa.
2. Trazer a opção de capturar concorrentes reais via extensão Chrome
   (mesma extensão já usada no fluxo real de precificação), pra mostrar se
   o preço simulado está abaixo, dentro ou acima do mercado.

## Escopo confirmado com o usuário

- Categoria: melhorar a trilha (breadcrumb) tanto na categoria confirmada
  quanto na lista de sugestões da busca — os dois lugares, não só um.
- Concorrentes: só o botão **"Abrir ML"** (fluxo via extensão, mais
  preciso) — não traz o botão "Buscar no navegador" (busca direta por
  nome, sem extensão) que existe no fluxo real. Confirmado explicitamente
  com o usuário depois de eu explicar a diferença prática entre os dois.
- Confirmado por investigação de código (não é decisão de design, é fato
  técnico): a captura manual via extensão **não depende de o produto ser
  "de catálogo"** no Mercado Livre — o código sempre capturou todos os
  cards da página de busca, sem checar `catalog_product_id`
  (`tools/ml-pricing-extension/content.js`, `cardToCompetitor`). A
  restrição de catálogo que existe no repo é de um caminho totalmente
  separado (sugestão automática via API oficial, `rankCatalogProducts`),
  não usado por esse fluxo.
- Ponte entre a aba do ML (extensão) e a aba do simulador: **cache em
  memória do processo Node, com TTL**, não uma tabela nova no banco — mais
  fiel à promessa "nada persiste" do simulador. Viável porque o site roda
  como processo persistente (Docker/EasyPanel, `next start`), não
  serverless.
- O simulador busca o resultado sozinho (**poll automático** client-side),
  não exige um botão manual "verificar" — o modal é só estado React (não
  uma página server-rendered), então um reload perderia tudo que o usuário
  digitou; poll evita essa armadilha.
- Trocar qualquer campo do formulário e simular de novo limpa a captura
  anterior de concorrentes (a comparação era pra aquele preço/produto
  específico).

## Arquitetura

### 1. Categoria — trilha (breadcrumb) rica

Hoje `categoryBreadcrumb()` (`MlSimulateProductModal.tsx:48-52`) já
recebe `categoryPath: Array<{id, name}>` mas: (a) só é usada na lista de
sugestões, como uma string única (`entry.name).join(" > ")`), sem nenhum
destaque visual entre os níveis; (b) ao confirmar uma categoria
(`selectCategory`), só `categoryId`/`categoryName` são guardados no
estado — o `categoryPath` é descartado, então a categoria confirmada
nunca mostra o caminho completo.

Mudanças:
- Novo estado `categoryPath: Array<{id: string; name: string}>` (junto de
  `categoryId`/`categoryName`), preenchido em `selectCategory` a partir de
  `suggestion.categoryPath`.
- Novo componente local `CategoryTrail({ path, leafName }: { path:
  Array<{id: string; name: string}>; leafName: string })` — renderiza os
  segmentos separados por `<ChevronRight size={12} />` (já usado em outros
  lugares do app, ex. `PricingDecisionTable.tsx`), ancestrais em
  `color: var(--muted)`, o nível final (`leafName`, ou o último segmento
  do path) em `color: var(--ink)` + `font-medium`. Se `path` estiver
  vazio, mostra só `leafName`.
- Usado nos dois lugares: na categoria confirmada (substitui a linha
  `{categoryName} · {categoryId}`, ID continua aparecendo ao lado, fora da
  trilha) e em cada sugestão da lista de busca (substitui a chamada a
  `categoryBreadcrumb(suggestion)`).

### 2. Concorrentes via extensão

**Token novo** (mesmo mecanismo HMAC de `lib/auth-token.ts`, sem tabela):
`scope: "extension_pricing_simulation"`, payload carrega `sub` (userId),
TTL de 15 minutos (`EXTENSION_SIMULATION_TOKEN_MAX_AGE_SECONDS = 15 * 60`)
— mais generoso que o token de 10min já usado em
`extension_pricing_competitors`, já que aqui não há um candidato
pré-selecionado pra agilizar a escolha, o operador começa do zero na busca.

**Rota nova**: `GET /api/ml/simulate-competitors-token` — autenticada
(mesmo padrão 401/403 das outras rotas do simulador), emite o token acima.
Não precisa de `projectId` nem `productReviewId` (o simulador roda fora de
um produto real).

**Cache em memória** (`lib/ml-simulation-competitor-cache.ts`, novo
arquivo): `Map<string, { competitors: RawCompetitorCard[]; capturedAt:
number }>`, anexado a `globalThis` (mesmo padrão de singleton que
`lib/prisma.ts` usa pra sobreviver a hot-reload em dev — ver
`lib/prisma.ts:4`, `const globalForPrisma = globalThis as unknown as
{...}`). Funções exportadas: `setCapturedCompetitors(flowId, competitors)`
e `getCapturedCompetitors(flowId): RawCompetitorCard[] | null` (retorna
`null` e apaga a entrada se `Date.now() - capturedAt` passou do TTL de 15
minutos — mesmo TTL do token, expira junto).

**Rota de callback da extensão**: `POST
/api/pricing/simulate-competitors/capture` — protegida pelo novo escopo
`extension_pricing_simulation` no `middleware.ts` (adicionar aos
`EXTENSION_PATHS`, mesmo padrão de `/api/pricing/competitors/browser-search`,
token via `?token=`). Aceita o payload que a extensão **já manda sem
nenhuma mudança** — `{ productResultId, competitors }` (formato fixo,
`background.js:35-37`) — e trata `productResultId` como o `flowId` opaco
(nome do campo mantido só porque é o que a extensão já envia; documentar
isso com um comentário no código pra não confundir o próximo leitor).
Chama `setCapturedCompetitors(flowId, competitors)` e retorna
`{ ok: true }`.

**Rota de poll**: `GET
/api/pricing/simulate-competitors/[flowId]` — autenticada (mesmo padrão
401/403), chama `getCapturedCompetitors(flowId)`. Se ainda não chegou,
retorna `{ ok: true, ready: false }`; se chegou, `{ ok: true, ready: true,
competitors: [...] }`.

**Extensão**: **nenhuma mudança**. O modo manual (`injectManualButton`,
já usado por `PricingCompetitorReview.tsx`) já faz exatamente o que
precisamos — abre a busca, escaneia os cards, manda pro callback. Só
aponto `tmPricingCallback` pra rota nova e boto o `flowId` gerado no
cliente (`crypto.randomUUID()`) no lugar de `tmPricingResultId` no hash da
URL.

**Modal (`MlSimulateProductModal.tsx`)**:
- Botão **"Abrir ML"** aparece só depois de uma simulação bem-sucedida
  (`scenario !== null`), ao lado do resultado. Exige `productName`
  preenchido (campo hoje decorativo, passa a ser obrigatório só pra essa
  ação — validação inline se estiver vazio: "Preencha o nome do produto
  para buscar concorrentes").
- Ao clicar: gera `flowId = crypto.randomUUID()`, busca o token em
  `GET /api/ml/simulate-competitors-token`, monta a URL de busca do ML
  (mesmo formato de `openMercadoLivreSearch` em
  `PricingCompetitorReview.tsx:98`:
  `https://lista.mercadolivre.com.br/{produto}`), abre em nova aba
  (`window.open(..., "_blank", "noopener,noreferrer")`) com o hash
  `tmPricingResultId={flowId}&tmPricingCallback={url da rota de captura,
  com token}`.
- Começa a fazer poll em `GET
  /api/pricing/simulate-competitors/[flowId]` a cada 3 segundos, por até
  15 minutos (mesmo TTL do token/cache) ou até o modal fechar (limpa o
  `setInterval` no cleanup do `useEffect`).
- Quando `ready: true` chega: calcula localmente (função nova,
  `classifyCompetitiveness` local ao arquivo, mesma lógica de
  `lib/pricing-engine.ts:808-814` — média dos preços válidos, diferença
  percentual contra `scenario.suggestedPrice`, limiar de ±5% pra "Acima do
  mercado" / "Abaixo do mercado" / "Dentro da média") e mostra: quantidade
  de concorrentes encontrados, preço médio, e um `Chip` (de
  `components/hud`) com o status e o tom de cor correspondente
  (`ok`/`warn`/`info`, mesmo mapeamento visual já usado em outros lugares
  do app pra essas 3 situações).
- Qualquer mudança em um campo do formulário depois de já ter concorrentes
  capturados limpa esse estado (`competitors`, `competitorFlowId`,
  `competitorStatus`) — precisa simular nesse novo estado antes de poder
  capturar concorrentes de novo.

## Testes

- Rota `simulate-competitors-token`: 401/403 sem sessão/conta cliente,
  emite token com o escopo certo.
- Rota `capture`: token inválido/expirado rejeita; payload
  `{productResultId, competitors}` grava no cache sob a chave certa.
- Rota `[flowId]` (poll): `ready: false` quando nada foi capturado ainda;
  `ready: true` + competitors depois de `setCapturedCompetitors`; expira
  depois do TTL (mock de `Date.now()`).
- `lib/ml-simulation-competitor-cache.ts`: set/get básico, TTL expira,
  sobrevive a múltiplas chamadas de `require`/import (confirma o padrão
  singleton via `globalThis`, mesmo tipo de teste que
  `tests/prisma-singleton.test.ts` já faz pro Prisma).
- Sem teste de componente `.tsx` (mesma decisão já confirmada nesta sessão
  — sem infraestrutura de teste de componente no repo).

## Fora do escopo desta sessão

- Botão "Buscar no navegador" (busca direta sem extensão) — decisão
  explícita do usuário de trazer só "Abrir ML".
- Qualquer mudança em `tools/ml-pricing-extension/` — reaproveitado sem
  alteração.
- Persistir concorrentes capturados em qualquer tabela — o cache em
  memória expira sozinho, nada fica guardado depois do TTL.
- Aplicar a mesma trilha de categoria ou captura de concorrentes nos
  simuladores TikTok/Shopee — nenhum dos dois tem conceito de categoria
  ML nem concorrente comparável hoje.
