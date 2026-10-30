# Tipo e SKU pai no modo tabela

Permitir corrigir Produto Simples, Produto Principal e Variação na aba Planilha de produtos, reaproveitando `POST /api/products/[id]/sheet-data` e as regras já existentes na edição individual.

Exibir Tipo de produto e SKU pai como as duas primeiras colunas, conforme ajuste solicitado pelo usuário; depois, manter Título e as demais colunas na ordem atual. A colagem dos campos de dados segue Tipo, SKU pai, SKU e demais campos; o título mantém sua edição individual. Tipo terá seleção dos três valores e aceitará colagem de nomes reconhecidos pelo normalizador existente. SKU pai será editável quando a linha estiver como variação. Ao selecionar variação sem pai, aguardar o preenchimento antes de salvar; enviar tipo e pai juntos. Ao salvar simples/principal, limpar o pai na tela, assim como na API.

Colagem em bloco envia os campos de relação juntos por produto, normaliza os nomes e salva linhas que viram pais antes das variações. Erros da API ficam visíveis na linha e a edição permanece disponível para correção. Não recriar produtos nem alterar imagens, títulos ou preços ao corrigir a relação.

Validar com testes de interação do componente e os testes existentes da rota. A implementação inicial foi feita no checkout atual. Para o PR, usar uma branch isolada da main atualizada, que já contém a edição individual e as validações necessárias, preservando as alterações alheias à tarefa no checkout original.
