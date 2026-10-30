# Guia de conexão Bling do assistente

> Execução: seguir executing-plans no workspace isolado existente.

**Objetivo:** permitir que operadores criem o app de consulta sem conceder escrita.

**Desenho aprovado e ajustado após teste local:** botão junto à conexão abre o guia em modal amplo, com cabeçalho/fechamento fixos e conteúdo rolável. Explicar os dois apps, criar aplicativo privado no Bling, copiar o callback do domínio atual, selecionar as permissões aceitas e cadastrar credenciais. Sem mudanças nas permissões, tokens ou conexão de cadastro.

**Arquitetura:** componente client separado `BlingSetupGuide`, importado por `OfficialBlingConnection`. Reutilizar `READONLY_BLING_SCOPES` para apresentar os nomes/IDs permitidos. Callback é a origem da página mais `/api/assistant/bling-readonly/callback`, como o fluxo OAuth existente; não usar localhost fixo. Linkar documentação oficial e explicar que alterar escopos exige reconectar.

**Restrições:** nenhum pacote novo, migration, chamada paga ou modificação no Bling. Manter formulário e isolamento de conexões existentes. Conteúdo humano não exige testes de frases literais.

## Tarefa única: guia na conexão

- [x] Escrever teste de interação em `tests/assistant-bling-connection-ui.test.ts`: callback HTTPS da página deve ser o valor copiado; clipboard recusado deve oferecer seleção manual sem quebrar o formulário.
- [x] Executar testes e observar falha antes da implementação.
- [x] Criar `components/assistant/BlingSetupGuide.tsx` com passos, comparação dos dois apps, callback copiável com feedback e lista de consulta. Importar após os acessos em `OfficialBlingConnection.tsx`.
- [x] Estilizar em `official-bling-connection.module.css` usando cores existentes, quebra de URL e foco visível; manter conteúdo dentro do popover rolável.
- [x] Executar testes da UI e da conexão readonly, TypeScript e conferir em navegador desktop/mobile sem usar credenciais de produção.
- [x] Revisar diff, registrar validação e preparar PR separado.

## Validação

- 44 testes focados de UI, autorização e rotas passaram.
- Suíte completa: 3.533 testes passaram; 26 opcionais não executados (incluindo os 15 de banco que exigem variável explícita).
- `tsc --noEmit`: aprovado.
- Build de produção isolado: aprovado; sem mudança no servidor local ou no ambiente de produção.
- Chrome local, 1280×900 e 390×844: guia acessível, 17 escopos, callback local correto, largura da página igual à viewport e nenhum erro JavaScript. Nenhuma chamada de IA ou mudança no Bling.
- Revisão independente: nenhum problema impeditivo identificado.
- Fonte dos passos do Bling: https://developer.bling.com.br/aplicativos (consultada em 30/10/2026).

## Ajuste de leitura em modal

- Modal nativo em portal no body, largura 800px no desktop e 370px em viewport de 390px. Bloqueia rolagem do fundo, mantém foco no modal e restaura ao fechar. Escape fecha apenas o guia; a conexão permanece aberta.
- Chrome real: abertura, Escape, foco restaurado, conteúdo rolável, fechamento pelo rodapé, desktop/mobile e ausência de erros JavaScript conferidos.
- 48 testes de UI, acesso à página e autenticação/rotas readonly aprovados; TypeScript aprovado.
- Sem projeto ativo, a página agora oferece a seleção do projeto em vez de redirecionar silenciosamente.
