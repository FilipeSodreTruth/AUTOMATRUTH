# Polimento da conversa — plano

**Objetivo:** corrigir o envio e reduzir ruído visual da tela existente, conforme a especificação de 30/10.
**Arquitetura:** manter hook e APIs; ajustar ciclo do rascunho, reorganizar apresentação e estilos. Sem dependências novas e sem alterações nas ferramentas de consulta.

1. [x] Adicionar regressões no componente real com transporte pendente/controlado. Observar falha do campo não limpo. Corrigir `useProjectAssistant.ts`: limpar ao enviar; não limpar no sucesso; restaurar condicionalmente no erro. Testar rascunho novo e requestId preservado.
2. [x] Adicionar apresentação compacta opcional de `OfficialBlingConnection.tsx`, preservando configuração, permissões e avisos. Reorganizar `ProjectAssistant.tsx` e CSS, incluindo navegação, carregamento, foco, compositor e adaptação móvel. Exibir Luna corretamente no servidor.
3. [x] Recolher evidências em `AssistantMessageContent.tsx` atrás de “Detalhes”; adaptar testes para abrir os detalhes antes de verificar conteúdo. Não descartar registros.
4. [x] Executar testes do assistente, TypeScript e `git diff --check`. Validar visual e interação por Playwright com transporte controlado para estados pendentes/erro, além de consulta real autenticada. Registrar resultados.
