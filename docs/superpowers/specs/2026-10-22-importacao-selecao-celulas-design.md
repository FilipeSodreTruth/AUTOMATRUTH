# Edicao da importacao como planilha

Status: aprovado pelo usuário em 2026-10-22 e implementado no workspace. Validação: 90 testes passaram e interação conferida no Chrome headless.

## Objetivo

Na tela de importar produtos, permitir selecionar varias celulas, copiar o
retangulo selecionado e colar um bloco inteiro, com comportamento familiar
para quem usa Excel ou Google Sheets.

## Situacao atual

`SpreadsheetImportForm` usa `SpreadsheetGrid` com linhas locais antes da
importacao. Ja permite editar campos, colar um bloco a partir de uma celula,
adicionar/duplicar/remover linhas e preencher uma coluna para baixo. Cada campo
e um input independente; nao existe selecao retangular nem copia do intervalo.
O campo Tipo usa select e hoje nao participa do tratamento de colagem de blocos.

## Abordagem recomendada

Evoluir a grade existente, mantendo colunas, importacao de CSV, mapeamento por
projeto e gerador de variacoes. A alternativa seria substituir toda a grade por
um editor externo; isso acrescentaria dependencia e exigiria adaptar os recursos
que ja existem. A necessidade apresentada cabe na evolucao do componente atual.

## Interacoes propostas

- Clique seleciona uma celula; arrastar seleciona um retangulo; Shift+clique
  estende a selecao. O intervalo fica destacado e a celula ativa fica identificada.
- Ctrl/Cmd+C copia todas as celulas selecionadas em formato compativel com
  Excel/Sheets. Ctrl/Cmd+V cola a partir da celula ativa e destaca o bloco colado.
- Colar um unico valor em varias celulas selecionadas preenche todo o intervalo.
- Delete/Backspace limpa o intervalo selecionado. Durante a edicao de texto,
  copiar, colar e apagar continuam funcionando dentro do campo.
- Setas, Tab e Enter permitem navegar; duplo clique ou digitacao inicia edicao;
  Escape encerra a edicao sem aplicar a alteracao pendente.
- Ctrl/Cmd+Z desfaz alteracoes da grade; Ctrl/Cmd+Shift+Z refaz. Colar ou limpar
  varias celulas constitui uma unica operacao para desfazer.

## Dados e limites

O estado das linhas continua no formulario. Alterar a grade nao modifica produtos
ja cadastrados; o envio continua acontecendo pelo comando de importar existente.
SKU, GTIN e demais valores sao tratados como texto para preservar zeros iniciais.
O clipboard preserva celulas vazias, acentos e campos com quebras de linha.
Colagens podem criar novas linhas. Um bloco que ultrapasse a ultima coluna e
recusado com aviso, evitando perda silenciosa de valores.

## Estrutura e validacao

Extrair selecao, conversao do clipboard e aplicacao de blocos em helpers pequenos,
mantendo as particularidades visuais e o campo Tipo no componente. Usar os tokens
de cor existentes e semantica acessivel de grade/celulas selecionadas.

Testar selecao em ambas as direcoes, Shift+clique, copia e colagem de um retangulo,
zeros iniciais, campos multilinha, celulas vazias, preenchimento de intervalo,
criacao de linhas, limite de colunas, limpeza, desfazer/refazer e diferenca entre
editar texto e selecionar celulas. Verificar tambem CSV, Tipo, SKU do pai e gerador
de variacoes existentes antes de concluir.
