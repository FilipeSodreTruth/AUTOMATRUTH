# Painel conciso de custos do assistente

Pedido: reduzir a quantidade de informação exibida no painel administrativo.

- Resumo inicial: gasto confirmado no dia, valor em conferência e perguntas.
- Tabelas principais: pessoa/projeto, gasto e perguntas. Reservas por pessoa/projeto aparecem somente quando existem valores pendentes.
- Configuração de orçamento, cotas e pausa permanece em “Limites de uso”, recolhido inicialmente.
- Modelos, chamadas, tokens, horários, códigos de falha e contexto do registro permanecem em “Detalhes técnicos”, recolhido inicialmente.
- Alertas reais preservam descrição e ação; a seção vazia não aparece.
- Sem mudanças em cálculos, autorização, banco, políticas ou chamadas ao provedor. Valores em conferência não são tratados como gasto confirmado ou orçamento disponível.

Validação: TypeScript e 12 testes de relatório/admin/alertas aprovados; revisão independente sem problemas impeditivos. Chrome local desktop/mobile sem erros JavaScript e sem transbordamento horizontal; configuração acessível ao expandir. Sem salvamento de políticas durante a conferência visual.
