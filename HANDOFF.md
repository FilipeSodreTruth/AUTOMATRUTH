# Handoff - Central de Curadoria e Precificacao Mercado Livre (AutomaTruth)

Data: 2026-06-12 (substitui o handoff de 2026-06-11)

## Contexto

Aplicacao Next.js/Prisma para curadoria, precificacao e cadastro de produtos usando dados do Mercado Livre, planilhas, extensao Chrome e revisao humana. Producao no EasyPanel com OAuth proprio do ML e agora com **sistema de login**.

## Estado Atual (producao)

- **URL**: https://automatruth-automatruth.wflubn.easypanel.host
- **Infra**: EasyPanel no VPS 31.97.29.83, projeto `automatruth`, build via Dockerfile
- **GitHub**: https://github.com/FilipeSodreTruth/AUTOMATRUTH (branch `main`) - **ainda publico, tornar privado e pendencia**
- **Banco**: SQLite em volume persistente `/data` (`DATABASE_URL=file:/data/prod.db`); migracoes rodam no boot
- **OAuth ML**: conta vendedora MEGAAR (user 3260845918), refresh automatico
- **App ML (DevCenter)**: ID 6759517410771026
- **Login**: middleware global; tudo exige sessao exceto `/login`, `/api/auth/login`, `/api/ml/oauth/callback` e os callbacks da extensao (token proprio de 7 dias gerado pelo app logado)

### Como publicar mudancas

```bash
npx tsc --noEmit                # validar antes
git add -A && git commit -m "..." && git push
# depois: EasyPanel -> servico automatruth -> Implantar
```

### Variaveis de ambiente (EasyPanel, aba Ambiente)

```env
DATABASE_URL=file:/data/prod.db
APP_BASE_URL=https://automatruth-automatruth.wflubn.easypanel.host
ML_CLIENT_ID=6759517410771026
ML_CLIENT_SECRET=(DevCenter)
N8N_WEBHOOK_ML_LOOKUP_URL=https://n8n-n8n.wflubn.easypanel.host/webhook/ml-lookup
N8N_WEBHOOK_PRICING_URL=...(legado, fallback)
AI_API_KEY=... / AI_BASE_URL=https://openrouter.ai/api/v1 / AI_MODEL=google/gemini-2.5-flash
# Login (novos - OBRIGATORIOS a partir de 2026-06-12):
AUTH_SECRET=21bd3a66f53ca52698241f4506494e8e79dcae487f8fc748475aeef808a333d5
ADMIN_EMAIL=filipe.truthcommerce@gmail.com
ADMIN_PASSWORD=(senha definida na conversa de 2026-06-12)
```

**ATENCAO**: na ultima verificacao as 3 variaveis de login ainda NAO estavam salvas em producao (login retornava "Nenhum usuario cadastrado"). Primeiro login com ADMIN_EMAIL/ADMIN_PASSWORD cria o admin (bootstrap). Mais usuarios: `npx tsx scripts/create-user.ts email "senha" "Nome"`.

## O que foi construido em 2026-06-11/12

### Extensao Chrome v1.5.0 (`tools/ml-pricing-extension/`)

- **Modo precificacao** (lote): captura concorrentes da busca (inalterado).
- **Modo descricao automatico**: para produtos da curadoria sem fonte confiavel, busca no ML, considera os 10 primeiros resultados, rankeia por similaridade de titulo (+marca; popularidade - avaliacoes e selo MAIS VENDIDO - so desempata), abre o melhor anuncio (ate 3 tentativas) e captura **descricao + ficha tecnica + foto** via `/api/curation/browser-source`.
- **Modo manual (hibrido)**: checkbox "Eu escolho o anuncio" no dashboard; a extensao injeta botao "Usar este anuncio" em cada resultado, banner com "Pular produto" e "Capturar este anuncio" em PDPs; captura/envio continuam automaticos.
- O anuncio capturado vira `MercadoLivreCandidate` (sourceType `extension`) vinculado a decisao; o top 10 da busca vira candidatos `extension_search`. Recaptura substitui os anteriores.
- Callbacks autenticados por token HMAC na query (`/api/auth/extension-token`), pois a extensao nao tem cookie de sessao.

### Curadoria / pagina do produto

- **Painel verde "Anuncio em uso no cadastro"**: mostra o anuncio vinculado (foto/titulo/origem/link) e de onde vem a descricao para a IA (extensao / manual / API ML / link da planilha). Candidato vinculado sobe ao topo com selo.
- **Confirmar produto em 1 clique** (sem modal; `DecisionModal.tsx` foi removido): vincula candidato, `useTechnicalMl: "sim"` e **busca a descricao via API ML** se nao houver fonte (`lib/ml-description.ts`: anuncio -> short_description do catalogo -> anuncio vencedor). Removidos "Apoio visual", "Uso parcial" e "Abrir catalogo". Candidato em uso nao mostra Confirmar/Ignorar.
- **Confirmar/salvar texto manual permanece na pagina** (nao pula mais para o proximo produto).
- **Painel "Descricao do produto"** (`components/ProductAiPanel.tsx`): botao "Gerar descricao" (mesmo prompt do lote, so para o produto, marca Texto gerado) + "Ver/editar texto" com o mesmo modal do dashboard (salvar manual, ajuste com IA, aprovar).
- Import: links de catalogo da planilha ja trazem `short_description` do catalogo como fonte.

### Dashboard

- Cores de status por etapa (ambar=pendente, azul=fonte definida, violeta=texto gerado, verde=finalizado, vermelho=problema/proibido).
- Coluna Score substituida por **Confianca** com motivo no hover (score + conflitos de marca/GTIN legiveis). "Baixa confianca" = score<65 OU conflito.
- Botao "Buscar descricoes (baixa confianca)" + "Todos" (todos pendentes + recaptura dos manual_source) + checkbox modo manual.

### Importacao

- **Drag-and-drop** de CSV/TXT na pagina (overlay "Solte a planilha aqui"); .xlsx mostra aviso para exportar CSV.
- **Detector de produtos proibidos ML/Shopee** (`lib/prohibited-products.ts`): matching por palavra/frase normalizada com plurais e excecoes anti-falso-positivo. Fontes: central de ajuda oficial do ML (pasta /ajuda/1028 + 13 artigos extraidos via curl com user-agent de navegador; WebFetch leva 403) e texto oficial integral da politica da Shopee (2026-05-18). Produto proibido: importa com status `prohibited` (campos `prohibitedMarketplaces`/`prohibitedReason`), sem lookup, fora de todas as filas, **banner vermelho destacado no dashboard**. Bebidas alcoolicas ficaram FORA da lista de proposito (restritas, nao proibidas - a operacao vende vinho).

### Outros

- **Login** (2026-06-12): cookie HMAC 30d, scrypt, bootstrap admin, `middleware.ts`, pagina `/login`, botao Sair na sidebar. Smoke test completo passou localmente.
- **Export Bling**: pesos/medidas saem so com numero (remove kg/g/cm).
- Decisao em candidato confirma busca de descricao via API tambem para `extension_search` (tem mlItemId).

## Prisma - migracoes novas desta sessao

`20260611182252_ml_credentials`, `20260611190358_price_history_tracked_products`, `20260612023314_prohibited_products`, `20260612164329_users`.

Tabelas: `MlCredential`, `TrackedProduct`, `PriceSnapshot` (sem UI ainda), `User`; `ProductReview` ganhou `prohibitedMarketplaces`/`prohibitedReason`.

## PROXIMA FEATURE APROVADA: Projetos por usuario

Decisoes do Filipe (2026-06-12): **projeto tem dono unico** (sem compartilhamento por ora); **precificacao continua geral/global**, mas as rodadas salvas de um usuario **nao devem aparecer para os outros** (PricingRun ganha `userId`; admin ve tudo).

Plano:
1. Schema: `User.role` (admin/operador), `Project` (nome, descricao, ownerId, archivedAt), `ProductReview.projectId`, `ImportBatch` (log de importacao: quem/quando/contagens/origem/detalhe), `ExportRecord` (export Bling com copia do CSV em `/data/exports`), `WebhookLog.userId/projectId`, `PricingRun.userId`. Migracao + projeto "Geral" do admin com produtos legados.
2. Tela "Projetos" na sidebar (cards com contagens; admin ve de todos com filtro por usuario).
3. Dashboard/produtos/filas da extensao filtrados por projeto; importacao exige projeto.
4. Historico do projeto: importacoes e exportacoes com re-download.
5. Tela de usuarios (admin) - substitui o script create-user.
6. Precificacao: filtrar rodadas por userId (admin ve todas).

## Pendencias

1. **Salvar as 3 envs de login no EasyPanel e validar o primeiro login em producao** (estava falhando por env ausente).
2. **Implementar Projetos por usuario** (plano acima).
3. **Curadoria ainda usa n8n** no lookup da importacao (`N8N_WEBHOOK_ML_LOOKUP_URL`) - unica dependencia obrigatoria do n8n; migrar para `meliFetch` (o `buildMlLookupRequest` ja monta as URLs).
4. Pedido de permissao ao ML para `/sites/MLB/search` (403 para apps novos; texto pronto na conversa de 2026-06-11).
5. **Tornar o repo GitHub privado** e/ou transferir para organizacao.
6. Historico de precos sem UI (`PriceSnapshot` grava a cada run).
7. Ideia aprovada em conceito: modo manual da extensao poderia marcar `useTechnicalMl: "parcial"`.
8. Antigas: estrategias de preco por media de concorrentes; frete gratis por tarifa real do ML.

## Comandos Uteis

```bash
PORT=3001 npm run dev                       # local
npx tsc --noEmit                            # validar TypeScript
npx prisma migrate dev --name x
npx tsx scripts/create-user.ts email senha  # criar usuario
# APIs em producao agora exigem login (401 sem cookie) - exceto /api/ml/oauth/callback
```

## Fluxo operacional (curadoria)

1. Importar planilha (colar, CSV ou arrastar) - proibidos sao barrados e destacados no dashboard.
2. Revisar: confirmar candidato em 1 clique (pega titulo+ficha+descricao via API) OU rodar extensao (auto/manual) OU colar texto manual.
3. Na pagina do produto: "Gerar descricao" -> revisar no modal -> "Aprovar texto". (Ou em lote: "Gerar descricoes (N)" no dashboard.)
4. "Baixar Bling" (pesos/medidas sem unidades).
