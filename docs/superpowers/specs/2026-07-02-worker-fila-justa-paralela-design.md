# Worker de cards pagos: fila justa por usuário + paralelismo — Design

- **Data:** 2026-07-02
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** o worker de servidor que gera os cards pagos (slots `2-especificacoes` / `3-avaliacoes` via OpenAI) processa hoje uma **fila global e serial**; com vários usuários gerando ao mesmo tempo, todos entram numa fila só e um lote grande trava os pequenos. Tornar o processamento **paralelo** e **justo por usuário (dono)**, sem mudar nada para o operador.

## 1. Contexto e problema

`scripts/text-image-worker.ts` roda no servidor (EasyPanel), em loop (`--watch`, a cada `interval`s). Cada ciclo (`runCycle`):

- Busca **todos** os produtos com `imageGenApproved: true`, `useOwnImages: false`, `relationType != "variation"` — **sem separar por usuário** — ordenados por `createdAt asc`.
- Processa **serialmente** (um `for` de produtos; dentro, cada slot pendente uma chamada OpenAI por vez).

Dois problemas independentes:

1. **Serial = lento:** uma geração por vez; o throughput é o de um processo só.
2. **Fila global (FIFO):** quem aprovou muitos produtos primeiro **bloqueia** quem aprovou poucos depois. Não existe "fila por usuário".

**Restrição:** a chave paga (`OPENAI_BILLING_KEY`) fica **só no servidor** (nunca no PC do operador). A solução escolhida (**Alternativa 1**, zero-touch) mantém tudo no servidor — o operador não instala nem roda nada; muda só o miolo do worker.

## 2. Decisões (do brainstorming)

- **Zero-touch no servidor:** nenhuma mudança para o operador (mesmo botão, mesma chave, mesmo modelo/modo `ai`/`composite`).
- **Fila justa por USUÁRIO (dono).** A unidade de justiça é o **dono** (`Project.ownerId`), não o projeto — assim quem tem 2 projetos não leva vantagem sobre quem tem 1. Produto sem `projectId`/dono cai numa raia "avulsa" (`sem-dono`).
- **Round-robin entre usuários:** alterna 1 produto de cada usuário por vez; dentro de cada usuário mantém FIFO (`createdAt asc`). Os lotes pequenos saem no começo, não presos atrás do lote grande.
- **Paralelismo com pool de concorrência:** `WORKER_CONCURRENCY` gerações simultâneas (padrão **5**, casado com o rate limit atual de **5 imagens/min** do tier 1). O **claim atômico** existente (`claimSlotDirect`, unique `productReviewId_slot` + P2002) já garante zero duplicação sob concorrência.
- **Realidade do rate limit (medido):** a conta está no **tier 1 = 5 imagens/minuto**, **compartilhado** entre `gpt-image-1/1.5/2`. Isso é o teto duro: concorrência acima de ~5 **não acelera** (só gera 429, absorvido pelo backoff). O ganho do paralelismo é tirar do serial (~3-4/min, que nem satura o teto) para **5/min cheios**; o ganho da fila justa independe do teto. Velocidade real acima de 5/min só com **tier maior** ou **chave por operador** (fora deste escopo).
- **429 é transiente, não permanente.** Hoje `is4xx = status>=400 && <500` trata **429 (rate limit) como erro permanente e pausa o produto** — errado, e pioraria com concorrência. 429 passa a ter **retry com backoff**; só 4xx **não-429** pausa o produto.
- **Sem novas dependências.** Pool de concorrência e round-robin são funções puras próprias.

## 3. Arquitetura

`runCycle()` passa de "busca + `for` serial" para "busca + monta ordem justa + pool paralelo":

1. **Busca** (igual, + dono): o `findMany` inclui `project: { select: { ownerId: true } }` para saber o dono de cada produto.
2. **Elegibilidade** (igual à de hoje, extraída para uma função pura testável): descarta produtos com `ownImages`, sem slot de texto pendente (`pendingTextSlots`), sem descrição, ou sem referência paga (`pickPaidReference`). Sobram os **produtos elegíveis** com seus dados resolvidos (título, desc, referência, artDirection pendente de resolver dentro do processamento).
3. **Agrupa por dono** → um array de raias, cada uma FIFO por `createdAt`.
4. **Round-robin** (`interleaveByOwner`): intercala as raias — item 0 de cada dono, depois item 1 de cada, etc. — produzindo **uma lista ordenada justa**.
5. **Pool paralelo** (`runPool`): roda a lista por um pool de tamanho `WORKER_CONCURRENCY`; ao terminar um item, começa o próximo da lista. Cada item = **processar 1 produto** (seus slots pendentes) via a função `processProduct` extraída do corpo atual.
6. **Soma de custo:** cada `processProduct` devolve o `usd` gasto; o ciclo soma com segurança e mantém o log/`cost-cap` como hoje.

### Funções (novas/extraídas)

```ts
// pura — intercala grupos por dono (round-robin), preservando ordem interna.
interleaveByOwner<T>(items: T[], ownerOf: (t: T) => string): T[]

// pura — roda `items` por `worker`, no máximo `concurrency` em paralelo.
// resolve quando todos terminam; um item que lança NÃO derruba os outros.
runPool<T, R>(items: T[], concurrency: number, worker: (t: T) => Promise<R>): Promise<R[]>

// extraída do corpo atual do for — processa os slots pendentes de UM produto.
// devolve { usd } (custo somado do produto). Erros por slot tratados dentro.
processProduct(product, ctx): Promise<{ usd: number }>
```

## 4. Tratamento de erros e rate limit

- **429 (rate limit):** dentro do processamento do slot, ao receber **HTTP 429**, espera com **backoff exponencial** (ex.: 2s, 4s, 8s; até 3 tentativas) e re-tenta a **mesma** chamada. Se persistir, trata como transiente (volta no próximo ciclo) — **nunca** pausa o produto por 429. `Retry-After` do header, se presente, tem prioridade sobre o backoff calculado.
- **4xx não-429 (400/401/403/…):** permanece o comportamento atual — erro determinístico, **pausa o produto** (`imageGenApproved=false` + `imageGenError`) para não re-cobrar. Recusa de política (`moderation_blocked`/safety) idem.
- **5xx / rede (sem status):** transiente — libera o slot e re-tenta no próximo ciclo (como hoje).
- **Isolamento de falha:** um produto que falha **não derruba** o pool nem os outros produtos (`runPool` isola exceções por item).
- **Claim sob concorrência:** duas tarefas na mesma raia nunca colidem (round-robin não repete produto); e mesmo com dois workers/instâncias, o claim atômico + P2002 protege.

## 5. Configuração (envs)

- `WORKER_CONCURRENCY` (padrão **5**): nº de gerações simultâneas, casado com o rate limit atual (**5 img/min**, tier 1). **O teto real não é o código, são dois limites externos:** (a) o **rate limit da chave OpenAI** (hoje 5 img/min compartilhado — acima dele só vêm mais 429, o backoff segura mas o throughput não sobe); (b) **CPU/RAM do container** (no modo `composite`, cada card roda Satori+resvg+sharp, pesado de CPU; no modo `ai` é leve). **Dimensionamento:** só aumentar `WORKER_CONCURRENCY` acima de 5 **depois** que o tier da OpenAI subir (mais img/min), observando 429 nos logs e CPU/RAM do container.
- (Mantidos) `OPENAI_BILLING_KEY`, `OPENAI_IMAGE_MODEL_TEXT`, `OPENAI_IMAGE_QUALITY_TEXT`, `TEXT_CARD_MODE`, `BRL_PER_USD`, `IMAGE_COST_CAP_BRL`.
- Args de linha de comando existentes seguem (`--watch`, `--interval`, `--limit`, `--project`, `--dry`). Com `--project`, o round-robin naturalmente vira uma raia só (comportamento equivalente ao de hoje, porém paralelo).

## 6. Fallbacks e não-objetivos

- **Teto por usuário por ciclo** (limitar quantos itens de um mesmo dono entram por ciclo): **fora do v1** — o round-robin já garante que os pequenos saem cedo. Fica como melhoria futura (`WORKER_MAX_PER_OWNER`) se necessário.
- **Múltiplas instâncias/containers do worker:** fora de escopo — o claim atômico já permitiria, mas o v1 resolve com paralelismo **dentro de um processo**.
- **Isolamento físico por operador / robô local dos cards pagos:** era a Alternativa 2, **descartada** (fricção pro operador; só valeria com chave por operador).
- **Slots 1/4 (robô Codex local):** inalterados — este worker é só dos slots de texto 2/3.
- **Mudança na UI/fluxo do operador:** nenhuma.

## 7. Testes (Vitest — funções puras)

- `interleaveByOwner`: 3 donos com tamanhos diferentes (ex.: [A×5, B×2, C×1]) → ordem intercalada correta, FIFO interno preservado, o dono pequeno aparece cedo.
- `runPool`: roda N itens com concorrência K → todos completam; **nunca** mais que K em voo ao mesmo tempo (contador de "em voo"); um item que lança não impede os demais e o pool resolve.
- **Classificação de erro 429:** 429 é tratado como **transiente/retry**, não como 4xx-permanente (o produto **não** é pausado).
- **Backoff:** respeita `Retry-After` quando presente; senão backoff exponencial; desiste após N tentativas sem pausar o produto.
- **Soma de custo:** `processProduct` devolve `usd` e o ciclo soma corretamente sob paralelismo (sem perder contabilidade).

## 8. Integração e rollout

- Mudança **isolada** em `scripts/text-image-worker.ts` (+ um módulo util `lib/worker-scheduling.ts` para `interleaveByOwner`/`runPool`, testável). Sem mudança de schema, de rota, de UI, nem no robô local.
- Deploy: rebuild normal do worker no EasyPanel. Setar (opcional) `WORKER_CONCURRENCY`. Sem novas deps.
- **Rollback:** `WORKER_CONCURRENCY=1` reproduz o comportamento serial (mantendo a fila justa); reverter o commit volta ao serial-FIFO.
- **Validação:** `--dry` lista a ordem justa montada; um teste real com 2 "donos" (um lote grande + um pequeno) confirma que o pequeno sai no começo, e o log de custo por ciclo continua correto.
