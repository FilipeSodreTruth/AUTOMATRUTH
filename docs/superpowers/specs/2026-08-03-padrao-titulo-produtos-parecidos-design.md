# Padrão de título entre produtos parecidos do mesmo projeto

## Objetivo

Projetos com vários produtos muito parecidos (mesma linha, diferindo só em
medida/cor/voltagem — ex.: "União Regular Flare 7/8 SAE Latão Refrigeração
R410A R22" vs "...3/4 SAE Latão Refrigeração R410A R22" no projeto MegaAr)
hoje geram título SEO com estrutura/ordem de palavras diferente a cada
chamada de IA, porque cada geração é isolada, sem nenhum contexto do que já
foi gerado para produtos parecidos no mesmo projeto. O pedido é fazer a
geração "lembrar" do padrão de título já usado em produtos parecidos e
seguir o mesmo modelo.

**Escopo confirmado com o usuário:**
- O caso-alvo é entre produtos **sem parentesco formal** no sistema (SKUs/
  produtos-pai diferentes, cada um seu próprio `ProductReview`) — não o caso
  de variação (`relationType: "variation"`) de um mesmo pai, que já tem seu
  próprio mecanismo de herança de fonte (`inheritFrom` em
  `buildProductCopyPrompt`).
- Só o **título** segue o padrão dos parecidos. A descrição geral continua
  livre (a Ficha Técnica/Conteúdo da Embalagem/Modo de Uso já são estrutura
  fixa hoje, isso não muda).
- Detecção de "parecido" é **automática**, por semelhança de palavras do
  nome — sem trabalho manual do usuário, sem campo/tag novo.
- Vale tanto na geração em lote (`generate-all`) quanto na individual/
  regeneração (`generate-ai`).

## Não-objetivos

- Não usa embeddings/similaridade semântica nem chamada de IA extra para
  agrupamento — comparação puramente lexical (ver "Abordagens consideradas").
- Não persiste nenhum conceito novo de "família de produto" no banco.
- Não muda a estrutura da descrição (Ficha Técnica etc.).
- Não muda a herança de fonte de variação (`inheritFrom`) — isso é sobre
  outro problema (fonte/decisão/candidato ML), não sobre padrão de título.

## Abordagens consideradas

1. **Comparação por palavras-chave do nome (escolhida).** Sem chamada de IA
   extra, sem mudança de schema — só enriquece o prompt que já existe com
   1-2 exemplos de título de produtos parecidos já gerados no projeto.
2. Embeddings (similaridade semântica) — mais preciso para nomes muito
   diferentes que descrevem o mesmo tipo de produto, mas exige gerar/guardar
   vetores e infra nova. Descartado por ora (YAGNI); o caso relatado é
   lexicalmente óbvio (nomes compartilham várias palavras literais).
3. Agrupamento por IA (uma chamada extra por rodada para agrupar produtos em
   famílias) — mais flexível, mas adiciona custo/latência e um conceito de
   "grupo" persistido. Descartado por ora.

Se a abordagem 1 não pegar casos parecidos o suficiente na prática (nomes
muito diferentes para o mesmo tipo de produto), evoluir para a 2 é o próximo
passo natural — a interface de `findTitlePatternExamples` (ver abaixo) não
precisa mudar para os chamadores, só a implementação interna.

## Arquitetura

### Novo módulo: `lib/title-pattern-reference.ts`

Função pura central:

```ts
export function pickTitlePatternExamples(
  targetName: string,
  candidates: { originalName: string; titleSeo: string }[],
  max = 2
): { originalName: string; titleSeo: string }[]
```

- Tokeniza (minúsculas, remove acentuação, split em palavras alfanuméricas,
  remove stopwords curtas em PT: "de", "para", "com", "e", "do", "da", "em",
  "a", "o" etc.), mantendo só tokens com 3+ caracteres.
- Calcula Jaccard (interseção/união dos tokens) entre `targetName` e cada
  candidato.
- Filtra candidatos com **menos de 2 tokens em comum** OU **Jaccard < 0.5**
  (evita match fraco por 1 palavra genérica coincidente).
- Ordena por Jaccard desc (empate: mantém a ordem de entrada, que os
  chamadores já passam por `createdAt desc` — mais recente primeiro).
- Retorna os `max` melhores.

Função de I/O que os chamadores usam (fetch + filtro de status/relationType
+ chama a função pura acima):

```ts
export async function findTitlePatternExamples(
  projectId: string | null,
  targetName: string,
  excludeProductReviewId: string
): Promise<{ originalName: string; titleSeo: string }[]>
```

- `projectId` nulo → retorna `[]` direto (produto sem projeto).
- Query Prisma: até 50 `ProductReview` do projeto, `id != excludeProductReviewId`,
  `relationType != "variation"`, `orderBy createdAt desc`, com
  `aiGenerations: { orderBy: createdAt desc, take: 1 }`.
- Em JS, filtra para os que a geração mais recente tem
  `status in ("ai_generated", "ai_approved")` e `titleSeo` não vazio (nunca
  usa título de geração `ai_rejected` como exemplo — não propagar padrão
  ruim já identificado).
- Chama `pickTitlePatternExamples` com o resultado.

### Mudança em `lib/ai-copy.ts` (`buildProductCopyPrompt`)

Novo parâmetro opcional, no final da assinatura (mantém compatibilidade):

```ts
opts: {
  hasPhotos?: boolean;
  visualObservation?: string | null;
  titlePatternExamples?: { originalName: string; titleSeo: string }[];
}
```

Quando `titlePatternExamples.length > 0`, adiciona um bloco no prompt (perto
das outras seções de contexto, antes de "Instrucao do operador"):

```
Padrao de titulo usado em produtos PARECIDOS deste mesmo projeto - siga a
MESMA estrutura/ordem de palavras para o titulo deste produto, adaptando
para os dados especificos DELE (nao copie medidas/cores/specs que sejam de
outro produto):
- "<originalName A>" -> "<titleSeo A>"
- "<originalName B>" -> "<titleSeo B>"
```

Sem exemplos → nenhuma mudança de comportamento (prompt igual ao atual).

### Integração nos chamadores

**`app/api/products/generate-all/route.ts`** — nos dois loops que geram
título (produtos normais, linha ~56, e variações que geram cópia própria,
linha ~126): antes de montar o prompt, chama
`findTitlePatternExamples(project.id, product.originalName, product.id)`
(ou `variation.originalName, variation.id` no segundo loop) e passa no novo
campo `opts.titlePatternExamples`.

**`app/api/n8n/products/[id]/generate-ai/route.ts`** — mesma coisa antes do
`buildProductCopyPrompt` existente, usando `product.originalName, product.id`
(sempre o produto que está sendo gerado, não o `inheritFrom`, já que o
padrão de família é ortogonal à herança de variação).

A instrução do operador (`payload.operatorInstruction` / `instruction`)
continua tendo prioridade — os exemplos são só referência de estilo, e o
prompt já trata instrução do operador como a fonte de ajuste mais específica.

## Edge cases

- Produto sem projeto (`projectId` nulo) → sem exemplos, comportamento atual.
- Primeiro produto de uma família nova (nenhum parecido gerado ainda) → sem
  exemplos, gera normal. Os próximos da mesma leva/família passam a
  referenciá-lo (inclusive dentro do MESMO lote de `generate-all`, já que a
  busca roda a cada produto do loop, sequencialmente).
- Produto já tem geração anterior REJEITADA (`ai_rejected`) → nunca vira
  exemplo para outros, mas ele mesmo pode gerar novo título comparando com
  outros parecidos normalmente.
- Projeto muito grande (centenas de produtos) → limitado a 50 mais recentes
  na query, evita variar o custo da geração com o tamanho do projeto.

## Testes

Só a função pura `pickTitlePatternExamples` (tokenização, Jaccard, filtro de
limiar, ordenação, corte em `max`) em `tests/title-pattern-reference.test.ts`
— casos: match forte (várias palavras em comum, medida diferente), match
fraco descartado (1 palavra genérica em comum), sem candidatos, mais de 2
candidatos acima do limiar (corta em 2), rejeitado nunca aparece na lista de
candidatos que chegam à função (isso é testado no nível do
`findTitlePatternExamples`, que exige mock de Prisma — se cobrir, cobrir
leve, sem suíte extensa).

Sem teste de integração nas duas rotas (`generate-all`, `generate-ai`) — não
têm cobertura de teste hoje e a mudança ali é só "calcular examples e passar
pro prompt", já coberta indiretamente pelo teste da função pura.

## Fora do escopo desta sessão

- Reprocessar títulos já gerados para produtos existentes que já saíram
  "fora do padrão" antes desta mudança — só vale para gerações novas
  (mesma ressalva já dada para o fix de foto de variação).
