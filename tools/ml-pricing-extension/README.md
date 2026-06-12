# Truth Pricing Mercado Livre

Extensao local para capturar resultados da busca do Mercado Livre e enviar para a tela de precificacao, e para capturar descricoes de anuncios para a curadoria.

## Instalar

1. Abra `chrome://extensions`.
2. Ative `Modo do desenvolvedor`.
3. Clique em `Carregar sem compactacao`.
4. Selecione a pasta `tools/ml-pricing-extension`.

## Usar

1. Na tela de precificacao, abra `Revisar concorrentes`.
2. Clique em `Abrir ML`.
3. Na pagina do Mercado Livre, clique em `Enviar resultados para precificacao`.
4. Volte para o app, revise os candidatos corretos e clique em `Salvar e recalcular`.

## Modo lote (v1.1.0)

1. Recarregue a extensao em `chrome://extensions` (botao de atualizar) apos baixar a versao nova.
2. No app, pagina Precificacao, clique `Buscar no navegador (pendentes)`.
3. Uma aba abre e percorre a fila de produtos sozinha (barra de progresso no topo).
4. Deixe a aba aberta ate aparecer `Concluido`; depois recarregue a pagina de precificacao no app.
5. Os concorrentes capturados entram como pendentes no modal `Revisar concorrentes`.

## Modo descricao para curadoria (v1.2.0)

1. Recarregue a extensao em `chrome://extensions` apos baixar a versao nova.
2. No app, pagina Dashboard, clique `Buscar descricoes no navegador (pendentes)`.
3. Para cada produto da fila, a extensao busca no Mercado Livre, considera os 10 primeiros resultados, abre o anuncio com titulo mais parecido (ate 3 tentativas) e captura descricao + ficha tecnica.
4. Deixe a aba aberta ate aparecer `Concluido`; depois recarregue o Dashboard no app.
5. O produto fica com status `manual_source` (fonte: extensao) e ja entra na fila de `Gerar descricoes`. Produtos sem anuncio parecido ou sem descricao utilizavel continuam pendentes.

## Modo manual (v1.5.0)

1. No Dashboard, marque `Eu escolho o anuncio de cada produto (modo manual)` antes de clicar no botao de busca.
2. A extensao abre a busca de cada produto e injeta o botao verde `✓ Usar este anuncio` em cada resultado; quem escolhe e voce.
3. Pode refinar a busca ou navegar livremente: ao entrar em uma pagina de anuncio, o banner oferece `Capturar este anuncio`.
4. `Pular produto` avanca a fila sem capturar. A captura (descricao + ficha + foto) e o envio para o app continuam automaticos.
