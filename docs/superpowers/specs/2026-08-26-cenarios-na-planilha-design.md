# Seletor de cenário (Clássico/Premium × frete grátis/pago) na planilha

## Contexto

O tipo de anúncio e quem paga o frete mudam **tudo** na conta: comissão, custo de
envio e, por consequência, o preço que fecha a margem. Nos bonés do Fellas,
Clássico fecha R$ 140,82 e Premium R$ 153,10 — o mesmo produto, dois números
legítimos e bem diferentes.

O cliente não consegue testar isso na mão, porque o custo de envio não é uma
conta nossa: vem da API do Mercado Livre, cotada por preço **e** por combinação.
Tem que vir pronto do banco.

## O que já existe (não precisa gerar nada novo)

`quoteMlPricingMatrix` (`lib/ml-pricing-result-matrix.ts`) já roda as **quatro**
combinações em paralelo a cada precificação, e `toMlPricingScenarioPersistence`
salva todas em `PricingListingScenario`. **Zero chamadas novas ao ML.**

Uma exceção deliberada, que a planilha precisa respeitar: quando o ML **obriga**
frete grátis naquele preço, o cenário "pago pelo comprador" é descartado ao
salvar, porque não existe como opção vendável. Nos bonés do Fellas sobram 2 dos 4
cenários, e está certo — a ~R$ 150 o ML não deixa o comprador pagar frete.

O que falta é só exibição: a planilha lê `PricingProductResult`, que carrega
apenas o cenário escolhido. Os outros ficam salvos e invisíveis.

## Escopo confirmado com o usuário

- **Uma linha por produto**, com uma célula de **lista suspensa** por linha
  oferecendo os cenários **disponíveis daquele produto** (2 a 4, nunca os
  descartados). Trocar o cenário recalcula a linha inteira.
- Vale só para a aba **Mercado Livre** — Shopee e TikTok não têm tipo de anúncio.

## Abordagem técnica

### 1. Nova coluna "Cenário" (C), logo depois de Nome

Célula com `dataValidation` do tipo lista, opções montadas a partir dos cenários
salvos daquele produto, pré-selecionada no cenário que a rodada escolheu.
Rótulos sem vírgula (a lista embutida do Excel separa por vírgula):
`Clássico · frete grátis`, `Premium · comprador paga`, etc.

Inserir uma coluna no meio quebra todas as fórmulas, que hoje têm as letras
escritas na mão (`$J3`, `$D3`...). **Pré-requisito**: derivar as letras a partir
da ordem de `COLUMNS` (um mapa `chave → letra` montado uma vez) e trocar as
letras fixas por ele. É refactor puro, sem mudança de comportamento, e evita a
próxima coluna nova quebrar tudo de novo.

### 2. Comissão, taxa fixa e frete passam a seguir o cenário

Cada cenário tem os seus (e o seu próprio caminho de preços cotados, logo as
suas faixas de frete). As três colunas viram:

```
=IF($C3="Clássico · frete grátis", <valor ou cadeia de faixa do Clássico>,
   IF($C3="Premium · frete grátis", <valor ou cadeia do Premium>, ...))
```

Ou seja, a cadeia de faixa de preço que já existe passa a ficar **dentro** do
`IF` do cenário. Cenário sem degrau continua sendo um número.

### 3. O preço-alvo já responde "por quanto vender neste cenário"

A coluna "Preço p/ margem desejada" usa comissão/taxa fixa/frete, então ela
acompanha o cenário sozinha — e devolve exatamente o preço que o motor
convergiu para aquele cenário. Conferido no Fellas: no Clássico a fórmula dá
R$ 140,81 contra os R$ 140,82 que o motor gravou.

Por isso **não** criamos uma coluna "preço sugerido do cenário": seria a mesma
informação duas vezes.

Regra que continua valendo do candidato do frete por faixa: se **algum** cenário
do produto tiver mais de uma faixa, o preço-alvo precisa da forma com constantes
(`MIN` dos candidatos por faixa), aninhada por cenário. Se nenhum tiver, a forma
compacta com referência de célula serve, e ela já acompanha o cenário de graça.

### 4. O preço de venda continua editável e não segue o cenário

`Preço de venda` é o campo do cliente. Ao trocar o cenário, ele fica onde está e
a margem passa a mostrar "quanto eu ganharia com ESTE preço neste cenário" —
que é a pergunta certa. Quem quiser o preço do cenário lê o preço-alvo ao lado.

## Testes

- rótulos e lista suspensa: produto com 2 cenários oferece 2 opções, e a
  pré-seleção é o cenário que a rodada escolheu;
- cenário descartado pelo ML (frete obrigatório) **não** aparece na lista;
- comissão/taxa fixa/frete trocam de valor conforme o cenário escolhido, e a
  cadeia de faixa continua dentro do cenário certo;
- regressão Fellas: no cenário Clássico o preço-alvo dá o mesmo número que o
  motor convergiu para o Clássico (R$ 140,82 ± 1 centavo);
- aba Shopee/TikTok: coluna Cenário fica vazia e não quebra;
- o refactor das letras não muda nenhuma fórmula existente (os testes de fórmula
  que já existem cobrem isso).

## Fora do escopo

- Cenários para Shopee/TikTok.
- Deixar o preço de venda seguir o cenário.
- Recotação a partir da planilha.
