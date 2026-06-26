# Design — Geração híbrida de imagens no AUTOMATRUTH (Codex grátis + OpenAI API paga)

Data: 2026-06-26
Branch: `feat/geracao-hibrida-imagens`
Componentes principais: `scripts/codex-image-lib.mjs`, `scripts/codex-image-robot.mjs`,
`app/api/images/*`, + novo worker de servidor.

## Contexto e dor

Hoje as 4 imagens de cada produto são geradas **100% pelo Codex** (`codex exec --image
... $imagegen`) no robô local (`scripts/codex-image-robot.mjs` → `runCodexImage` em
`scripts/codex-image-lib.mjs`). Custo em reais = **zero** (assinatura Codex), mas:

1. **`codex exec` é pesado** — roda o loop agêntico completo e estoura entrada/raciocínio
   por imagem; queima as **janelas de rate-limit** (5h/semanal) rápido demais. Essa é a
   dor central ("gasto de tokens").
2. As 4 imagens disputam a mesma janela do Codex, limitando a vazão do time.

Esta mudança **não** busca trocar a qualidade — busca **cortar o consumo de janela do
Codex** e tornar o custo previsível, aplicando a estratégia **híbrida por papel** já
validada em design no projeto `marketplace-creative-agent` (spec
`2026-06-26-geracao-hibrida-imagens-design.md` daquele repo).

## Decisão central — híbrida por papel, duas rotas, dois workers

Cada um dos 4 criativos recebe uma **rota** segundo seu **papel**:

| Slot | Papel | Rota | Onde roda | Modelo default | Custo |
|---|---|---|---|---|---|
| `1-fundo-branco` | `photographic` | **Codex** (ambiente herdado) | robô **local** | `gpt-image-2` medium | **R$0** |
| `4-ambientada` | `photographic` | **Codex** (ambiente herdado) | robô **local** | `gpt-image-2` medium | **R$0** |
| `2-especificacoes` | `text` | **OpenAI API paga** | **servidor** | `gpt-image-1-mini` medium | usage billing |
| `3-avaliacoes` | `text` | **OpenAI API paga** | **servidor** | `gpt-image-1-mini` medium | usage billing |

Premissa-chave (definida pelo usuário): chamar a geração com a credencial do **ambiente
Codex** não gera custo incremental (já coberto pelo plano). Apenas `2`/`3`, geradas com a
**chave OpenAI paga separada**, entram em *usage billing*.

### Por que dois workers (e não um `if` no robô)

`1/4` exigem o **login do Codex** → têm que rodar no **PC do operador** (robô local).
`2/3` são uma **chamada HTTP com chave de API** → não precisam do Codex e podem rodar no
**servidor**, onde a chave paga mora num lugar só. Logo:

- 🖥️ **Robô local (Codex, grátis):** reivindica e gera **só** `1/4`.
- ☁️ **Worker de servidor (OpenAI paga):** reivindica e gera **só** `2/3`.

Os dois **compartilham a mesma fila** já existente (`pending`/`claim`/`upload`/
`art-direction` + a unicidade `@@unique([productReviewId, slot])` como trava
anti-duplicação). Não há fila nova; há um **segundo consumidor** dela.

**Ganhos:**
- Chave paga **nunca sai do servidor** (sem espalhar segredo pelos PCs dos operadores).
- Controle de custo central (estimador + cap numa conta só).
- O robô local fica **pela metade** (só `1/4`) → menos janela de Codex queimada.
- `2/3` saem **mesmo sem ninguém com o robô ligado** (a parte que depende do Codex é só
  `1/4`).

## Alavanca de tokens — caminho leve para `1/4`

Hoje `1/4` vão por `codex exec` (agêntico, caro em janela). A mudança é trocar a rota
Codex de **`codex exec` → chamada direta ao `image_gen.py`** (o mesmo script de sistema
em `~/.codex/skills/.system/imagegen/scripts/image_gen.py` que o `marketplace-creative-
agent` usa), herdando o ambiente Codex (custo R$0, sem o overhead agêntico).

**Gate de validação (condição do usuário):** o caminho leve só vira default **depois** de
comprovar, em alguns produtos reais, que a qualidade das fotográficas se mantém vs.
`codex exec`. Até lá, `codex exec` permanece disponível por flag como fallback/comparação.

## Referências por rota (controle de custo)

O custo pago é **dominado pelo input das fotos de referência** (~$0,012/img). Decisão:

| Rota | Nº de referências | Motivo |
|---|---|---|
| `1/4` (Codex, grátis) | **até 3** | fidelidade; custo zero |
| `2/3` (OpenAI, paga) | **exatamente 1** | controla custo → meta ~R$22/100 |

A **1 referência** dos cards pagos é a **foto principal do anúncio** — selecionada por
prioridade (a primeira de `resolveAiReferenceUrls`, tipicamente `pictures[0]`/`imageUrl`
do candidato ML), **nunca aleatória** (princípio de matching: priorizar marca/produto
correto). Flag para ajustar o nº de refs do lado pago se um produto específico precisar.

## Custo — expectativa

`1/4` = **R$0**. Custo do lote = só `2/3` (2 imagens × 100 produtos = 200 imagens),
gpt-image-1-mini medium + **1 referência**:

| Item | Valor |
|---|---|
| output 1024 (mini medium) | ~$0,011/img |
| input (1 referência) | ~$0,012/img |
| por card | ~$0,023 |
| × 200 imagens | ~$4,60 |
| × câmbio R$5,50 | **~R$25** |

Meta do usuário: **~R$22/100**. Atendida com mini medium + 1 ref. **É estimativa**
(preços públicos jun/2026) — confirmar com `--dry-run` + a `usage` real da primeira
rodada paga. Se 3 refs fossem enviadas no lado pago, o custo ~triplicaria (input domina)
e estouraria — por isso o limite de 1 ref é decisão fechada.

## Arquitetura / componentes

### 1. Mapa de papéis (constantes compartilhadas)
- `IMAGE_ROLES = { "1-fundo-branco": "photographic", "4-ambientada": "photographic",
  "2-especificacoes": "text", "3-avaliacoes": "text" }`
- `ROLE_DEFAULTS = { photographic: { model: "gpt-image-2", quality: "medium" },
  text: { model: "gpt-image-1-mini", quality: "medium" } }`

### 2. Particionamento da fila por papel
`GET /api/images/pending` ganha filtro por papel/slots (ex.: `?roles=photographic` ou
`?slots=1-fundo-branco,4-ambientada`). Cada worker pede só os seus slots. Sem o filtro,
mantém o comportamento atual (compat). `claim`/`upload`/`art-direction` ficam iguais.

### 3. Robô local (`1/4`, Codex, caminho leve)
- `scripts/codex-image-robot.mjs`: passa a pedir `?roles=photographic` no `pending` e a
  reivindicar só `1/4`.
- `scripts/codex-image-lib.mjs`: nova função de geração via `image_gen.py` direto
  (`runImageGenLocal`), herdando o ambiente (sem `env_overrides`). `runCodexImage`
  (`codex exec`) permanece, selecionável por flag `--engine codex-exec|image-gen` até o
  gate de validação aprovar o caminho leve como default.
- Mantém até 3 referências (`CODEX_REFS`).

### 4. Worker de servidor (`2/3`, OpenAI paga)
- Novo módulo no app (acesso direto a Prisma + Supabase via libs compartilhadas — **sem
  passar pela API HTTP do robô**, evitando o vai-e-vem de token):
  1. Busca produtos aprovados (`imageGenApproved`) com slots `text` faltando (mesma
     elegibilidade do `pending`).
  2. **Claim** do slot (reusa a lógica/trava `@@unique([productReviewId, slot])`).
  3. Gera via **OpenAI Images API** (`gpt-image-1-mini`), prompt vindo do **diretor de
     arte** já existente (a copy de `2/3` já é decidida no servidor), enviando
     **exatamente 1 referência** (a principal).
  4. **Upload** para o Supabase + upsert `ProductImage` `pending_review` (reusa a lib de
     storage e o mesmo caminho `${projectId}/${productId}/${slot}.png`).
- **Agendamento (sweep):** endpoint protegido `POST /api/images/generate-text` que faz
  uma passada, disparado por um scheduler (cron do EasyPanel / pinger externo), **ou**
  um intervalo in-process no boot do app. Mecanismo final escolhido no plano; o requisito
  é **geração periódica server-side**, idempotente e tolerante a restart (a trava de
  claim já garante não-duplicação se houver mais de uma réplica).
- A chamada paga é **fire-and-retry** pela própria varredura: falha → slot volta na
  próxima passada (mesmo padrão do robô).

### 5. Credenciais
- **Codex (`1/4`):** subprocess **herda o ambiente** atual; o pipeline **não sobrescreve**
  nada (mantém custo zero).
- **Paga (`2/3`):** chave **só no env do servidor** — `OPENAI_BILLING_KEY` (obrigatória),
  `OPENAI_BILLING_BASE_URL` (default `https://api.openai.com/v1`). Nunca distribuída aos
  PCs. Sem chave + slots `text` pendentes → **erro claro** no produto (sem fallback
  silencioso na fase 1; ver "Fora de escopo").

### 6. Estimador de custo + cap
- Estima **só `2/3`** (`1/4` = R$0): `nº cards pagos × (output_mini_medium + 1 ref input)`
  → USD → BRL via `BRL_PER_USD` (default `5.5`). Tabela de preços (output 1024, jun/2026):
  `gpt-image-1-mini` low `0.005` / medium `0.011` / high `0.036`; `REFERENCE_INPUT_USD`
  ≈ `0.012`/img.
- `IMAGE_COST_CAP_BRL`: **avisa** se a projeção estourar (não aborta).
- Registra custo estimado por produto/lote (campos `tokens*` do `ProductImage` já existem;
  + log consolidado). Compara com a `usage` real da OpenAI na primeira rodada.

## Fluxo de dados

```
Produto aprovado (imageGenApproved=true)
  ├─ Robô local  → pending?roles=photographic → claim 1/4 → image_gen.py (env Codex, R$0,
  │                até 3 refs) → upload → pending_review
  └─ Worker srv  → varre slots text pendentes → claim 2/3 → OpenAI gpt-image-1-mini
                   (chave paga, 1 ref) → upload → pending_review
                          ↓
              Galeria de revisão (Aprovar/Rejeitar por slot) — rede de segurança humana
              Rejeição → rejectionReason vira correção → slot volta pra fila do worker certo
```

## Tratamento de erro

- Geração `1/4` falha → slot liberado, repega na próxima passada (comportamento atual).
- Geração `2/3` falha → slot volta na próxima varredura do worker.
- Recusa de política (OpenAI) → `report-block` (já existe) seta `imageGenError` e pausa.
- Slots `text` sem `OPENAI_BILLING_KEY` → erro claro do produto (sem fallback na fase 1).
- Modelo/quality inválidos → validar e abortar com mensagem antes de chamar a geração.

## Testes

1. **Particionamento:** `pending?roles=photographic` retorna só `1/4`; `?roles=text` só
   `2/3`; sem filtro mantém os 4 (compat).
2. **Isolamento de credencial:** worker de servidor usa `OPENAI_BILLING_KEY` em `2/3`; o
   robô local **não** usa a chave paga em `1/4` (herda o ambiente Codex).
3. **1 referência no lado pago:** worker envia exatamente 1 imagem (a principal,
   selecionada por prioridade, não aleatória); `1/4` pode enviar até 3.
4. **Estimador:** calcula só `2/3` (mini medium + 1 ref), respeita `BRL_PER_USD`;
   `IMAGE_COST_CAP_BRL` avisa ao estourar sem abortar.
5. **Caminho leve `1/4`:** `runImageGenLocal` chama `image_gen.py` sem `env_overrides`;
   flag `--engine` alterna para `codex exec` (gate de validação).
6. **Sem chave paga:** slots `text` → erro claro; `1/4` seguem normais.
7. **Claim/anti-duplicação:** dois workers (ou duas réplicas) não geram o mesmo slot.

## Rollout

1. Implementar na branch `feat/geracao-hibrida-imagens`.
2. **Validar caminho leve `1/4`** (`image_gen.py`) vs `codex exec` em alguns produtos
   reais — só então virar default.
3. **Validar custo `2/3`** com `--dry-run` + primeira `usage` real paga (confirmar
   ~R$22/100 e a premissa de custo-zero do Codex).
4. Mergear para `main`.

## Fora de escopo (YAGNI)

- **`render_local` (fallback dos cards) — Fase 2.** Diferente do batch Python headless,
  o AUTOMATRUTH tem **revisão humana** (Aprovar/Rejeitar), que é a rede de segurança da
  fase 1. Só construímos o renderizador Node (`sharp`/`canvas`, texto exato da planilha)
  se o `gpt-image-1-mini` provar erro de texto inaceitável — decisão informada pela saída
  real.
- Config externa role→provider em arquivo (Fase 2 / painel).
- Chave OpenAI por cliente (uma chave de billing por enquanto).
- Modificar `image_gen.py` (script de sistema).
