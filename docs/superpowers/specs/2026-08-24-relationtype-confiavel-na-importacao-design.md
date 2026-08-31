# RelationType confiável na importação de planilha

## Objetivo

`ProductReview.relationType` é a coluna que decide se um produto é pai, variação
ou avulso. Ela governa a fila (`getProductQueue`), o export Bling/Olist, a
precificação e a atribuição de código de barra em massa. Hoje ela recebe o que a
planilha mandar, sem validação — e o banco mostra o resultado:

| valor | produtos |
| --- | --- |
| `simple` | 5.754 |
| `variation` | 1.782 |
| `desconhecido` | **1.521** |
| `parent` | 865 |
| `variação` (com acento) | **190** |
| `motor`, `freio`, `eletrico`, `cardan`, `conjunto de canecas`, … (17 valores) | **53** |

**24 valores distintos, 21 deles inválidos, 1.764 produtos afetados.**

O sintoma que trouxe isso à tona: no projeto MOC DISTRIBUIDORA, 105 dos 106
"pais" não tinham variação nenhuma, e o botão "Atribuir código" some quando não
há produto elegível — pai é excluído de propósito, porque pai de verdade não é
vendido direto. 249 produtos em 5 projetos foram corrigidos à mão em 2026-08-24
(`scripts/fix-pais-sem-variacao.ts`). Este documento trata da causa, pra não
precisar repetir.

## As quatro causas

**1. `TipoProduto` usado como se fosse `RelationType`.**
`normalizeRelationType` (`lib/curation-engine.ts:325`) lê:

```ts
String(row.RelationType ?? row.TipoProduto ?? row["Tipo de Produto"] ?? "")
```

`TipoProduto` é **categoria do produto**, não tipo de relação. Em planilha sem a
coluna `RelationType`, a categoria vira relação — é daí que saem `motor`,
`freio`, `conjunto de canecas`.

**2. Valor desconhecido é gravado como veio.** A mesma função termina com
`return type || "desconhecido"`: qualquer texto que a planilha traga entra no
banco intacto.

**3. O import direto não normaliza nada.** `lib/ml-import.ts:11` copia a coluna
verbatim, sem passar pelo normalizador:

```ts
const relationType = nullableString(sheet.RelationType ?? sheet.relationType);
```

É por aqui que entra `variação` acentuado — que **nenhuma regra do app
reconhece**, porque o código todo compara com a string `"variation"`.

**4. `parent` é aceito sem conferir se existe filho.** O import do Bling faz
certo (`relationType: mapped.variations.length ? "parent" : "simple"`,
`lib/bling-import.ts:656`). O de planilha confia no rótulo.

## Armadilha que decide o desenho: `NULL` não é o mesmo que "simple"

O reflexo seria gravar valor desconhecido como `null`. **Não pode.** O Postgres
tem lógica de três valores: `relationType: { not: "variation" }` **exclui** as
linhas com `NULL`. Como `getProductQueue` filtra exatamente assim, um produto com
`relationType` nulo **sumiria da lista de produtos**. O repo já tropeçou nisso —
ver os comentários em `lib/bling-import.ts:352` e
`app/api/products/barcode/assign-bulk/route.ts:10`, que usam
`OR: [{ relationType: null }, { relationType: { not: ... } }]` pra contornar.

Por isso o valor gravado é sempre um dos três válidos. O que a planilha manda de
errado **não é convertido em silêncio: a importação é recusada.**

## Pré-requisito: CSV latin-1 lido como UTF-8

`SpreadsheetGrid.tsx` usava `file.text()`, que decodifica **sempre como UTF-8**.
CSV exportado do Excel no Brasil vem em Windows-1252, então todo acento da
planilha vira lixo — nome do produto, marca, descrição e a coluna de tipo. É daí
que vêm os 190 `Varia<lixo>o` do banco: **bug nosso, não erro do cliente**.

Isso tinha que ser corrigido junto: com a validação estrita ligada e a leitura
errada, uma planilha correta que diz "Variação" passaria a ser **recusada por
culpa do app**. `loadFile` agora tenta `TextDecoder("utf-8", { fatal: true })` e
só cai para `windows-1252` quando os bytes não são UTF-8 válido — arquivo que já
vem certo não é tocado.

## Desenho

**`lib/relation-type.ts`** (novo), fonte única, substituindo as duas cópias
divergentes de `normalizeRelationType` (`curation-engine.ts` e
`SpreadsheetImportForm.tsx`):

```ts
export type RelationType = "parent" | "variation" | "simple";

// null = invalido, INCLUSIVE celula vazia. Sem default silencioso.
export function normalizeRelationType(value: unknown): RelationType | null
export function validarRelacoes(linhas: LinhaRelacao[]): string[]
```

Aceita, sem acento e sem caixa: `produto simples`/`simples`/`simple` → `simple`;
`produto principal`/`produto pai`/`pai`/`parent` → `parent`;
`variacao`/`variation`/`variante` → `variation`. Qualquer outra coisa, **e a
célula vazia**, é inválida.

O fallback pra `TipoProduto` isolado saiu do `curation-engine`: no template essa
é a mesma coluna ("Tipo de Produto"), mas fora dele `TipoProduto` aparece como
**categoria** — foi assim que `MOTOR`/`FREIO` viraram `relationType`.

**A validação vive em `app/api/curation/products/bulk/route.ts`**, único ponto
que enxerga a planilha inteira de uma vez (as outras rotas processam linha a
linha e não teriam como saber se a filha existe). Recusa a planilha **inteira**,
com `400` e mensagem em pt-BR citando os números de linha, quando:

1. alguma linha tem tipo inválido ou em branco;
2. alguma linha é "Produto Principal" e **nenhuma** linha do arquivo aponta pra
   ela em `CodigoPai`.

SKU é comparado sem hífen dos dois lados, igual ao `stripHyphens` que o
`curation-engine` já aplica — senão um pai `AB-01` não casaria com a variação que
aponta pra `AB01`.

Nos caminhos que não passam por essa rota (import do n8n, linha avulsa), o valor
inválido cai em `"simple"` — nunca `NULL`, pelo motivo acima.

## Verificação

`tests/relation-type.test.ts`: 9 testes cobrindo os valores reais que o banco já
tem (`Variação`, `desconhecido`, `MOTOR`, acento corrompido, vazio, `Pai`,
`VARIACAO`) e a validação de lote (pai sem filha, pai cuja filha aponta pra outro
SKU, erros separados por tipo, resumo quando há muitas linhas).

Além disso, a rota foi exercitada ponta a ponta contra o dev server com quatro
planilhas inválidas — todas recusadas com `400` e a linha citada:

| planilha | resposta |
| --- | --- |
| tipo em branco | `Coluna "Tipo de Produto" em branco em 1 linha(s): 2.` |
| `MOTOR` na coluna de tipo | `valor invalido ("MOTOR") em 1 linha(s): 2.` |
| acento corrompido | `valor invalido ("Varia<lixo>o") em 1 linha(s): 2.` |
| pai sem variação | `1 produto(s) marcados como "Produto Principal" nao tem nenhuma variacao...` |

Só o caminho de recusa foi exercitado contra o banco real — ele não escreve
nada. O caminho feliz está coberto pelos testes unitários.

## Fora de escopo

- **Migrar os 1.764 produtos que já estão no banco com valor inválido.**
  Decisão explícita do dono em 2026-08-24: **não mexer em projeto antigo**. Esta
  entrega fecha a porta pra frente; o passado fica como está.
- **Os 57 "pais" do Kosmetique que vieram do Bling** e não têm filha no banco.
  Esses foram deliberadamente pulados na correção manual: o import do Bling só
  marca `parent` quando o Bling devolveu variações, então ou a importação bateu
  no limite, ou as variações vieram sem SKU. São pais de verdade no ERP do
  cliente — rebaixar faria o export virar produto simples em vez de grade.
  Precisa de investigação própria.
- Validar `ParentSku` que aponta pra um SKU inexistente na planilha.
