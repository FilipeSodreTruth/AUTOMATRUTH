# Sugestão de fotos por nicho (ideias que viram os slots 5/6)

Data: 2026-09-22

## Problema

Os anúncios saem com poucas fotos. As 4 obrigatórias cobrem o básico (fundo
branco, specs, prova social, ambientada), mas o que falta não é volume genérico —
é a foto que **aquele nicho** pede e que ninguém pensou em tirar: o zoom no
material, o produto isolado, o kit separado peça por peça.

Hoje o app não tem onde essa ideia nasça:

- Os slots extras 5/6 (`REFERENCE_SLOTS`, `lib/image-roles.ts`) existem, mas
  dependem de **alguém caçar e subir uma foto de referência** — por categoria
  (`syncCategoryReferenceSlots`) ou por produto (`manualReferenceMode`). O
  gargalo é humano e é achar a referência, não gerar.
- O diretor de arte (`lib/image-art-direction.ts`) já lê a base de nicho
  (`scripts/categorias-visuais.md`, `personas-e-objecoes.md`) e já classifica a
  `categoria` do produto — mas só decide **estilo** das 4 imagens. Ninguém nunca
  pergunta a ele "que foto falta num produto deste nicho?".
- A rota `app/api/images/art-direction` é token de robô: nenhuma UI lê o brief, e
  ele só nasce quando o robô roda. Não serve pro produto que **já** tem as 4
  fotos e mesmo assim está pobre — que é o caso que dói hoje.

## Decisão

1. **Sugerir, nunca gerar sozinho.** Um botão na aba de imagens do produto pede
   ~10 ideias de foto. O operador lê e decide. Nada é gerado sem aceite.

2. **A ideia entra pela porta que já existe.** O gerador dos slots 5/6 **nunca vê
   a foto de referência** — recebe só uma string de composição, produzida por
   `app/api/images/style-brief/route.ts` (ver `lib/image-reference-style.ts`). Uma
   ideia aceita é a mesma string, de outra fonte. O robô não muda em nada no
   caminho de rede: continua pedindo o brief do slot e recebendo texto.

3. **Terceira fonte dos slots 5/6**, irmã das duas atuais: categoria → foto manual
   → **ideia**. Precedência igual à de hoje (o modo manual já vence a categoria);
   a ideia é por slot e vence a foto de referência daquele slot.

4. **Teto de 2 aceites por produto** (os slots 5/6, como são). Sugere 10, aceita
   as 2 melhores. Slot variável (7, 8, 9…) fica fora — ver Fora de escopo.

5. **Toda ideia nasce amarrada a uma foto anexada.** O modelo só pode propor o que
   ele **vê** ("zoom na textura do cabo, visível na foto 3"), nunca o que deduz do
   nicho. Isto é a lição de `deriveSemAngulo` (`lib/image-art-direction.ts:293`):
   observação por item o modelo acerta, julgamento agregado ele erra — e errar
   aqui é gerar uma face do produto que ninguém fotografou (caso real: base do
   mouse com sensor inventado). Ideia sem `foto_base` é descartada no parse.

6. **Não agregamos por código.** A ideia não diz "faltam 3 fotos"; ela lista o
   repertório do nicho item a item, cada um com `ja_existe` olhando as fotos
   anexadas. Quem cruza e decide é o operador — que é exatamente o pedido.

7. **Ideia fotográfica ganha prompt próprio.** `buildReferenceStylePrompt`
   (`scripts/image-prompt.mjs:782`) assume infográfico ("aplique o
   layout/composição"). As ideias reais são fotográficas (outro ângulo, kit
   separado, zoom no material). Builder irmão, reusando o mesmo bloco de
   fidelidade do slot 1, trocando só o objetivo pela ideia. A ideia carrega
   `tipo: "foto" | "arte"` e o robô escolhe o builder.

## Escopo

- `lib/foto-ideas.ts` (novo): `readKnowledge()` de `image-art-direction.ts` vira
  `export` e é reusada. Uma chamada multimodal (mesmo modelo/`AI_API_KEY` do
  diretor de arte), recebe título + descrição + fotos, devolve
  `Array<{ foto, o_que_mostra, por_que, tipo, foto_base, ja_existe }>`, ordenada
  por impacto. Parse tolerante no mesmo padrão de `parseArtDirectionJson`.
- `app/api/products/[id]/foto-ideas/route.ts` (novo): `POST`, sessão normal
  (não é rota de robô). Gera e devolve a lista. Não persiste.
- `app/api/products/[id]/foto-ideas/aceitar/route.ts` (novo): `POST { slot, ideia }`
  grava a ideia no slot 5 ou 6 e reusa `upsertReferenceSlot`
  (`lib/product-category-images.ts`) pra voltar o slot pra `queued` — mesma
  primitiva da categoria e do modo manual, ninguém duplica esse upsert.
- `prisma/schema.prisma`: `ProductImage.ideaBrief String?` — JSON em string, mesmo
  padrão de `ProductReview.imageArtDirection`. Guarda `{ texto, tipo, fotoBase }`.
  Migration manual (`npx prisma migrate deploy` como job, nunca no boot).
- `app/api/images/style-brief/route.ts`: se o slot tem `ideaBrief`, devolve o texto
  dele (e o `tipo`) sem chamar IA; senão, comportamento atual pela
  `styleReferenceUrl`. O 422 "slot sem referência" passa a exigir que **as duas**
  fontes estejam vazias.
- `scripts/image-prompt.mjs`: builder novo pro `tipo: "foto"`.
- `scripts/codex-image-robot.mjs`: escolhe o builder pelo `tipo` que o
  `style-brief` devolve.
- `components/ProductImagesPanel.tsx`: botão "Sugerir fotos" + lista read-only com
  aceitar-no-slot-5/6. Vizinho do toggle de foto manual que já vive ali.
- `lib/patch-notes.ts`: entrada nova (feature visível ao operador).

## Fora de escopo

- **Slot variável (7, 8, 9…).** É o passo 2 se as 2 provarem valor. Quando for:
  `countsAsRequiredPhoto` inverte em uma linha (`!EXTRA_SLOTS.has(slot)` →
  `ALL_SLOTS.includes(slot)`, comportamento idêntico pros slots de hoje e
  qualquer slot novo já nasce extra); o resto é `VALID_SLOTS` em claim/upload e a
  ordenação da galeria.
- Persistir as 10 sugestões. Regerar custa uma chamada de texto barata e o
  operador age na mesma sessão. `ponytail: lista não persiste; se o operador
  reclamar de perder, guardar junto do imageArtDirection.`
- Sugestão por categoria (uma lista pro nicho inteiro). Foi avaliada e recusada:
  o diretor já roda por produto e vê as fotos reais.
- Conta cliente. `upsertReferenceSlot` já barra (não roda robô local), então o
  botão não aparece pra ela.

## Riscos

- **Cota do Codex.** 2 fotos extras por produto = +50% de geração no robô. Num
  projeto de 100 produtos são 200 gerações a mais. A conta `vitor@` já estourou
  por volume de foto em setembro. Mitigação: o teto de 2 é a trava, e o operador
  aceita produto a produto, nunca em lote.
- **Ideia que pede o que não existe na foto.** Mitigado pelo `foto_base`
  obrigatório (decisão 5) e pelo bloco de fidelidade que o builder reusa — mas o
  prompt é instrução, não trava: a revisão humana por slot continua sendo a
  garantia, como nas outras 4.
- **Brief de ideia num slot que já tinha foto de referência.** `upsertReferenceSlot`
  já limpa `rejectionReason`/`error` e volta pra `queued`; o aceite precisa
  **também** zerar a `styleReferenceUrl` daquele slot, senão as duas fontes ficam
  preenchidas e a precedência vira adivinhação.
