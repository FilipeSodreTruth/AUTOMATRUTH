# Produtos: resposta inicial leve

## Evidencia e objetivo

Medicoes contra producao, sem solicitar imagens: Real Print (335 produtos),
HTML 5,9-11,9s / 1,69MB, RSC 3,5-5,1s / 551KB. Comel (998), HTML 26,8s /
3,74MB, RSC 3,3s / 651KB. Na requisicao rastreada de 10,8s, as consultas
observadas somaram menos de 100ms de execucao no Postgres. A diferenca de HTML
e RSC sustenta testar a retirada da renderizacao da tabela completa no servidor;
nao prova que toda espera do servidor desaparecera.

## Desenho

`ProductsWorklist` apresenta o skeleton existente no servidor e na primeira
renderizacao do navegador. Apos montar, renderiza a implementacao atual inteira.
Os dados autorizados continuam vindo da pagina no RSC, sem nova consulta ou API.
A mudanca elimina o HTML de centenas de linhas da resposta inicial e mantem
todos os produtos disponiveis para filtros, selecao, ordem e exportacao.

O contrato publico de props continua igual. Os hooks atuais permanecem no
componente interno, montado uma vez. O skeleton usa a mensagem acessivel
"Carregando lista". A tela requer JavaScript, como ja ocorre com suas acoes.

## Validacao e limites

Teste de tamanho da resposta SSR com 1000 produtos, hidratacao real sem erro e
fila/selecoes/filtros apos montar. Suite completa, tipos e build. Revisao antes
do merge. Confirmar BUILD_ID e medir HTML, RSC e lista pronta em producao com
fotos. Nao concluir o incidente com base em testes locais ou so no HTML menor.
Sem migration, alteracao de dados ou limite no total de produtos.
