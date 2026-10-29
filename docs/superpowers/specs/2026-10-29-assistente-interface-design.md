# Revisão da interface do assistente

Solicitação do usuário: substituir a aparência de formulário por uma experiência
de conversa com referências em Grok e OpenBot. A funcionalidade aprovada permanece
restrita a consultas, diagnóstico e conferência de planilhas.

## Direção visual

- Conversa como elemento principal, com largura máxima de 770 px.
- Cabeçalho compacto com projeto, conexão Bling, histórico e nova conversa.
- Página inicial com pergunta de abertura e atalhos para produto, planilha e erro.
- Compositor central na abertura e fixo na parte inferior durante a conversa.
- Histórico recolhível, com títulos derivados da primeira pergunta.
- Planilhas abertas pelo clipe/anexo ou por arrastar o arquivo ao compositor.
  Upload, mapeamento, progresso e relatório ficam em painel lateral próprio.
- Cores dos temas existentes, com bordas discretas em `--line`, superfícies em
  `--panel` e verde reservado às ações e à conexão. Removidas variáveis inexistentes
  e bordas herdadas que apareciam brancas no formulário anterior.

## Interação e apresentação

A primeira pergunta cria a conversa sem exigir um clique anterior em “Nova
conversa”. Enter envia e Shift+Enter permite quebra de linha. A pergunta aparece
enquanto o assistente consulta as fontes, acompanhada do estado de processamento.
Erros preservam o texto e a chave de repetição da operação.

Respostas aceitam Markdown e tabelas com renderização segura. HTML não é executado,
imagens remotas não são carregadas e links com protocolo de execução são recusados.
Há ação para copiar a resposta. As fontes aparecem em controles recolhíveis com
produtos, diagnósticos e horário, sem dumps de JSON no chat.

As respostas do modelo começam pela conclusão e evitam nomes de ferramentas,
parâmetros e IDs internos na explicação ao operador. Nenhuma ferramenta de escrita
foi adicionada.

## Referências consultadas

- Interface pública do [Grok](https://grok.com/), inspecionada no navegador:
  composição central, entrada de mensagem integrada e controles discretos.
- Componentes de conversa/compositor do OpenBot local, usados como referência de
  interação e separação entre conversa, atividade e anexos. Nenhum código do
  OpenBot foi copiado.

## Verificação

- 90 testes do assistente aprovados e TypeScript sem erros nesta revisão.
- Testes de renderização segura, entrada inicial, criação automática da conversa,
  pergunta pendente, histórico, anexos e repetição segura de upload em StrictMode.
- Revisão independente de estado assíncrono, isolamento, Markdown e anexos sem
  problemas importantes remanescentes.
- Conferência visual no navegador em desktop (1512×900), celular (390×844), tema
  escuro e tema claro, sem transbordamento horizontal.
- Teste real pelo teclado: pergunta sobre SKU 259 respondida pelo modelo usando
  fontes do Bling; fontes recolhíveis e cópia disponíveis.
- Teste real do clipe: CSV anexado, colunas mapeadas e conferência concluída com
  duas linhas encontradas, uma ausente e duplicidade identificada; CSV HTTP 200.
- Banco de desenvolvimento separado; nenhuma alteração comercial no Bling.
