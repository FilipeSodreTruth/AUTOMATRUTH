# Adaptação do catálogo Sangos para Oportunidades

## Objetivo

Gerar um CSV compatível com o piloto de Oportunidades a partir de
`Planilha sem título - Triagem_Sangos_Verao27 (1) (1).csv`, sem alterar o arquivo original,
e validá-lo contra `assets/products/CATÁLOGO VERÃO 2027 (3).pdf`.

## Fonte visual escolhida

O estudo usará somente `CATÁLOGO VERÃO 2027 (3).pdf`, com 44 páginas. A planilha possui 235
códigos únicos e referências de página entre 2 e 43, compatíveis com esse documento. Os PDFs
complementares de 6 e 9 páginas ficam fora deste piloto para não tornar a referência de página
ambígua nem associar fotos erradas.

## Transformação

O arquivo de saída será `Triagem_Sangos_Verao27-oportunidades.csv`, em UTF-8, delimitado por
vírgulas e com estas colunas, nesta ordem:

```text
codigo,nome,marca,segmento,tipo,tecido,tamanhos,cores,referenciafoto,paginapdf,observacoes
```

Regras:

- preservar os 235 códigos e valores factuais da planilha;
- renomear e reordenar colunas para os aliases reconhecidos pelo importador;
- converter listas de tamanhos para valores separados por `|`;
- usar `Arquivo da foto` como `referenciafoto`;
- preservar `Página do PDF` sem deslocamento;
- converter os HEX medidos em nomes aproximados de cores, registrando em `observacoes` que
  esses nomes foram derivados dos HEX;
- preservar observações existentes;
- não inventar composição, tecido, público, preço ou qualquer atributo sem fonte;
- omitir do arquivo de saída campos que o piloto não consome, como custo, preço, composição e
  quantidade de cores, sem removê-los do arquivo original.

## Validação

O resultado só será entregue se:

- o parser real do sistema ler 235 linhas e 235 códigos únicos;
- nenhuma linha ficar sem código, nome ou página válida;
- todas as páginas estiverem entre 1 e 44;
- o amostrador real conseguir selecionar 30 produtos;
- a amostra tiver 30 códigos únicos;
- o CSV original e os três PDFs permanecerem inalterados.

## Resultado esperado

Na tela `/oportunidades`, o operador seleciona o CSV adaptado e o PDF principal, cria a amostra
de 30 e então confirma manualmente cada recorte. A adaptação prepara os dados; ela não afirma
demanda, vendas ou adequação ao Mercado Livre.
