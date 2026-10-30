# Conversa do assistente: foco e envio imediato

O usuário autorizou melhorar a interface existente, usando grandes interfaces de conversa como referência. Esta revisão mantém o escopo de consulta e o modelo Luna já escolhido.

## Direção

Ajustar somente cores e bordas preservaria a poluição atual. Um redesenho completo da navegação do sistema ampliaria demais o escopo. A opção adotada é reorganizar a própria tela: cabeçalho compacto, conversa central legível, compositor baixo e informações secundárias sob demanda.

- Referências públicas consultadas: https://grok.com, https://manus.im e https://docs.openwebui.com/features/chat-conversations/chat-features/. Aplicar foco na entrada/conversa, controles discretos e revelação progressiva. Não copiar marcas nem alegar inspeção de produtos de identidade ambígua como “mausbot”.
- Remover faixa permanente de configuração/conexão. A conexão própria fica em controle compacto no cabeçalho, com permissões e desconexão dentro de painel acessível por clique. Falhas e necessidade de reconectar continuam identificáveis. Não alterar escopos ou lógica de autorização.
- Substituir a sequência de chips por um único “Detalhes” recolhido por resposta. Preservar evidências e diagnósticos para investigação. Copiar permanece acessível por ícone com nome e feedback.
- Aumentar legibilidade, reduzir bordas e avisos repetidos. Compositor e conversa usam a mesma coluna, com altura responsiva e rolagem na conversa. Cabeçalho inclui acesso ao menu geral quando recolhido.
- No envio, mover o texto imediatamente para a conversa e limpar o compositor. Permitir rascunhar a próxima mensagem enquanto aguarda, sem permitir envio simultâneo. Sucesso não apaga esse novo rascunho. Falha restaura o texto original se o campo ainda estiver vazio, preservando idempotência da repetição.

## Validação

Regressões de estado assíncrono em happy-dom: campo vazio durante requisição pendente, próximo rascunho preservado, restauração e repetição sem duplicar operação. Verificar conexão compacta e evidências recolhidas. Conferir TypeScript, suíte do assistente e navegador em desktop/celular, claro/escuro, envio pendente, histórico e detalhes. Nenhuma mudança comercial no Bling.

## Referência local e recuperação

O usuário forneceu acesso ao OpenBot Truth local. A interface principal foi inspecionada pela sessão Electron existente em modo de leitura, junto dos componentes de mensagem. A referência concreta orientou respostas sem avatar/moldura, tipografia mais legível, atividade condensada e compositor baixo. Nenhum código ou estado do OpenBot foi alterado.

Se uma resposta não concluir enquanto há um novo rascunho, manter a pergunta anterior visível com “Tentar novamente”. Repetir a operação original sem sobrescrever o novo texto e mantendo o requestId quando já criado. Falhas na criação inicial da conversa também permitem repetição.

## Resultado da validação

- Teste real autenticado com GPT-6 Luna: SKU QBL encontrado no Bling pelo nome e preço de R$ 30,99. Campo vazio durante espera; próximo rascunho preservado após a resposta. Duas consultas reais de leitura, nenhuma mudança comercial.
- Playwright: conexão compacta abre/fecha com Escape, detalhes recolhidos, histórico, painel de planilhas e recuperação de falha controlada com mesmo requestId e sem duplicação visual.
- Conferência visual em 390×844, 768×1024 e 1512×982, temas claro e escuro, sem rolagem horizontal ou compositor abaixo da janela; nenhum erro JavaScript nessas execuções.
- Revisão independente corrigiu nome acessível do estado da conexão; nova revisão do ciclo de falha/repetição sem problemas pendentes.
- Capturas e scripts de QA ficam em `.superpowers/local-preview`, ignorados pelo Git. Dados de sessão e configuração não integram o commit.
- Verificação final: 404 testes do assistente aprovados, 7 testes pagos opcionais não executados; TypeScript e `git diff --check` concluídos sem erros.
