# Handoff - Precificacao Mercado Livre

Data: 2026-06-10

## Contexto

O projeto e uma aplicacao Next.js/Prisma para curadoria e precificacao de produtos usando dados do Mercado Livre, planilhas e revisao humana.

O foco mais recente foi melhorar a precificacao:

- importar uma planilha simples com produto/custo/preco atual;
- descobrir categoria/taxa do Mercado Livre automaticamente;
- buscar concorrentes;
- permitir revisao manual dos concorrentes corretos;
- recalcular media concorrente e comparacao;
- melhorar o calculo de taxas e custo de frete.

## Estado Atual

Servidor local:

- URL: `http://localhost:3001`
- Comando usado: `PORT=3001 npm run dev`

Banco:

- SQLite em `prisma/dev.db`
- Prisma Client gerado apos a ultima migracao.

Ultima validacao:

- `npx tsc --noEmit` passou.

## Principais Decisoes

### Busca de concorrentes

A API oficial do Mercado Livre tem limitacoes:

- `/products/search` retorna catalogo e pode trazer produtos parecidos por palavras genericas, mas incorretos.
- `/sites/MLB/search` seria melhor para anuncios reais, mas retornou `403 forbidden` mesmo sem OAuth.
- Scraping por servidor tambem cai em bloqueio/suspicious traffic.

Solucao atual:

1. Backend tenta buscar por API oficial:
   - `domain_discovery`;
   - `products/search` com `domain_id`;
   - variacoes automaticas de busca;
   - filtro por similaridade.

2. Fallback gratuito:
   - extensao local de Chrome em `tools/ml-pricing-extension`;
   - abre a busca real do Mercado Livre no navegador do usuario;
   - captura resultados visiveis da pagina;
   - envia para o app como candidatos de concorrencia;
   - usuario aprova manualmente os corretos.

### Revisao de concorrentes

Na pagina de precificacao:

- clique em `Revisar concorrentes (N)`;
- abre um modal em grid;
- marcar os concorrentes corretos;
- clicar em `Salvar e recalcular`;
- o sistema atualiza:
  - `Conc.`;
  - `Media concorrente`;
  - `Comparacao`.

Os concorrentes aprovados entram no calculo da media. Os nao selecionados ficam como `Nao usado`.

### Calculo de preco sugerido

O preco sugerido ainda nao usa automaticamente a media concorrente. Ele representa o preco minimo para cobrir custo/taxas/margem.

Formula atual:

```text
preco sugerido =
(custo + taxa extra fixa + taxa fixa ML + custo frete gratis)
/
(1 - (taxa ML % + imposto % + taxa extra % + margem %) / 100)
```

Melhoria aplicada:

- taxa ML e taxa fixa sao recalculadas iterativamente com `listing_prices`;
- ate 4 iteracoes;
- se a taxa fixa oscilar por faixa de preco, escolhe o maior preco sugerido encontrado, para ser conservador;
- `rawMarketplaceFee` guarda as iteracoes para auditoria.

## Arquivos Importantes

### Precificacao

- `lib/pricing-engine.ts`
  - normalizacao da linha;
  - busca de categoria/catalogo/concorrentes;
  - variacoes automaticas de busca;
  - filtro de similaridade;
  - calculo iterativo de taxa;
  - calculo de preco sugerido.

- `components/PricingImportForm.tsx`
  - formulario de importacao da planilha;
  - campos manuais:
    - `Imposto %`;
    - `Taxa extra fixa`;
    - `Taxa extra %`;
    - `Margem desejada %`;
    - `Custo frete gratis`;
    - `Tipo de anuncio`.

- `components/PricingCompetitorReview.tsx`
  - modal de revisao de concorrentes;
  - busca via navegador;
  - abrir Mercado Livre;
  - selecionar pendentes/todos;
  - salvar e recalcular.

- `app/precificacao/page.tsx`
  - pagina de precificacao;
  - tabela de resultados;
  - carrega ate 30 concorrentes por produto;
  - mostra coluna `Frete`.

- `app/api/pricing/process/route.ts`
  - processa uma linha da planilha;
  - grava `PricingProductResult` e concorrentes.

- `app/api/pricing/competitors/review/route.ts`
  - recebe os IDs aprovados;
  - marca concorrentes como validos/invalidos;
  - recalcula media concorrente e comparacao.

- `app/api/pricing/competitors/browser-search/route.ts`
  - recebe candidatos capturados pela extensao;
  - cria/atualiza concorrentes como pendentes.

### Extensao Chrome

Pasta:

- `tools/ml-pricing-extension`

Arquivos:

- `manifest.json`
- `content.js`
- `background.js`
- `README.md`

Uso:

1. Abrir `chrome://extensions`.
2. Ativar `Modo do desenvolvedor`.
3. Clicar `Carregar sem compactacao`.
4. Selecionar `tools/ml-pricing-extension`.
5. No app, clicar `Abrir ML`.
6. Na pagina do Mercado Livre, clicar `Enviar resultados para precificacao`.
7. Voltar ao app, revisar e recalcular.

Observacao:

- A extensao usa o navegador do usuario para acessar a pagina real do Mercado Livre.
- Isso evita o bloqueio `403` do servidor/n8n.

## Prisma

Modelos relevantes:

- `PricingRun`
- `PricingProductResult`
- `PricingCompetitor`

Migracoes recentes:

- `20260609195609_pricing_runs`
- `20260610105255_pricing_competitor_review`
- `20260610175405_pricing_shipping_cost`

Campo adicionado recentemente:

```prisma
shippingCostAmount Float?
```

## n8n

Webhook de precificacao:

```text
https://n8n-n8n.wflubn.easypanel.host/webhook/ml-pricing-lookup
```

Arquivo local:

- `pricing-workflow.json`

Observacoes:

- O endpoint `/sites/MLB/search` retornou `403`.
- O fluxo atual usa endpoints oficiais que funcionam:
  - `domain_discovery`;
  - `products/search`;
  - `products/{catalog_product_id}/items`;
  - `sites/MLB/listing_prices`.

## Problemas Conhecidos

1. Concorrentes por API oficial podem ser insuficientes.
   - Exemplo: `Acabamento de parede para split 55 mm`.
   - Resolvido parcialmente com extensao Chrome.

2. Preco sugerido nao usa media concorrente.
   - Hoje ele calcula preco minimo com margem.
   - Media concorrente e usada para comparacao, nao para sugestao.

3. Frete gratis ainda e manual.
   - Campo `Custo frete gratis` foi adicionado.
   - Ainda nao busca tarifa de envio automaticamente.

4. Simulador de custos do Mercado Livre exige login.
   - URL testada caiu em login pelo servidor.
   - Melhor aproximacao atual e `listing_prices` iterativo.

## Proximos Passos Recomendados

1. Adicionar estrategia de preco sugerido:
   - `Minimo com margem`;
   - `Acompanhar media concorrente`;
   - `X% abaixo da media`;
   - `Usar menor concorrente aprovado`.

2. Melhorar frete:
   - campo por faixa/peso;
   - tabela manual de frete por peso;
   - opcionalmente captura via extensao se o usuario abrir simulador logado.

3. Melhorar extensao:
   - capturar mais paginas ao rolar;
   - permitir filtrar resultados antes de enviar;
   - mostrar contagem visual de itens capturados.

4. Melhorar auditoria:
   - mostrar no modal/log as iteracoes de taxa;
   - mostrar taxa fixa ML separada da comissao percentual.

5. Exportacao:
   - depois que preco sugerido estiver correto, adicionar exportacao da planilha de precificacao.

## Comandos Uteis

Rodar app:

```bash
PORT=3001 npm run dev
```

Validar TypeScript:

```bash
npx tsc --noEmit
```

Migrar Prisma:

```bash
npx prisma migrate dev --name nome_da_migracao
```

Gerar Prisma Client:

```bash
npx prisma generate
```
