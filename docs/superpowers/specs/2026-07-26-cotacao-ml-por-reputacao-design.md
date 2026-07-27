# Cotacao oficial de precificacao ML por reputacao

Data: 2026-07-26

Status: aprovado para detalhamento

## Objetivo

Substituir o calculo atual de custo de envio por uma cotacao oficial e auditavel
do Mercado Livre, sem conectar ao Automatruth a conta Mercado Livre de cada
projeto.

O usuario escolhe a reputacao aplicavel ao projeto no momento de gerar a
precificacao. A credencial Mercado Livre central do Automatruth serve somente
para autenticar as chamadas da API; a reputacao, a situacao logistica e os
beneficios da conta dona dessa credencial nao podem influenciar os resultados.

O resultado deve responder corretamente, para cada produto:

- quanto o Mercado Livre cobra pela venda;
- quanto o vendedor paga pelo envio;
- quanto o vendedor recebe depois dos custos do Mercado Livre;
- qual e o lucro liquido;
- qual e a margem liquida;
- como esses valores mudam ao alterar preco, tipo de anuncio ou frete gratis.

## Evidencias confirmadas

### Contrato oficial

O endpoint:

`GET /users/{user_id}/shipping_options/free`

aceita, alem de `item_id` ou `dimensions`, os parametros:

- `item_price`;
- `category_id`;
- `listing_type_id`;
- `condition`;
- `mode`;
- `logistic_type`;
- `free_shipping`;
- `reputation`;
- `seller_status`;
- `seller_type`;
- origem do envio, quando aplicavel.

O campo usado no calculo financeiro e:

`coverage.all_country.list_cost`

O campo:

`coverage.all_country.billable_weight`

deve ser guardado como o peso faturavel reconhecido pelo Mercado Livre.

O Mercado Livre orienta consultar tanto `free_shipping=false` quanto
`free_shipping=true`, pois os custos possiveis para o vendedor podem ser
diferentes.

### Testes controlados em 26/07/2026

Com dimensoes `10x10x10,500`, preco de R$ 35,90, categoria `MLB58500`,
anuncio Classico, `mode=me2`, `logistic_type=drop_off` e todos os outros
parametros fixos, a API oficial retornou:

| Reputacao | Frete pago pelo comprador | Frete gratis oferecido |
| --- | ---: | ---: |
| `green` | R$ 6,65 | R$ 13,25 |
| `light_green` | R$ 6,65 | R$ 13,25 |
| `yellow` | R$ 7,60 | R$ 15,90 |
| `orange` | R$ 9,50 | R$ 26,50 |
| `red` | R$ 9,50 | R$ 26,50 |

Dois vendedores verdes diferentes, submetidos aos mesmos parametros de
simulacao, receberam os mesmos valores. Mudar apenas `reputation` alterou os
descontos e o `list_cost`.

Isso confirma que a reputacao escolhida pode ser enviada explicitamente, sem
usar a reputacao da conta que autentica a chamada.

Outros testes mostraram que:

- mudar `free_shipping` pode alterar o custo do vendedor abaixo do limite de
  gratuidade obrigatoria;
- em alguns contextos, os dois estados podem retornar o mesmo valor, embora o
  tipo de desconto seja diferente;
- quando a gratuidade e obrigatoria, os dois cenarios podem convergir;
- peso faturavel, preco, categoria e contexto do item alteram a resposta;
- a aplicacao nao deve forcar uma diferenca quando a API retornar valores
  iguais.

## Decisoes de produto

### Conta Mercado Livre

- Existe uma unica credencial central do Automatruth para acessar a API.
- Ela e infraestrutura de autenticacao, nao uma configuracao de precificacao.
- As contas Mercado Livre dos projetos nao serao conectadas ao Automatruth.
- Nenhum dado da conta central, como reputacao, beneficios, historico de vendas
  ou modalidade habilitada, sera usado como entrada comercial.
- A chamada de cotacao usara um `user_id` tecnico, apto a consultar o recurso,
  mas enviara explicitamente todo o contexto simulavel, sobretudo
  `reputation`.
- O identificador tecnico devera ser configurado por variavel de ambiente e
  nunca aparecer na interface nem ser tratado como vendedor do projeto.
- O contexto tambem fixara `seller_status=normal` e `seller_type=normal`, para
  nao herdar classificacao MercadoLider ou loja oficial do usuario tecnico.

### Reputacao

A reputacao continua sendo escolhida no momento de gerar a precificacao:

- `Verde / sem reputacao`;
- `Amarela`;
- `Laranja / vermelha`.

Mapeamento para a API:

| Opcao da interface | Parametro oficial |
| --- | --- |
| Verde / sem reputacao | `green` |
| Amarela | `yellow` |
| Laranja / vermelha | `orange` |

`light_green` tem o mesmo tratamento de `green`; `red` tem o mesmo tratamento
de `orange`, conforme o teste controlado. A aplicacao nao precisa aumentar o
numero de opcoes da interface.

### Logistica

- Nao existira seletor de modalidade logistica na interface.
- O simulador usara internamente o padrao de Mercado Envios:
  - `mode=me2`;
  - `logistic_type=drop_off`.
- Esses valores devem ficar centralizados como constantes de dominio, nao
  espalhados pela UI ou pelos endpoints.
- Uma futura necessidade de Full, Flex ou coleta exige uma nova decisao de
  produto; nao faz parte desta entrega.

### Precisao

- A resposta oficial e uma cotacao estimada anterior a venda.
- O valor efetivamente cobrado em uma venda futura somente pode ser confirmado
  por `/shipments/{shipment_id}/costs`.
- Sem conta do projeto conectada, o Automatruth nao fara reconciliacao de
  pedidos nesta entrega.
- A interface deve chamar o resultado de `Cotacao oficial ML`, nao de custo
  definitivo faturado.

## Entradas por produto

Entradas comerciais:

- custo do produto;
- margem desejada;
- imposto percentual;
- despesas extras percentuais e fixas;
- preferencia de frete gratis;
- tipo de anuncio escolhido ou os dois cenarios comparados.

Entradas de catalogo:

- categoria Mercado Livre;
- altura da embalagem em centimetros;
- largura da embalagem em centimetros;
- comprimento da embalagem em centimetros;
- peso da embalagem em gramas;
- condicao do produto, usando `new` quando nao houver outra informacao.

Entradas da rodada:

- reputacao escolhida;
- data/hora da cotacao.

Dimensoes devem representar a embalagem usada no envio, nao apenas o produto
sem embalagem.

## Motor de cotacao

### Comissao de venda

Para cada preco candidato e tipo de anuncio, consultar:

`GET /sites/MLB/listing_prices`

Parametros:

- `category_id`;
- `price`;
- `currency_id=BRL`;
- `listing_type_id=gold_special` ou `gold_pro`;
- `mode/shipping_mode=me2`, conforme o nome aceito pelo endpoint;
- `logistic_type=drop_off`;
- `billable_weight`, quando ja conhecido.

Usar:

- `sale_fee_amount` como custo total de venda devolvido pela API;
- `sale_fee_details.percentage_fee` para exibicao;
- `sale_fee_details.fixed_fee` quando presente;
- demais detalhes da resposta como componentes informativos, sem somar duas
  vezes valores ja contidos em `sale_fee_amount`.

### Custo de envio

Para cada preco candidato e tipo de anuncio, consultar duas vezes:

`GET /users/{technical_user_id}/shipping_options/free`

Parametros comuns:

- `dimensions={altura}x{largura}x{comprimento},{peso_em_gramas}`;
- `verbose=true`;
- `item_price`;
- `category_id`;
- `listing_type_id`;
- `condition=new`;
- `mode=me2`;
- `logistic_type=drop_off`;
- `reputation`;
- `seller_status=normal`;
- `seller_type=normal`.

Cenarios:

1. `free_shipping=false`;
2. `free_shipping=true`.

Persistir em cada cenario:

- `list_cost`;
- `billable_weight`;
- moeda;
- taxa de desconto;
- tipo de desconto;
- valor promovido;
- indicacao de gratuidade obrigatoria ou outra tag relevante, quando retornada;
- parametros enviados;
- horario da cotacao.

O motor deve confiar no valor retornado. Nao deve:

- zerar o custo porque o comprador paga o frete;
- cobrar o mesmo valor nos dois cenarios por regra local;
- forcar valores diferentes quando a API os devolver iguais;
- usar reputacao, logistica ou beneficios da conta central.

### Convergencia do preco

Preco, comissao e envio podem mudar de faixa durante o calculo. Para cada
cenario:

1. gerar um preco candidato a partir de custo, imposto, despesas e margem;
2. consultar comissao e envio para esse preco;
3. recalcular o preco necessario;
4. repetir ate a diferenca ser menor que R$ 0,01;
5. limitar o numero de iteracoes e retornar erro auditavel se nao convergir.

Classico e Premium convergem separadamente.

Frete pago pelo comprador e frete gratis convergem separadamente enquanto
ambos forem permitidos pelo retorno oficial.

## Formulas financeiras

Para evitar dupla contagem:

`custo_ml = sale_fee_amount + seller_shipping_cost`

`recebivel_apos_ml = preco_venda - custo_ml`

`imposto = preco_venda * imposto_percentual`

`despesa_extra_percentual = preco_venda * percentual_extra`

`lucro_liquido = recebivel_apos_ml - imposto - despesa_extra_percentual - despesa_extra_fixa - custo_produto`

`margem_liquida_percentual = lucro_liquido / preco_venda * 100`

O valor chamado de lucro sempre inclui custo do produto, imposto e despesas
extras. O valor chamado de recebivel representa apenas o que sobra depois dos
custos do Mercado Livre.

## Comportamento da interface

### Geracao

O formulario de geracao mantem:

- margem desejada;
- imposto;
- reputacao.

Nao exibe modalidade logistica.

### Comparacao

Cada produto apresenta:

- preco-base editavel;
- Classico e Premium;
- frete pago pelo comprador e frete gratis, quando opcionais;
- comissao em reais e percentual;
- custo de envio do vendedor;
- recebivel apos ML;
- lucro liquido;
- margem liquida;
- peso faturavel;
- estado da cotacao.

Ao alterar preco-base, tipo de anuncio ou frete:

- iniciar nova cotacao oficial;
- mostrar estado de atualizacao;
- substituir recebivel, lucro e margem somente pela resposta correspondente;
- impedir que valores de uma solicitacao antiga sobrescrevam uma alteracao
  mais recente.

Se a API indicar gratuidade obrigatoria, a opcao de frete pago pelo comprador
fica indisponivel e a interface explica o motivo.

### Falhas e dados ausentes

Sem categoria, peso ou dimensoes validas:

- nao afirmar custo de envio exato;
- identificar os campos ausentes;
- nao usar automaticamente a tabela antiga.

Em falha temporaria da API:

- reutilizar apenas cache oficial ainda valido e identificado como cache;
- se nao houver cache, marcar a cotacao como indisponivel;
- preservar o ultimo resultado visivel como historico, sem apresenta-lo como
  resposta da configuracao atual.

## Cache

O cache existe apenas para desempenho e resiliencia curta. A chave deve conter:

- reputacao;
- categoria;
- altura, largura, comprimento e peso;
- preco;
- tipo de anuncio;
- `free_shipping`;
- condicao;
- constantes de logistica;
- versao do contrato interno de cotacao.

O TTL deve ser curto e configuravel. Uma mudanca em qualquer entrada gera nova
chave.

O cache nao transforma tabela local em fonte primaria e nao pode mascarar
falhas prolongadas da API.

## Persistencia e auditoria

Cada cenario salvo deve conter:

- entradas comerciais;
- entradas de embalagem;
- reputacao escolhida;
- tipo de anuncio;
- estado de frete gratis;
- preco final;
- detalhes de comissao;
- detalhes de envio;
- recebivel;
- lucro;
- margem;
- origem `official_api` ou `official_api_cache`;
- horario;
- mensagens de erro ou dados ausentes.

Campos legados podem ser mantidos temporariamente para compatibilidade, mas
devem espelhar o cenario escolhido e nao continuar calculando com a tabela
antiga.

## Migracao

1. Criar um cliente unico de cotacao oficial.
2. Cobrir o novo cliente e o motor com testes antes de trocar o fluxo.
3. Migrar a geracao em lote para o novo motor.
4. Migrar a edicao interativa e a comparacao de cenarios.
5. Remover `lookupShippingCost` dos caminhos de precificacao.
6. Manter o arquivo de tabela apenas durante a transicao, sem chamadas em
   producao.
7. Excluir a tabela quando buscas no repositorio e testes confirmarem que nao
   ha consumidores.

## Estrategia de testes

### Contrato da API

- envia `reputation` explicitamente;
- envia `me2/drop_off` internamente;
- envia peso em gramas inteiros;
- envia dimensoes da embalagem;
- consulta `free_shipping=false` e `true`;
- usa `coverage.all_country.list_cost`;
- nao le reputacao da conta autenticada.

### Motor

- verde, amarelo e laranja/vermelho geram custos diferentes quando a API assim
  responder;
- Classico e Premium usam suas proprias comissoes;
- mudar preco pode alterar comissao e envio;
- mudar frete pode alterar recebivel, lucro e margem;
- valores iguais devolvidos pela API continuam iguais;
- gratuidade obrigatoria desabilita o cenario impossivel;
- convergencia respeita R$ 0,01 e limite de iteracoes;
- imposto e despesas entram no lucro, nao no recebivel apos ML;
- falhas nao produzem margem falsa.

### Interface

- nao existe seletor de logistica;
- reputacao continua disponivel na geracao;
- alteracoes disparam nova cotacao;
- respostas antigas nao vencem respostas novas;
- estados de carregamento, cache, falha e dados ausentes sao claros;
- recebivel, lucro e margem permanecem matematicamente consistentes.

### Validacao integrada

Executar no navegador visivel:

- produtos leves e pesados;
- precos abaixo, proximos e acima do limite de gratuidade;
- as tres opcoes de reputacao;
- Classico e Premium;
- frete ligado e desligado;
- mudancas sucessivas de preco;
- falha simulada da API;
- lote com produtos sem dimensoes.

Comparar amostras com chamadas diretas aos endpoints oficiais e registrar
qualquer divergencia.

## Criterios de aceite

- Nenhum caminho de precificacao usa a reputacao da conta central.
- Nenhuma conta Mercado Livre de projeto precisa ser conectada.
- Nao existe seletor de modalidade logistica.
- Toda chamada de envio usa a reputacao escolhida na rodada.
- Frete pago e frete gratis sao consultados separadamente.
- Mudar preco, anuncio ou frete atualiza recebivel, lucro e margem.
- A margem exibida corresponde aos componentes detalhados.
- Falha de cotacao nao vira margem aparentemente exata.
- A tabela fixa deixa de ser fonte do calculo em producao.
- Testes automatizados e validacao headed passam antes do deploy.

## Fontes oficiais

- https://developers.mercadolivre.com.br/pt_br/produto-consulta-de-usuarios/custos-de-envio
- https://developers.mercadolivre.com.br/pt_br/descricao-de-produtos/comissao-por-vender
- https://developers.mercadolivre.com.br/pt_br/mercadolideres-lojas-oficiais/mercado-envios-custos-e-cotacoes
- https://developers.mercadolivre.com.br/pt_br/atributos/custos-de-envio
