# Interpretação das contagens do assistente

Escopo aprovado: interpretar a pergunta, consultar os recortes necessários e reconciliar diferenças com evidências. Excluídos são consultáveis; não há mudança nas permissões de escrita.

## Decisão

Uma regra de prompt isolada não fornece os dados necessários para explicar divergências. A ferramenta de contagem passará a entregar o total solicitado e um contexto por situação (últimos incluídos, excluídos e todos os estados), sempre mantendo o mesmo tipo de cadastro. Cada recorte terá sua própria completude e horário. Uma falha complementar não invalida uma contagem principal verificada, nem pode virar zero. As consultas são sequenciais, limitadas no tempo e somente leitura; não representam uma fotografia atômica.

O agente poderá escolher filtros de acordo com a intenção. Deve explicar divergências consultando os dois lados, sem aceitar cegamente o histórico ou o usuário; distinguir produto pai de variação, local de remoto, situação de tipo. Uma diferença numérica só pode ser atribuída aos excluídos quando os recortes medidos sustentarem essa explicação.

## Execução

- [x] Reproduzir com teste: uma consulta ampla deve retornar seu total e os recortes atual/excluído, inclusive com números diferentes de 44/50.
- [x] Implementar contexto de contagem com orçamento compartilhado e falhas parciais explícitas; integrar no registro MCP.
- [x] Substituir instruções restritivas por orientação de investigação, preservando padrão conhecido quando não há intenção específica.
- [x] Testar recortes inconsistentes, falha complementar, interrupção e manutenção do tipo escolhido.
- [x] Executar conversas com o modelo real do OpenRouter e dados controlados via MCP; testar pergunta genérica, excluídos, divergência e variações. Separar esse teste pago dos testes normais.
- [x] Executar testes do assistente e TypeScript; registrar resultados e limitações do teste real.

## Validação

127 testes normais do assistente passaram; TypeScript sem erros. Sete cenários com DeepSeek V4.1 Flash no OpenRouter passaram via MCP e ferramentas reais, com ERP e autorização controlados: pergunta geral, inclusão de excluídos, contestação, tipos/variações, ativos simples, falha complementar e contagens inconsistentes. O catálogo de avaliação usa 71 produtos atuais e 9 excluídos, não os números do caso Mega10. Inclui registros de outros tipos para não permitir deduzir variações pela diferença entre todos os tipos e produtos.

A avaliação revelou e reproduziu outra falha: um lote de mais de oito ferramentas era descartado inteiro, sem executar consulta alguma. A correção executa até o orçamento, devolve respostas explícitas para ferramentas não executadas e permite uma síntese final sem novas ferramentas. O teste dessa regressão falhou antes da correção e passou depois. Revisão independente não encontrou problemas importantes no contador contextual nem no controle de orçamento.

As verificações humanas também revisaram o uso indevido de “ativos” para Últimos incluídos e somas que misturavam todos os estados com excluídos. O prompt exige medir o estado/tipo pertinente e conferir as parcelas no mesmo escopo. Esses cenários continuam como avaliações optativas, pois testes determinísticos sozinhos não medem a interpretação do modelo.

O acesso temporário da Mega10 expirou em 29/10/2026 às 16h33 de Brasília. A fonte foi consultada em transação somente leitura e não tinha um acesso mais recente válido. Não foi renovado o refresh token da produção. Portanto esta rodada valida o modelo real com dados controlados, não uma nova leitura da conta Mega10; o teste nessa conta depende de renovar a conexão de consulta local.
