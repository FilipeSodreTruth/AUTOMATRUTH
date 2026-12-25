# Pré-venda no Brasil · Amazon e Magalu

Pesquisa de 24/12/2026 para o simulador do AutomaTruth. A pré-venda inclui a Amazon na modalidade DBA. O Magalu permanece fora da simulação. Os exemplos usam uma venda de uma unidade, sem integração com a conta do cliente. As tabelas precisam de revisão quando os canais anunciarem mudanças.

## Regras para automatizar na Amazon

| Dado | Tratamento |
|---|---|
| Plano | Individual adiciona R$ 2 por item. Profissional tem mensalidade de referência de R$ 19, sujeita a promoção. Manter a mensalidade fora da contribuição unitária. [Central de ajuda](https://venda.amazon.com.br/ajuda) |
| Categoria | Aplicar o percentual e o mínimo da categoria. Exemplos de comissão são 12% em Casa, 13% em Papelaria, 14% em Roupas e acessórios e 14% em Bagagem e acessórios de viagem. A tabela distingue mínimos de R$ 1 e R$ 2. [Preços e comissões](https://venda.amazon.com.br/precos) |
| Faixas progressivas | Em acessórios eletrônicos e de PC, aplicar 15% aos primeiros R$ 100 e 10% ao excedente. Em móveis o ponto de mudança é R$ 200. Validar a categoria antes de aplicar uma dessas regras. [Notas da tabela](https://venda.amazon.com.br/precos) |
| DBA abaixo de R$ 79 | Até R$ 29,99 aplicar R$ 4,50 por unidade. De R$ 30 a R$ 49,99 aplicar R$ 6,50. De R$ 50 a R$ 78,99 aplicar R$ 6,75. [Tabela de preços](https://venda.amazon.com.br/precos) |
| DBA a partir de R$ 79 | Consultar a faixa de preço, a origem da expedição e o peso faturável com embalagem. Usar a estimativa de peso e dimensões, sinalizando a estimativa. O endereço do CNPJ pode diferir do despacho. Conferir a elegibilidade do produto antes de cotar. [Guia DBA](https://venda.amazon.com.br/cresca/dba) |
| FBA e logística própria | O FBA tem tabelas próprias por preço, peso e dimensões, além de armazenagem e outros serviços. Em logística própria, considerar receita de entrega, custo da operação e comissão sobre o total aplicável. Não reaproveitar a tarifa DBA. [Programas logísticos](https://venda.amazon.com.br/precos) |
| Pagamentos | Confirmar adesão e elegibilidade no Amazon Vantagens. As opções isoladas de Pix ou parcelamento custam 1,5%, o plano conjunto custa 2,5%. Aplicar apenas a opção correspondente. [Vantagens](https://venda.amazon.com.br/precos) |

## Regras para automatizar no Magalu

| Dado | Tratamento |
|---|---|
| Comissão e repasse | Confirmar a condição contratual da loja e a modalidade de repasse. A [campanha de entrada](https://universo.magalu.com/blog/artigo/comissaonovosvendedores) anuncia 9,9% por 90 dias ou até R$ 100 mil em vendas e benefícios para os primeiros pedidos. O [programa de aceleração](https://universo.magalu.com/blog/artigo/programaaceleracaosellers) prevê comissões reduzidas condicionais. Separar condições temporárias e recorrentes. |
| Tarifa por item | Desde 10/09/2026 a tarifa subiu de R$ 5 para R$ 5,50 em categorias específicas, incluindo Moda, Calçados e Papelaria. Confirmar na [lista de categorias](https://universo.magalu.com/blog/artigo/atualizacao-tarifa-item-magalu-marketplace). Não presumir o mesmo preço para categorias ausentes. |
| Coparticipação abaixo de R$ 79 | Usar 3% em Full ou 4% em Coletas nas categorias comuns. Aplicar apenas à modalidade identificada. [Tabela oficial](https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/tabela_copar_mle_01_a119752add.png) |
| De R$ 79 a R$ 199 | Considerar o maior peso entre real e cubado. Para até 500 g, a tabela traz R$ 35,90 integral, R$ 17,95 com desconto de 50% e R$ 8,98 no Full. O nível de serviço afeta o desconto. [Tabela intermediária](https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/tabela_copar_mle_02_22342b00de.png) |
| Acima de R$ 199 | Usar a [tabela da faixa superior](https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/tabela_copar_mle_03_8ed2999256.png). Validar a fronteira em centavos antes de publicar. |
| Exceções | Mercado, Suplementos e Pet Shop possuem [tratamento próprio](https://ps-core-universo-magalu-storage.magazineluiza.com.br/media/tabela_copar_mle_04_42b23f3045.png). A tabela não explicita o valor de exatamente R$ 199 para esses segmentos. Conferir também [benefícios e níveis de serviço](https://universo.magalu.com/blog/artigo/mudancapoliticacoparticipacao). |

## Escopo da versão local

A reunião começa com plano Profissional, sem Amazon Vantagens. A opção de conta vale para todo o catálogo. A categoria pode ser corrigida por produto. A sugestão usa palavras do título e pode falhar. Quando não há sugestão, a margem da Amazon fica pendente até a escolha.

A [tabela DBA](https://venda.amazon.com.br/cresca/dba) distingue o preço, a faixa de peso e a origem. A tarifa regional para itens de R$ 200 ou mais usa o maior valor da faixa quando a origem é desconhecida. O [Seller Central](https://sellercentral.amazon.com.br/help/hub/reference/external/G201379720?locale=pt_BR) descreve o peso cúbico em kg como o volume em cm³ dividido por 6.000. Usamos o maior peso entre o real e o cúbico, acrescido de 20 g. As dimensões sugeridas são aproximações. Se o peso informado já incluía embalagem, a estimativa pode mudar de faixa.

Há divergência entre a página de tarifas, que menciona 30 kg, e o [guia do vendedor](https://venda.amazon.com.br/cresca/dba/guia-do-vendedor), que menciona 22 kg. Por cautela, o cálculo fica pendente a partir de 22 kg faturáveis. O simulador também limita cada dimensão a 100 cm, a soma a 200 cm e o valor a R$ 20 mil. Não verifica elegibilidade da conta, CEP, mercadorias perigosas ou campanhas. FBA e logística própria estão fora do escopo.

## Critérios da pré-venda

1. Começar com Amazon DBA para produtos elegíveis abaixo de R$ 79. A tabela permite estimar a tarifa sem pedir peso e dimensões ao lead. A modalidade e o plano devem ficar visíveis na simulação.
2. Para Magalu, capturar uma vez as condições comerciais conhecidas e permitir exceções por categoria. Se a comissão for desconhecida, mostrar o limite de encargos compatível com a meta ou cenários explicitamente hipotéticos.
3. Reservar o seletor de frete para o Mercado Livre. Incluir as cobranças logísticas obrigatórias na composição das tarifas de cada canal. Mostrar em detalhes a modalidade, a origem das estimativas e a vigência.
4. Recalcular todas as taxas a cada preço testado, incluindo preço concorrente e preço para a meta. Avaliar os intervalos separadamente. Uma mudança de faixa pode fazer a margem cair mesmo quando o preço sobe.
5. Testar um centavo abaixo, no limite e um centavo acima de cada mudança. Conferir valores com exemplos de repasses e condições comerciais antes de anunciar precisão para uma loja. Uma estimativa sem dados suficientes deve ficar identificada como parcial.
