# Seleção manual de anúncios na varredura

Ao expandir um produto em Oportunidades, o operador pode marcar/desmarcar os anúncios usados na comparação. Os anúncios excluídos permanecem visíveis e podem voltar à seleção. Uma ação para usar somente um anúncio evita desmarcar dezenas de cards. A seleção inicial corresponde à faixa automática já calculada.

Cada alteração salva os IDs selecionados no projeto e recalcula automaticamente mínimo, mediana, máximo, diferença para o mercado e vereditos dos quatro cenários daquele produto. Os preços-alvo e cotações oficiais já gravados são preservados: a escolha de concorrentes não altera custo, imposto, comissão, frete ou margem desejada. Mudanças nesses parâmetros exigem o recálculo normal antes de editar a seleção.

A seleção manual usa exatamente os anúncios escolhidos, inclusive quando o operador confirma um anúncio que o filtro automático rejeitou. Um anúncio é suficiente, com aviso de amostra pequena; zero anúncios gera ausência de comparação. Os produtos sem revisão manual mantêm o ranking automático e o mínimo de cinco anúncios para emitir veredito.

Persistência usa included, reviewedAt e reviewedByEmail existentes em SourcingComparable. Sem migração. Uma transação salva seleção e snapshot do resultado juntos, com uma revisão do snapshot enviado pela tela e controle otimista sobre updatedAt do lote. Revisões desatualizadas recebem 409 antes de gravar, incluindo mudanças realizadas em outra aba antes do pedido. O recálculo completo também verifica essa versão para não sobrescrever uma seleção concorrente. Acesso restrito a usuários internos com acesso ao projeto e à rodada market_scan. O fluxo auditável de catalog_opportunity mantém sua autorização própria.

A tela informa salvamento/erro, preserva escolhas visíveis e bloqueia exportação enquanto há uma alteração em andamento. Snapshot, resumo e CSV refletem o mesmo conjunto selecionado. Novas coletas preservam as decisões; os recálculos e a simulação respeitam a seleção salva.

Validação: testes de cálculo manual com 0/1/vários anúncios, re inclusão e seleção além do top10; persistência e autorização da API; conflito de versão; interação e falha da tela; CSV consistente; suíte focada e TypeScript. Sem consultar contas reais do Mercado Livre ou modificar seleções reais para testar.

Recalcular a rodada com seleção manual vazia mantém a ausência de comparação, mas cota os custos atuais e preserva os preços-alvo dos cenários para permitir selecionar novamente. Essa regra não altera o bloqueio automático de catálogos sem concorrentes.
