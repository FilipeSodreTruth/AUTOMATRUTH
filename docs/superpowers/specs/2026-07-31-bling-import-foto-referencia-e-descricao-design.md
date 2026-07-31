# Importação Bling: foto como referência de IA + descrição do produto

## Objetivo

Hoje a importação de produtos do Bling (`lib/bling-import.ts`) traz uma foto
do produto, mas a classifica como "já tenho minhas fotos" — o que faz o robô
pular a geração de imagem por IA. E não traz a descrição do produto que já
existe no Bling. O pedido é corrigir os dois pontos:

1. A foto do Bling deve virar referência para a IA gerar em cima, não uma
   foto final que pula a geração.
2. A descrição já cadastrada no Bling deve ser importada para a coluna
   "Principais informações do produto", pra servir de base pra gerar uma
   descrição nova e melhor por IA, e novas fotos.

Além do código de importação em si, produtos que já foram importados do
Bling antes desta mudança precisam ser corrigidos (ver seção 3).

## 1. Foto do Bling vira referência de IA, não foto final

### Onde

`lib/bling-import.ts`, função `importReviewImage` (grava a foto baixada do
Bling) e sua chamadora em `upsertOne`.

### Comportamento atual

```ts
await prisma.productReview.update({
  where: { id: result.id },
  data: { ownImages: toJsonString([publicUrl]), useOwnImages: true }
});
```

Grava em `ownImages` + `useOwnImages: true` — o modo "já tenho minhas fotos"
do produto, que faz o robô pular a geração de imagem por IA e o export Bling
usar essa foto direto.

### Comportamento novo

```ts
await prisma.productReview.update({
  where: { id: result.id },
  data: { aiReferenceImages: toJsonString([publicUrl]), aiReferenceSource: "own" }
});
```

Grava em `aiReferenceImages` + `aiReferenceSource: "own"` — o mesmo par de
campos que a tela de produto já usa quando o usuário sobe manualmente uma
foto própria como referência (aba Imagens → "Adicionar fotos de referência",
ver `app/api/products/[id]/ai-reference-images/route.ts`). A partir daí a IA
gera as 4 fotos normalmente, usando essa foto como referência — nenhum
mecanismo novo de geração é necessário.

### Guarda de segurança

Só grava quando o produto ainda não tem nenhuma `aiReferenceImages` (mesmo
espírito do guard atual `!hasOwnImages(current.ownImages)` em `upsertOne`) —
nunca sobrescreve uma referência que o usuário já tenha configurado
manualmente.

### Escopo

Continua trazendo só 1 foto (produto pai/simples), como hoje — sem mudança
de quantidade.

## 2. Descrição do Bling na coluna "Principais informações do produto"

### Onde

`lib/bling-import.ts` — a interface `BlingProductDetail` (hoje sem nenhum
campo de descrição), `mapBlingProductToReview`, e o `rawSheetPatch` dentro de
`upsertOne` (que já grava chaves soltas como `Custo`, `PesoLiquido` dentro do
JSON `rawSpreadsheetData`).

### Campo da API do Bling

A API do Bling provavelmente expõe a descrição como `descricaoCurta` e/ou
`descricaoComplementar` no detalhe do produto (`GET /produtos/{id}`), mas
isso **não foi confirmado** contra uma resposta real — a documentação
pública é uma SPA que não pôde ser inspecionada por fora. **A implementação
deve chamar a API real (com um produto de teste) e confirmar o(s) nome(s)
exato(s) de campo antes de mapear.** Se mais de um campo de descrição
existir na resposta, usar o mais completo (preferir `descricaoComplementar`
sobre `descricaoCurta`, se ambos existirem e tiverem conteúdo).

### Onde grava

Na chave `"Principais informações do produto"` dentro do JSON
`rawSpreadsheetData` — a mesma coluna canônica que hoje só o import manual
por planilha preenche (`lib/spreadsheet.ts`, `REQUIRED_SPREADSHEET_COLUMNS`).
Essa coluna já é lida por `app/products/[id]/page.tsx` como
`sheetProductDescription` e passada para `ManualDescriptionPanel` como
sugestão de base para escrever/gerar a descrição — nenhuma mudança de UI é
necessária, só popular o dado.

### Regra de não sobrescrever

Só grava se a chave estiver **vazia ou ausente** no `rawSpreadsheetData`
atual — mesma regra que já vale para as outras colunas de curadoria do
import Bling (em UPDATE, nunca mexe em campos que o usuário ou a IA já
tenham preenchido). Isso vale tanto para a primeira importação de um produto
novo quanto para atualizações de produtos existentes: a checagem é sempre
"a coluna está vazia?", não "é a primeira vez que este produto é importado?".

## 3. Correção dos produtos já importados (script único)

Produtos importados do Bling antes desta mudança ficaram com a foto em
`ownImages`/`useOwnImages: true` e sem a coluna de descrição preenchida.
Um script único e idempotente corrige isso, seguindo o padrão já usado em
`scripts/backfill-paid-image-log.ts` (`--dry` para conferir antes, roda com
`npx tsx`, log de quantos registros afetados/pulados).

### Escopo

Todo `ProductReview` com `blingProductId` preenchido.

### Correção de foto

Só mexe quando **todas** as condições abaixo são verdadeiras:
- `useOwnImages === true`
- `ownImages` contém **exatamente 1 URL**
- essa URL bate com o padrão de rehost específico do import Bling — o
  caminho `.../bling.{ext}` gravado por `rehostReviewImage` (diferente do
  upload manual de "minhas fotos", que grava em `.../own/...` — ver
  `app/api/products/[id]/own-images/route.ts`)
- `aiReferenceImages` está vazio

Quando bate: move a URL para `aiReferenceImages`, seta
`aiReferenceSource: "own"`, limpa `ownImages` e `useOwnImages: false`.

Quando não bate (mais de 1 foto em `ownImages`, ou uma foto que não veio do
Bling): **não mexe**. É proposital — o script não tem como diferenciar com
certeza "ainda é só o que o Bling trouxe, nunca foi tocado" de "o usuário
confirmou de propósito esse estado depois da importação", então erra para o
lado de não desfazer curadoria manual.

### Correção de descrição

Para o mesmo conjunto de produtos: se a chave "Principais informações do
produto" estiver vazia no `rawSpreadsheetData` atual, busca de novo o
detalhe do produto na API do Bling (precisa da conexão OAuth do projeto
ainda válida) e preenche, seguindo a mesma regra da seção 2. Se a chamada à
API falhar (produto excluído no Bling, conexão expirada, etc.), pula esse
produto e segue para o próximo — não interrompe o script.

### Idempotência

Rodar o script de novo não faz nada além do que ainda estiver pendente —
produtos já corrigidos (foto já em `aiReferenceImages`, descrição já
preenchida) são simplesmente pulados nas execuções seguintes.

## Testes

Seguindo a preferência já registrada nesta sessão: testes leves, não
suítes exaustivas. Cobertura mínima esperada:
- Um teste confirmando que a importação de um produto novo grava a foto em
  `aiReferenceImages`/`aiReferenceSource: "own"`, não mais em `ownImages`.
- Um teste confirmando que a descrição é gravada na chave correta do
  `rawSpreadsheetData` quando vazia, e que uma segunda importação (UPDATE)
  não sobrescreve uma descrição já preenchida.
- Para o script de backfill: não precisa de suíte de teste automatizada —
  é um script de execução única; validar com `--dry` contra um produto real
  antes de rodar de verdade é suficiente.
