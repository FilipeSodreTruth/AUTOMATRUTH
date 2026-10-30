# Comparação autônoma de SKUs do projeto com Bling

Correção do comportamento solicitado pelo usuário: perguntar quais produtos do AutomaTruth não estão no Bling deve produzir comparação direta, sem planilha nem conferência manual. Escopo já autorizado: consultas internas, sem escrita em dados de negócio.

## Causa confirmada

Na pergunta real de 30/10/2026, o agente consumiu oito ferramentas: resumo, duas contagens (uma inválida), listagem local, listagem remota cortada por tamanho e três buscas individuais. As fontes estavam acessíveis; faltava uma operação que comparasse os identificadores sem enviar os catálogos inteiros à IA.

## Decisão

Adicionar `compare_project_catalog` ao MCP interno. Sem argumentos obrigatórios: projeto/conta vêm da sessão e conexão configurada. O agente escolhe a ferramenta para perguntas de itens faltantes/divergências entre os dois catálogos, sem contar linhas nem pesquisar cada SKU separadamente. Aumentar indiscriminadamente limite de ferramentas ou carregar todo catálogo na IA não resolve a causa.

No servidor, selecionar somente ID/nome/SKU dos produtos locais deste projeto (limite 2.000 mais sentinela). Preservar zeros e caixa no SKU; trim de espaços externos documentado. Consultar em lotes de até 100 SKUs únicos pela API própria existente, `codigos[]`, tipo T (inclui pais/filhas), critério 5 (inclui excluídos). Paginar internamente até página curta/limite, validando formato, IDs, correspondência exata ao filtro, duplicação de páginas e situações A/I/E. Nenhuma chamada por SKU. Ritmo mínimo de 400ms entre requisições, limite de 50 páginas/requisições e prazo total de 40 segundos respeitando sinal externo. Conta/credencial deve permanecer a mesma durante a comparação; mudança/desconexão invalida a apuração, sem fallback.

Projetos acima do limite, SKUs inválidos/vazios, respostas parciais, ID repetido, filtro ignorado, situação desconhecida, falha/timeouts e mudança da conta não podem virar ausência confirmada. Usar grupos: presentes (ativos/inativos), somente excluídos, ausentes confirmados, ambíguos e não verificados. Duplicados locais são informados sem confundir com quantidade de SKUs distintos. Um SKU com múltiplos cadastros remotos é ambíguo; mesmo SKU presente e excluído pode ser apresentado como presente com observação, com política explícita e testes.

Resposta estruturada compacta: origem/conta, horário, método, escopo, total local, SKUs únicos, contagens por grupo, conclusão completa/incompleta e listas de exceções limitadas (50 itens por grupo e tamanho textual dos campos limitado). Incluir indicação de lista truncada mantendo contagens exatas se a comparação terminou. Não enviar descrições, imagens, preços, tokens ou catálogo completo à IA. Quando parcialmente verificado, deixar itens não consultados em não verificados e permitir conclusões somente das partes completas.

## Validação

TDD com catálogos de mais de oito SKUs (inclui 45 e paginação acima de 100), zeros à esquerda, variações, excluídos, duplicados, vazios, respostas excessivas/filtragem ignorada, paginação repetida, erro de lote, timeout e troca de conta. Testar que a ferramenta fica disponível e prompt orienta seu uso para comparar projeto/Bling sem planilha. Repetir pergunta real no chat com modelo e Mega10, validar resultado contra ferramenta determinística. Não prometer resultado antes de medir. Suíte do assistente, TypeScript e revisão independente, servidor local e branch preservados.
