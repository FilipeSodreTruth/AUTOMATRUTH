# Times com chaves OpenAI próprias: worker multi-lane — Design

- **Data:** 2026-07-03
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** o worker de servidor dos cards pagos (slots `2-especificacoes` / `3-avaliacoes` via OpenAI) usa hoje **uma** chave (`OPENAI_BILLING_KEY`) com um rate limiter global de **5 imagens/min** (tier 1 da conta). Para multiplicar o throughput, dividir os operadores em **times**, cada time com sua **própria conta OpenAI** (chave própria), e o worker passa a rodar **uma lane independente por time** — cada uma com sua chave e seu limiter de 5/min. 5 times = **25 img/min** (5×).

## 1. Contexto e problema

Depois da fila justa (spec `2026-07-02-worker-fila-justa-paralela-design.md`, mergeada em `c3bd445`), o worker já é justo e paralelo, mas o **teto duro** continua sendo o rate limit da OpenAI: **5 imagens/min, por organização/conta** (medido no painel, tier 1, compartilhado entre gpt-image-1/1.5/2). Uma chave só = 5/min, faça o que fizer no código. 300 produtos (600 imagens pagas) ≈ **2h**.

**Fato crítico (confirmado no brainstorming):** o rate limit é da **organização/conta**, não da API key. Múltiplas keys/projects **dentro da mesma conta** dividem o mesmo balde de 5/min — não aceleram nada. Multiplicar throughput via chaves exige **contas OpenAI separadas** (cada conta = organização = seu próprio 5/min). A decisão da equipe foi abrir **5 contas OpenAI separadas** (5 billings), uma por time.

## 2. Decisões (do brainstorming)

- **Execução: servidor multi-chave (zero-touch).** O mesmo worker do EasyPanel continua rodando tudo; ninguém instala nem roda nada localmente. As chaves pagas ficam **só no servidor**. (A "Alternativa 2 — local por time" foi descartada: fricção pro operador + chave paga em máquina de operador = risco de vazamento.)
- **5 contas OpenAI separadas.** Cada time tem sua conta/chave própria (tier 1 = 5/min cada). É o único jeito de os 5× serem reais. A `OPENAI_BILLING_KEY` atual vira a chave de **um** dos times (a conta principal não fica órfã).
- **1 usuário = 1 time.** Relação simples `User.teamId` (opcional). Sem many-to-many.
- **Chaves via env do servidor.** Os vínculos usuário→time ficam no banco; as chaves ficam em envs do EasyPanel (`TEAM_1_KEY`, `TEAM_2_KEY`, …). O `Team` guarda só o **nome da env** (`keyEnvVar`), nunca a chave. Vantagem: chave nunca toca banco/repo; troca de chave é no EasyPanel. Custo: criar/rotacionar chave exige mexer no EasyPanel (aceito).
- **Dono sem time NÃO gera.** Produto cujo dono não está em nenhum time fica **pendente** (não entra no ciclo), com contador visível. Força a organização. Mitigação: registrar a conta principal como um time e atribuir todo mundo (inclusive suporte).
- **Reaproveita a fila justa.** Dentro de cada lane, mantém `interleaveByOwner` + `runPool` + `createRateLimiter` + `withRateLimitRetry` de `lib/worker-scheduling.ts`. Nenhum util novo de orquestração — só uma função de **partição por time**.

## 3. Arquitetura

O `runCycle()` passa de "um pool global" para "particiona por time → um pool por time, em paralelo":

1. **Busca** (igual, + time do dono): o `findMany` resolve, para cada produto, o **time do dono** (`Project.owner.teamId`). Inclui `project: { select: { owner: { select: { teamId: true } } } }`.
2. **Elegibilidade** (igual à de hoje): descarta `ownImages`, sem slot de texto pendente, sem descrição, sem referência paga.
3. **Partição por time** (`partitionByTeam`, pura e testável): agrupa os elegíveis por `teamId` do dono. Produtos de dono **sem time** vão para um balde `sem-time` **separado**, que **não** é gerado (só contado/logado).
4. **Uma lane por time ativo:** para cada time `active`, resolve `process.env[team.keyEnvVar]`. Se a env faltar/estiver vazia → **loga erro claro e pula só aquela lane** (não derruba as outras). Cada lane monta seu próprio `createRateLimiter(imagesPerMin)` e roda `interleaveByOwner` (justiça entre donos do mesmo time) + `runPool(concurrency)` com a **chave daquele time**.
5. **Paralelismo entre times:** `await Promise.all(lanes.map(runLane))`. Total em voo ≤ `nTimes × concurrency`; ritmo total ≤ `nTimes × imagesPerMin`.
6. **Custo:** soma o `usd` de todas as lanes; `cost-cap` (`IMAGE_COST_CAP_BRL`) continua **global**, checado ao acumular.

### Funções (novas/alteradas)

```ts
// pura — agrupa itens por time do dono; devolve o mapa por time + a lista "sem time".
// teamOf(item) => string | null  (null/"" = sem time)
partitionByTeam<T>(items: T[], teamOf: (t: T) => string | null): {
  byTeam: Map<string, T[]>;   // só times com pelo menos 1 produto
  semTime: T[];               // não gerados neste ciclo
}

// runCycle: para cada time ativo com produtos, monta a lane e roda em paralelo.
// resolveKey(team) => string | null  (process.env[team.keyEnvVar]; null se ausente)
```

`processProduct` (extraída na spec anterior) é reutilizada **sem mudança**, exceto por receber a **chave/baseUrl da lane** como parâmetro (hoje lê `billingKey`/`billingBaseUrl` de módulo; passa a receber por argumento).

## 4. Modelo de dados

```prisma
model Team {
  id         String   @id @default(cuid())
  name       String
  keyEnvVar  String   // nome da env do servidor com a chave (ex.: "TEAM_1_KEY")
  active     Boolean  @default(true)
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  members    User[]
}

// User ganha:
//   teamId String?
//   team   Team?   @relation(fields: [teamId], references: [id], onDelete: SetNull)
```

Migração **aditiva**: nada existente quebra. `teamId` nulo em todos os usuários no começo (todos "sem time" até serem atribuídos).

## 5. Tela de administração

Rota/página só para `role = "admin"` (suporte). Componentes:

- **Times:** listar / criar / editar (nome, `keyEnvVar`, `active`). Sem campo de chave — a chave é a env; a UI só mostra se a env **está presente** no servidor (✓/✗), nunca o valor.
- **Usuários:** lista com um seletor de time por usuário (mover pessoa pro time). Salvar via API (`PATCH`/action) que seta `User.teamId`.
- **Aviso de cobertura:** banner *"⚠️ N usuários sem time — produtos deles não serão gerados"* com atalho pra atribuir.

APIs (server actions ou route handlers, protegidas por `role = admin`):
- criar/editar/desativar time;
- atribuir usuário a time (`teamId`);
- listar status das envs de chave (presente/ausente) sem expor valores.

## 6. Configuração (envs)

- `TEAM_1_KEY` … `TEAM_5_KEY` (as 5 contas OpenAI). Nome livre — o que vale é o `keyEnvVar` de cada `Team` bater com o nome da env. A `OPENAI_BILLING_KEY` de hoje pode ser reaproveitada como a env de um dos times (ou copiada para `TEAM_1_KEY`).
- `OPENAI_BILLING_BASE_URL` (mantido) como base URL padrão de todas as lanes; se algum dia um time precisar de base própria, é extensão futura (não no v1).
- `WORKER_CONCURRENCY` (padrão 5) e `WORKER_IMAGES_PER_MIN` (padrão 5): agora **por lane**. Teto real por lane = tier da conta daquele time.
- Mantidos: `OPENAI_IMAGE_MODEL_TEXT`, `OPENAI_IMAGE_QUALITY_TEXT`, `TEXT_CARD_MODE`, `BRL_PER_USD`, `IMAGE_COST_CAP_BRL`.
- Args de linha de comando seguem (`--watch`, `--interval`, `--limit`, `--project`, `--dry`). Com `--project`, o ciclo naturalmente vira as lanes dos times donos daquele projeto.

## 7. Erros, rate limit e observabilidade

- **429 por lane:** cada conta tem seu próprio balde; `withRateLimitRetry` (backoff + Retry-After) trata isolado. 429 de um time não afeta outro.
- **4xx não-429:** pausa o produto (comportamento atual), dentro da lane.
- **Lane sem chave configurada** (`process.env[keyEnvVar]` ausente/vazia): loga `[time <nome>] SEM CHAVE (<keyEnvVar>) — pulando lane` e segue com as outras. Não crasha o ciclo.
- **Isolamento entre lanes:** uma lane que lança não derruba as demais (`Promise.all` com cada lane capturando seus próprios erros por produto via `runPool`).
- **Contadores por ciclo (log):** por time, `[time <nome>] G gerados, U$ X`; e uma linha global `M produtos SEM TIME (não gerados)` quando `semTime.length > 0`, para o admin agir.

## 8. Segurança

- Chaves pagas **só no servidor** (envs do EasyPanel). **Nunca** no banco, no repo, nem em máquina de operador. O `Team` guarda apenas o nome da env.
- A tela de admin **nunca** exibe o valor de uma chave — só presença/ausência da env.
- Zero mudança pro operador (mesmo botão, mesmo fluxo). A troca é invisível pra quem gera.

## 9. Testes (Vitest — funções puras)

- `partitionByTeam`: 3 times + alguns sem-time → agrupa correto; balde `semTime` separado e nunca entra na geração; ordem interna preservada (para a fila justa por dono seguir valendo dentro da lane).
- **Roteamento de chave:** produto do dono X (time T) usa `process.env[teamT.keyEnvVar]`; produto de dono de time sem env → lane pulada, produto não gerado nem pausado (volta no próximo ciclo quando a env existir).
- **Isolamento de lane:** uma lane sem chave (ou que lança) não impede as outras de completar; o ciclo soma o custo só das que rodaram.
- **Soma de custo multi-lane:** custo total = soma das lanes; `cost-cap` global respeitado.

## 10. Integração e rollout

- Mudanças: `prisma/schema.prisma` (+`Team`, `User.teamId`) + migração; `scripts/text-image-worker.ts` (partição por time + lane por time); `lib/worker-scheduling.ts` (+`partitionByTeam`); tela/APIs de admin de times. Sem novas dependências.
- **Rollout:**
  1. Migração aditiva (todos sem time).
  2. Deploy do worker novo + setar `TEAM_1_KEY`…`TEAM_5_KEY` no EasyPanel.
  3. Criar os 5 times na tela de admin (nome + `keyEnvVar`).
  4. Atribuir todos os operadores (e a conta suporte) a algum time.
- **Rollback:** com todos os usuários sem time, o worker não gera (comportamento seguro, não gera errado). Para voltar ao modelo antigo, reverter o commit volta à lane única com `OPENAI_BILLING_KEY`.
- **Validação:** `--dry` lista as lanes montadas (por time, com contagem) e o balde sem-time; um teste real com 2 times (cada um com sua chave) confirma geração paralela e contabilidade correta por lane.

## 11. Não-objetivos (YAGNI)

- Many-to-many usuário↔time.
- Base URL / modelo / qualidade **por time** (todas as lanes usam os envs globais de modelo/qualidade). Extensão futura se algum time tiver plano diferente.
- Balanceamento dinâmico de carga entre times (mover produto de um time cheio pra um vazio). O v1 respeita o dono→time fixo.
- Chave no banco (criptografada) — descartado em favor de env (mais simples e sem chave no banco).
- Lane de fallback para dono sem time — descartada por decisão explícita (dono sem time não gera).
