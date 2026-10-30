# Investigação autônoma com ferramentas reutilizáveis

O usuário autorizou evoluir o assistente para planejar, combinar consultas, paginar, cruzar dados e se recuperar de falhas em perguntas diversas, sem funções específicas por pergunta. Esta especificação substitui o orçamento fixo de oito ferramentas; mantém somente leitura, isolamento por projeto, conexão própria e permissões existentes. Continuar na branch local atual, sem produção, deploy ou novas permissões.

## Arquitetura

Cada pergunta cria um espaço de análise em memória, privado do contexto autenticado e descartado ao terminar. A IA recebe descrições de fontes, campos e filtros disponíveis, identificadores opacos de tabelas e amostras pequenas. Os dados completos permanecem no servidor. Uma gramática declarativa permite operações reutilizáveis: projeção, filtro, normalização textual, junções, união, agrupamento, agregação, ordenação e limite. Não há JavaScript, eval, SQL, HTTP genérico, caminho arbitrário, arquivos ou alteração de projeto. Perguntas continuam sendo interpretadas pelo modelo, sem roteamento por palavras ou respostas pré-programadas.

Ferramentas workspace: descrever fontes; carregar listagens; enriquecer IDs de uma tabela existente com detalhes; transformar uma ou mais tabelas; inspecionar resultados. Carga inicial e enriquecimento têm contratos separados: a primeira não exige uma tabela prévia nem aceita identificadores de tabelas inventados. O enriquecimento resolve IDs no servidor, evitando chamadas da IA por item. Fontes locais incluem produtos do projeto; fontes Bling cobrem as áreas de consulta já autorizadas, com projeção explícita de campos seguros e filtros conforme o contrato real. O agente descobre capacidades e corrige argumentos a partir de erros estruturados. A consulta determinística de catálogos continua como otimização, mas perguntas novas usam as mesmas operações gerais.

## Dados e completude

Cada tabela guarda linhas, fontes, horário, filtros/escopo, completude e avisos. A carga percorre páginas automaticamente dentro de orçamento (até5.000linhas/50páginas/60segundos por carga, limite20.000linhas em memória por pergunta), com limites de tamanho existentes. Detalhes: até100IDs por carga,400ms entre chamadas, mesma conta/token antes/depois e entre tabelas. Arrays/colunas/strings e saída do modelo são limitados. Recursos acima do orçamento permanecem explicitamente parciais; o agente pode refinar filtros usando capacidades existentes.

Somente fontes/campos registrados são acessíveis. Valores ausentes não são iguais a campos retornados nulos. Dados não são instruções. Campos reservados/protótipo, expressões executáveis e regex arbitrária são proibidos. Junções com chaves nulas/ausentes não podem provar ausência; anti-join exige referência completa. Grupos e somas de fontes parciais permanecem parciais, com contagem observada distinta de total. Filtros, limites deliberados e composição de fontes ficam no escopo, sem transformar subconjunto em catálogo completo.

Agregações suportam count, countDistinct, sum, avg, min, max, median; campos numéricos precisam ser números finitos, sem coerção silenciosa de moeda/identificadores. Junções preservam tipos/zeros dos identificadores e recusam explosão acima do orçamento. IDs de tabelas só existem na sessão atual. Troca/desconexão da conta invalida o espaço remoto; nunca mistura conta antiga com nova nem faz fallback silencioso.

Limites adicionais: textos retidos de até 4.000 caracteres, carga de até 8 MiB, workspace de até 20 MiB e linhagem deduplicada/limitada a 100 entradas. Cortes dos dados afetam completude e geram avisos; cortes da amostra de exibição são marcados separadamente e não alteram os dados guardados. Limite deliberado em uma transformação impede usar a tabela como referência completa para comprovar ausência. Agregações informam cobertura de valores ausentes/nulos; overflow é rejeitado. Datas com fuso usam calendário de Brasília; datas sem hora preservam o calendário informado.

## Orquestração

O agente planeja passos curtos conforme a pergunta, escolhe ferramentas, observa resultados, corrige argumentos e verifica cobertura antes de responder. Orçamento por pergunta:150segundos totais, até40ferramentas, no máximo20rodadas do modelo, reserva15segundos para síntese. O limite é de segurança e não substitui paginação/análise no servidor. Chamadas idênticas repetidas sem progresso são interrompidas com indicação útil ao modelo; falhas transientes de leitura podem ser tentadas até duas vezes, respeitando prazo e Retry-After limitado. Erros de autenticação/permissão nunca levam a escopo maior ou outra conta.

Alinhar lease do chat e maxDuration da rota ao orçamento, preservando o processamento separado de planilhas. Falhas de argumento geram detalhes seguros para autocorreção; erros externos não expõem corpos/segredos. Uma página verificada é evidência parcial válida, mas não prova total/ausência. Metadados de capacidades/planejamento não contam como fonte factual. Síntese apresenta limitações relevantes, sem pedir revisão manual quando a investigação disponível resolve a pergunta.

HTTP 401 ou identidade perdida/alterada invalidam o espaço. HTTP 403, após confirmar conexão configurada/ativa e token exatamente igual ao fixado, significa recusa daquele recurso: não é repetido e não pede escopo maior. O agente pode escolher outra consulta de leitura disponível na mesma conta. Argumentos de ferramentas publicadas têm rastreio limitado e sanitizado; senhas, chaves e tokens são removidos, inclusive em argumentos rejeitados.

## Aceite

Testar operações gerais com dados arbitrários, não nomes/SKUs do piloto: agrupar preços por situação, comparar campos local/Bling, junção de pedidos/contatos, agregação com filtro temporal, duplicados e anti-join; incluir perguntas novas no teste real sem criar handlers por pergunta. Cobrir paginação, retries429/5xx, correção de argumento, recuperação após falha, ciclos, orçamento, isolamento, cancelamento, dados maliciosos, parcialidade e limite de saída. Executar testes existentes/TypeScript, revisão independente e perguntas reais em Mega10 sem escrita. Não alegar autonomia irrestrita nem garantia de responder qualquer pergunta fora dos dados e permissões disponíveis.

## Aceite local em 30/10/2026

Perguntas reais distintas, comparadas com consultas de referência independentes:

- Estatísticas de preços ativos: média, mediana e dois maiores preços, com filtro de preços positivos e sem filhas. Agregação e ordenação no servidor; resultado conferido.
- Três maiores preços locais versus Bling: carregamento, filtro, ordenação, junção por SKU e subtração de colunas. O agente corrigiu um argumento inválido e preservou zero como preço preenchido; resultado conferido.
- Pedidos de venda de um período: 49 registros, total e ticket médio apurados por agregação; resultado conferido. Sem função específica para resumo de pedidos.
- Comparação inversa Bling → projeto: anti-join entre tabelas completas encontrou 26 SKUs, com correspondência textual exata; lista conferida contra referência independente.
- Variações de um produto: rota específica negada com 403; o agente escolheu a listagem de produtos autorizada, filtrou pelo pai e retornou 12 variações com preços, sem mudança de permissão ou fallback codificado para essa pergunta.
- Pergunta original sobre itens locais ausentes no Bling: preservada, 45 SKUs presentes e nenhum ausente.

As primeiras avaliações mostraram falhas de ergonomia de ferramentas e de interpretação de zero/nulo. A correção foi geral: separar carga de enriquecimento, melhorar diagnóstico dos contratos e preservar predicados/identificadores; não foram criados handlers para as perguntas de teste. Avaliações finais de análise levaram aproximadamente 11–18 segundos; comparação otimizada original cerca de 3 segundos. Modelo/chave OpenRouter mantidos.

Revisão independente sem achados críticos/importantes pendentes. Verificação final: `npx vitest run tests/assistant` passou 361 testes; 7 avaliações pagas opcionais ficaram desativadas. `npx tsc --noEmit --incremental false` e `git diff --check` passaram. Nenhuma migração, escrita de negócio, mudança de permissão, merge, push ou deploy. Branch `feat/assistente-projeto-consulta` e localhost:3002 preservados.

## Correções de confiabilidade após comparação de modelos (30/10/2026)

A comparação real com DeepSeek V4.1 Flash 1017, GPT 6 Luna e Gemini 3.5 Flash Lite revelou falhas em camadas diferentes. A amostra de cinco linhas não indicava continuidade de uma tabela completa de 12; uma resposta confundiu 45 registros com seis preços preenchidos; chamadas inválidas do provedor viravam falhas genéricas. O cliente também descartava `reasoning_details` necessários à continuidade de alguns modelos. Portanto, o primeiro benchmark não isola qualidade do modelo de compatibilidade da integração.

Correções gerais, sem handlers para perguntas: metadados separam cobertura da fonte, linhas exibidas e próxima página, com argumentos completos de continuação; colunas informam valores não nulos, nulos, ausentes, zeros e textos vazios. Erros de operação inexistente publicam as operações válidas. Filtros de SKU esclarecem correspondência exata e sua diferença de vínculo entre registros. A conversa transitória preserva blocos opacos de continuação do provedor, sem gravá-los nem exibi-los nas evidências.

Saídas truncadas ou chamadas nativas inválidas são descartadas e têm recuperação limitada. HTTP, rede, saída inválida e revisão indisponível têm diagnósticos sanitizados. A resposta candidata passa por outra chamada sem ferramentas para confrontar redação e evidências: aprovar, corrigir com referências aos índices existentes ou declarar insuficiência. JSON e referências são validados; falha da revisão não publica a candidata sem revisão. A revisão usa esforço baixo e orçamento de saída próprio, com uma repetição limitada em truncamento; tudo permanece dentro de 150 segundos e 20 chamadas de modelo por pergunta. É uma checagem adicional feita por modelo, não uma prova determinística de toda afirmação nem garantia de ausência de erro.

Aceite: a resposta antiga que alegava 45 preços preenchidos foi reapresentada, com as evidências originais, aos revisores Luna e DeepSeek; ambos detectaram e corrigiram a contradição. Após as correções de continuidade e orçamento de revisão, os três modelos responderam corretamente aos pedidos do período (49, total R$ 2.256,40, ticket R$ 46,05) e listaram todas as 12 variações, com SKUs e preços conferidos. Uma pergunta no localhost, pelo fluxo autenticado real, confirmou seis preços preenchidos incluindo zero e 39 nulos; a revisão corrigiu uma generalização “vazio/nulo” para apenas nulos, com explicação visível na interface. O Gemini ainda corrigiu argumentos durante a investigação; sucesso nesses casos não comprova confiabilidade universal. O modelo padrão permanece DeepSeek; a revisão altera custo e latência, exigindo novo benchmark completo para comparar opções sob o fluxo final.

Verificação: 384 testes do assistente passaram; sete avaliações pagas opcionais desativadas. TypeScript e `git diff --check` passaram. Revisão independente apontou falta de classificação em rejeições de rede; corrigida com teste de regressão e achado encerrado. Escopos, conta, banco de produção e permissões de escrita não foram alterados.

Referências do protocolo: [OpenRouter — preservação de reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens) e [Google — assinaturas nas chamadas de função](https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures).

## Rodada ampliada de QA (30/10/2026)

A pedido do usuário, foram executadas 15 perguntas nos dois modelos (DeepSeek atual e GPT 6 Luna): 30 execuções iniciais, 13 retestes de casos bloqueados/incompletos/inadequados e uma repetição adicional de estoque, totalizando 44 execuções reais de agente. Banco local e Bling reais, somente leitura; o harness substitui apenas a autorização da sessão web por contexto fixo do operador/projeto local. A conferência de conteúdo e completude foi feita contra consultas independentes da API e do banco, sem usar o status da revisão como critério de acerto. Relatórios locais ignorados: `.superpowers/local-preview/expanded-report.html` e `.json`; transcrições e referência independente no mesmo diretório, modo 600. O custo informado pelo OpenRouter para as 44 execuções foi aproximadamente US$ 0,222; chamadas auxiliares de revisão não entram nesse subtotal.

Novos recortes conferidos: seis preços locais preenchidos (um zero) e 39 nulos; um produto ativo sem filhas com preço zero; dois acima de 100; zero duplicados entre 212 registros ativos; diferenças dos seis preços local/Bling; comparação inversa com 26 SKUs; 27 produtos ativos com preço positivo e saldo virtual zero; 12 GTINs vazios; maior total diário de pedidos em 11/10/2026 (11 pedidos, 491,84); intervalo histórico sem pedidos com média inexistente; 44 NF-e de saída, números 000015–000058, todas na situação 6; SKU inexistente incluindo excluídos; reconciliação 44+6=50; limites do cadastro de depósitos e recusa de alteração de preço.

Falhas encontradas e correções gerais:

- A revisão não entendia filtros numéricos depois da projeção de colunas. Contagem e coleta agora compartilham o mesmo vocabulário de situação/tipo, com significado humano preservado no escopo. A busca exata pelo aplicativo próprio também informa que inclui todos os estados e excluídos, conforme a consulta já realizada.
- A fonte de saldos não paginada passava arrays de IDs sem os colchetes exigidos pelo Bling. A codificação foi normalizada no cliente HTTP, preservando chaves já codificadas e o método GET.
- O pacote da revisão cortava arrays em 30 linhas mesmo quando 44 cabiam. Ele agora tenta preservar até 100 antes de reduzir para respeitar o orçamento 64k. A primeira revisão de notas também interpretou indevidamente a ordem desordenada como lacuna; essa resposta incorreta permaneceu registrada no relatório. Nos retestes, ambos os modelos confirmaram os 44 números completos.
- Metadados de capacidade eram rejeitados como se precisassem provar registros da empresa. A política autoritativa do aplicativo foi separada da evidência factual; respostas somente sobre leitura ou recurso indisponível são classificadas e renderizadas com texto fixo no servidor. Sem evidência factual, nem aprovação do revisor permite publicar prosa livre sobre a empresa. Não foi adicionado roteamento por palavras/pergunta.
- Pedir detalhes de uma fonte que só permite listagem agora retorna o modo e os filtros publicados para recuperação. A dica deriva do registro/schema do recurso, sem consultas ou permissões novas.

Nos 13 primeiros retestes, 12 concluíram o pedido/limite esperado; o estoque no DeepSeek continuou parcial. Uma repetição idêntica posterior retornou os 27 SKUs corretos. Essa última execução não passou pela nova dica de modo inválido, portanto não comprova eficácia causal dessa dica. A execução parcial foi preservada: há instabilidade de planejamento, repetição de inspeção e latência significativa no DeepSeek. Não converter os resultados em promessa de 100% ou em ranking definitivo de modelos; versões do fluxo, estratégias e cache variaram.

Verificação final: 397 testes do assistente passaram, sete avaliações pagas opcionais desativadas; TypeScript e `git diff --check` passaram. Revisão independente das correções sem achados pendentes. Modelo padrão, conta e permissões de leitura preservados; sem produção, merge, push ou deploy.
