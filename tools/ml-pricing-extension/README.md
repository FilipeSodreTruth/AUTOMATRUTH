# Truth Pricing Mercado Livre

Extensao local para capturar resultados da busca do Mercado Livre e enviar para a tela de precificacao.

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
