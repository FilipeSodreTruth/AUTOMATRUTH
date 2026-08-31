# Instruções para o Claude neste repositório

## O que é

AutomaTruth (nome do package.json: `central-visual-curadoria-mercado-livre`) é o app
interno da Truth Commerce (serviços de e-commerce) que transforma planilhas de produtos
em anúncios prontos pro marketplace: casa cada item com o Mercado Livre, gera título SEO
+ descrição HTML + 4 imagens via IA, precifica e exporta para o ERP do cliente (Bling ou
Olist/Tiny). Quem usa: **operador leigo** (roda o fluxo do dia a dia sem saber os detalhes
técnicos), **admin** (configura times, chaves, projetos, vê custos) e **cliente** (login
próprio, vê só os produtos do pacote que comprou, saldo por créditos). Repo no GitHub:
`FilipeSodreTruth/AUTOMATRUTH`. Produção: EasyPanel, URL em
`https://automatruth-automatruth.wflubn.easypanel.host` (ver `HANDOFF-EASYPANEL-2026-07-26.md`).

## Arquitetura

Next.js App Router (rotas de UI em `app/`, API em `app/api/**/route.ts`, ~130 rotas) +
Prisma sobre Postgres/Supabase + Supabase Storage (imagens) + n8n só como proxy
OAuth/rate-limit pra API pública do Mercado Livre + geração de imagem híbrida (robô local
grátis + worker pago no servidor) + Bling/Olist como ERPs de exportação, cada um OAuth por
projeto.

Em produção (EasyPanel) são **3 serviços Docker separados a partir do mesmo repo**: o site
(`Dockerfile`, `next start`), o worker de imagens pagas (`Dockerfile.worker`, `npm run
image-worker -- --watch`, sem porta) e o `olist-cron` (keep-alive de token). O `vercel.json`
com `crons` existe no repo mas **não é o que roda em produção** — o deploy real é EasyPanel,
não Vercel; o agendamento de fato é o serviço `olist-cron` separado. Ver
`HANDOFF-EASYPANEL-2026-07-26.md` para a configuração exata de cada serviço.

```
Planilha (operador)
  -> Central (Next.js): normaliza linha, extrai IDs, decide rota de busca
       -> webhook n8n (N8N_WEBHOOK_ML_LOOKUP_URL) -> API oficial Mercado Livre
       <- resposta bruta (candidatos)
  -> operador REVISA e CONFIRMA um candidato (decisão humana obrigatória)
  -> IA (OpenRouter, AI_API_KEY/AI_MODEL) gera título SEO + descrição HTML
  -> Robô de imagens local (Codex, roda no PC do operador): fotográficas 1/4, R$0
  -> Worker de servidor (`npm run image-worker`, OpenAI paga): cards de texto 2/3
  -> Revisão humana das 4 imagens (Aprovar/Rejeitar por slot)
  -> Precificação (motor próprio + cotação oficial ML via ML_QUOTE_USER_ID)
  -> Exportação -> Bling API (ProjectBlingApp) ou Olist/Tiny API (ProjectOlistApp)
```

O n8n **não** decide nada: só executa os HTTP requests que a Central monta e devolve JSON
bruto. Toda chamada inbound/outbound relevante é auditada em `WebhookLog`.

Fora desse fluxo principal existem dois módulos irmãos, mesmo banco/app:
- **Sourcing/Oportunidades** (`/oportunidades`, `lib/opportunities/`, `docs/oportunidades-piloto-operacao.md`):
  analisa o catálogo físico do cliente pra achar produtos com potencial no ML *antes* de
  entrarem na curadoria — amostra reproduzível de 30 produtos, sem estimar venda/margem.
- **Extensão Chrome** (`tools/ml-pricing-extension/`, `components/PricingExtensionInstall.tsx`):
  captura dados públicos (concorrentes, evidências visuais) quando a API do ML não cobre.
  Autenticada por token próprio validado no `middleware.ts` (`scope: "extension_*"`), nunca
  usa sessão do navegador do cliente para dado privado.

## Como rodar

```bash
npm install
cp .env.example .env      # preencher DATABASE_URL/DIRECT_URL do Supabase (obrigatório)
npm run prisma:migrate -- --name init
npm run db:seed
npm run dev                # http://localhost:3000/dashboard
```

- Testes: `npm test` (vitest run — 140 arquivos hoje). Um único arquivo:
  `npx vitest run tests/nome-do-arquivo.test.ts`.
- Typecheck: `npx tsc --noEmit`. Convenção do repo (ver `HANDOFF.md`): antes de considerar
  uma sessão pronta, rodar suíte completa + `tsc --noEmit` e citar a contagem de
  arquivos/testes no changelog.
- Lint: `npm run lint`.
- Build: `npm run build` (roda `prisma generate` antes do `next build`).
- Robô de imagens local (fotográficas, precisa `codex login`): ver `ROBO-IMAGENS.md`.
- Worker de imagens pagas (servidor, precisa `OPENAI_BILLING_KEY`): `npm run image-worker -- --watch`.

**Divergência encontrada**: o `README.md` diz "SQLite local por padrão, migrável para
PostgreSQL", mas o `.env.example` só traz configuração Postgres/Supabase (pooled 6543 +
direct 5432) e é isso que roda em produção e, pelo `.env` local, também em dev. Não
encontrei nenhum `DATABASE_URL="file:..."` em uso real — o texto do README parece
desatualizado, não invalidei isso com certeza absoluta.

### Variáveis de ambiente (`.env.example` é a referência completa)

`DATABASE_URL`/`DIRECT_URL` (Supabase), `AUTH_SECRET` (sessão/tokens, `openssl rand -hex 32`),
`N8N_WEBHOOK_*` (5 webhooks, também configuráveis por `/settings` — banco tem prioridade
sobre env), `AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL` (texto via OpenRouter), `ML_CLIENT_ID/SECRET`,
`ML_QUOTE_USER_ID`/`ML_PRICING_QUOTE_TTL_MS` (cotação de frete), `BLING_CLIENT_ID/SECRET`
(app único da empresa, fallback quando o projeto não tem app próprio), `CRON_SECRET`
(protege rotas `/api/cron/*`), `CODEX_BIN`/`CODEX_REASONING` (robô local),
`OPENAI_BILLING_KEY`/`OPENAI_IMAGE_*`/`TEXT_CARD_MODE`/`WORKER_*` (worker pago, só servidor).

## Convenções do projeto

- **pt-BR em tudo**: UI, mensagens de erro, comentários de código.
- Rotas de API sempre devolvem `NextResponse.json({ ok: boolean, ... , error?: "mensagem" })`
  com status HTTP condizente (`401` não autenticado, `403` sem acesso, `404` não encontrado).
- Auth: sessão por cookie assinado (`lib/auth-token.ts`, `lib/session.ts`,
  `getSessionUser()`), gate central em `middleware.ts` (não em cada rota) — exceções via
  `PUBLIC_PATHS`/`EXTENSION_PATHS`/`ROBOT_PATHS`. Papel (`role`) vem de `getSessionUser()`;
  Server Components repassam `isAdmin`/role como prop — client components nunca decidem
  papel sozinhos.
- Estilo visual: cores só via as CSS custom properties de `app/globals.css`
  (`--ink`, `--muted`, `--panel`, `--bg`, `--neon`, `--ok`, `--warn`, `--info`, `--danger`,
  `--green-text`), aplicadas com `style={{}}` inline. Nunca cor Tailwind hardcoded
  (`bg-slate-*`, `text-white`) fora da sidebar — isso é verificado por prova executável em
  `docs/rocks/proofs`, não só por convenção.
- `lib/` é organizado por domínio, um arquivo por integração/conceito, com padrão
  **espelhado deliberadamente**: `bling-client.ts` espelha `meli-client.ts`;
  `olist-client.ts`/`olist-products.ts` espelham os pares do Bling. É duplicação
  disciplinada — helpers realmente neutros (ex. `lib/erp-export-shared.ts`) são extraídos,
  mas não existe abstração genérica de "ERP" por decisão de projeto.
- IDs são `cuid()`. Dinheiro está misto no schema: `Float` nos modelos mais antigos
  (`ProductReview.price`) e `Int` em centavos nos mais novos (`BlingPricePushItem.newPriceCents`)
  — checar o modelo antes de assumir a unidade.
- Tabelas de ledger/auditoria (`CreditConsumption`, `PaidImageLog`, `AuditLog`) são
  **append-only e propositalmente sem FK** — a contabilidade precisa sobreviver mesmo se
  produto/projeto/usuário forem apagados.
- Testes em `tests/*.test.ts` (vitest, ambiente `node`), nome espelha o arquivo/feature
  testada, não a pasta de origem.
- `HANDOFF.md` é o changelog técnico de sessão (não é lido pelo usuário final); a data em
  cada entrada é a **data do commit**, não de deploy. `docs/superpowers/{plans,specs}` são
  os planos/specs de design que antecedem features maiores; `docs/rocks/` guarda o
  histórico e as provas do reskin visual de 2026-07.
- Scripts de diagnóstico (`scripts/diag-*.ts`, rodam via `tsx`, leem o banco direto) são
  **temporários e read-only** por convenção — servem pra investigar um incidente específico
  contra produção (ver comentário no topo de cada um) e não fazem parte do fluxo normal do
  app.

### Novidades pro usuário (`lib/patch-notes.ts`)

Sempre que uma feature nova e **visível ao usuário final** for implantada (algo que ele
nota usando o app — um botão novo, uma tela nova, uma mudança de comportamento
perceptível), adicione uma entrada no TOPO do array `PATCH_NOTES` em `lib/patch-notes.ts`,
no mesmo commit da feature. O painel "Novidades" em `/projects` (só visível pra usuários
internos, `role !== "cliente"`) mostra as 5 entradas mais recentes desse arquivo.

**Não conta como "novidade pro usuário"**: bugfix interno, refactor, mudança de
infraestrutura, ajuste que só um desenvolvedor notaria. Esse tipo de mudança continua só
no `HANDOFF.md`.

Formato de cada entrada:

```ts
{
  date: "YYYY-MM-DD",   // data do commit da feature
  title: "...",          // curto, orientado ao usuário (não ao código)
  description: "..."     // 1-2 frases explicando o que mudou e por que importa pra ele
}
```

## Integrações externas

- **n8n**: só executa os HTTP requests montados pela Central e devolve JSON bruto
  (`N8N_WEBHOOK_ML_LOOKUP_URL`) e recebe callbacks legados (`_DECISION_/_EXPORT_/_RANKING_/_PRICING_URL`).
  Configurável por `/settings` (prioridade sobre env). Se cair: busca de candidatos ML
  para de trazer resultado novo; `WebhookLog` mostra a falha.
- **Mercado Livre (API oficial)**: credencial hoje é **global** (`MlCredential`, singleton).
  Existe um plano (`docs/integracao-marketplaces-contas.md`) pra migrar pra credencial
  **por projeto** — ainda não implementado (não existe `ProjectMarketplaceAccount` no
  schema atual). `ML_QUOTE_USER_ID` é só o usuário técnico do caminho de cotação de frete
  (logística fixa em `me2/drop_off`); se a API de cotação falhar ou faltar
  categoria/peso/dimensão, a cotação fica indisponível — **não existe fallback local**.
- **Bling** (`lib/bling-client.ts`, `lib/bling-products.ts`, `lib/bling-api-export.ts`):
  OAuth por projeto (`ProjectBlingApp`) — app próprio do cliente ou, se ausente, o app
  único da empresa via `BLING_CLIENT_ID/SECRET`. Só aceita imagem por **URL pública**
  (nunca upload de arquivo/base64). Ver Armadilhas abaixo para o comportamento de update.
- **Olist/Tiny** (`lib/olist-client.ts`, `docs/integracao-olist-erp.md`): OAuth só no modo
  "app do projeto" (`ProjectOlistApp`) — o app é criado **dentro da conta Tiny do
  cliente**, não existe modo empresa. `refreshToken` **rotaciona a cada uso e expira em
  ~1 dia**; `app/api/cron/olist-token-refresh` (protegida por `Authorization: Bearer CRON_SECRET`,
  rota pública no middleware por isso) faz keep-alive, chamada pelo serviço EasyPanel
  `olist-cron` (não pelo `vercel.json` — ver Arquitetura). Se esse serviço ficar
  desligado/mal configurado, conexões Olist caem silenciosamente após ~1 dia sem uso.
- **Geração de imagem (híbrida)**: fotográficas (slots 1 e 4) rodam **no PC do operador**
  via `codex exec` (assinatura ChatGPT, R$0) — não roda no servidor porque login headless
  do Codex é instável/arriscado por ToS. Cards de texto (slots 2 e 3) rodam no worker do
  servidor com `OPENAI_BILLING_KEY` (chave paga). Chave de time (`Team.keyEnvVar`) fica só
  no nome da env — nunca no banco.
- **IA de texto** (`lib/ai-copy.ts`): via OpenRouter (`AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL`),
  chamada direta da Central — o n8n não participa da geração de texto.
- **Supabase**: Postgres (app) + Storage (imagens geradas). Credenciais de Storage são
  server-side only, nunca expostas ao client.
- **Extensão Chrome** (`tools/ml-pricing-extension`): scraping de dado público de
  concorrência/oportunidade quando a API não cobre; autenticada por token de escopo
  próprio, validado no `middleware.ts`.

## Armadilhas

- **Bling: update de produto existente não baixa foto nova.** A API só baixa a imagem de
  `imagensURL` quando o campo já está **vazio** — em update, se o produto já tem imagem, o
  PUT retorna 200 mas ignora silenciosamente. Fix em `upsertBlingProduct`
  (`lib/bling-products.ts`): manda um PUT extra zerando `imagensURL` antes do PUT real.
  **Nunca** usar `midia.imagens.externas` direto num produto com imagem existente sem
  esse passo — já apagou fotos de um produto real em produção por alguns minutos
  (recuperado na mesma sessão). Ver `HANDOFF.md`, sessão 2026-08-04.
- **Candidato ML não confirmado nunca deve virar dado usado.** `pickDecisionCandidate`
  já caiu em `candidates[0]` mesmo sem confirmação do operador, e uma foto do candidato
  errado foi parar na descrição de um produto real. Regra do dono: "se eu não confirmei,
  não considera" — dado técnico do ML só é usado após decisão humana.
- **Limite de caracteres do título SEO no prompt de IA é só instrução, não trava.** 3 de
  259 títulos gerados passaram de 60 caracteres mesmo com a instrução no prompt. A garantia
  real é `clampTitleSeo` (`lib/ai-copy.ts`), aplicada dentro de `generateCopyWithAi` —
  qualquer novo caminho de geração de copy precisa passar por ali, não confiar só no prompt.
- **Abas/seções da página de produto escondem com CSS `hidden`, nunca desmontam.**
  Necessário porque componentes com poll (galeria de imagens, 30s) ou estado não salvo
  (`ProductAiPanel`, `ManualMlLinkPanel`) quebram/perdem dado se desmontados.
- **Rotas `/api/cron/*` não têm cookie de sessão** — autenticadas via
  `Authorization: Bearer CRON_SECRET`, com exceção própria no `middleware.ts`
  (`PUBLIC_PATHS`). Sem essa exceção o cron nunca roda.
- **Bling API só aceita imagem por URL pública**, nunca upload de arquivo/base64 (retorna
  200 mas não salva) — confirmado testando os três formatos.
- **Sourcing/Oportunidades: catálogo sempre prevalece sobre observação fotográfica** em
  caso de conflito — uma observação de bolso conflitante já inverteu um fato de catálogo e
  contaminou perfil/consultas (fix 2026-08-02).
- **Migrations não rodam no boot do container** (comentário explícito no `Dockerfile`): um
  rollout com oscilação do pooler não pode derrubar todas as réplicas mesmo com schema já
  atualizado. Rodar `npx prisma migrate deploy` manualmente, como job controlado, antes de
  implantar migrations novas.
- Existem worktrees git ativos em `.worktrees/` (`catalogo-drive-sangos`,
  `central-revisao-precificacao`, `curated-ml-competitors`) — trabalho em andamento de
  outras branches, não mexer sem saber o que é.
- **`connection_limit=1` no `DATABASE_URL` já causou incidente em produção** (timeout
  `P2024`/`ECONNRESET` no pooler) — o valor correto documentado é `connection_limit=5` e
  `pool_timeout=30`. Ao tocar em configuração de banco em produção, confirmar esse valor.
- **Rotação de credenciais expostas está pendente** (`HANDOFF-EASYPANEL-2026-07-26.md`):
  Postgres/Supabase, chaves de IA, Mercado Livre, Bling, `AUTH_SECRET`, senha
  administrativa, service role do Supabase, chaves de time e `CRON_SECRET` foram expostos
  em diagnósticos antigos e ainda não foram trocados — tratar como sensível até confirmar
  que a rotação aconteceu.

## Glossário de domínio

- **Curadoria**: fluxo de revisar um produto importado, casar com um anúncio/produto do
  Mercado Livre e aprovar a decisão antes de gerar texto/imagem.
- **ProductReview**: registro central de um produto na fila — único por `(projectId, rowId)`.
- **Candidato** (`MercadoLivreCandidate`): possível anúncio/produto correspondente
  encontrado no ML pra um `ProductReview`.
- **Decisão** (`ReviewDecision`): escolha do operador — qual candidato usar e como
  (`useTechnicalMl`, `useQuestionsMl`).
- **Projeto**: unidade de trabalho, um dono, um ERP de destino fixo (`bling`|`olist`),
  agrupa produtos, importações e rodadas de preço.
- **ERP**: Bling ou Olist/Tiny — sistema de gestão do cliente pra onde o produto aprovado
  é exportado.
- **GTIN**: código de barras do produto. **SKU**: código interno do produto no catálogo do cliente.
- **Rodada de precificação** (`PricingRun`): lote de produtos precificados de uma vez.
- **Concorrente** (`PricingCompetitor`/`ProductMlCompetitorSelection`): outro anúncio no ML
  usado como referência de preço.
- **Sourcing/Oportunidades**: pipeline separado que analisa o catálogo físico do cliente
  pra achar produtos com potencial no ML *antes* de entrarem na curadoria.
- **Robô de imagens**: script que roda no PC do operador (Codex) e gera as 4 imagens de
  marketplace de um produto.
- **Fotográficas (1/4)**: fundo branco + ambientada — geradas grátis no PC do operador.
- **Cards de texto (2/3)**: specs + prova social — gerados por IA paga no servidor.
- **Ledger**: tabela append-only de contabilidade (créditos, consumo, uso pago de imagem).
- **WebhookLog**: auditoria de toda chamada inbound/outbound relevante (n8n, Bling, Olist, ML).

## O que NÃO fazer

- Não editar à mão `prisma/dev.db`, `tsconfig.tsbuildinfo`, `.next/`, `node_modules`,
  `package-lock.json` — gerados.
- Não commitar `.env` (já no `.gitignore`) nem logar `access_token`, `refresh_token`,
  `client_secret`/`clientSecret` ou `partner_key` em `WebhookLog` ou console.
- Não usar dado técnico do Mercado Livre antes de decisão humana confirmada — é regra de
  produto, não só técnica (ver Armadilhas).
- Não adicionar FK às tabelas ledger (`CreditConsumption`, `PaidImageLog`, `AuditLog`) —
  quebra a garantia de sobrevivência da trilha de auditoria.
- Não rodar `prisma migrate deploy` no boot do container — é job manual controlado (ver
  comentário no `Dockerfile` e Armadilhas).
- Não misturar as chaves de imagem: a paga (`OPENAI_BILLING_KEY`) e a de time
  (`Team.keyEnvVar`) existem **só no servidor**; o PC do operador só precisa da assinatura
  Codex logada localmente.
- Não pular hooks/verificação (`--no-verify`) nem testar contra produção sem avisar — o
  histórico do projeto tem testes ao vivo contra dado real de cliente (ver `HANDOFF.md`),
  o que exige cuidado e plano de reversão, não é trivial.
