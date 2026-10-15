# Custo atual do cadastro na precificação

O custo atualizado no cadastro deve aparecer nos três marketplaces, nas simulações e no download da planilha. Hoje o card decidido lê o custo congelado na última rodada. No Super Compra, uma tentativa sem custo mantém 27 produtos com custo zero mesmo depois da atualização cadastral.

Ler o custo atual de `ProductReview.cost`, ou o custo do JSON cadastral nos dados legados anteriores à coluna. Preservar o valor da rodada apenas para resultados avulsos ou objetos parciais antigos sem fonte cadastral disponível. Custo explicitamente limpo (coluna nula e JSON sem custo) ou zero no cadastro prevalece sobre o histórico. Uma função pura compõe a leitura atual sem escrever no banco; o histórico permanece intacto. Lucro e margem dos cenários são recalculados com os recebíveis e encargos existentes, sem alterar taxas, frete ou preço de venda.

Tentativas com o erro específico de falta de custo, sem preço e sem custo, voltam a aparecer como aguardando precificação, com os dados atuais. Resultados manuais com preço continuam válidos mesmo sem custo. Falhas de cotação no modo manual continuam visíveis, inclusive sem custo. A página avisa quando o custo mudou e orienta gerar outro preço para perseguir a margem desejada; não ocorre publicação automática.

Simular e confirmar categoria usam o custo atual. Ao confirmar categoria, salvar o custo efetivamente utilizado na nova cotação. Exportar lê o cadastro atual para que lucro/margem e sugestão da planilha acompanhem a mudança.

Testar os três painéis, recuperação de tentativa sem custo, custos alterados e limpos, simulação, confirmação de categoria, cenários e XLSX. Sem migrações ou mutações operacionais de dados. PR contra `main`, em worktree isolado, sem incluir alterações locais de outros trabalhos.
