# Conjunto curado de concorrentes do Mercado Livre - Design

- **Data:** 2026-07-25
- **Status:** Aprovado no brainstorming - aguardando revisao da especificacao
- **Escopo:** substituir a descoberta heuristica de concorrentes por uma selecao humana, persistente e atualizavel de anuncios equivalentes no Mercado Livre.

## Contexto

Hoje a extensao abre uma busca do Mercado Livre e pode enviar ate 30 cards para uma rodada de precificacao. Esses cards sao `PricingCompetitor`: registros temporarios da rodada. Eles nao representam uma escolha duravel de quais anuncios sao equivalentes ao produto do cliente.

O operador ja usa com sucesso um fluxo diferente na curadoria: abre a busca com o nome do produto, ve os resultados reais no Mercado Livre, escolhe o item certo e envia a escolha de volta ao AutomaTruth. A precificacao deve usar o mesmo principio, mas permitir escolher **varios** anuncios corretos para formar uma media de concorrencia.

## Decisoes

- A selecao e humana. IA pode sugerir busca e alertar divergencias, mas nunca inclui ou remove concorrente sozinha.
- A selecao pertence ao produto-pai. Variacoes compartilham o mesmo conjunto de concorrentes.
- O conjunto persiste entre rodadas. Uma nova rodada atualiza os precos dos mesmos anuncios; nao repete busca heuristica por titulo.
- Cada rodada guarda um snapshot imutavel dos anuncios e precos usados naquela media.
- Um anuncio sem `catalog_product_id` pode ser guardado como concorrente escolhido pelo operador, mas deve ser marcado como excecao manual. Ele nao estabelece sozinho uma identidade rigida de catalogo.
- Produto sem conjunto ativo nao recebe media de mercado por fallback automatico. A interface mostra que ele precisa de selecao humana.

## Arquitetura

### 1. Conjunto persistente

Criar uma entidade por produto-pai, por exemplo `ProductMlCompetitorSet`, com status (`needs_review`, `active`, `stale`), assinatura dos dados de identidade do produto e metadados de confirmacao.

Criar `ProductMlCompetitorSelection` como filhos do conjunto. Cada linha guarda:

- `mlItemId` e permalink do anuncio escolhido;
- titulo, imagem, vendedor e atributos capturados como evidencia;
- `catalogProductId` quando o ML o expuser;
- `isActive` para incluir ou excluir da media sem apagar historico;
- `lastCapturedPrice` e `lastCapturedAt`;
- origem (`browser_selected`) e operador/data da escolha.

Usar unicidade logica por `(competitorSetId, mlItemId)`. Submeter o mesmo card novamente atualiza a evidencia e o preco, sem duplicar a selecao.

`PricingCompetitor` continua sendo exclusivamente o snapshot por rodada. Ele pode referenciar a selecao de origem, mas nao substitui o conjunto persistente.

### 2. Fluxo da extensao

1. A tela de Precificacao lista produtos-pai sem conjunto ativo ou com conjunto marcado como `stale`.
2. O operador clica em `Vincular concorrentes no ML` para um produto.
3. O app abre uma busca do Mercado Livre com nome, marca, GTIN e SKU disponiveis.
4. A extensao mostra o contexto do produto e injeta `Adicionar como concorrente` nos cards de resultado.
5. O operador pode marcar varios cards. A extensao envia apenas os cards escolhidos a um callback dedicado.
6. O servidor valida produto, projeto, usuario, token, item MLB e deduplica a selecao. Em seguida, o app mostra o conjunto salvo e sua ultima media capturada.
7. O operador pode abrir o mesmo fluxo depois para adicionar, desativar ou substituir anuncios.

O novo fluxo nao usa `truthBatchState`, `PricingCompetitorReview` ou `POST /api/pricing/competitors/browser-search` para persistir a selecao. Esses componentes atendem a revisao de uma rodada, nao a curadoria permanente.

### 3. Atualizacao e precificacao

Ao gerar uma rodada, o motor recebe somente as selecoes ativas do conjunto do produto-pai:

1. Tenta atualizar preco e disponibilidade de cada `mlItemId` por fonte permitida do ML.
2. Se uma leitura direta nao estiver disponivel, marca a selecao como `needs_refresh` e oferece `Atualizar no navegador` para a extensao recapturar o preco.
3. Cria `PricingCompetitor` por anuncio ativo com os valores efetivamente lidos naquela rodada.
4. Calcula minimo, media e maximo apenas a partir dos anuncios atualizados e validos.
5. Se nenhum anuncio tiver preco atualizavel, mantem o preco sugerido por custo/taxas, mas deixa o comparativo de mercado como `Sem concorrentes atualizados`.

O preco sugerido continua calculado por custo, taxas, frete e margem. A media dos concorrentes e comparacao de mercado, nao entrada automatica da formula.

### 4. Seguranca e integridade

- Callback especifico com token curto, contendo `sub`, `projectId`, `productReviewId`, `flowId` e expiracao. O token atual da extensao e amplo demais para esse caso.
- O servidor confere que o produto pertence ao projeto do token e que o usuario tem acesso ao projeto.
- Estado da extensao e isolado por `flowId`; duas abas nao podem sobrescrever selecoes uma da outra.
- Dados minimos do DOM sao suficientes para salvar um card: MLB id, permalink, titulo, preco e imagem. Atributos ricos sao opcionais, pois os seletores do Mercado Livre podem mudar.
- Mudancas de marca, GTIN, SKU, nome normalizado ou estrutura pai/variacao comparam uma assinatura de entrada e marcam o conjunto como `stale`; nada e reaproveitado silenciosamente.
- Rodadas historicas nao sao alteradas quando o conjunto muda.

## Estados da interface

- `Sem concorrentes vinculados`: pede selecao no Mercado Livre.
- `Conjunto ativo`: mostra quantidade de anuncios ativos, ultima atualizacao e media capturada.
- `Precisa atualizar`: ao menos um anuncio nao teve preco atualizado; mostra acao para extensao.
- `Precisa revisar`: dados do produto mudaram ou anuncios deixaram de ser acessiveis.
- `Sem concorrentes atualizados`: rodada terminou sem uma media confiavel; nao simula uma media por busca textual.

## Compatibilidade e correcoes adjacentes

- Migration apenas aditiva: novas tabelas, referencias opcionais da rodada ao conjunto/selecao e indices. Historico atual permanece intacto.
- Nao migrar automaticamente decisoes antigas de curadoria para conjuntos ativos. Elas podem aparecer como sugestao, mas exigem confirmacao do operador.
- Corrigir a rota atual que tenta gravar `categoryId` em `PricingCompetitor`, pois o campo nao existe no schema.
- Depois da revisao de concorrentes de uma rodada, sincronizar explicitamente os agregados aprovados no `ProductReview`, evitando que a tela do produto mantenha uma media provisoria.

## Testes

1. Produto-pai cria um conjunto; variacoes usam o mesmo conjunto sem duplicar selecoes.
2. Callback rejeita token expirado, produto de outro projeto, usuario sem acesso e `flowId` invalido.
3. Reenvio do mesmo MLB atualiza a selecao em vez de criar duplicata.
4. Anuncios ativos entram na media; inativos, indisponiveis ou sem preco atualizado nao entram.
5. Alteracao de atributo de identidade marca conjunto como `stale` e bloqueia uso automatico.
6. Mudanca do conjunto nao altera snapshots de rodadas anteriores.
7. Revisaos de `PricingCompetitor` afetam apenas a rodada e sincronizam corretamente o agregado final.

## Fora de escopo

- Alterar a formula de preco sugerido para seguir automaticamente a media dos concorrentes.
- Capturar concorrentes automaticamente sem uma selecao humana.
- Exigir que cada variacao tenha seu proprio conjunto enquanto elas compartilham o mesmo anuncio no Mercado Livre.
