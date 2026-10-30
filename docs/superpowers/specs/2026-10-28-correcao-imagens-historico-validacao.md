# Correção de imagens — validação e publicação

## Comportamento

A correção edita a imagem atual, usando a referência opcional escolhida do mesmo produto e as fotos originais com papéis explícitos. Os pedidos se acumulam somente naquela foto, em ordem cronológica; em conflito, prevalece o mais recente. A interface apresenta pedido, Corrigir/Cancelar e referência opcional em Mais opções.

Cada versão preserva arquivo, prompt, referências e pedidos efetivamente usados. O histórico permite comparar e restaurar para revisão humana. Falhas preservam a foto e o rascunho. Gerações têm identificador exclusivo, operações concorrentes usam comparação de estado e entregas antigas são recusadas.

Os defaults da API paga e o exemplo de ambiente usam `gpt-image-2.5-sunburst` / medium para todos os papéis. Overrides explícitos do servidor continuam válidos e precisam ser alinhados na publicação. A distribuição dos motores não muda: no conjunto Roupa, os slots pagos são 2 e 4; os demais continuam no robô Codex, cujo gerador interno não expõe seletor de Sunburst na versão inspecionada.

## Integração com a main

O PR parte da main atual e exclui o snapshot de alterações locais anteriores. Preserva a troca/cancelamento de referência e de ideia já integrada: o token de cancelamento usa a versão atualizada da linha, enquanto o identificador da geração protege a entrega. Uma troca de fonte arquiva a foto anterior e reinicia seus pedidos; uma correção da mesma foto mantém sua sequência. Upload cancelado descarta apenas o arquivo novo, nunca as versões arquivadas.

## Validação final da branch do PR

- Suíte completa: **3083 testes passaram**, 4 testes de PostgreSQL opt-in pulados, em 298 arquivos.
- Integração PostgreSQL: **4 testes passaram** em banco local exclusivo, separado da prévia. Cobrem claims concorrentes, token de cancelamento correspondente à linha persistida, ciclo corrigir/entregar/falhar/restaurar, nova ideia sem herdar pedidos e entregas concorrentes.
- TypeScript e build de produção passaram com a configuração normal do projeto, sem exclusões temporárias.
- Revisão independente sem pendências Critical/Important. O caso de herança de pedidos após trocar de ideia foi corrigido com teste de regressão.
- Nenhuma migration ou publicação executada em produção. O localhost de prévia permanece ativo.

### Teste visual real com Sunburst

Três chamadas reais foram concluídas no projeto local de teste usando `gpt-image-2.5-sunburst` / medium:

1. Corrigir o recorte das costas usando Avaliações como referência: recorte oval aplicado na vista principal e no detalhe.
2. Ajustar as pernas sem repetir o pedido sobre as costas: pernas mais justas e recorte anterior preservado.
3. Na imagem ambientada, trocar somente “MÚLTIPLOS MOMENTOS” por “PARA TODA A ROTINA”: título alterado, textos e composição visualmente preservados na amostra.

Asserções sobre os registros locais confirmaram modelo, base da segunda edição igual à primeira saída, referência anterior mantida, pedidos em ordem, ausência de propagação para outra foto, 16 outras imagens e seus históricos intactos. As saídas continuam pendentes de revisão humana. Custo estimado destas três chamadas: US$ 0,11566914.

A inspeção visual não garante obediência universal nem preservação idêntica de pixels. Evidências locais não versionadas em `output/validacao-sunburst-20261029/`: antes/depois, snapshots com prompts/referências, logs, resumo JSON e comparação HTML.

## Publicação

1. Drenar ou pausar o worker e robôs antigos antes da troca.
2. Revisar migrations pendentes e aplicar a migration aditiva `20261028150000_image_correction_history`. Não usar reset, migrate dev ou db push em produção; migrate deploy só depois de revisar o conjunto de pendências.
3. Publicar app e worker com o Prisma Client atualizado. Configurar `OPENAI_IMAGE_MODEL_TEXT=gpt-image-2.5-sunburst` e `OPENAI_IMAGE_MODEL_PHOTO=gpt-image-2.5-sunburst` no worker.
4. Atualizar/reabrir o robô local para baixar o protocolo de edição e cancelamento e o módulo `image-edit-context.mjs`. Robôs antigos não reivindicam gerações no novo protocolo.
5. Revisar uma correção real antes de aprovar. Restaurar histórico e receber uma nova versão nunca aprovam automaticamente a imagem.
