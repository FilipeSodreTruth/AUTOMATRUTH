# Redesign da Operacao de Precificacao

## Objetivo

Transformar `/precificacao` em uma tela operacional para decidir preco de venda por
produto. A primeira leitura deve responder: qual e o preco recomendado, quanto sobra
em reais, como ele se posiciona no mercado e o que impede uma decisao segura.

## Problema atual

A pagina mistura tres fluxos independentes na mesma hierarquia: precificacao do
projeto, importacao avulsa e selecao de concorrentes. O usuario precisa atravessar
paineis grandes para descobrir os resultados. Os cards individuais dificultam comparar
produtos, e "Voce recebe" pode ser confundido com lucro quando nao deixa explicito o
que foi descontado.

## Direcao

Usar uma **central de decisao** em vez de um assistente. A tabela de produtos e o
conteudo principal; configuracao e captura de concorrentes sao ferramentas que apoiam
essa decisao, sem competir visualmente com ela.

Inspiracoes pesquisadas:

- Prisync concentra produto, posicao competitiva e atualizacao em um dashboard e uma
  lista filtravel de produtos.
- Competera e Wiser priorizam oportunidades acionaveis e distinguem posicao de mercado
  de regras de repricing.
- Pricefx apresenta o resultado como recomendacao com impacto de margem, nao apenas
  como uma formula.

## Estrutura da pagina

1. **Cabecalho compacto**
   - Projeto aberto e data/hora da ultima rodada.
   - Acoes: `Atualizar precos`, `Gerar precificacao` e historico.
   - Sem texto explicativo longo; uma ausencia de projeto mostra somente o proximo
     passo necessario.

2. **Resumo da rodada**
   - Quatro indicadores: produtos processados, prontos para publicar, precisam de
     concorrentes e alertas de margem/prejuizo.
   - Um quinto indicador opcional, em telas largas: preco sugerido medio.
   - Os indicadores filtram a lista quando clicados, em vez de serem somente leitura.

3. **Tabela de decisao de produtos**
   - Colunas principais: Produto/SKU, Custo, Mercado (mediana e quantidade de anuncios),
     Preco recomendado, Lucro por venda, Margem e Situacao.
   - "Lucro por venda" sera calculado a partir do preco sugerido menos custo, comissao
     do ML (incluindo taxa fixa) e frete. Caso algum insumo falte, mostrara `--` e o
     status explica o dado faltante.
   - Situacoes: `Pronto`, `Acima do mercado`, `Sem concorrente`, `Sem custo` e
     `Prejuizo na mediana`.
   - Busca por nome/SKU e filtros segmentados: Todos, Prontos, Revisar mercado,
     Sem concorrente e Erros.
   - Cada linha expande para mostrar faixa de mercado, taxas, frete, anuncios
     selecionados e acoes de manutencao. A informacao detalhada nao ocupa a leitura
     de todas as linhas.

4. **Regras de calculo**
   - Uma faixa compacta logo acima da tabela com margem, imposto e reputacao.
   - O botao `Gerar precificacao` fica nesse mesmo contexto.
   - Taxas que nao participam do fluxo de projeto nao aparecem nessa tela. A formula
     exibida na expansao da linha deixa claro quais custos ja foram descontados.

5. **Concorrentes Mercado Livre**
   - Uma secao operacional secundaria, abaixo da tabela, com cobertura por produto:
     quantidade de anuncios ativos, ultima captura e estado de atualizacao.
   - `Vincular anuncios no ML` e `Atualizar precos` permanecem por produto, mas a lista
     vira uma visao de manutencao, nao o foco da pagina.
   - O acesso de instalacao da extensao aparece somente quando ela e necessaria, junto
     dessa secao. Deve deixar claro que anuncios de catalogo sem ID de vendedor nao
     podem ser selecionados com seguranca.

6. **Fluxos secundarios**
   - A precificacao avulsa por CSV/colar tabela vira uma aba ou painel recolhido
     "Precificar planilha avulsa" no fim da pagina.
   - Historico fica em rota propria, acessivel no cabecalho.

## Comportamento e estados

- Sem rodada: a tabela mostra estado vazio com uma acao unica para gerar a primeira
  precificacao.
- Gerando: a acao principal fica em progresso e preserva a tabela anterior; uma faixa
  de status mostra que os dados estao sendo atualizados.
- Sem custo, sem peso ou sem categoria: a linha informa exatamente o dado necessario,
  sem sugerir preco ou lucro enganoso.
- Mercado: mediana e quantidade de anuncios sao apresentados como referencia; nao
  substituem a regra de margem.
- Mobile: a tabela vira uma lista de linhas compactas. Produto, preco recomendado e
  situacao ficam visiveis; custo, mercado e lucro aparecem na expansao.

## Fora de escopo

- Alterar a formula de precificacao, as integracoes do Mercado Livre ou o modo de
  selecionar anuncios na extensao.
- Publicar automaticamente o preco no Mercado Livre.
- Criar historico grafico novo; a rota de historico existente sera preservada.

## Criterios de aceite

- Um usuario identifica em uma leitura o preco recomendado, o lucro em reais e a
  situacao de cada produto precificado.
- A tela principal de um projeto nao mostra a area de importacao avulsa aberta.
- Concorrentes e regras continuam acessiveis sem poluir a lista de decisoes.
- Os valores exibidos usam somente dados que ja existem no resultado de precificacao;
  qualquer calculo adicional e testado contra a mesma formula do motor atual.
- Desktop e mobile mantem leitura sem sobreposicao ou corte de texto.
