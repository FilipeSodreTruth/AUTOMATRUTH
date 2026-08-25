# Planilha da varredura: quatro cenários, top 3 do mercado e veredito

## Objetivo

A varredura de mercado hoje responde na tela: "com a margem que eu quero, meu
preço cabe no mercado?". A resposta é boa pra olhar produto a produto e ruim pra
decidir uma compra de 162 itens — o comprador precisa da lista inteira num
arquivo, com o preço em cada modalidade de anúncio ao lado de quem já vende
aquilo.

Este documento trata de duas mudanças que andam juntas:

1. o cálculo da rodada passa a produzir os **quatro cenários** de anúncio
   (Clássico/Premium × comprador paga o frete/frete grátis), não só o base;
2. um botão baixa a rodada inteira em **CSV**, montado do que já está gravado.

## Por que os quatro cenários custam quase o mesmo

Medido em 2026-08-25, contra a rodada real de 162 produtos:

| o que | tempo por produto |
| --- | --- |
| 1 cenário (hoje) | ~15 s |
| 4 cenários em paralelo | ~19 s |

As quatro cotações do mesmo produto saem num `Promise.all`: o gargalo é a
convergência do preço (cada iteração é uma cotação oficial em série), não a
quantidade de cenários. Com a concorrência de 5 produtos que a rota já usa, a
rodada de 162 continua em 10–15 minutos. Foi esse número que decidiu calcular
sempre os quatro em vez de calcular sob demanda na hora de exportar.

## O que muda no cálculo

`evaluateCompetitiveness` (`lib/opportunities/competitiveness.ts`) hoje monta a
faixa de mercado, resolve a dimensão da categoria, roda **uma** cotação
convergida e emite **um** veredito. Passa a rodar as quatro cotações em paralelo
sobre a **mesma** faixa de mercado — a faixa não depende do cenário, só do que o
robô capturou — e a emitir quatro vereditos.

`CompetitivenessResult` ganha:

```ts
cenarios: {
  classico_comprador: CenarioAvaliado;
  classico_gratis: CenarioAvaliado;
  premium_comprador: CenarioAvaliado;
  premium_gratis: CenarioAvaliado;
};

type CenarioAvaliado = {
  precoAlvo: number | null;
  veredito: VerdictTier | null;
  motivos: string[];
  /** Diagnóstico do motor quando não houve cotação. */
  indisponivelPor: string | null;
};
```

`verdict`, `precoAlvo` e `blockedBy` continuam existindo no topo do resultado,
apontando para o **cenário base** (Clássico, comprador paga). É o que a tabela da
tela já lê, e é o que mantém a mudança pequena do lado do componente.

### O retry de frete grátis sai

Hoje, quando o preço-alvo passa do piso do ML e o frete grátis vira obrigatório,
`evaluateCompetitiveness` refaz a cotação com frete grátis e marca
`freteGratisObrigatorio`. Isso existia porque só havia uma coluna pra mostrar um
número. Com quatro cenários o dado fica honesto sozinho:

```
Clássico sem frete grátis   —
Clássico com frete grátis   R$ 79,09
```

O campo `freteGratisObrigatorio` e a segunda cotação somem. A tabela da tela
mantém o comportamento atual: mostra o cenário base e, quando ele não existe por
imposição do ML, mostra o cenário com frete grátis e o aviso de que foi cotado
assim — agora lendo dos quatro resultados, sem cotação extra.

## O que muda no que fica gravado

`SourcingBatch.competitivenessJson` (introduzido em 2026-08-25) ganha `cenarios`
dentro de cada produto. O formato antigo continua legível: produto sem `cenarios`
é rodada calculada antes desta mudança.

**Consequência na tela:** o botão de baixar planilha fica desabilitado, com
"recalcule a rodada para gerar a planilha", quando o veredito gravado não tem
`cenarios`. Não inventamos coluna vazia nem recalculamos escondido — a rodada
antiga é um dado incompleto, e isso precisa aparecer.

## A planilha

Rota `GET /api/opportunities/studies/[id]/competitiveness/planilha`, mesmo gate
de acesso da rota de competitividade (interno com acesso ao projeto; cliente
não). Lê `competitivenessJson`, devolve CSV. **Nenhuma cotação** — é instantâneo.

Espelha o padrão que já existe em `app/api/products/sheet-export/route.ts` +
`lib/sheet-csv.ts`: função pura e testável em `lib/opportunities/scan-export-csv.ts`,
rota fina que só adiciona BOM e `Content-Disposition`.

- delimitador `;`, BOM UTF-8, decimal com vírgula — abre no Excel BR sem passo de
  importação;
- nome do arquivo: `varredura-<rodada>-<AAAA-MM-DD>.csv`.

### Colunas

| # | coluna | origem |
| --- | --- | --- |
| 1 | `#` | posição na rodada |
| 2 | Produto | `inputName` |
| 3 | SKU | `sourceCode` |
| 4 | Custo | `cost` |
| 5–6 | Clássico sem frete grátis · preço-alvo, veredito | `cenarios.classico_comprador` |
| 7–8 | Clássico com frete grátis · preço-alvo, veredito | `cenarios.classico_gratis` |
| 9–10 | Premium sem frete grátis · preço-alvo, veredito | `cenarios.premium_comprador` |
| 11–12 | Premium com frete grátis · preço-alvo, veredito | `cenarios.premium_gratis` |
| 13–15 | Mercado · mínimo, mediana, máximo | faixa que gerou a mediana |
| 16 | Anúncios na faixa | quantos formaram a mediana |
| 17–19 | Top 1 · preço, vendedor, link | 1º da faixa por vendas |
| 20–22 | Top 2 · preço, vendedor, link | 2º |
| 23–25 | Top 3 · preço, vendedor, link | 3º |
| 26 | Observação | motivo, quando não há veredito |

O "top 3" são os três primeiros da faixa que forma a mediana — já sem
patrocinado e sem os anúncios cortados por comparabilidade (kit, plus size,
outra peça). Ordenados por quantidade vendida quando o ML publica esse número; na
ausência dela, pela relevância do próprio ML, que é o que a faixa já usa.

### Bordas

A regra da tela vale na planilha: **ausência fica visível, linha não some.**

| situação | o que sai |
| --- | --- |
| Sem custo, sem categoria, sem dimensão, sem concorrente | Nome e custo preenchidos, preços vazios, motivo em Observação |
| Amostra abaixo do mínimo ("sem dados") | Preços e vereditos preenchidos, Observação com `só N de M anúncios comparáveis` |
| Cenário sem cotação (frete grátis obrigatório) | Célula de preço vazia, veredito vazio |
| Faixa com menos de 3 anúncios | Colunas do top vazias a partir do que falta |
| Anúncio sem apelido do vendedor | Célula de vendedor vazia — o ML não publica em todo card |
| Rodada calculada antes desta mudança | Botão desabilitado com "recalcule a rodada" |

## Testes

Um arquivo, `tests/scan-export-csv.test.ts`, sobre a função pura:

- produto completo → confere cabeçalho, contagem de colunas, vírgula decimal,
  preço e veredito no cenário certo;
- produto bloqueado → linha presente, preços vazios, motivo em Observação;
- produto com 2 anúncios na faixa → colunas do Top 3 vazias, sem quebrar a linha.

Nada de fixture de banco: a função recebe o JSON gravado e devolve texto.

## O que este documento NÃO propõe

- XLSX com formatação. CSV abre no Excel e no Sheets e não traz dependência nova.
- Exportar as rodadas antigas. Rodada sem `cenarios` recalcula, que leva os
  mesmos 10–15 minutos de sempre.
- Mexer no estudo de catálogo (amostra de 30), que saiu da tela em 2026-08-25 mas
  segue no banco e nas rotas.
