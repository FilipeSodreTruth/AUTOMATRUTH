# Handoff - Central de Curadoria e Precificacao Mercado Livre (AutomaTruth)

Data: 2026-06-13 (substitui o handoff de 2026-06-12)

## Contexto

Aplicacao Next.js/Prisma para curadoria, precificacao e cadastro de produtos usando dados do Mercado Livre, planilhas, extensao Chrome e revisao humana. Producao no EasyPanel, OAuth proprio do ML, **login** e **projetos por usuario**.

## Estado Atual (producao)

- **URL**: https://automatruth-automatruth.wflubn.easypanel.host
- **Infra**: EasyPanel no VPS 31.97.29.83, projeto `automatruth`, build via Dockerfile
- **GitHub**: https://github.com/FilipeSodreTruth/AUTOMATRUTH (branch `main`) - **ainda publico, tornar privado e pendencia**
- **Banco**: SQLite em volume persistente `/data` (`DATABASE_URL=file:/data/prod.db`); migracoes rodam no boot
- **OAuth ML**: conta vendedora MEGAAR (user 3260845918), refresh automatico
- **App ML (DevCenter)**: ID 6759517410771026
- **Login**: middleware global; tudo exige sessao exceto `/login`, `/api/auth/login`, `/api/ml/oauth/callback` e os callbacks da extensao (token HMAC proprio na query, gerado pelo app logado em `/api/auth/extension-token`)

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
AI_API_KEY=... / AI_BASE_URL=https://openrouter.ai/api/v1 / AI_MODEL=google/gemini-2.5-flash
# Login (OBRIGATORIOS):
AUTH_SECRET=21bd3a66f53ca52698241f4506494e8e79dcae487f8fc748475aeef808a333d5
ADMIN_EMAIL=filipe.truthcommerce@gmail.com
ADMIN_PASSWORD=(definida na conversa; senha sugerida bDAKJqRzf2K3tHq4c0rn)
```

**ATENCAO CRITICA**: na ultima verificacao as 3 envs de login ainda NAO estavam salvas em producao - o login retornava "Nenhum usuario cadastrado". SEM elas ninguem entra apos o deploy. Primeiro login com ADMIN_EMAIL/ADMIN_PASSWORD cria o admin (role=admin) por bootstrap. Falta o usuario confirmar que salvou e validou o primeiro acesso.

## Sistema de Login e Usuarios

- `lib/auth.ts` (scrypt), `lib/auth-token.ts` (token HMAC via Web Crypto, funciona no middleware edge), `lib/session.ts` (`getSessionUser`, `isAdmin`).
- `middleware.ts`: cookie de sessao 30d; rotas publicas e de extensao tratadas a parte.
- Tela de login `/login`; botao Sair na sidebar; bootstrap do admin no primeiro login.
- **Gestao de acessos** em Configuracoes (so admin): criar usuario (email+senha+papel), trocar senha, alternar admin/operador. Tambem ha o script `npx tsx scripts/create-user.ts email "senha" "Nome"`.
- Papeis: `operador` ve so o que e dele; `admin` ve tudo.

## Projetos por usuario (implementado, fases 1/2/3/5/6; falta fase 4)

Decisoes do Filipe: **projeto tem dono unico**; **precificacao e global mas cada usuario so ve as proprias rodadas** (admin ve todas).

- `lib/project-context.ts`: `getCurrentProject` (cookie `automatruth_project`), `canAccessProject`, `adoptLegacyProducts` (admin abrindo /projects adota produtos sem projeto para um projeto "Geral").
- Tela **Projetos** (`/projects`, primeiro item da sidebar): criar/abrir/arquivar; cards com contagens; admin ve de todos com dono identificado.
- **Tudo escopado pelo projeto aberto**: dashboard, lista de Produtos, pagina do produto, fila da extensao, "Gerar descricoes", "Baixar Bling". Sem projeto aberto -> redireciona para /projects; APIs respondem "Selecione um projeto".
- **Logs**: `ImportBatch` (cada importacao: quem/quando/origem/contagens/detalhe linha a linha), `ExportRecord` (cada Bling: copia do CSV salva em `/data/exports`).
- Precificacao: `PricingRun.userId`; paginas e filas filtram por usuario (admin ve tudo).
- **Pendente (fase 4)**: tela de historico DENTRO do projeto (listar ImportBatch/ExportRecord com re-download). Os dados ja sao gravados; falta so a tela.

## Curadoria / pagina do produto

- **Confirmar produto em 1 clique** (sem modal; `DecisionModal.tsx` foi removido): vincula candidato, `useTechnicalMl: "sim"`, e busca a descricao via API ML se nao houver fonte (`lib/ml-description.ts`: anuncio -> short_description do catalogo -> anuncio vencedor). Removidos "Apoio visual", "Uso parcial", "Abrir catalogo". Candidato em uso nao mostra Confirmar/Ignorar.
- **Painel verde "Anuncio em uso no cadastro"**: foto/titulo/origem/link do vinculado + origem da descricao.
- **Confirmar/salvar fonte permanece na pagina** (nao pula mais para o proximo).
- **Painel "Descricao do produto"** (`components/ProductAiPanel.tsx`): "Gerar descricao" (mesmo prompt do lote, so para o produto, marca Texto gerado) + "Ver/editar texto" no mesmo modal do dashboard (salvar, ajuste IA, aprovar).
- **Navegacao**: produto pendente mostra "Pular produto"; produto ja trabalhado mostra "Proximo produto" (so navega, nao altera status).

## Dashboard

- Cores de status por etapa (ambar=pendente, azul=fonte definida, violeta=texto gerado, verde=finalizado, vermelho=problema/proibido).
- Coluna **Confianca** (substituiu Score) com motivo no hover (score + conflitos de marca/GTIN). "Baixa confianca" = score<65 OU conflito.
- **Ordenacao por status** clicando no cabecalho Status (confirmado -> texto gerado -> ML pulado -> pendente; clique inverte).
- **Banner vermelho de produtos proibidos** no topo.

## Extensao Chrome v1.5.0 (`tools/ml-pricing-extension/`)

- **Modo precificacao** (lote): captura concorrentes da busca.
- **Modo descricao**: SEMPRE hibrido agora (o automatico foi removido da UI; codigo dormente na extensao). Usuario clica "Usar este anuncio" em cada resultado; banner com "Pular produto" e "Capturar este anuncio" em PDPs; captura de descricao+ficha+foto e envio sao automaticos.
- Anuncio capturado vira `MercadoLivreCandidate` (sourceType `extension`) vinculado; top 10 da busca vira `extension_search`. Recaptura substitui anteriores.
- Botao no dashboard: "Buscar descricoes (baixa confianca)" + "Todos".

## Importacao de planilha

- **Colar / CSV / drag-and-drop**; .xlsx avisa para exportar CSV.
- Colunas obrigatorias em `lib/spreadsheet.ts` (inclui `LinkAnuncio`, pode vir vazia mas a coluna precisa existir). Colunas extras sao ignoradas.
- **Detector de proibidos ML/Shopee** (`lib/prohibited-products.ts`): matching normalizado com plurais/excecoes. Produto proibido importa com status `prohibited`, sem lookup, fora das filas, banner no dashboard. Bebidas alcoolicas FORA da lista de proposito (restritas, nao proibidas).
- Importacao exige projeto selecionado; gera `ImportBatch`.

### Variacoes (estruturado em 2026-06-13)

Tres formatos aceitos, todos via mesma planilha:
1. **Linha por variacao com SKU do cliente** (ex. oculos OT27076 C1/C2/C3): nome pode ser comum ("...- Vermelha") ou ja em formato atributo ("Cor:Preto;Tamanho:P"). SKU do cliente preservado.
2. **Grade no nome** (`lib/variation-grid.ts`): "Cor:Preto;Tamanho:P,M,G,GG" expande 1 linha por combinacao na importacao (SKU base + sufixo do valor; GTIN limpo nas expandidas). Aviso "grade expandida: N->M".
3. **Montador visual** (`components/VariationBuilder.tsx`): card "Montar produto com variacoes" na pagina Importar - formulario do pai + tabela de variacoes (SKU do cliente + atributos + estoque/preco/GTIN) + atalho "Gerar combinacoes"; escreve as linhas TSV na planilha.

- Vinculo pai<->variacao: pela ORDEM (variacao pertence ao ultimo Produto Principal acima). Alerta ambar quando SKU da variacao nao compartilha prefixo com o do pai (sem falso positivo no padrao "BASE C1/C2").
- Variacao pula lookup do ML (curadoria so no pai).

### Export Bling (`lib/bling-export.ts`)

- Pesos/medidas saem so com numero (remove kg/g/cm).
- Variacao: `Descricao` = atributos puros se o nome ja for "Chave:Valor", senao `Modelo:<diferenca vs nome do pai>` (ex. pai "...- Branca", filha "...- Vermelha" -> "Modelo:Vermelha"); `Codigo Pai` preenchido; preco herda do pai quando vazio; "Clonar dados do pai" = Nao.
- Export grava ExportRecord + copia do CSV em /data/exports.

**Modelagem correta de variacoes** (orientado ao usuario): o pai deve ser ABSTRATO (sem cor no nome, estoque vazio) e TODAS as opcoes serem variacoes. Cliente costuma mandar a 1a cor como pai - funciona, mas a 1a cor vira o anuncio e nao opcao selecionavel.

## Prisma - migracoes

`...users` (20260612164329), `...projects_roles_logs` (20260612213018) sao as mais recentes. Tabelas novas: `User` (role), `Project`, `ImportBatch`, `ExportRecord`. `ProductReview` ganhou `prohibitedMarketplaces/prohibitedReason/projectId`; `WebhookLog` ganhou `userId/projectId`; `PricingRun` ganhou `userId`.

## Pendencias

1. **Salvar as 3 envs de login no EasyPanel e validar o 1o login em producao** (mais urgente; estava falhando por env ausente).
2. **Fase 4 dos Projetos**: tela de historico (ImportBatch/ExportRecord com re-download) dentro do projeto.
3. **Curadoria ainda usa n8n** no lookup da importacao (`N8N_WEBHOOK_ML_LOOKUP_URL`) - unica dependencia obrigatoria do n8n; migrar para `meliFetch` (`buildMlLookupRequest` ja monta as URLs).
4. Pedido de permissao ao ML para `/sites/MLB/search` (403 para apps novos).
5. **Tornar o repo GitHub privado**.
6. Historico de precos sem UI (`PriceSnapshot` grava a cada run).
7. Ideias conversadas (nao feitas): app detectar planilha com pai-cor-errado e sugerir correcao; preco por marketplace (colunas Mercado Livre/Magalu/Shopee/Amazon ja ficam guardadas no rawSpreadsheetData mas nao usadas).
8. Antigas: estrategias de preco por media de concorrentes; frete gratis por tarifa real do ML.

## Comandos Uteis

```bash
PORT=3001 npm run dev                       # local (precisa AUTH_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD no ambiente)
npx tsc --noEmit                            # validar TypeScript
npx prisma migrate dev --name x
npx tsx scripts/create-user.ts email senha  # criar usuario
# APIs em producao exigem login (401 sem cookie) - exceto /api/ml/oauth/callback
```

## Fluxo operacional (curadoria)

1. Login -> Projetos -> criar/abrir um projeto.
2. Importar planilha (colar/CSV/arrastar ou Montador de variacoes) - proibidos barrados e destacados.
3. Revisar: confirmar candidato em 1 clique (pega titulo+ficha+descricao via API) OU extensao hibrida OU colar texto manual.
4. Na pagina do produto: "Gerar descricao" -> revisar no modal -> "Aprovar texto". (Ou lote: "Gerar descricoes (N)".)
5. "Baixar Bling" (pesos/medidas sem unidade; variacoes no formato Bling; copia salva em /data/exports).
