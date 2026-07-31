# Comercialização do AUTOMATRUTH — contas CLIENTE

> Spec aprovado em 2026-07-31. Origem: proposta comercial aceita pela equipe
> (planos de cadastros com limite de quantidade e prazo, ex.: Plano 100 —
> 100 produtos / 30 dias / R$ 1.497; modalidade personalizada a R$ 3,50/produto).

## Objetivo

Vender o AUTOMATRUTH como serviço: o admin cria contas de clientes com um pacote
de **cadastros** (produtos finalizados) e um **prazo de acesso**. A conta funciona
até esgotar um dos dois; depois entra em grace (só leitura + export) e por fim
bloqueia. Renovação soma saldo e reinicia o prazo. O admin acompanha uso, custo
de IA, receita e margem por cliente.

## Decisões de produto (fechadas com o Matheus)

| Tema | Decisão |
|---|---|
| Evento de consumo | 1 cadastro é debitado quando **título + descrição aprovados E as 4 fotos aprovadas** |
| Fotos do cliente | As **4 fotos são pagas** (OpenAI), sem robô Codex; slots 1/4 usam o default photographic (`gpt-image-2`/medium) |
| Conta OpenAI | Time único **"Clientes"** (Team normal, env própria, ex.: `TEAM_CLIENTES_KEY`) |
| Limite atingido | **Grace de 15 dias** (login ok, leitura e export ok, mutações bloqueadas) → depois **bloqueio de login** |
| Renovação | **Soma o saldo restante**; prazo passa a contar da data da renovação |
| Planos | **Campos livres + presets de UI** (sem catálogo de planos no banco) |
| Receita | Admin registra **valor cobrado (R$)** em cada concessão; relatório cruza com custo real de IA (`PaidImageLog`) |
| Escopo do cliente | Só o fluxo: Projetos, Importar, Produtos, Progresso + conexões Bling/Olist + rodapé (Criar apps, Ajuda, Configurações). **Sem** Robô de fotos, **sem** Análises (sourcing/ranking/precificação), sem admin |
| Logins | **Vários logins por cliente** dividindo o mesmo pacote; todos veem os mesmos projetos da conta |

## Modelo de dados (Prisma, migrations aditivas)

Três estruturas novas, no padrão de ledger do app (`PaidImageLog`/`AuditLog`):

- **`ClientAccount`** — o cliente (empresa): `name`, `notes?`, `suspendedAt?`
  (bloqueio manual do admin, independente de saldo/prazo), timestamps.
- **`CreditGrant`** (append-only) — cada venda/renovação: `clientAccountId`,
  `credits Int`, `accessDays Int`, `amountBrl Float?`, `grantedByEmail`,
  `note?`, `createdAt`. Renovar = inserir linha; nada é sobrescrito.
- **`CreditConsumption`** (append-only, **sem FK** — sobrevive à exclusão de
  produto/projeto/usuário) — `clientAccountId`, `productReviewId @unique`
  (idempotência), `productName`, `projectId?/projectName?`, `userEmail?` (quem
  completou a aprovação), `createdAt`.
- **`User`**: role ganha o valor `"cliente"` (campo já é string livre) e o campo
  `clientAccountId String?` (FK com `onDelete: SetNull`).

**Tudo derivado, nada armazenado:**

- Saldo = Σ `credits` dos grants − contagem de consumptions.
- Validade = `createdAt` do **último** grant + `accessDays` dele.
- Estado = calculado na leitura (sem cron/job):
  - `ativa`: agora < validade E saldo > 0 E sem `suspendedAt`.
  - `grace`: limite atingido há ≤ 15 dias. O relógio do grace parte do que
    acabou primeiro: a validade (prazo vencido) ou o `createdAt` do consumo que
    zerou o saldo.
  - `bloqueada`: grace expirado, ou `suspendedAt` preenchido.

## Medição e enforcement

- **Reserva na importação.** Import em projeto de conta cliente é bloqueado
  quando `(produtos ativos ainda não consumidos) + consumidos ≥ Σ credits`.
  "Ativos" = `ProductReview` em projetos da conta que não estejam na lixeira
  (`deletedAt` nulo). Apagar produto (remove a linha) ou excluir projeto
  (soft-delete) libera a reserva automaticamente — é consulta, não contador.
  Motivação: o débito só acontece na aprovação final — sem reserva, um cliente
  com plano de 100 importaria 500 e a Truth pagaria a IA de 400 produtos
  infinalizáveis.
- **Consumo.** Helper novo `lib/client-credits.ts`, chamado nos dois pontos de
  aprovação existentes: `app/api/products/[id]/ai-approval/route.ts` (texto) e
  `app/api/products/[id]/images/route.ts` PATCH (slot). Quando copy
  `ai_approved` E os 4 slots `approved`, insere a consumption; o `@unique` em
  `productReviewId` torna reaprovação/regeneração inócua.
- **Consumo é definitivo.** Desaprovar texto ou rejeitar imagem depois do
  consumo **não devolve** crédito (fecharia a brecha aprova → exporta →
  desaprova). O cliente pode continuar refinando produto já consumido sem custo.
- **Gating por estado.** Em `grace`: rotas de mutação de conteúdo (importar,
  gerar copy, gerar/regerar imagem, aprovar produto novo) respondem 403 com
  mensagem clara; leitura e export seguem. Em `bloqueada`: login recusado com
  orientação de renovação. Suspensão manual (`suspendedAt`) equivale a
  `bloqueada`.

## As 4 fotos pagas

- Worker pago gera **os 4 slots** quando o projeto pertence a conta cliente
  (hoje gera só 2/3 "text"). Slots 1/4 usam `ROLE_DEFAULTS.photographic`.
- A fila do robô Codex (`/api/images/pending`) **exclui** produtos de projetos
  de clientes — operador com robô local nunca gera foto de cliente.
- Usuário cliente **precisa** de time; criar sem time é erro de validação (hoje
  user sem time = imagem pendente em silêncio, por design — inaceitável para
  cliente pagante). Time único "Clientes" criado pelo admin nas telas atuais.
- Custo por cliente sai do `PaidImageLog` existente (por user/team), sem
  mudança no ledger.

## Telas do admin

- **`/clientes`** (admin-only): lista de contas — nome, usuários, saldo,
  reservado, validade, estado (chip `ativa`/`grace`/`bloqueada`); criar conta;
  criar usuário vinculado (role `cliente` + time obrigatório); **conceder
  pacote** (credits + dias + valor cobrado; presets de UI "Plano 100 · 30
  dias" apenas preenchem os campos); suspender/reativar; histórico de grants e
  consumos.
- **`/usage`**: seção nova "Clientes" — por conta: contratado, consumido,
  saldo, validade, custo de IA (US$/R$ via `PaidImageLog`), receita
  (Σ `amountBrl`) e margem.

## Experiência do cliente

- **Sidebar por role** (`AppShell` recebe a role do layout server-side):
  cliente vê Fluxo (Projetos, Importar, Produtos, Progresso), Conexões (Bling,
  Olist) e rodapé (Criar apps, Como funciona, Configurações). Sem Robô, sem
  Análises, sem /usage. As rotas ocultas também respondem 403/redirect no
  servidor — esconder do menu não é segurança.
- **Card "Meu plano"** no dashboard: barra usados/contratados, reservados,
  validade, aviso quando restar ≤10% do saldo ou ≤5 dias. Em grace, banner
  fixo em todas as páginas: "Seu plano terminou — você pode exportar até
  DD/MM. Fale com a Truth para renovar."
- **Projetos compartilhados na conta**: `canAccessProject` passa a aceitar
  usuários da mesma `ClientAccount`. Operadores continuam vendo só os próprios
  projetos; admin vê tudo.

## Segurança (incluído no escopo)

- Tornar `AUTH_SECRET` obrigatório: `lib/auth-token.ts:12` hoje cai em
  `ML_CLIENT_SECRET`, o que permite forjar sessão de admin. Com cliente pagante
  dentro do app isso é crítico. Falhar no boot se `AUTH_SECRET` ausente e
  adicionar ao `.env.example`.

## Testes (TDD)

- `lib/client-credits.ts` nasce como lib pura com testes de borda: prazo
  vencendo hoje, saldo zerando com produtos em revisão, renovação durante o
  grace, dupla aprovação concorrente (unique segura), estorno de reserva ao
  deletar produto/projeto, suspensão manual.
- Gating de rotas: import/geração/export por estado da conta; 403 das rotas de
  análises/robô para role cliente; sidebar por role.
- Worker: projeto de cliente enfileira 4 slots pagos; `/pending` do robô não
  devolve produtos de cliente.
- Portões de merge do repo: `npm test` + `npx tsc --noEmit` + `npm run build`.

## Fora de escopo (YAGNI)

Pagamento online/gateway, catálogo de planos no banco, e-mails automáticos de
aviso, portal de autoatendimento de renovação, multi-moeda/idioma.
