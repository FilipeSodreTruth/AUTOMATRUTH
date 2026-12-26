# Preços por loja no Bling

## Estado em 25/12/2026

Desenvolvimento local em `feat/precificacao-cartoes`. O recesso continua sem acesso a contas de clientes, testes reais, aplicação de migrations em produção ou deploy. Não existe agendamento para ativação. A comparação foi retirada dos cartões internos e ficou preservada em `feat/comparacao-para-cliente` para uma futura revisão da vitrine. A aprovação usada aqui é a aprovação interna já existente. No Mercado Livre, o cartão pode prepará-la automaticamente.

## Como funciona

1. A equipe precifica cada plataforma na aba correspondente. Na Shopee e no TikTok Shop, use **Todos** para ver os produtos já precificados. Confira a última decisão e a aprovação em cada canal.
2. Na aba de origem, selecione os produtos e marque as plataformas no painel **Preços no Bling**. Uma loja configurada por plataforma. Cada produto-pai usa o preço aprovado daquela plataforma para todas as suas variações.
3. **Conferir vínculos** consulta as lojas, os SKUs e os anúncios, sem escrever preços. Confira código, situação, preço anterior e novo. Se a loja já tem o preço aprovado, ela não entra na fila. SKUs ambíguos, aprovações antigas, ausência de vínculos e preços promocionais detectados no Bling bloqueiam o destino. Não há criação de produto, anúncio, vínculo ou campanha.
4. Desmarque os destinos que deseja pular. Quando houver Mercado Livre, confirme que entendeu o risco de sincronização automática. **Confirmar envio ao Bling** processa um produto e plataforma por vez. Mantenha a aba aberta. Parar interrompe a fila entre destinos. Uma confirmação da gravação no Bling não comprova a publicação no marketplace.
5. Cada prévia vale por 30 minutos e só pode ser consumida pelo operador que a gerou. O servidor confere novamente preços, loja, aprovação e vínculos. O código não solicita alteração de estoque nem mudança de situação. A operação não é atômica entre lojas e variações. Uma falha pode deixar parte do lote já gravada.

## Condições para uma homologação futura

- Após autorização do responsável, revisar a migration `20261225212700_bling_price_plan`. O índice parcial que impede confirmações concorrentes faz parte do SQL. O ensaio local usa PostgreSQL descartável e transporte simulado.
- O modo novo depende de `BLING_MULTI_READ_PROJECT` igual ao ID exato do projeto. Só permitir escrita com `BLING_MULTI_WRITE_PROJECT` apontando para o mesmo ID após homologar a leitura. Nenhuma dessas chaves foi ativada. Sem elas, o sistema mantém o fluxo antigo. Essas chaves não controlam o estado de férias das lojas. Quando o novo modo está ativo, as rotas antigas de prévia e envio desse projeto ficam bloqueadas.
- Começar por um ambiente de homologação sem vendas. Verificar permissões, tipos de canal, produtos, anúncios, preço, frete, situação e integridade dos campos antes e depois. Validar o significado dos IDs das variações retornados pela [API do Bling](https://developer.bling.com.br/referencia). O fluxo exige correspondência dos IDs e não tenta adivinhar pelo nome ou pela ordem. Ainda falta validar essa correspondência e o efeito do PUT nas variações em um ambiente real.
- Na [Gestão de Anúncios do Mercado Livre](https://ajuda.bling.com.br/hc/pt-br/articles/34346845325591-Como-sincronizar-pre%C3%A7o-para-an%C3%BAncios-do-Mercado-Livre-pelo-Bling), salvar o preço pode sincronizar automaticamente. É preciso conferir a situação do anúncio e os efeitos no canal. Na Shopee e no TikTok Shop, a gravação é no vínculo produto–loja. Não há garantia de detecção de campanhas exclusivas dos marketplaces.
- Se uma gravação ficar sem confirmação, o registro `BlingPricePlan` fica em `uncertain` ou `processing`, bloqueando o reenvio daquela família e plataforma. Interrompa os testes, confira todas as variações e a situação no Bling e no marketplace. Não repita o envio. Antes da liberação operacional, implementar e validar a reconciliação desses casos pela equipe. Nesta entrega não há desbloqueio automático nem botão de liberação.
