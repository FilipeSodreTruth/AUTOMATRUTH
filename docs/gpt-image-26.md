# GPT Image 2.6 — configuração de imagens

Fontes oficiais consultadas em 06/11/2026:

- https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst
- https://developers.openai.com/api/docs/models/gpt-image-2.6-flare
- https://developers.openai.com/api/docs/guides/image-generation
- https://developers.openai.com/api/reference/resources/images/methods/edit

## Migração

O padrão da API paga passa de `gpt-image-2.5-sunburst` para `gpt-image-2.6-sunburst`, mantendo `quality=medium`, PNG 1024×1024, referências originais, correções com múltiplas referências e revisão humana. Configurações explícitas de modelo/qualidade continuam prevalecendo. Flare pode ser configurado explicitamente; não é fallback silencioso do Sunburst.

Os novos controles opcionais `OPENAI_IMAGE_COMPLEXITY_TEXT` e `OPENAI_IMAGE_COMPLEXITY_PHOTO` aceitam `low`, `medium` e `high`. São independentes de quality. Vazio omite o campo e usa o default oficial `high`. Maior complexity pode aumentar latência e alterações indesejadas; use `low` em correções focadas e compare resultados antes de mudar um fluxo inteiro. O parâmetro só é enviado aos modelos 2.6 suportados.

O robô local do Codex e a distribuição dos slots por motor permanecem iguais. Seu gerador interno não expõe seletor de modelo GPT Image; trocar o modelo de raciocínio do Codex não seleciona GPT Image 2.6.

## Publicação no worker

Se o EasyPanel já tiver modelos explícitos, somente publicar código não os altera. Atualize no serviço do worker:

```
OPENAI_IMAGE_MODEL_TEXT=gpt-image-2.6-sunburst
OPENAI_IMAGE_MODEL_PHOTO=gpt-image-2.6-sunburst
OPENAI_IMAGE_QUALITY_TEXT=medium
OPENAI_IMAGE_QUALITY_PHOTO=medium
```

Depois reinicie o worker. Campos de complexity podem ficar vazios. Reversão: restaurar as variáveis anteriores e reiniciar. Fotos já geradas e aprovadas não são regeneradas por esta migração.

## Custos

A calculadora oficial para GPT Image 2.6 em 1024×1024 usa 823/1449/1756/3122/7024 tokens de output em low/medium/high/xhigh/max. A US$30/M tokens, o output medium é US$0,04347, excluindo entrada. Esse custo é maior que a estimativa antiga de medium do 2.5; não presumir a mesma economia.

A contabilidade do 2.6 usa US$5/M para texto de entrada, US$8/M para imagens de entrada e US$30/M para output. Quando a resposta separa `input_tokens_details`, calcula por modalidade; sem separação, assume todo o input como imagem (estimativa conservadora). A estimativa fixa inclui uma referência aproximada de US$0,012; múltiplas referências devem ser conferidas pelos tokens reais. Tarifas calibradas históricas do 2/2.5 não são reescritas.

Acesso ao Sunburst 2.6 foi confirmado pela chave existente em GET /v1/models/gpt-image-2.6-sunburst (HTTP 200). Contrato de requisição e contabilidade foram testados com respostas simuladas. Isso não substitui uma comparação visual de gerações reais; nenhuma chamada paga de geração foi executada durante a migração.
