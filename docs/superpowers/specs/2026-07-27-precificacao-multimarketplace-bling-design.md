# Precificação multicanal e envio ao carrinho multiloja Bling

Data: 2026-07-27

## Objetivo

Transformar a área de Precificação do AutoMaTruth em uma interface simples, separada por marketplace, que:

- calcule preços para Mercado Livre e Shopee usando as regras de cada canal;
- mostre taxas, valor líquido recebido, lucro e margem;
- exija aprovação explícita antes de publicar um preço;
- grave os preços aprovados no carrinho multiloja correto do Bling;
- deixe a sincronização final com o marketplace sob controle do usuário no Bling.

O fluxo aprovado é:

```text
Calcular -> simular/revisar -> aprovar -> conferir alterações -> enviar ao Bling
```

## Decisões aprovadas

1. A interface usa abas `Mercado Livre` e `Shopee`.
2. A Shopee usa `CNPJ` como tipo de vendedor padrão por projeto.
3. Também existem as opções `CPF até 450 pedidos em 90 dias` e `CPF acima de 450 pedidos em 90 dias`.
4. Somente preços aprovados podem ser enviados ao Bling.
5. Qualquer mudança relevante invalida a aprovação.
6. A precificação de um conjunto com variações pertence ao produto-pai.
7. Todas as variações herdam e recebem o mesmo preço aprovado do pai.
8. O AutoMaTruth atualiza apenas vínculos já existentes no carrinho multiloja; não cria vínculos.
9. O AutoMaTruth não sincroniza diretamente com Mercado Livre ou Shopee.
10. Toda atualização no carrinho multiloja grava `precoPromocional = 0`, pois o Bling prioriza o promocional quando ele permanece preenchido.

## Abordagens avaliadas

### Abas por marketplace — escolhida

Cada canal tem sua área e suas próprias regras, mas compartilha o catálogo e o custo dos produtos. É a opção mais simples, funciona bem em telas menores e evita misturar taxas incompatíveis.

### Comparação lado a lado

Facilitaria comparar os canais, mas produziria tabelas largas, excesso de informação e mais risco de o usuário aprovar a coluna errada.

### Assistente em etapas

Tornaria cada tela pequena, mas aumentaria o número de cliques e dificultaria revisar muitos produtos em lote.

## Experiência da interface

### Navegação

No topo da página `/precificacao`:

```text
[ Mercado Livre ] [ Shopee ]
```

A aba Mercado Livre preserva o cálculo oficial e o simulador existentes. A aba Shopee adota o mesmo vocabulário visual, mas usa seu próprio motor de tarifas.

### Configuração por projeto

Cada projeto Bling possui:

- loja Bling do Mercado Livre;
- loja Bling da Shopee;
- tipo de vendedor Shopee, com padrão `CNPJ`;
- margem desejada e os encargos comerciais já usados pela precificação, como imposto e taxas extras.

A loja de cada canal é selecionada entre as lojas retornadas pela conta Bling conectada ao projeto. O AutoMaTruth salva o ID e o nome exibido. Se a loja deixar de existir ou ficar inacessível, o envio é bloqueado até nova seleção.

### Lista de produtos

Cada aba exibe uma tabela curta com:

- seleção;
- produto/SKU do pai;
- custo;
- preço atual do canal;
- preço recomendado;
- total de taxas;
- valor líquido recebido;
- lucro;
- margem;
- situação da aprovação;
- situação no Bling.

Os detalhes expansíveis discriminam percentual da comissão, adicional por item, imposto, taxas extras e frete quando aplicável.

### Simulador

O usuário pode alterar o preço de venda e ver imediatamente:

- comissão percentual;
- adicional por item;
- outros encargos configurados;
- valor líquido recebido;
- lucro líquido;
- margem líquida.

O preço aprovado pode ser o recomendado pelo motor ou um preço informado no simulador. A aprovação sempre guarda o valor exato e o contexto usado no cálculo.

### Estados

Os estados visíveis são:

- `Aguardando cálculo`;
- `Calculado`;
- `Aguardando aprovação`;
- `Aprovado`;
- `Aprovação desatualizada`;
- `Pronto para enviar`;
- `Já atualizado`;
- `Não vinculado no Bling`;
- `Enviado`;
- `Erro no envio`.

## Motor de tarifas Shopee

Todos os valores monetários são calculados em centavos inteiros. Percentuais usam decimal de alta precisão e o arredondamento monetário ocorre em cada encargo antes da soma.

Se `P` é o preço unitário do item, a comissão CNPJ vigente desde março de 2026 é:

| Preço do item | Percentual | Adicional por item |
|---|---:|---:|
| menor que R$ 8,00 | 20% | `P / 2` |
| R$ 8,00 a R$ 79,99 | 20% | R$ 4,00 |
| R$ 80,00 a R$ 99,99 | 14% | R$ 16,00 |
| R$ 100,00 a R$ 199,99 | 14% | R$ 20,00 |
| a partir de R$ 200,00 | 14% | R$ 26,00 |

O limite de R$ 500 altera o subsídio Pix, mas não altera a comissão do vendedor.

### CPF

Para CPF com até 450 pedidos em 90 dias, aplica-se a tabela CNPJ.

Para CPF acima de 450 pedidos em 90 dias:

- a partir de R$ 12,00, soma-se R$ 3,00 por item;
- abaixo de R$ 12,00, o adicional CPF é regressivo: `min(R$ 3,00, P / 4)`.

Essa expressão regressiva é uma inferência explícita a partir dos exemplos oficiais: adicional total por item de R$ 6,00 para preço de R$ 8,00 e R$ 6,50 para preço de R$ 10,00, chegando aos R$ 7,00 normais em R$ 12,00. A função fica isolada em uma tabela de política versionada, com testes nos pontos R$ 8,00, R$ 10,00 e R$ 12,00, para permitir correção sem afetar a arquitetura.

### Valor líquido e margem

```text
comissão marketplace = percentual do preço + adicional por item + adicional CPF
encargos comerciais = imposto + taxa extra percentual + taxa extra fixa
valor líquido recebido = preço - comissão marketplace - encargos comerciais - custo logístico do vendedor
lucro líquido = valor líquido recebido - custo do produto
margem líquida = lucro líquido / preço * 100
```

O motor de busca do preço recomendado deve resolver a menor quantia em centavos que atinja a margem desejada, pois trocar de faixa pode causar saltos no adicional fixo. Não se deve usar uma única fórmula algébrica contínua atravessando as faixas.

### Pix

O desconto Pix é mostrado apenas como informação:

- 5% entre R$ 80,00 e R$ 499,99;
- até 8% a partir de R$ 500,00.

Ele não reduz o líquido calculado do vendedor. A Shopee demonstra que ajusta contabilmente o desconto e a comissão para preservar o mesmo recebimento.

### Frete

Para a logística padrão Shopee:

- não existe coparticipação de frete a descontar no simulador;
- os cupons ao comprador são subsídios da Shopee;
- divergência posterior de peso ou medidas é ajuste operacional, não custo previsto da venda.

A primeira versão não oferece logística própria por Intelipost/API de Frete. Quando esse modo for criado, deverá calcular 25% do desconto de frete usado, limitado a R$ 10,00 e somente quando houver cupom.

### Política versionada

As regras Shopee ficam em um módulo puro, com uma versão legível como `shopee-br-2026-03`. Cada aprovação armazena essa versão. Uma mudança futura de tarifas invalida aprovações calculadas com uma versão anterior.

## Aprovação e invalidação

Uma aprovação registra:

- projeto;
- marketplace;
- produto-pai;
- preço aprovado;
- custo considerado;
- margem desejada;
- taxas e configuração do vendedor;
- versão da política;
- hash determinístico desses dados;
- usuário e horário da aprovação.

Antes da prévia e novamente antes do envio, o servidor recalcula o hash. A aprovação fica desatualizada se mudar:

- custo do pai;
- preço aprovado;
- margem desejada;
- imposto ou taxa extra;
- tipo de vendedor;
- tipo de anúncio, reputação, frete ou cotação no Mercado Livre;
- versão da política;
- relacionamento pai/variações;
- loja Bling configurada para o canal.

Uma aprovação desatualizada nunca é enviada.

## Produto-pai e variações

O produto-pai é a unidade de cálculo, aprovação e seleção.

Para enviar:

1. localizar o pai pelo `ProductReview` aprovado;
2. obter todas as variações do mesmo projeto cujo `parentSku` corresponda ao SKU do pai;
3. montar o conjunto de IDs Bling do pai e das variações;
4. procurar o vínculo de cada ID com a loja escolhida;
5. aplicar o mesmo preço aprovado a todos os vínculos existentes.

Não há preço independente por cor, tamanho ou outra variação.

Ausência de SKU, `blingProductId` ou vínculo gera uma pendência específica. As outras variações válidas podem ser atualizadas. O resultado do pai só é `Enviado` quando todos os vínculos esperados foram atualizados; caso contrário, é `Enviado parcialmente`.

## Integração com o carrinho multiloja Bling

### Consulta

O cliente reutiliza `blingFetch`, incluindo renovação de token, tentativas limitadas e logs já existentes.

Para cada produto/variação:

1. consultar o vínculo em `GET /produtos/lojas` com `idProduto` e `idLoja`;
2. se não houver vínculo, marcar `Não vinculado no Bling`;
3. se houver mais de um resultado incompatível, bloquear o item e mostrar erro de ambiguidade;
4. ler o vínculo completo antes de alterá-lo.

### Atualização

Usar `PUT /produtos/lojas/{idProdutoLoja}` preservando os campos obrigatórios e os mapeamentos retornados pelo Bling, alterando somente:

```json
{
  "preco": 94.90,
  "precoPromocional": 0
}
```

O preço promocional é sempre zerado, inclusive quando o preço normal já é igual ao aprovado.

Um vínculo só recebe o estado `Já atualizado` quando:

```text
preco == preço aprovado AND precoPromocional == 0
```

O sistema não usa `POST /produtos/lojas`, não modifica o preço geral de `Produto` e não chama qualquer sincronização direta do marketplace.

### Prévia

Antes do PUT, a interface mostra:

| Produto/variação | Loja | Preço atual | Promocional atual | Novo preço | Novo promocional | Margem |
|---|---|---:|---:|---:|---:|---:|
| Produto A / Azul | Shopee | R$ 90,00 | R$ 85,00 | R$ 94,90 | R$ 0,00 | 18% |

A confirmação opera sobre um snapshot com validade curta. No envio, o servidor relê os vínculos. Se preço ou promoção mudaram desde a prévia, aquele item é bloqueado como conflito em vez de sobrescrever uma mudança concorrente.

### Lotes e falhas

- processar com concorrência baixa e limitada;
- respeitar respostas de rate limit do Bling;
- uma falha não interrompe os outros itens;
- não repetir automaticamente uma escrita cujo resultado seja incerto;
- após cada PUT bem-sucedido, confirmar a resposta ou fazer uma leitura de verificação;
- retornar resultado individual por pai e por variação;
- permitir nova tentativa apenas para falhas e pendências.

## Persistência proposta

### Configuração de canal

`ProjectMarketplaceConfig`:

- `projectId`;
- `marketplace` (`mercado_livre` ou `shopee`);
- `blingStoreId`;
- `blingStoreName`;
- `sellerType` para Shopee;
- timestamps;
- unicidade por projeto e marketplace.

### Aprovação

`MarketplacePriceApproval`:

- `projectId`;
- `productReviewId` do pai;
- `marketplace`;
- `approvedPrice`;
- `inputHash`;
- `policyVersion`;
- `calculationSnapshot` em JSON;
- `status`;
- `approvedById`;
- `approvedAt`;
- `invalidatedAt`;
- unicidade da aprovação ativa por pai e marketplace.

### Auditoria de envio

`BlingPricePushBatch` guarda projeto, marketplace, loja, usuário, horários e totais.

`BlingPricePushItem` guarda:

- lote, pai e variação;
- ID do produto e do vínculo Bling;
- preço normal anterior;
- preço promocional anterior;
- preço aprovado enviado;
- promocional enviado igual a zero;
- status, código HTTP e mensagem segura;
- horário da tentativa e da confirmação.

Tokens e corpos contendo dados sensíveis não entram na auditoria.

## APIs internas propostas

- `GET /api/projects/:id/marketplace-config`
- `PUT /api/projects/:id/marketplace-config/:marketplace`
- `POST /api/projects/:id/pricing/shopee/generate`
- `POST /api/pricing/approvals`
- `DELETE /api/pricing/approvals/:id`
- `POST /api/projects/:id/bling-prices/preview`
- `POST /api/projects/:id/bling-prices/push`

Todas as rotas validam sessão e acesso ao projeto no servidor. O cliente nunca envia um ID de loja ou preço como autoridade final: ambos são conferidos contra a configuração e a aprovação persistidas.

## Tratamento de erros

Mensagens operacionais devem ser específicas:

- Bling não conectado;
- loja do canal não configurada;
- produto sem ID Bling;
- variação sem vínculo;
- aprovação ausente ou desatualizada;
- preço promocional não zerado após atualização;
- vínculo alterado depois da prévia;
- token expirado sem renovação;
- limite da API;
- resposta inválida do Bling.

Falhas técnicas mostram mensagem útil ao usuário, mas detalhes e payloads ficam apenas no log seguro.

## Testes

### Unitários — Shopee

- todas as fronteiras em centavos: R$ 7,99; R$ 8,00; R$ 79,99; R$ 80,00; R$ 99,99; R$ 100,00; R$ 199,99; R$ 200,00; R$ 499,99; R$ 500,00;
- adicional regressivo CNPJ abaixo de R$ 8;
- CPF até e acima de 450 pedidos;
- regressão CPF em R$ 8, R$ 10 e R$ 12;
- Pix não altera o líquido do vendedor;
- busca do preço mínimo que atinge a margem;
- arredondamento e margens negativas.

### Unitários — aprovação

- hash estável para entradas iguais;
- invalidação para cada campo relevante;
- alteração de política invalida aprovação;
- variações herdam o preço do pai;
- nenhuma variação cria aprovação própria.

### Contrato — Bling

- listar lojas e vínculos;
- detectar vínculo ausente ou ambíguo;
- preservar campos do vínculo no PUT;
- sempre enviar `precoPromocional: 0`;
- considerar `Já atualizado` apenas com preço normal correto e promocional zero;
- impedir POST de vínculo;
- tratar sucesso parcial e rate limit.

### Integração

- calcular, aprovar, pré-visualizar e enviar um produto simples;
- enviar o mesmo preço do pai para todas as variações;
- registrar uma variação não vinculada sem impedir as válidas;
- invalidar aprovação após mudança de custo;
- bloquear conflito ocorrido entre prévia e envio;
- separar lojas e aprovações de Mercado Livre e Shopee.

### Interface com Playwright visível

Um conjunto pequeno de testes cobre:

1. alternar entre as abas sem misturar valores;
2. simular e aprovar um preço Shopee;
3. alterar o custo e ver a aprovação ficar desatualizada;
4. conferir preço promocional atual e novo valor zero na prévia;
5. enviar um pai com variações e verificar os resultados individuais.

O navegador de validação não será executado em modo headless quando a validação operacional for feita junto ao usuário.

## Implantação segura

1. aplicar a migration de configuração, aprovação e auditoria;
2. liberar a interface e o cálculo Shopee sem habilitar o envio;
3. validar as tarifas com casos conhecidos;
4. habilitar prévia Bling para uma loja de teste;
5. validar um lote pequeno com preço promocional preenchido;
6. habilitar o envio para os projetos;
7. manter a sincronização marketplace exclusivamente manual no Bling.

## Fora do escopo

- sincronizar automaticamente Bling -> marketplace;
- criar ou corrigir vínculos de produtos com lojas;
- definir promoções;
- manter preço diferente por variação;
- logística própria Shopee via Intelipost/API de Frete;
- prever ajustes por peso/dimensão cadastrados incorretamente;
- custos opcionais de Ads, afiliados ou campanhas não informados pelo projeto.

## Fontes oficiais consultadas

- [Comissão para vendedores CNPJ e CPF em 2026](https://seller.br.shopee.cn/edu/article/26839/Comissao-para-vendedores-CNPJ-e-CPF-em-2026)
- [Política de comissão para vendedores Shopee](https://seller.shopee.com.br/edu/article/18483/como-funciona-a-politica-de-comissao-para-vendedores-shopee)
- [Política de comissão para vendedores CPF](https://seller.shopee.com.br/edu/article/18484/como-funciona-o-adicional-de-comissao-para-vendedores-CPF)
- [Programa de Frete Grátis](https://seller.shopee.com.br/edu/article/23431/programa-de-frete-gratis)
- [Cobrança adicional de frete](https://seller.shopee.com.br/edu/article/4478/como-funciona-a-cobranca-adicional-de-frete)
- [Operação e Políticas da Logística do Vendedor](https://seller.shopee.com.br/edu/article/25794/Operacoes-e-Politicas-da-Logistica-do-Vendedor)
- [Referência da API Bling v3](https://developer.bling.com.br/referencia)

