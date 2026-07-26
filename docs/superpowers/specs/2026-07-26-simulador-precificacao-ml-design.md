# Simulador de Precificacao Mercado Livre por Cenario

## Objetivo

Fazer da Precificacao uma ferramenta confiavel para escolher o preco e o tipo de
anuncio de cada SKU. O usuario deve ver, sem inferir pela formula: custo do produto,
preco de venda, comissao do ML em reais e percentual, tarifa fixa, custo de envio,
imposto, recebivel apos o ML, lucro liquido e margem para Classico e Premium.

Os concorrentes sao referencia de mercado. Seleciona-los deve gravar o preco capturado
imediatamente; a atualizacao posterior serve apenas para recotar anuncios ja
vinculados.

## Evidencia e limite de precisao

O Mercado Livre define a tarifa por categoria, preco e tipo de anuncio. A API oficial
`listing_prices` devolve `sale_fee_amount` e seus detalhes, incluindo percentual e
tarifa fixa. O ML tambem informa que, desde marco de 2026, custos de envio/fixed fee
dependem de contexto logistico; uma consulta sem `logistic_type`, `shipping_mode` e
peso faturavel pode divergir do valor cobrado.

Fontes:

- https://developers.mercadolivre.com.br/pt_br/descricao-de-produtos/comissao-por-vender
- https://developers.mercadolivre.com.br/en_us/choose-service-type/mercado-envios-shipping-costs-and-quotes
- https://www.mercadolivre.com.br/ajuda/quanto-custa-vender-um-produto_1338

Portanto, a aplicacao distinguirá:

- **Simulacao oficial**: cotacao da API do ML com os parametros conhecidos.
- **Estimativa incompleta**: falta peso faturavel, dimensoes, logistica ou retorno da
  API. Nao sera mostrada como custo final nem sera usada para afirmar lucro exato.
- **Custo realizado**: somente um envio/venda concluido pode reconciliar o valor final;
  isto fica fora deste incremento.

## Problemas corrigidos

1. A selecao da extensao ja envia `price`, mas o backend grava a selecao como
   `captured` e deixa o conjunto `needs_review`. A elegibilidade da precificacao exige
   `updated` e um `refreshFlowId` ativo, descartando a captura original e obrigando um
   clique redundante em "Atualizar precos".
2. A tela chama de lucro um numero que subtrai custo, taxa ML e frete, mas nao subtrai
   imposto e taxas extras que participam da geracao do preco.
3. O motor usa tabela fixa de frete por peso/preco/reputacao. Ela nao fornece a
   cotacao atual por modalidade logistica e pode divergir da API oficial.
4. A tabela atual concentra os dados no detalhe, mistura "recebivel" e "lucro" e nao
   mostra o tipo de anuncio nem a condicao de frete para o comprador.

## Entrega 1: Vinculo de concorrentes sem segunda etapa obrigatoria

- O callback `browser-select` recebe o preco lido no card do Mercado Livre e cria um
  fluxo de captura ativo com o mesmo `flowId` da sessao.
- Cada selecao com preco valido recebe `lastCapturedPrice`, `lastCapturedAt`,
  `lastCaptureStatus: "updated"` e `lastRefreshFlowId` igual ao fluxo ativo.
- O conjunto recebe `status: "active"`, `refreshFlowId`, quantidade esperada e
  quantidade concluida. Se nenhum card trouxer preco, permanece pendente e informa a
  causa.
- Uma nova selecao substitui a cobertura ativa: anuncios removidos da escolha ficam
  inativos. Isso impede que um concorrente antigo continue afetando a media.
- O comando posterior passa a se chamar `Atualizar cotacoes` e apenas recaptura os
  anuncios ja vinculados; nunca é requisito para precificar logo apos salvar.

## Entrega 2: Motor de dois cenarios

Para cada produto, o motor calculará os cenarios `gold_special` (Classico) e
`gold_pro` (Premium) de forma independente.

### Dados de entrada por produto

- custo de compra;
- categoria ML;
- peso real e dimensoes, quando disponiveis, para obter peso faturavel;
- logistica esperada e modo de envio (Mercado Envios, Full ou Flex, conforme opcoes
  aplicaveis);
- condicao de frete para o comprador (gratis, pago pelo comprador ou nao confirmada);
- imposto e outras taxas configuradas pelo usuario.

### Calculo de cada cenario

1. Consultar `listing_prices` com categoria, preco iterado, `listing_type_id` e todos
   os parametros de contexto aceitos pela API.
2. Consultar a cotacao de frete do vendedor com o usuario ML conectado, tipo de
   anuncio, tipo/modo de logistica, peso faturavel, preco e condicao de frete.
3. Iterar preco e taxas ate convergir. O custo total variavel deve ser:

   `comissao ML + tarifa fixa + custo de envio do vendedor + imposto + taxa extra`

4. Calcular os valores apresentados:

   - `Receita`: preco de venda;
   - `Recebivel apos ML`: receita - comissao ML - tarifa fixa - custo de envio do
     vendedor;
   - `Lucro liquido`: recebivel apos ML - imposto - taxa extra - custo do produto;
   - `Margem liquida`: lucro liquido / receita.

5. Se uma cotacao obrigatoria falhar ou faltar contexto, nao sugerir um valor como
   exato. O cenario deve indicar quais dados faltam e permitir que o usuario informe
   um custo manual explicitamente marcado como estimativa.

O motor nao deriva o preco sugerido dos concorrentes. A media, minimo e maximo
capturados apenas comparam a decisao de margem contra o mercado.

### Persistencia

- Criar um snapshot de cenario por `PricingProductResult`, com tipo de anuncio,
  preco sugerido, cada componente de custo, recebivel, lucro, margem, modalidade de
  envio, estado de frete gratis e nivel de confianca da cotacao.
- Manter campos legados do resultado para compatibilidade, espelhando o cenario
  escolhido. Nenhum campo legado deve continuar sendo chamado de lucro se nao incluir
  todos os custos.
- Guardar a escolha de Classico/Premium por produto no projeto, para que uma nova
  rodada comece pela decisao anterior sem impedir a comparacao dos dois cenarios.

## Entrega 3: Interface de decisao

### Preparacao

No topo, antes da geracao, mostrar uma faixa de cobertura de mercado:

- `Vincular concorrentes` quando nao houver capturas validas;
- `Cotacoes atualizadas` quando a captura original ja puder ser usada;
- `Atualizar cotacoes` apenas quando o usuario quiser buscar precos mais recentes.

### Lista principal

Cada linha mantem sempre visiveis:

- produto/SKU e custo;
- cenario escolhido (Classico ou Premium);
- preco de venda recomendado;
- recebivel apos ML;
- lucro liquido em reais e margem;
- mediana e quantidade de concorrentes;
- estado de mercado e condicao de frete do comprador.

Ao abrir a linha, uma comparacao em duas colunas exibe Classico e Premium. Cada coluna
mostra preco, comissao em R$/%, tarifa fixa, frete do vendedor, imposto, taxas extras,
recebivel, lucro e margem. A diferenca de margem e de lucro entre os cenarios aparece
explicitamente. Um controle segmentado escolhe o cenario do SKU; a escolha so fica
habilitada quando a simulacao correspondente for confirmada.

O detalhe tambem mostra a faixa/mediana de concorrentes e os anuncios selecionados,
mas essa referencia nao altera silenciosamente o calculo de margem.

### Linguagem visual

- `Recebivel apos ML` e `Lucro liquido` sao rotulos distintos e acompanhados da
  formula resumida no detalhe.
- Valores desconhecidos usam `Nao confirmado`, nunca `R$ 0,00`.
- Cores indicam condicao, nao substituem valores: verde para margem saudavel, amarelo
  para acima do mercado e vermelho para prejuizo ou simulacao incompleta.
- Em celular, a linha mostra custo, preco, lucro e status; a comparacao Classico/Premium
  abre em blocos verticais, sem uma tabela comprimida.

## Fora de escopo

- Publicar ou alterar anuncios no Mercado Livre automaticamente.
- Reconciliar custo final de cada venda ja despachada.
- Incluir custo de ads, embalagem, devolucao ou custo financeiro fora dos campos
  configurados pelo usuario.

## Criterios de aceite

- Salvar concorrentes com preco permite gerar a rodada sem clicar em atualizar.
- Atualizar cotacoes altera apenas anuncios previamente vinculados.
- Todo produto precificado mostra Classico e Premium, com diferenca de lucro/margem.
- A escolha do tipo de anuncio por produto persiste e e usada na proxima rodada.
- Lucro liquido exibido subtrai custo, comissao, tarifa fixa, frete, imposto e taxas
  extras.
- Quando a API oficial nao puder cotar frete, o produto informa a falta de contexto e
  nao promete um lucro exato.
- A tela deixa inequívocos preco de venda, custo, taxas, recebivel, lucro, tipo de
  anuncio e frete para o comprador.
