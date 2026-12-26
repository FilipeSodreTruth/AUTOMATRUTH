# Preços por loja no Bling

## Estado em 26/12/2026

O multiloja fica desligado por padrão. Estas correções foram testadas com produtos fictícios, PostgreSQL descartável e Bling simulado. A homologação com lojas continua para depois do recesso, mediante autorização. No Mercado Livre, o cartão pode preparar a aprovação interna automaticamente.

## Como funciona

1. A equipe precifica cada plataforma na aba correspondente. Na Shopee e no TikTok Shop, use **Todos** para ver os produtos já precificados. Confira a última decisão e a aprovação em cada canal.
2. Na aba de origem, selecione os produtos e marque as plataformas no painel **Preços no Bling**. Uma loja configurada por plataforma. Cada produto-pai usa o preço aprovado daquela plataforma para todas as suas variações.
3. Use **Ver lote no Bling** para pular a lista de cartões. **Conferir vínculos** consulta as lojas, os SKUs e os anúncios, sem escrever preços. Confira código, situação, preço anterior e novo. Se a loja já tem o preço aprovado, ela não entra na fila. SKUs ambíguos, aprovações antigas, ausência de vínculos e preços promocionais detectados no Bling bloqueiam o destino. Não há criação de produto, anúncio, vínculo ou campanha.
4. A prévia mostra oito produtos por página. Abra o produto para conferir os códigos, preços anteriores e variações. **Com pendência** inclui produtos com problema em pelo menos uma loja, mesmo que outra esteja pronta. Busque pelo nome ou SKU, inclusive de uma variação. Desmarque os destinos que deseja pular. Use **Ver lote completo** para sair da busca e dos filtros. A confirmação vale para todas as páginas e respeita as lojas marcadas em cada produto. Quando houver Mercado Livre, confirme que entendeu o risco de sincronização automática. **Confirmar envio ao Bling** processa um produto e plataforma por vez. Mantenha a aba aberta. Parar interrompe a fila entre destinos. Uma confirmação da gravação no Bling não comprova a publicação no marketplace.
5. Cada prévia vale por 30 minutos e só pode ser consumida pelo operador que a gerou. O servidor confere novamente preços, loja, aprovação e vínculos. O código não solicita alteração de estoque nem mudança de situação. A operação não é atômica entre lojas e variações. Uma falha pode deixar parte do lote já gravada.

## Quando o cliente pede ajuste

Um pedido de ajuste de preço na vitrine bloqueia o produto-pai e suas variações somente na plataforma indicada. Vale também para o fluxo antigo e para pedidos recebidos depois da prévia. No lote multiloja, abra **Revisar → Rever preço** para ir ao produto. A equipe precisa aprovar uma nova proposta naquele canal e gerar outra prévia. Sem resposta do cliente, continua valendo a aprovação interna. Pedidos de foto ou descrição seguem no cadastro.

## Quando um envio multiloja fica sem resposta

1. Selecione novamente o produto e a plataforma. Use **Conferir vínculos → Revisar → Conferir envio**. O operador original ou um administrador pode consultar o envio sem confirmação. Se o envio ainda consta em andamento, aguarde cinco minutos sem atividade. O tempo sozinho nunca libera um reenvio.
2. Compare os valores anterior, previsto e atual por SKU. Confira a situação da loja e dos anúncios. No Mercado Livre a consulta retorna o preço do anúncio e verifica os IDs das variações. Confira manualmente o preço de cada variação no canal.
3. Se o vínculo, o conjunto de variações ou a situação mudou, a conferência fica bloqueada. Se os preços mudarem durante a análise, atualize a consulta. Não repita o envio enquanto houver dúvida.
4. Com escrita habilitada, confirme a verificação e use **Encerrar pendência sem reenviar**. O sistema consulta de novo, registra os valores, a data, o responsável e se há diferenças. Invalida as prévias anteriores do produto naquele canal. Para corrigir uma diferença, gere nova prévia e confirme separadamente. O fluxo antigo também respeita envios multiloja pendentes.

## Condições para uma homologação futura

- Após autorização do responsável, revisar a migration `20261225212700_bling_price_plan`. O índice parcial que impede confirmações concorrentes faz parte do SQL. O ensaio local usa PostgreSQL descartável e transporte simulado.
- O modo novo depende de `BLING_MULTI_READ_PROJECT` igual ao ID exato do projeto. Só permitir escrita com `BLING_MULTI_WRITE_PROJECT` apontando para o mesmo ID após homologar a leitura. Sem elas, o sistema mantém o fluxo antigo. Essas chaves não controlam o estado de férias das lojas. Quando o novo modo está ativo, as rotas antigas de prévia e envio desse projeto ficam bloqueadas.
- Começar por um ambiente de homologação sem vendas. Verificar permissões, tipos de canal, produtos, anúncios, preço, frete, situação e integridade dos campos antes e depois. Validar o significado dos IDs das variações retornados pela [API do Bling](https://developer.bling.com.br/referencia). O fluxo exige correspondência dos IDs e não tenta adivinhar pelo nome ou pela ordem. Ainda falta validar essa correspondência e o efeito do PUT nas variações em um ambiente real.
- Na [Gestão de Anúncios do Mercado Livre](https://ajuda.bling.com.br/hc/pt-br/articles/34346845325591-Como-sincronizar-pre%C3%A7o-para-an%C3%BAncios-do-Mercado-Livre-pelo-Bling), salvar o preço pode sincronizar automaticamente. É preciso conferir a situação do anúncio e os efeitos no canal. Na Shopee e no TikTok Shop, a gravação é no vínculo produto–loja. Não há garantia de detecção de campanhas exclusivas dos marketplaces.
- Validar a conferência de um envio parcial em homologação, inclusive os valores de cada variação. Manter o envio bloqueado quando faltar evidência para confirmar o destino.
