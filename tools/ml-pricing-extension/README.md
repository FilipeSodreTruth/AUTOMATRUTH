# Truth Capture

Extensao local para capturar conteudo de produtos para o app: a **secao de qualquer site** (produtos sem anuncio no Mercado Livre), os resultados de busca do ML para precificacao, e as descricoes de anuncios do ML para a curadoria.

## Pré-venda sem projeto (v2.3.0)

Em **Pré-venda → Catálogo → Pesquisar concorrentes**, uma ação inicia até 100 buscas em sequência, em abas temporárias. Se o ML demorar para exibir os anúncios, a aba pode aparecer brevemente e retornar à pré-venda. A extensão envia ao Mercado Livre apenas o termo de cada busca. O simulador seleciona até seis anúncios semelhantes por produto e cota o preço médio quando encontra pelo menos dois. Abra o produto para conferir a seleção. A busca para após duas falhas seguidas. Use **Retomar pendentes** para tentar novamente.

Em **Pré-venda → Concorrência**, clique em **Importar anúncios**. A extensão abre a busca no Mercado Livre, lê até 30 ofertas com preço e retorna à reunião. Confira o modelo, a quantidade, eventuais cupons e o frete antes de usar **Incluir**. A margem aparece assim que o Mercado Livre responde à cotação daquele preço.

A extensão usa o nome do produto na busca e devolve título, preço, foto disponível e link diretamente à aba da reunião. A pré-venda não precisa de token na URL nem de um clique extra na loja. Se a leitura falhar, confira a aba de busca ou informe um preço à mão. Após atualizar a extensão, recarregue também a página de pré-venda.

## Pesquisa publica de oportunidades (v2.2.0)

O app abre de 3 a 5 consultas planejadas, uma por vez. A extensao registra apenas os cards visiveis na pagina (titulo, preco, posicao, permalink e selos observados), envia cada pagina ao callback confiavel e so entao abre a proxima consulta. O fluxo pode retomar apos um reload. Uma falha do callback libera somente `inFlight` e preserva o lock e o estado no mesmo indice para retry; o estado e removido depois de concluir todas as consultas. Iniciar outro fluxo substitui o anterior.

Esta captura nao consulta JSON oculto nem APIs do Mercado Livre e nao declara vendas, demanda ou desempenho. Ausencia de selo aparece como informacao indeterminada quando a pagina nao permite observar o contrario. A revisao humana continua obrigatoria.

O pacote baixado pelo app recebe uma unica origem confiavel baseada em `APP_BASE_URL`. O codigo-fonte cru permanece fechado para callbacks de oportunidade ate ser empacotado pelo app.

### Operar a v2.3.0 no piloto

1. Baixe o pacote autenticado pelo app em `/api/extension/download`; nao distribua a pasta fonte nem edite a origem confiavel manualmente.
2. Descompacte o arquivo, abra `chrome://extensions`, ative o modo do desenvolvedor e use `Carregar sem compactacao` na pasta `truth-capture-extension`.
3. Confira se a versao exibida e `2.3.0`. Depois de um novo download, substitua a pasta e clique explicitamente em `Recarregar`; uma aba ja aberta pode continuar executando o codigo anterior ate ser recarregada.
4. Em cada item de `/oportunidades`, use `Abrir captura`. A extensao percorre as 3 a 5 consultas planejadas e so avanca depois de o callback confiavel aceitar a pagina atual.
5. Volte ao app e revise os cards. Todo comparavel, inclusive o inicialmente auto-incluido, precisa de decisao humana e motivo antes de `Concluir análise`.

Esta captura e complementar. `ml_official` identifica dados obtidos pelas APIs oficiais; a
extensao produz evidencias de pagina publica observada. Ela nao consulta volume de vendas,
nao usa AvantPro e nao transforma posicao, patrocinio ou ausencia de selo em prova de demanda.

Se o callback falhar, nao reinicie o estudo nem crie outra seed. Registre o erro e mantenha a
aba na mesma consulta: um reload retoma o lock/estado preservado e repete o envio no mesmo
indice, pois apenas `inFlight` foi liberado. Use `Abrir captura` novamente somente para
iniciar intencionalmente outro fluxo, sabendo que ele substitui o anterior. O servidor
preserva o snapshot/checkpoints que ja aceitou. No app, estados `retryable`,
`partial_failure`, `partial` ou pendencias tecnicas continuam visiveis e o CSV permanece
bloqueado.

> A partir da v2.0.0 a extensao roda em qualquer site (`http/https`), nao so no Mercado Livre. Em paginas comuns ela fica inerte: so aparece quando ha uma captura armada pelo app.

> **v2.1.0 — Captura automatica (Shopee e Mercado Livre):** quando a captura esta armada e voce esta numa pagina de produto reconhecida, o painel "TRUTH CAPTURE" mostra o botao **"Capturar produto automatico"** (ou "...da Shopee"), que le titulo, preco, descricao, imagem e atributos sozinho — sem precisar selecionar o bloco na mao. Shopee usa a API interna (`/api/v4/item/get`) e traz tambem o numero de vendidos. Em site nao reconhecido (ou se o automatico falhar), continua o seletor manual "Selecionar secao".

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

## Selecao de varios concorrentes ML (v2.1.5)

1. Recarregue a extensao em `chrome://extensions` apos publicar esta versao.
2. No produto, abra a selecao de concorrentes no navegador. A busca do Mercado Livre mostra um botao `Selecionar` em cada card e um painel com o total marcado.
3. Marque os anuncios desejados e clique em `Salvar N concorrentes`. A selecao fica guardada neste fluxo enquanto a pagina e recarregada.
4. Para atualizar os concorrentes ja salvos, use a acao de atualizacao do app; ela abre os anuncios ativos para nova coleta.
5. `Cancelar` descarta somente a selecao deste fluxo, sem afetar os modos de lote, descricao, captura manual ou precificacao existentes.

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

## Captura universal de qualquer site (v2.0.0)

Para produtos **sem anuncio no Mercado Livre**, capture a descricao de qualquer outro site (loja oficial, fabricante, etc.).

1. Recarregue a extensao em `chrome://extensions` apos baixar a v2.0.0.
2. Na pagina do produto no app (`/products/...`), em `Buscar fontes do produto`, clique em `Capturar de um site (extensao)`.
3. Abre uma nova aba com a busca do Google pelo nome do produto. Um painel `TRUTH CAPTURE` aparece no canto inferior direito mostrando para qual produto a captura esta armada.
4. Navegue ate a pagina do produto (em qualquer site). Clique em `Selecionar secao`, passe o mouse sobre o bloco com a descricao/ficha (ele fica destacado) e clique para selecionar. `ESC` cancela o seletor.
5. Confira o preview do texto e clique em `Enviar esta secao`. O texto entra como fonte manual do produto (status `manual_source`) e ja serve para gerar a descricao e as imagens.
6. O alvo sobrevive a navegacao entre paginas/sites ate voce enviar ou clicar em `Cancelar`. So aparece em sites que nao sejam o proprio app.
