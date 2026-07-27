# Custo de envio completo no simulador Mercado Livre

Data: 2026-07-27

Status: aprovado pelo usuario

## Objetivo

Corrigir o simulador do AutoMaTruth para reproduzir as duas condicoes oficiais
de custo de envio do vendedor sem desfazer os hotfixes ja implantados:

- frete por conta do comprador, no qual o vendedor ainda paga o custo
  operacional do Mercado Envios;
- frete gratis oferecido pelo vendedor, no qual o custo operacional pode ser
  maior;
- frete gratis obrigatorio, no qual a alternativa paga pelo comprador nao deve
  permanecer selecionavel.

## Evidencia oficial verificada

As paginas oficiais do Mercado Livre informam que:

- o custo operacional de envio se aplica a todas as vendas, inclusive quando o
  comprador paga o frete;
- o custo varia por peso faturavel, medidas, preco e reputacao;
- abaixo de R$ 79, oferecer frete gratis rapido pode ser opcional e possuir uma
  tarifa maior;
- a partir de R$ 79, produtos elegiveis oferecem frete gratis rapido;
- produtos abaixo de R$ 19 pagam no maximo metade do preco do produto;
- kits pagam um custo por pacote;
- categorias e operacoes especiais podem ter regras proprias.

Fontes:

- https://www.mercadolivre.com.br/ajuda/40538
- https://www.mercadolivre.com.br/landing/custos-de-venda
- https://www.mercadolivre.com.br/landing/custos-de-venda/tarifas-de-venda
- https://developers.mercadolivre.com.br/pt_br/api-docs-pt-br/custos-de-envio

O simulador oficial foi validado em uma sessao visivel, sem salvar alteracoes no
anuncio, para preco de R$ 70, anuncio Premium e reputacao verde:

| Condicao | Tarifa de venda | Custo de envio do vendedor | Recebivel |
| --- | ---: | ---: | ---: |
| Comprador paga | R$ 11,90 | R$ 7,85 | R$ 50,25 |
| Vendedor oferece gratis | R$ 11,90 | R$ 13,25 | R$ 44,85 |

O custo anterior ao desconto mostrado pelo Mercado Livre foi R$ 11,21 no
primeiro caso e R$ 26,50 no segundo. Esses valores nao sao a cobranca final.

## Causa do defeito

O cliente ja envia escolhas distintas ao endpoint interno. O backend tambem
inclui `free_shipping` na chave de cache. O defeito esta no contrato da cotacao:

1. a chamada a `/users/{id}/shipping_options/free` nao envia `verbose=true`,
   embora esse parametro seja necessario para incluir o desconto na resposta;
2. para frete gratis, o codigo pode trocar `list_cost` por
   `discount.promoted_amount`;
3. `promoted_amount` representa o valor-base informativo anterior ao desconto,
   enquanto `list_cost` e o custo estimado final oferecido ao vendedor;
4. sem os metadados completos de desconto, a gratuidade obrigatoria pode nao
   ser reconhecida e a interface oferece uma escolha invalida.

## Desenho

### Cotacao oficial

Cada combinacao de preco, tipo de anuncio e escolha de frete consulta
`/users/{technical_user_id}/shipping_options/free` com:

- dimensoes e peso em gramas;
- `verbose=true`;
- preco, categoria, tipo de anuncio e condicao;
- `mode=me2` e `logistic_type=drop_off`;
- reputacao selecionada;
- contexto neutro do vendedor;
- `free_shipping=false` ou `free_shipping=true`.

O custo financeiro sera sempre `coverage.all_country.list_cost` da resposta
correspondente. `discount.promoted_amount`, `discount.rate` e `discount.type`
serao persistidos e exibidos somente como metadados.

O sistema nao zerara o custo quando o comprador paga, nao fabricara diferenca
entre respostas iguais e nao usara dados comerciais da conta tecnica.

### Gratuidade obrigatoria

A obrigatoriedade sera derivada dos campos oficiais de desconto ou
`mandatory_free_shipping` retornados com a cotacao completa. Quando obrigatoria:

- o estado efetivo sera frete gratis;
- o seletor ficara desabilitado;
- a interface explicara que a condicao e obrigatoria;
- nenhum cenario pago antigo sera reutilizado.

Nao sera criada uma regra local universal apenas pelo preco, pois existem
categorias e operacoes excepcionais.

### Resultado financeiro

Para a combinacao atualmente selecionada:

`recebivel = preco - sale_fee_amount - list_cost`

`lucro = recebivel - custo_produto - imposto - taxas_extras`

`margem = lucro / preco * 100`

Alterar preco, tipo de anuncio ou frete invalida imediatamente a apresentacao
anterior, realiza uma nova cotacao e atualiza custo de envio, recebivel, lucro e
margem somente com a resposta mais recente.

## Testes de regressao

1. A requisicao oficial inclui `verbose=true` nos dois estados de frete.
2. Frete pago usa seu proprio `list_cost`, mesmo havendo custo para o vendedor.
3. Frete gratis usa seu proprio `list_cost`, nunca `promoted_amount`.
4. Um exemplo equivalente ao simulador de R$ 70 resulta em R$ 7,85 versus
   R$ 13,25 e altera o recebivel em R$ 5,40.
5. Cotacao obrigatoria promove o estado efetivo para frete gratis e impede
   reaproveitamento do cenario pago.
6. Respostas oficiais iguais permanecem iguais quando validas.
7. Mudanca rapida de controles continua aceitando apenas a ultima resposta.

## Criterios de aceite

- Abaixo do limite opcional, trocar a condicao de frete pode alterar o custo do
  vendedor e altera recebivel, lucro e margem pelo mesmo delta financeiro.
- Quando o Mercado Livre exigir frete gratis, a interface nao apresenta
  "Pago pelo comprador" como alternativa valida.
- Classico e Premium continuam consultados separadamente.
- Reputacao, preco e dimensoes continuam influenciando a cotacao.
- Falhas ou contexto ausente continuam fechando o calculo como indisponivel.
- Nenhuma migration adicional e necessaria.
- O navegador visivel permanece aberto durante a validacao de producao.

## Fora de escopo

- Alterar ou publicar o anuncio aberto no Mercado Livre.
- Reconciliar o custo efetivamente cobrado depois de uma venda.
- Copiar tabelas publicas do Mercado Livre para uma regra local fixa.
