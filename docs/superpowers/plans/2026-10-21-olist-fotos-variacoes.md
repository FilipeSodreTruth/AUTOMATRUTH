# Fotos das variações na exportação Olist

Correção autorizada após diagnóstico da New Store: o pai A e a variação A1 chegaram sem anexos, embora A1 tenha cinco fotos aprovadas. Os pais N/O chegaram com seis anexos; não há falha geral de hospedagem.

## Desenho

Preservar o payload oficial de produtos e transportar os links das variações separadamente. O builder usa a seleção existente (fotos próprias, senão aprovadas). Após criar/atualizar o produto, consultar suas variações e sincronizar imagens pelo endpoint `/produtos/{idVariacao}/anexos`, somente quando houver um SKU exato e único. Nunca escolher por posição/grade para fotos, copiar fotos entre produtos ou apagar anexos quando não houver links. Falhas geram aviso visível, sem desfazer a criação do produto; o modo pular não altera fotos.

## Execução e validação

1. Reproduzir com testes que falham: fotos próprias/aprovadas por variação; criação e atualização; correspondência por SKU, ambiguidade/ausência, falha parcial e ausência de links.
2. Alterar `lib/olist-api-export.ts`, `lib/olist-products.ts` e `app/api/export/olist-api/route.ts` para transportar e sincronizar as fotos. Manter contratos anteriores quando nenhuma variação tiver links.
3. Executar testes Olist, TypeScript e build; pedir revisão independente da alteração. Preparar a correção para revisão sem escrever nos cadastros reais do ERP durante os testes.

Alternativas descartadas: enviar anexos inline é ignorado pelo ERP; copiar fotos da variação para o pai mistura identidades e não resolve as fotos individuais.

## Resultado

- Seleção por SKU exato e único implementada para criação e atualização. SKUs repetidos no app também bloqueiam as fotos quando só uma das linhas tem links.
- A tela passou a exibir `warning`, que antes era ignorado; uma falha nas fotos não aumenta a contagem de cadastros com erro nem interrompe o próximo produto.
- Regressões observadas falhando antes das correções; 285 arquivos / 2.978 testes passaram. Build de produção aprovado com banco fictício. Revisão independente concluída sem pendências.
- Correção aplicada também no localhost. Nenhum cadastro ou foto foi alterado no ERP durante a implementação. Produtos existentes recebem fotos ao reexportar após o deploy.
