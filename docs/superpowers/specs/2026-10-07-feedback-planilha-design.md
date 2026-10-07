# Feedback ao trocar a visualização dos produtos

O clique na aba Planilha não oferece retorno enquanto `/products?view=sheet` carrega. A reprodução em produção, segurando a resposta da navegação, confirmou ausência de indicador, estado ocupado e esqueleto. O `loading.tsx` existente cobre a entrada na lista, mas não essa troca de parâmetros na mesma página.

A troca entre Lista e Planilha terá um componente cliente que mantém os links e acompanha a transição do router. Ao navegar, a aba de destino fica destacada, mostra um spinner e anuncia o carregamento. A área de conteúdo mostra um esqueleto correspondente ao destino: tabela de células para Planilha, linhas de produtos para Lista.

O conteúdo anterior permanece montado e oculto durante a transição, preservando o estado enquanto o servidor responde. Ao terminar, os dados reais substituem a prévia e os indicadores desaparecem. Os links continuam respeitando abertura em outra aba e navegação pelo teclado. Nenhum temporizador, requisição adicional de produtos ou alteração em dados é necessário.

Escopo: apenas as abas de visualização de Produtos, confirmado pelo usuário. Verificar navegação lenta real, retorno para Lista, conclusão da transição e clique modificado sem ativar carregamento na aba atual.
