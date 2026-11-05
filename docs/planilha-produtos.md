# Planilha de produtos

A aba Planilha apresenta todas as colunas em uma grade escura. Cada principal fica junto de suas variações; os produtos simples aparecem em seguida. Os controles do principal recolhem ou expandem a família.

- Arraste pelas células ou use Shift + setas para selecionar um bloco.
- Clique nas letras ou números para selecionar colunas ou linhas inteiras; arraste pelos cabeçalhos para ampliar a seleção.
- Ctrl/Cmd+C, V e X copiam, colam e recortam o bloco selecionado. Ctrl/Cmd+Z desfaz; Ctrl/Cmd+Shift+Z refaz.
- Duplo clique, F2 ou começar a digitar abre a edição de uma célula. Enter e Tab confirmam e avançam; Escape cancela.
- A barra acima da grade mostra o endereço selecionado e permite editar o conteúdo da célula inicial.
- As edições são rascunhos até clicar em **Salvar alterações**. O contador informa quantos produtos estão alterados; erros mantêm os valores pendentes para correção.

Trocas de SKU que atingem códigos já usados por outros produtos são recusadas antes da gravação, inclusive trocas encadeadas. Para essas operações, use Exportar CSV e Atualizar pela planilha, que planeja as identidades e vínculos em conjunto.

## Atributos das variações no Bling

A coluna **Atributos no Bling** aceita pares separados por ponto e vírgula: `Cor:Branco;Tamanho:33`. Ela não altera o nome original, o título ou o SKU. Em branco, vale a regra automática já existente.

O valor fica em `rawSpreadsheetData.BlingVariationAttributes`, sem migration. O exportador Bling por API e CSV usa esse campo prioritariamente. O CSV da Central inclui a coluna opcional: se ausente na atualização, preserva o valor; se presente e vazia, remove o atributo manual.

Salvar a planilha atualiza o cadastro na Central. Para enviar os dados ao Bling, exporte o produto principal com suas variações.
