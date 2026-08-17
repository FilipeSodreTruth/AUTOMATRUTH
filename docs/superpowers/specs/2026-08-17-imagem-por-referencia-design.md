# Imagem extra gerada a partir de referência visual

## Objetivo

Hoje todo produto gera exatamente 4 imagens (`lib/image-roles.ts`, `ALL_SLOTS`):
`1-fundo-branco`/`4-ambientada` (fotográficas, robô local, grátis) e
`2-especificacoes`/`3-avaliacoes` (cards de texto, worker pago). Em alguns
nichos essas 4 imagens ficam parecidas entre produtos diferentes e não se
destacam. A ideia: deixar o operador subir uma imagem de referência (um
anúncio de qualquer produto/nicho, não precisa ser da mesma categoria) que ele
ache visualmente boa, o sistema extrai o **estilo/composição** dela (nunca a
marca) e gera uma imagem nova, só do produto de vocês, nesse estilo.

> Substitui a spec `2026-08-12-mais-fotos-e-revisao-forcada-ambientada-design.md`
> (2 cards extras universais, sempre gerados, conteúdo em aberto) — nunca
> implementada, descartada em favor desta versão orientada por referência.

## Escopo confirmado com o usuário

- Até **2 imagens extras opcionais** por produto (slots `5-referencia-1` e
  `6-referencia-2`), independentes das 4 atuais — nada muda no fluxo de quem
  não usar a funcionalidade.
- Cada imagem extra nasce de **uma referência visual subida pelo operador**
  (arquivo ou URL), de qualquer produto/nicho. Não são geradas automaticamente
  pra todo produto como as 4 de sempre.
- Geração sempre pelo **worker pago** (mesmo motor dos slots 2/3, OpenAI) —
  nunca pelo robô local (Codex), que só sabe os 2 papéis fixos fotográficos.
- A extração de estilo pega **só composição/layout** (disposição de ícones,
  tipo de callout, organização da informação, estilo de tipografia) e
  **ignora explicitamente** marca, logo e texto literal visível na
  referência.
- A **paleta/tema segue a direção de arte já existente do produto**
  (`ProductReview.imageArtDirection`, a mesma usada nos slots 1-4) — não a cor
  da imagem de referência.
- Fluxo **direto**: sobe a referência, a imagem é gerada automaticamente, sem
  etapa de revisão/edição do prompt extraído no meio.
- Aprovação/rejeição/regeneração seguem **exatamente o mesmo padrão** dos
  slots 1-4 hoje: rejeitar com motivo regenera usando a mesma referência mais
  a correção.
- **Sem mudança de cobrança pro cliente nesta leva** — decisão de crédito
  adicional por imagem fica pra depois. Slots 5/6 não entram na contagem de
  "produto finalizado" (que hoje libera 1 crédito) nem bloqueiam essa
  finalização por estarem ausentes/pendentes.

## Abordagem técnica

### 1. Schema

`ProductImage` ganha um campo novo:

```prisma
styleReferenceUrl String?
```

Guarda a URL (Supabase Storage) da imagem de referência subida pelo operador.
Precisa ser um campo novo — não dá pra reaproveitar `refImageUrl`, que hoje já
tem outro significado: a foto do **próprio produto** usada como material de
geração (`scripts/text-image-worker.ts:311/324`, alimentado por
`referenceUrls` = fotos do produto). `promptUsed` continua guardando o prompt
final montado, sem mudança de significado.

Os valores de slot `"5-referencia-1"`/`"6-referencia-2"` **não entram** em
`ALL_SLOTS`/`TEXT_SLOTS` (`lib/image-roles.ts`) — se entrassem, o worker
tentaria gerar essas posições pra *todo* produto, mesmo sem referência
nenhuma subida, o que quebra a premissa de "opcional".

Migration: `ADD COLUMN "styleReferenceUrl" TEXT` em `ProductImage`, nullable,
sem default — aditivo, sem risco pra linhas existentes.

### 2. Upload da referência

Endpoint novo, ex. `POST /api/products/[id]/style-reference-images`:

- Aceita arquivo (multipart) ou URL, mesmo padrão de normalização/rehost já
  usado em `app/api/products/[id]/ai-reference-images/route.ts`
  (`lib/image-normalize.ts`, `lib/image-rehost.ts`).
- Sobe a referência em si pro Storage num path próprio, separado do resultado
  gerado: `${projectId}/${productId}/styleref/{slot}.{ext}`.
- Cria/atualiza a linha `ProductImage`: `slot` (5 ou 6 — primeira posição
  livre se não especificado), `status="generating"`, `styleReferenceUrl=<url
  subida>`, `label` (`"Referência 1"`/`"Referência 2"`).
- `DELETE` no mesmo endpoint remove a referência **e** a imagem gerada
  daquele slot, liberando a posição pra uma nova tentativa com outra
  referência.

### 3. Descoberta de trabalho pelo worker pago

`scripts/text-image-worker.ts` ganha uma varredura pequena e separada da
universal: buscar `ProductImage` com `slot in ("5-referencia-1",
"6-referencia-2")` e `status="generating"` (mesma checagem de staleness que
`pendingWorkerSlots`/`lib/text-image-eligibility.ts` já faz hoje, pra não
reprocessar em loop se travar). O processamento desses slots roda com a
mesma "maquinaria" de execução já existente — `claimSlotDirect`,
`releaseSlotDirect`, `generateOpenAiImage`, `recordPaidImage`, `uploadImage`,
upsert em `ProductImage` — só a origem do prompt é diferente (ver §5).

### 4. Extração de estilo

Novo `lib/image-reference-style.ts`, mesmo padrão de
`lib/image-art-direction.ts`: uma chamada multimodal via OpenRouter (mesmo
`AI_MODEL`/`AI_BASE_URL`/`AI_API_KEY`), manda a imagem em
`styleReferenceUrl`.

O prompt de extração pede um resumo textual curto de composição/layout/estilo
visual — quantidade e disposição de elementos gráficos (ícones, callouts,
blocos de texto), padrão de tipografia, forma de organizar a informação — com
instrução explícita de **nunca mencionar ou reproduzir** nome de marca, logo
ou texto literal visível na referência.

Roda **sem cache**, a cada geração e a cada regeneração (custo desprezível —
uma chamada de visão curta — e mantém regeneração simples: mesmo caminho de
código pra primeira geração e pra correção). Se a chamada falhar:
`ProductImage.status="error"`, `error=<mensagem>`, **sem gerar imagem** pro
slot — não faz sentido gerar "sem estilo nenhum" numa funcionalidade cujo
propósito é justamente aplicar um estilo.

### 5. Construção do prompt final e geração

Nova função `buildReferenceStylePrompt()` em `scripts/image-prompt.mjs`,
paralela a `buildPrompt()` — não entra no `IMAGE_SET` (que é o catálogo fixo
dos 4 slots de sempre; forçar um "molde fixo" não faz sentido pra algo que
nasce de uma referência dinâmica).

Combina, nessa ordem: briefing de estilo extraído (§4) + a direção de arte já
existente do produto (`ProductReview.imageArtDirection`, cache já usado nos
slots 1-4) + título/descrição do produto + os guarda-corpos já existentes
(`commonRules()`, `FORBIDDEN_COPY` de `image-prompt.mjs`) + `correction`
(motivo da rejeição, se for regeneração).

Chamada de geração: a mesma `generateOpenAiImage()` já usada nos slots 2/3,
passando as fotos do próprio produto como `referenceUrl` (mesma lógica de
imagem-de-referência já usada hoje pros cards de texto — garante que o
resultado é do produto de vocês, não do concorrente). Modelo/qualidade: como
`5-referencia-1`/`6-referencia-2` não estão cadastrados em `IMAGE_ROLES`,
`modelForSlot()` já cai no padrão de texto (`gpt-image-1.5`/`medium`)
automaticamente — nenhuma mudança necessária em `lib/image-roles.ts`.

Resultado salvo como hoje: `storagePath`
`${projectId}/${productId}/{slot}.{ext}`, `ProductImage` atualizado pra
`status="pending_review"`, `promptUsed=<prompt final>`, `styleReferenceUrl`
preservado (necessário pra regeneração usar a mesma referência).

### 6. Aprovação, rejeição e regeneração

Reaproveita o endpoint existente `PATCH /api/products/[id]/images` (aprovar/
rejeitar por slot) sem mudança de código — só passa a receber os novos
valores de slot. Rejeitar seta `status="rejected"` + `rejectionReason`; a
próxima varredura do worker (§3) pega o slot de novo, reextrai o estilo (sem
cache, §4) e regenera com a correção — mesmo comportamento que os slots 1-4
já têm hoje.

Aprovar **não** dispara `maybeConsumeCredit` adicional — slots 5/6 ficam fora
da contagem de "produto finalizado".

**Nota de atenção pra implementação**: confirmar, como primeiro passo do
plano (não do design), que a lógica de finalização/contagem de "4 aprovadas"
filtra explicitamente pelos slots de `ALL_SLOTS` e não por "todas as linhas
de `ProductImage` do produto" — senão os slots 5/6 quebrariam a finalização
por engano.

### 7. UI

`components/ProductImagesPanel.tsx` ganha até 2 posições extras opcionais:
aparecem como "+ Adicionar imagem por referência" enquanto vazias (some
depois que as 2 estiverem ocupadas) e reaproveitam os mesmos componentes de
miniatura/Aprovar/Rejeitar dos slots existentes assim que têm uma geração em
andamento ou pronta. Upload aceita arquivo ou URL, mesmo padrão visual dos
outros uploads de referência do app. Excluir a imagem extra (referência +
resultado) libera a posição pra tentar de novo com outra referência.

## Testes

- `lib/image-reference-style.ts`: extração de estilo com mock de resposta da
  API (mesmo padrão dos testes existentes de `lib/image-art-direction.ts`).
- `scripts/image-prompt.mjs`: `buildReferenceStylePrompt()` monta o prompt
  combinando briefing + direção de arte + correção corretamente.
- Varredura de slots 5/6 no worker (nova função em
  `lib/text-image-eligibility.ts` ou equivalente): retorna os slots certos em
  `generating`/stale/`rejected`, mesma cobertura que `pendingWorkerSlots` já
  tem hoje pro universal.
- Sem teste de componente `.tsx` dedicado (mesma decisão de specs anteriores
  deste repo — sem infraestrutura de teste de componente React); cobertura
  via `tsc --noEmit` + checagem manual no navegador.

## Fora do escopo desta leva

- Cobrança de crédito adicional pro cliente por essas imagens extras —
  decisão adiada.
- Geração via robô local (Codex) — essas imagens são sempre worker pago.
- Revisão/edição do prompt extraído antes de gerar — fluxo é direto, sem
  etapa intermediária.
- Mais de 2 imagens extras por produto.
- Reaproveitar uma referência de estilo em outros produtos — cada upload é
  específico de um produto.
