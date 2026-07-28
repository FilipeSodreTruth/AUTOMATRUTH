# Central de revisão da precificação

## Objetivo

Reorganizar a página de precificação para preservar a geração em massa e
centralizar a revisão individual de cada produto. O operador deve conseguir
simular, comparar com o mercado, confirmar a categoria do Mercado Livre,
aprovar e preparar o envio ao Bling sem percorrer vários blocos verticais da
página.

## Escopo

Esta mudança reorganiza a experiência de precificação do Mercado Livre e o
acesso à publicação em massa. A lógica financeira existente continua sendo a
fonte dos cálculos, inclusive a cotação oficial do Mercado Livre para comissão
e frete.

A tela da Shopee não será redesenhada. Sua precificação permanece em massa e
continua usando a política versionada por faixa de preço e tipo de vendedor.

Não fazem parte deste trabalho:

- alterar as fórmulas da Shopee;
- sincronizar preços diretamente com Mercado Livre ou Shopee;
- tornar concorrentes obrigatórios;
- alterar o processo de importação de produtos;
- redesenhar o modal completo de concorrentes.

## Princípios do fluxo

1. A precificação é gerada em massa.
2. A revisão e a aprovação são feitas produto por produto.
3. Simulação e aprovação são o foco da área de trabalho.
4. Concorrentes são informação auxiliar para indicar posição no mercado.
5. A categoria do Mercado Livre precisa estar confirmada antes da aprovação.
6. O envio ao Bling é uma ação em massa sempre acessível.
7. Mudar qualquer contexto financeiro invalida ou atualiza o candidato à
   aprovação; nunca se aprova silenciosamente um cenário anterior.

## Estrutura da página

### Cabeçalho e geração em massa

O topo mantém:

- abas Mercado Livre e Shopee;
- regras da rodada, como margem, imposto, reputação e peso padrão;
- ação de gerar a precificação em massa;
- resumo da rodada com quantidades processadas, pendentes, aprovadas e com
  alertas.

As regras da rodada ficam compactas. Elas não ocupam a maior parte da tela
depois que uma rodada já existe.

### Barra de publicação em massa

Uma barra aderente ao topo da área de revisão fica visível durante a revisão e
mostra:

- número de produtos aprovados;
- número de produtos selecionados;
- estado do canal multiloja do Bling;
- ação `Revisar e enviar N ao Bling`.

A ação abre a prévia já existente. A prévia continua mostrando pai e variações
com o mesmo preço normal e preço promocional novo igual a zero. A confirmação
final continua separada e não dispara sincronização direta com o marketplace.

### Lista compacta de produtos

Uma coluna lateral mostra os produtos da rodada, com:

- busca por nome ou SKU;
- filtros `Todos`, `Pendentes`, `Alertas` e `Aprovados`;
- nome, SKU, custo e preço recomendado;
- estado da aprovação;
- alerta resumido de margem, mercado ou categoria.

Selecionar um produto atualiza a área de revisão sem deslocar a página.
Anterior e próximo usam a ordem do filtro atual.

### Área central de revisão

A área principal contém, nesta ordem:

1. identificação do produto-pai, SKU e quantidade de variações;
2. categoria do Mercado Livre e seu estado de confiança;
3. posição resumida frente aos concorrentes;
4. simulador completo;
5. resumo da decisão;
6. ações anterior, próximo e aprovar ou retirar aprovação.

O painel permanece no mesmo lugar ao trocar de produto. A interface não cria
uma lista de simuladores expandidos.

## Simulador do Mercado Livre

Todos os controles atuais permanecem funcionais:

- preço de venda;
- anúncio Clássico ou Premium;
- frete pago pelo comprador ou frete grátis;
- cotação oficial de comissão;
- custo dos Envios ML;
- imposto;
- taxas percentuais e fixas adicionais;
- reputação selecionada para a rodada.

Cada alteração recalcula e mostra:

- comissão percentual e taxa fixa;
- custo de envio;
- valor líquido recebido;
- lucro líquido;
- margem líquida;
- obrigatoriedade de frete grátis, quando imposta pelo Mercado Livre;
- fonte e confiança da cotação.

O botão de aprovação usa exatamente o cenário atualmente visível. Preço,
categoria, tipo de anúncio, frete e contexto da rodada fazem parte do snapshot
validado pela aprovação.

## Categoria do Mercado Livre

### Estados

Cada produto possui um dos seguintes estados de categoria na rodada:

- `confirmed_listing`: categoria obtida novamente do anúncio que o operador
  confirmou para o produto;
- `confirmed_catalog`: categoria obtida de uma correspondência oficial exata
  por GTIN;
- `confirmed_manual`: categoria escolhida explicitamente pelo operador;
- `suggested`: primeira sugestão do preditor oficial, ainda não confirmada;
- `missing`: nenhuma categoria utilizável foi encontrada.

O estado e a origem aparecem na área central, junto do ID e do nome da
categoria.

### Resolução durante a geração em massa

A geração não depende de concorrentes. Para cada produto:

1. Se existe uma decisão de anúncio confirmada, o sistema consulta novamente o
   item ou produto oficial e usa o `category_id` retornado.
2. Sem anúncio confirmado, um resultado oficial com correspondência exata de
   GTIN fornece uma categoria `confirmed_catalog`.
3. Sem correspondência confirmada, o sistema consulta o preditor oficial pelo
   título e guarda até três sugestões.
4. A primeira sugestão pode gerar uma simulação provisória, marcada como
   `suggested`.
5. Sem resposta válida, o produto fica `missing` e não produz um cenário
   aprovável.

O candidato de maior pontuação não substitui silenciosamente um anúncio já
confirmado.

### Confirmação e recálculo

Uma categoria `suggested` permite visualizar uma estimativa, mas bloqueia a
aprovação. A interface apresenta até três opções oficiais para confirmação.

Ao confirmar ou trocar a categoria:

- a categoria escolhida é persistida com sua origem;
- os quatro cenários base são cotados novamente: Clássico e Premium, cada um
  com frete pago pelo comprador e frete grátis, respeitando combinações
  obrigatórias;
- comissão, envio, recebível, lucro e margem são atualizados;
- um candidato de aprovação anterior deixa de ser válido;
- uma aprovação já persistida fica desatualizada e não pode ser publicada.

Produtos `missing` mostram uma ação para tentar novamente a categorização e não
podem ser aprovados.

## Concorrentes

O resumo de mercado mostra:

- menor e maior preço;
- média dos concorrentes válidos;
- diferença em reais e percentual entre o preço simulado e a média;
- estado `abaixo`, `dentro` ou `acima do mercado`.

O botão `Ver concorrentes (N)` abre o modal existente para vincular, remover ou
revisar anúncios. Concorrentes não determinam a categoria obrigatoriamente e
não impedem a geração ou aprovação quando não existem.

Depois de salvar uma revisão de concorrentes, somente os indicadores de mercado
são atualizados. A cotação oficial depende da categoria confirmada, não da
quantidade de concorrentes.

## Aprovação e seleção

Um produto só pode ser aprovado quando:

- a categoria está `confirmed_listing`, `confirmed_catalog` ou
  `confirmed_manual`;
- existe cotação oficial válida para o cenário atual;
- preço, recebível, lucro e margem são calculáveis;
- o contexto da rodada ainda corresponde ao contexto atual.

Depois da aprovação, o produto pode ser selecionado para publicação. A seleção
fica disponível na lista lateral e na barra de publicação. Alterar preço,
categoria, anúncio, frete, reputação, margem ou taxas invalida a aprovação
afetada.

## Estados de erro

- Falha temporária da API oficial mantém o último cenário visível como
  informativo, mas bloqueia uma nova aprovação sem cotação oficial.
- Categoria sugerida ou ausente mostra instrução específica, não um erro
  financeiro genérico.
- Falha ao revisar concorrentes não apaga a simulação atual.
- Falha ao gerar a prévia do Bling preserva aprovações e seleções.
- Falha parcial no envio ao Bling conserva selecionados apenas os itens que
  ainda podem ser reenviados, conforme o comportamento já existente.

## Responsabilidades dos componentes

- `PricingWorkspace`: coordena produto selecionado, filtros, navegação e barra
  de publicação.
- `PricingProductList`: apresenta busca, filtros, estados e seleção em massa.
- `MlPricingReviewPanel`: reúne categoria, mercado, simulador e aprovação do
  produto selecionado.
- `MlCategoryConfirmation`: apresenta origem, sugestões e confirmação da
  categoria.
- `MlMarketPosition`: resume os concorrentes e abre a revisão detalhada.
- `ProductSimulator`: preserva a cotação e os controles financeiros atuais.
- `BlingPricePublisher`: preserva a prévia, confirmação e zeragem do
  promocional, recebendo as seleções do workspace.

Os componentes de categoria e posição de mercado não implementam fórmulas
financeiras. Eles fornecem contexto ao simulador e solicitam recálculo por
interfaces explícitas.

## Persistência e compatibilidade

A rodada deve guardar, por produto:

- categoria usada na cotação;
- nome da categoria;
- origem e estado de confirmação;
- sugestões apresentadas, quando existirem;
- instante da confirmação;
- snapshot de entrada e retorno de cada cenário oficial.

Dados históricos sem origem de categoria são tratados como `suggested`, mesmo
que possuam `categoryId`. Isso impede que uma categoria antiga seja considerada
confirmada apenas por existir no banco.

A aprovação continua vinculada ao resultado da rodada e ao cenário oficial.
Adicionar categoria ao snapshot reforça a invalidação já usada para preço,
margem, tipo de vendedor e configuração do canal.

## Validação

### Testes automatizados

- geração em massa prioriza a categoria do anúncio confirmado;
- candidato de maior score não vence uma decisão confirmada;
- correspondência exata por GTIN produz categoria `confirmed_catalog`;
- preditor retorna até três sugestões quando não há anúncio confirmado;
- categoria sugerida permite simulação e bloqueia aprovação;
- confirmação de categoria recalcula os quatro cenários;
- troca de categoria invalida candidato e aprovação anteriores;
- filtros e anterior/próximo respeitam a lista visível;
- alteração de preço, Clássico/Premium e frete atualiza recebível e margem;
- concorrentes atualizam posição de mercado sem alterar categoria;
- barra do Bling reflete aprovados e selecionados;
- prévia mantém pai e variações com preço igual e promocional zerado;
- interface Shopee e sua lógica financeira permanecem inalteradas.

### Validação no Chrome visível

Executar uma rodada reduzida e verificar:

1. geração em massa sem concorrentes;
2. produto com anúncio confirmado recebendo categoria oficial;
3. produto sem anúncio recebendo sugestões e aprovação bloqueada;
4. confirmação de categoria e recálculo;
5. alternância Clássico/Premium e tipo de frete;
6. alteração de preço e atualização de recebível, lucro e margem;
7. aprovação e navegação ao próximo produto;
8. seleção e prévia do Bling sem rolagem até outra seção;
9. pai e variações com novo preço normal e promocional zero;
10. retorno à Shopee sem regressão visual ou financeira.

## Critérios de aceite

- A página não exibe uma lista de aprovação separada da lista de decisões.
- O operador não precisa rolar até outra seção para simular, aprovar, revisar
  concorrentes ou iniciar a publicação.
- Todos os controles atuais do simulador do Mercado Livre continuam
  disponíveis.
- Nenhum produto com categoria apenas sugerida ou ausente pode ser aprovado.
- Concorrentes continuam opcionais.
- A geração continua em massa.
- O envio ao Bling continua em massa, com confirmação final e promocional
  zerado.
- A interface Shopee não é redesenhada.
