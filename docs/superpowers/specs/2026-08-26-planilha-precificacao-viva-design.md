# Planilha de precificação viva (o cliente simula o preço na própria planilha)

## Objetivo

A planilha `.xlsx` de precificação (3 abas: Mercado Livre, Shopee, TikTok Shop)
era uma **foto** dos números: SKU, Nome, Custo, Preço de venda, Recebe, Margem -
todos valores mortos. Se o cliente quisesse saber "e se eu vender por R$ 120?",
ele tinha que voltar pro app, refazer a rodada, ou abrir uma calculadora.

O pedido: a planilha tem que **calcular sozinha**. Importado um produto de
categoria com 16% de comissão + R$ 6,55 de frete, se o cliente aumentar o preço,
a margem sobe junto na hora. E não pode ser só funcional - tem que ser **visual**,
pra um cliente leigo bater o olho e entender **onde ele precisa mexer**.

## Leva 1 - ENTREGUE em 2026-08-26 (inclui o preço-alvo e a concorrência)

Arquivos: `lib/pricing-sheet.ts` (reescrito), `tests/pricing-sheet.test.ts`
(reescrito), `lib/patch-notes.ts` (entrada nova). A rota
`app/api/projects/[id]/pricing-sheet/route.ts` e os 3 botões "Baixar planilha"
**não mudaram** - mesma URL, mesmo arquivo, mesma auth.

### Colunas (as 3 abas são idênticas)

| Col | Cabeçalho | Papel | Origem |
|-----|-----------|-------|--------|
| A | SKU | identificação | `PricingProductResult.sku` |
| B | Nome | identificação | `productName` |
| C | Custo | premissa (azul) | `cost` |
| D | Comissão | premissa (azul) | **derivada** (ver abaixo) |
| E | Taxa fixa | premissa (azul) | `fixedFeeAmount` |
| F | Frete | premissa (azul) | `shippingCostAmount` |
| G | Impostos | premissa (azul) | `taxPercent` |
| H | Extras % | premissa (azul) | `extraPercent` |
| I | Extra fixo | premissa (azul) | `extraFixedFee` |
| J | **Preço de venda** | **editável (amarelo)** | `suggestedPrice` |
| K | Total de taxas | fórmula | `=ROUND($J*$D,2)+$E+ROUND($J*$G,2)+ROUND($J*$H,2)+$I` |
| L | Recebe | fórmula | `=$J-$K-$F` |
| M | Lucro | fórmula | `=$L-$C` |
| N | Margem | fórmula | `=IF($J>0,$M/$J,"")` |
| O | Margem desejada | premissa (azul) | `desiredMarginPercent` |
| P | Preço p/ margem desejada | fórmula | `=IF(AND($O>0,1-$D-$G-$H-$O>0),($C+$E+$I+$F)/(1-$D-$G-$H-$O),"")` |
| Q | Concorrente mín. | mercado (lilás) | `competitorMin` |
| R | Concorrente médio | mercado (lilás) | `competitorAverage` |
| S | Concorrente máx. | mercado (lilás) | `competitorMax` |

Linha 1 = faixa de aviso (mesclada A1:S1) explicando cor por cor. Linha 2 =
cabeçalho. Dados a partir da linha 3. Painel congelado em `xSplit: 2, ySplit: 2`
(SKU/Nome e cabeçalho sempre visíveis), autofiltro em `A2:S2`.

### A decisão central: comissão DERIVADA, não o percentual salvo

`PricingProductResult` guarda `marketplaceFeePercent`, mas a planilha **não usa
esse campo**. Ela calcula:

```
comissão% = (taxa total do marketplace − taxa fixa) / preço cotado
```

Motivo: a garantia que não pode quebrar é "**no preço cotado, a planilha mostra
exatamente o mesmo número que a tela**" (mesma regra do CLAUDE.md: nunca
recalcular por conta própria). Derivando do valor persistido, `ROUND(J*D,2)+E`
reproduz a taxa da tela centavo a centavo por construção - qualquer arredondamento
ou faixa que o ML aplicou já está embutido. Se usássemos os 16% nominais, a soma
poderia divergir em centavos do que a tela mostra, e o cliente perderia a confiança
no arquivo inteiro.

"Taxa total do marketplace" por plataforma (cada uma copia o que a própria tela
subtrai):
- **ML**: `marketplaceFeeAmount` (o `sale_fee_amount` do ML **já inclui** o
  `fixed_fee`; é só ele que `toPricingDecision()` desconta).
- **Shopee/TikTok**: `rawMarketplaceFee.totalFeeCents` quando existe, senão
  `marketplaceFeeAmount + fixedFeeAmount` - mesma composição de
  `persistedPresentation()` dos dois painéis.

A identidade se mantém mesmo se a premissa sobre o que está dentro de qual campo
estiver errada: `(total − fixa) + fixa = total` de qualquer jeito. Só a **divisão
exibida** entre % e taxa fixa dependeria disso, nunca o total.

### Visual (o "onde mexer")

- **Amarelo = editável.** Só a coluna J tem fundo amarelo, em negrito, e a faixa
  de aviso diz explicitamente "edite APENAS a coluna amarela".
- **Azul = premissa da cotação.** C-I e O. O cliente pode mexer se a condição dele
  for outra, mas a faixa avisa que são os números que vieram da cotação.
- **Semáforo na margem (N)**, formatação condicional por expressão, nessa ordem
  de prioridade: `$M<0` → vermelho (prejuízo); `$O>0 e $N<$O` → amarelo (abaixo da
  margem desejada); `$M>=0` → verde. Todas as regras exigem `$J>0` pra não pintar
  linha sem preço.
- **Destaque no preço (J)**: borda vermelha média + negrito vermelho quando
  `$M<0`. É o que responde "qual célula eu preciso mudar". Fundo âmbar quando
  `$J>$S` (passou do maior concorrente) - o outro lado da mesma decisão: a
  margem melhorou, mas o anúncio saiu do mercado.
- **Preço-alvo em vermelho** quando `$P>$S`: nem a margem pedida cabe neste
  mercado, então o problema não é o preço, é a margem desejada.

### Preço para a margem desejada (coluna P)

Fórmula reversa, sem iteração: `(custo + taxa fixa + extra fixo + frete)` sobre
`(1 - comissão - imposto - extras - margem desejada)`. Responde literalmente
"por quanto eu preciso vender", ao lado da margem atual. Fica em branco quando
não há margem desejada, ou quando os percentuais somam 100% ou mais (nenhum
preço fecha essa conta). A fórmula continua na célula mesmo assim: se o cliente
digitar uma margem desejada na coluna O, o alvo aparece.

### Detalhes de implementação que não são óbvios

- Cada célula de fórmula é gravada como `{ formula, result }`. O `result` é o valor
  calculado em JS com a mesma conta. Sem isso, visualizador que não recalcula ao
  abrir mostra célula em branco e o arquivo parece quebrado.
- Percentuais são gravados como **fração** (0,16) com `numFmt "0.00%"`, não como
  16 - fórmula fica `J*D` em vez de `J*D/100`.
- Custo vazio **não** cancela a fórmula: `M = L − C` com C vazio dá `L`, e o
  cliente pode digitar o custo na coluna C que a margem aparece. É um recurso,
  não um efeito colateral.
- Produto sem `suggestedPrice` (ou sem comissão derivável) sai **sem fórmula** -
  K:N ficam vazios, só as premissas aparecem.
- Aba de marketplace sem `PricingRun` continua existindo, com faixa + cabeçalho e
  nenhuma linha (invariante da spec de 2026-08-17, preservado).

### Mudança de significado assumida: coluna "Recebe"

Antes, no ML, "Recebe" era `preço − comissão − frete` (imposto e extras entravam
só no lucro), enquanto Shopee/TikTok já descontavam tudo. As três abas agora usam
a mesma definição: **Recebe = preço − todas as taxas − frete**. **Lucro e margem
continuam idênticos ao que a tela mostra nas 3 plataformas** - só a coluna
intermediária mudou de definição, e mudou pra ficar consistente entre abas.

## Limites conhecidos da leva 1

1. **Frete e taxa fixa não reagem ao preço.** São valores congelados da cotação.
   No ML isso é uma simplificação real: acima de ~R$ 79 o frete grátis vira
   obrigatório e a taxa fixa some, então mexer muito no preço deixa a planilha
   otimista ou pessimista demais. Mitigação atual: a faixa de aviso diz pra
   refazer a cotação na tela em mudança grande de preço. É o candidato nº 1 da
   leva 2.
2. **Nada volta pro app.** O cliente decide o preço na planilha e o arquivo morre
   ali - ele tem que digitar de novo no app pra aprovar/exportar.
3. **Sem proteção de célula.** O cliente pode apagar uma fórmula sem perceber.
4. **ML só tem o cenário do preço sugerido.** `PricingListingScenario`
   (Clássico x Premium, com/sem frete grátis) existe no banco e não aparece na
   planilha.
5. **Compatibilidade verificada só via round-trip do exceljs** (gerar → reler →
   conferir fórmula/CF/painel congelado). Falta abrir de verdade em Excel, Google
   Sheets, LibreOffice e Numbers.

## Leva 2 - candidatos, em ordem de recomendação

### A. Frete e taxa fixa por faixa de preço (resolve o limite nº 1)

Aba oculta `Regras` por marketplace com a tabela de faixas (limite inferior →
taxa fixa, frete) e as colunas E/F viram `VLOOKUP($J3, Regras!$A:$C, 2, TRUE)`.
Assim a planilha reproduz o degrau do ML em vez de congelar um lado dele.

Pré-requisito: descobrir de onde vem a tabela de faixas hoje - se
`lib/ml-pricing-category.ts` / `lib/ml-official-pricing-quote.ts` conhecem os
degraus ou se só recebem o valor pronto da API por preço consultado. Se for o
segundo caso, a alternativa honesta é **cotar 2-3 preços por produto** na geração
da rodada e montar a tabela com os pontos cotados. Investigar antes de decidir.

### B. Proteger as colunas calculadas

`sheet.protect(senha, { formatCells: true, ... })` com as células editáveis
(C-J, O) marcadas `protection: { locked: false }`. Reforça o "só mexa no amarelo"
mecanicamente. Decidir se protege sem senha (só evita acidente) ou com senha
guardada em env - **recomendação: sem senha**, o objetivo é evitar acidente, não
travar o cliente.

### C. Volta pro app (planilha editada → preço aprovado)

Upload da planilha editada → lê SKU + preço da coluna J → grava
`MarketplacePriceApproval` (o mesmo caminho que a aprovação na tela usa) → segue
pro push de preço do ERP (`app/api/projects/[id]/bling-prices`). É a leva mais
cara e a que mais precisa de decisão de produto antes: o que fazer quando o SKU
não existe mais, quando a rodada mudou, quando o cliente alterou uma premissa
(coluna azul) e não só o preço. **Não começar sem brainstorming próprio.**

### D. Aba "Resumo"

Uma linha por marketplace: quantos produtos em prejuízo, quantos abaixo da margem
desejada, margem média ponderada. Tudo com fórmula (`COUNTIF`/`SUMPRODUCT`) sobre
as abas, então acompanha as edições do cliente.

## Testes

Convenção do repo, e a memória do usuário sobre suíte enxuta: **um teste por
invariante que quebra de verdade**, não cobertura exaustiva.

Já cobertos em `tests/pricing-sheet.test.ts` (6 testes):
- decomposição ML: taxa congelada vira comissão% + taxa fixa;
- decomposição Shopee/TikTok, incluindo `rawMarketplaceFee` mandando sobre os
  campos soltos;
- produto sem preço → sem comissão (logo sem fórmula);
- aba vazia = faixa + cabeçalho, 2 linhas;
- as 4 fórmulas com as referências certas **e** o `result` batendo com a tela no
  preço cotado (o `result: 12` do total de taxas é o que amarra "planilha ==
  tela");
- o preço-alvo (R$ 85,71 no caso do teste) **e** a verificação de que, nesse
  preço, a margem sai nos 20% pedidos - o teste confere a conta, não a fórmula;
- a concorrência chegando nas colunas Q/R/S.

Pra leva 2, o teste que importa em cada caso:
- (A) `VLOOKUP` correto no degrau: uma linha logo abaixo e uma logo acima do
  limite, conferindo que a tabela `Regras` tem os dois pontos.
- (B) célula editável destrancada, célula de fórmula trancada.
- (C) teste de rota com SKU inexistente e com rodada desatualizada.

Fora de teste automatizado (verificação manual, sem infra de teste de componente
no repo): abrir o arquivo em Excel, Google Sheets, LibreOffice e Numbers e
confirmar que fórmula, formatação condicional e painel congelado sobrevivem.

## Fora do escopo (de todas as levas até segunda ordem)

- Mudar a rota, a auth ou os 3 botões de download.
- Mudar o que a tela de precificação calcula ou exibe - a planilha espelha a tela,
  nunca o contrário.
- Persistir no banco o resultado calculado de Shopee/TikTok (segue calculado na
  hora).
- Exportar CSV além do `.xlsx` - formatação condicional e fórmula não existem em
  CSV, e são o ponto da funcionalidade.
- Recalcular cotação de frete/comissão a partir da planilha (a planilha simula, a
  cotação oficial continua sendo da tela).
