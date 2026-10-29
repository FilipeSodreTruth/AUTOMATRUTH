# Correção de imagens com histórico

Aprovado pelo usuário em 28/10/2026: editar a foto rejeitada, aceitar outra imagem do conjunto como referência, acumular orientações, resolver conflitos com o brief antigo e preservar versões recuperáveis.

## Contrato

Revisão solicitada em 29/10/2026: cada pedido vale somente para a foto corrigida. Removidos os controles de propagação para o produto e de substituição de pedidos anteriores.

- `ProductImage.correctionHistory`: JSON de pedidos da própria foto, com id, texto, data e referência opcional. Os pedidos se acumulam em ordem cronológica; em conflito, o mais recente prevalece. Não herdar pedidos de outras fotos nem propagar para outras gerações do produto.
- `ProductImage.generationId`: identificador da reivindicação, para impedir entregas antigas de sobrescrever pedidos novos. Reivindicação deve usar comparação atômica; falhas preservam imagem e pedido.
- `ProductImageRevision`: snapshot imutável de imagem, prompt completo, referências enviadas e orientações. Arquivos novos recebem caminho único. Antes da primeira edição, arquivar também a imagem legada. Não reconstruir versões antigas indisponíveis.
- Ao corrigir, a imagem atual é a primeira entrada; a referência selecionada e as fotos originais recebem papéis explícitos. Não reenviar o brief antigo contraditório: o prompt de edição pede preservar o restante e informa que orientações novas prevalecem sobre anteriores.
- API paga continua usando uma referência para primeira geração; edições enviam todas as referências necessárias, sem substituir silenciosamente uma referência obrigatória indisponível.
- Robô recebe contexto fresco no claim e devolve o identificador. Robôs antigos não podem pegar correções sem suporte ao novo contrato.
- Histórico é acessível por produto e imagem, sob as mesmas verificações de acesso. Restaurar cria um estado pendente de revisão e mantém versões. Não aprovar automaticamente.
- Testes reais pagos autorizados no projeto local de teste, sem alterar os registros de produção do Mega10. Migration aditiva preparada; publicação separada da implementação.

## Interface

No campo de correção: pedido e botões Corrigir/Cancelar. Em Mais opções, apenas a seleção opcional de outra foto do conjunto como exemplo de um detalhe. Histórico mostra versões, pedido e referências, permite comparar com a atual e restaurar. Usar os componentes e estilos existentes.

## Modelo de imagem

Decisão final do usuário em 29/10/2026: usar `gpt-image-2.5-sunburst` em todas as fotos e correções. Defaults da API paga padronizados para os seis slots, incluindo especificações, avaliações e fotografias. As variáveis explícitas de texto e foto precisam estar alinhadas ao Sunburst no rollout. Esta decisão substitui o pedido intermediário de usar GPT Image 2. Clarificação final: Sunburst é obrigatório para as chamadas pagas; o robô Codex pode usar seu gerador disponível. Não mudar a distribuição de motores de cada conjunto.

## Validação

Casos Mega10 como fixtures: pernas justas depois remover faixa; costas de especificações usando avaliações; brief antigo com barra reta não entra no prompt de edição. Testar entrada multipart de múltiplas imagens, referências obrigatórias indisponíveis, falha/retry preservando contexto, claim concorrente, upload antigo recusado, autorização e restauração.
