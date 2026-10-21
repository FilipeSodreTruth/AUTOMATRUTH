# Importação com IA Implementation Plan

> **For agentic workers:** executar neste checkout, tarefa por tarefa; a solicitação atual é testar no localhost. Revisão independente no fim pela skill requesting-code-review.

**Goal:** preparar CSV ou texto com GPT-6 Luna e preencher a grade editável antes da importação.

**Architecture:** contrato/validação compartilhados, serviço OpenRouter separado da geração de anúncios, endpoint autenticado e painel de entrada. Reusar parser CSV e grade existentes; propagar preservação de códigos pela rota de importação.

**Tech Stack:** Next.js, React, TypeScript, Vitest, OpenRouter chat/completions com JSON Schema.

## Global Constraints

- Não modificar banco durante preparação ou verificação manual; cadastro só pelo botão Importar.
- 200 linhas tabulares; texto livre 50 produtos; 150.000 caracteres; lotes CSV de 25.
- AI_SPREADSHEET_MODEL tem padrão openai/gpt-6-luna.
- Preservar trabalho anterior do checkout; PR autorizado após os testes locais, sem deploy ou merge.

### Task 1: contrato, parser e serviço

Files: criar lib/ai-spreadsheet-contract.ts, lib/ai-spreadsheet.ts e tests/ai-spreadsheet.test.ts.

- [x] Escrever testes: CSV com vazios e zeros; arquivo original; validação de SKU/pai/custo/números; provedor alterando códigos/omitindo linha/JSON inválido; agrupamento em lotes sem perder pai anterior.
- [x] Rodar Vitest e confirmar falha por funcionalidades ausentes.
- [x] Implementar contrato, prompt baseado no benchmark, JSON Schema, limites, chamadas sem raciocínio, validação e mensagens de erro legíveis.
- [x] Confirmar os testes verdes.

### Task 2: endpoint e persistência de códigos

Files: criar app/api/import/prepare-ai/route.ts, tests/ai-spreadsheet-route.test.ts; modificar app/api/curation/products/process/route.ts com teste de regressão.

- [x] Testar sessão ausente, projeto divergente, entrada inválida, falha do provedor e preservação dos códigos na resposta/preparação.
- [x] Implementar POST com projeto e exclusão de chamadas simultâneas pelo mesmo usuário; sem escrita no banco.
- [x] Propagar preserveSkus explicitamente no fluxo existente para prévias de IA; recusar projeto divergente antes de cadastrar.
- [x] Rodar testes das duas rotas.

### Task 3: painel e grade

Files: criar components/AiSpreadsheetImport.tsx; modificar SpreadsheetImportForm.tsx, SpreadsheetGrid.tsx; criar tests/ai-spreadsheet-ui.test.ts.

- [x] Testar abertura, colar texto, preencher a grade, mostrar avisos, erro mantendo dados e habilitar importação somente depois de corrigir SKU/pai.
- [x] Integrar painel, estado de preparação, validação da grade e preservação de códigos na importação.
- [x] Exibir SKU do pai ao lado de SKU; manter colagem alinhada às colunas visíveis.
- [x] Testes verdes e nenhuma chamada de cadastro ao preparar.

### Task 4: localhost e revisão

- [x] Configuração de exemplo e nota de uso; comparar TypeScript com baseline.
- [x] Rodar testes novos e regressões de planilha/importação.
- [x] Iniciar localhost:3000 e usar sessão existente para preparar CSV e texto com chamadas reais.
- [x] Solicitar revisão independente e corrigir achados importantes; verificar novamente o fluxo afetado.
- [x] Deixar página pronta para o usuário testar e informar o endereço.

## Evidências

- 33 testes específicos da funcionalidade e 24 regressões de planilha/importação passaram.
- Navegador em localhost: CSV de exemplo preparou 7 produtos com custos/vínculos; texto preparou pai, variação e produto simples preservando zeros, hífens, EAN e custo 0.125.
- Alternância grade/texto preservou o pai. Pai apagado bloqueou importação; correção habilitou novamente. Nenhum produto cadastrado nos testes de navegador.
- A tabela de construção fornecida pelo usuário preparou 10 produtos preservando bitolas, descrição multilinha, zeros e medidas; custo ausente ficou vazio com aviso.
- Na branch isolada do PR, TypeScript e suíte completa passaram: 283 arquivos e 2.965 testes. As falhas dos trabalhos antigos do checkout local não integram esta branch.
- Revisão independente final aprovou o escopo após corrigir cinco achados com regressões.
- Localhost em execução, com o fluxo testado pelo usuário antes da abertura do PR.

- Revisão do PR reproduziu e corrigiu perda do vínculo manual ao editar uma planilha antiga no modo texto; teste de regressão confirma o agrupamento após a edição.
