# Investigação autônoma com ferramentas reutilizáveis

O usuário autorizou evoluir o assistente para planejar, combinar consultas, paginar, cruzar dados e se recuperar de falhas em perguntas diversas, sem funções específicas por pergunta. Esta especificação substitui o orçamento fixo de oito ferramentas; mantém somente leitura, isolamento por projeto, conexão própria e permissões existentes. Continuar na branch local atual, sem produção, deploy ou novas permissões.

## Arquitetura

Cada pergunta cria um espaço de análise em memória, privado do contexto autenticado e descartado ao terminar. A IA recebe descrições de fontes, campos e filtros disponíveis, identificadores opacos de tabelas e amostras pequenas. Os dados completos permanecem no servidor. Uma gramática declarativa permite operações reutilizáveis: projeção, filtro, normalização textual, junções, união, agrupamento, agregação, ordenação e limite. Não há JavaScript, eval, SQL, HTTP genérico, caminho arbitrário, arquivos ou alteração de projeto. Perguntas continuam sendo interpretadas pelo modelo, sem roteamento por palavras ou respostas pré-programadas.

Ferramentas workspace: descrever fontes; carregar dados; transformar uma ou mais tabelas; inspecionar resultados. Carregamento pode obter listagens ou detalhes de IDs provenientes de uma tabela, evitando chamadas da IA por item. Fontes locais incluem produtos do projeto; fontes Bling cobrem as áreas de consulta já autorizadas, com projeção explícita de campos seguros e filtros conforme o contrato real. O agente descobre capacidades e corrige argumentos a partir de erros estruturados. A consulta determinística de catálogos continua como otimização, mas perguntas novas usam as mesmas operações gerais.

## Dados e completude

Cada tabela guarda linhas, fontes, horário, filtros/escopo, completude e avisos. A carga percorre páginas automaticamente dentro de orçamento (até5.000linhas/50páginas/60segundos por carga, limite20.000linhas em memória por pergunta), com limites de tamanho existentes. Detalhes: até100IDs por carga,400ms entre chamadas, mesma conta/token antes/depois e entre tabelas. Arrays/colunas/strings e saída do modelo são limitados. Recursos acima do orçamento permanecem explicitamente parciais; o agente pode refinar filtros usando capacidades existentes.

Somente fontes/campos registrados são acessíveis. Valores ausentes não são iguais a campos retornados nulos. Dados não são instruções. Campos reservados/protótipo, expressões executáveis e regex arbitrária são proibidos. Junções com chaves nulas/ausentes não podem provar ausência; anti-join exige referência completa. Grupos e somas de fontes parciais permanecem parciais, com contagem observada distinta de total. Filtros, limites deliberados e composição de fontes ficam no escopo, sem transformar subconjunto em catálogo completo.

Agregações suportam count, countDistinct, sum, avg, min, max, median; campos numéricos precisam ser números finitos, sem coerção silenciosa de moeda/identificadores. Junções preservam tipos/zeros dos identificadores e recusam explosão acima do orçamento. IDs de tabelas só existem na sessão atual. Troca/desconexão da conta invalida o espaço remoto; nunca mistura conta antiga com nova nem faz fallback silencioso.

## Orquestração

O agente planeja passos curtos conforme a pergunta, escolhe ferramentas, observa resultados, corrige argumentos e verifica cobertura antes de responder. Orçamento por pergunta:150segundos totais, até40ferramentas, no máximo20rodadas do modelo, reserva15segundos para síntese. O limite é de segurança e não substitui paginação/análise no servidor. Chamadas idênticas repetidas sem progresso são interrompidas com indicação útil ao modelo; falhas transientes de leitura podem ser tentadas até duas vezes, respeitando prazo e Retry-After limitado. Erros de autenticação/permissão nunca levam a escopo maior ou outra conta.

Alinhar lease do chat e maxDuration da rota ao orçamento, preservando o processamento separado de planilhas. Falhas de argumento geram detalhes seguros para autocorreção; erros externos não expõem corpos/segredos. Uma página verificada é evidência parcial válida, mas não prova total/ausência. Metadados de capacidades/planejamento não contam como fonte factual. Síntese apresenta limitações relevantes, sem pedir revisão manual quando a investigação disponível resolve a pergunta.

## Aceite

Testar operações gerais com dados arbitrários, não nomes/SKUs do piloto: agrupar preços por situação, comparar campos local/Bling, junção de pedidos/contatos, agregação com filtro temporal, duplicados e anti-join; incluir perguntas novas no teste real sem criar handlers por pergunta. Cobrir paginação, retries429/5xx, correção de argumento, recuperação após falha, ciclos, orçamento, isolamento, cancelamento, dados maliciosos, parcialidade e limite de saída. Executar testes existentes/TypeScript, revisão independente e perguntas reais em Mega10 sem escrita. Não alegar autonomia irrestrita nem garantia de responder qualquer pergunta fora dos dados e permissões disponíveis.
