# Importação Bling: filtrar por lista de códigos/SKUs

## Objetivo

Hoje "Importar do Bling" traz sempre a conta inteira. Contas grandes (3k+
SKUs) quando o usuário só precisa de um subconjunto específico (ex.: 259
produtos) forçam a importação/atualização de milhares de produtos
irrelevantes, gastando tempo e chamadas de API à toa. O pedido é permitir
informar uma lista de códigos/SKUs específicos e importar só esses.

## Por que não filtrar por tag (pedido original)

O Bling tem um recurso real de tags de produto (aba "Características" do
cadastro, usado para "filtrar produtos em relatórios" dentro do próprio
Bling). Mas a pesquisa contra a documentação pública da API v3 não encontrou
nenhum parâmetro de filtro por tag/marcador no endpoint de listagem
(`GET /produtos`) — os filtros documentados são página/limite, critério
(ativos/inativos/etc.), tipo, categoria, loja, nome, intervalo de datas e
lista de IDs/códigos. Filtrar por tag exigiria buscar o **detalhe** de cada
um dos 3k+ produtos só para ler a tag e decidir se serve — exatamente o
custo que a mudança quer evitar. Decisão do usuário: seguir com filtro por
lista de códigos/SKUs em vez de tag.

## Por que não usar o filtro de código da própria API do Bling

A documentação de terceiros consultada menciona um filtro de "códigos (SKUs)
separados por vírgula" no `GET /produtos`, mas o nome exato do parâmetro de
query não foi confirmado contra uma resposta real da API (mesma limitação já
registrada na spec de descrição do Bling, 2026-07-31). Em vez de depender
dessa capacidade não confirmada, o filtro acontece do nosso lado: a
listagem de resumos (`listBlingProducts`, que já traz só id/código/nome, sem
detalhe) continua trazendo a conta inteira — isso é barato — e o filtro pelos
códigos colados acontece **antes** de qualquer chamada cara (detalhe do
produto, foto, descrição). O ganho de performance é o mesmo (259 chamadas de
detalhe em vez de 3000+), sem depender de um parâmetro de API não verificado.

## Comportamento

### 1. Campo de códigos (UI)

`components/BlingImportButton.tsx` ganha uma textarea opcional, acima do
botão "Importar do Bling": **"Importar só estes códigos/SKUs (um por linha
ou separados por vírgula, opcional)"**. Aceita as duas formas de colagem —
uma lista vertical (um código por linha) ou uma linha única separada por
vírgula (ou uma mistura das duas).

**Campo vazio = comportamento atual, sem nenhuma mudança**: importa a conta
inteira, exatamente como hoje.

### 2. Filtro na listagem (`lib/bling-import.ts`)

`ImportOptions` (já existe, hoje só com `maxNewProducts`) ganha
`codes?: string[] | null`.

Quando `codes` vem preenchido:
1. Normaliza cada código colado (trim; comparação sem diferenciar
   maiúsculas/minúsculas).
2. Depois de `listBlingProducts` (que sempre lista a conta inteira, sem
   filtro — é a parte barata), filtra o array de resumos para manter só os
   itens de produto **pai ou simples** (nunca um item que já é ele mesmo uma
   variação — `idProdutoPai` ausente) cujo `codigo` bate com algum código
   normalizado da lista colada.
3. O restante do fluxo (`getBlingProductDetail`, `mapBlingProductToReview`,
   `upsertOne`) roda inalterado, só que sobre a lista já filtrada.

**Variações entram automaticamente**: como hoje, o detalhe de um produto pai
já traz suas variações embutidas (`BlingProductDetail.variacoes`), e
`importBlingProducts` já cria/atualiza cada variação a partir daí,
independente da listagem de resumos. Colar o código do pai é suficiente —
não é preciso colar o código de cada variação. Se o usuário colar por engano
o código de uma variação (que só existe como item próprio na listagem, com
`idProdutoPai` preenchido), esse item não passa no filtro do passo 2 (que
exige ausência de `idProdutoPai`) e o código correspondente aparece como "não
encontrado" no resumo (ver seção 3) — comportamento aceito, documentado aqui
como limite conhecido, não um bug.

### 3. Códigos não encontrados

Depois do filtro, calcula-se a diferença entre os códigos colados
(normalizados) e os códigos de produtos pai/simples que de fato bateram.
`ImportSummary` ganha um campo novo `notFoundCodes: string[]` com essa
diferença (lista vazia quando não há filtro ativo ou quando todos batem).

### 4. Resposta da API e mensagem final

`app/api/import/bling/route.ts` (`POST`) passa a ler `codes` do corpo da
requisição (JSON, `{ codes?: string[] }`) — corpo ausente ou `codes` ausente
mantém o comportamento atual (importa tudo). `codes` é repassado direto para
`importBlingProducts(projectId, { maxNewProducts, codes })`.

`components/BlingImportButton.tsx` acrescenta à mensagem final, quando
`notFoundCodes.length > 0`: "; N código(s) não encontrado(s): <lista,
truncada se muito longa>".

## Interação com o teto de cadastros (conta cliente)

Sem mudança: o filtro por código reduz a lista de produtos processados antes
do laço de `maxNewProducts` já existente. Uma conta cliente com poucos
cadastros disponíveis continua parando de criar produtos novos ao atingir o
teto, agora sobre a lista já filtrada (o que na prática deve tornar o teto
menos provável de ser atingido, já que a lista processada é muito menor).

## Testes

Seguindo a preferência já registrada nesta sessão: testes leves, não suítes
exaustivas. Cobertura mínima esperada:
- Um teste confirmando que, com `codes` preenchido, só os produtos pai/simples
  cujo código bate são buscados/detalhados (produtos fora da lista não geram
  chamada de `getBlingProductDetail`).
- Um teste confirmando que um código colado sem correspondência aparece em
  `notFoundCodes`, sem interromper a importação dos demais.
- Um teste confirmando que `codes` ausente/vazio preserva o comportamento
  atual (importa tudo, sem `notFoundCodes`).
