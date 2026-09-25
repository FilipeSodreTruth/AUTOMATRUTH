# Central Visual de Curadoria Mercado Livre

Aplicacao interna em Next.js para revisar produtos vindos do n8n antes de usar dados do Mercado Livre, gerar texto com IA e exportar para Bling ou outros destinos.

## Stack

- Next.js App Router
- TypeScript
- Tailwind CSS
- Prisma ORM
- SQLite local por padrao, migravel para PostgreSQL trocando `DATABASE_URL` e o provider no schema Prisma
- API routes para webhooks do n8n

## Instalar

```bash
npm install
cp .env.example .env
npm run prisma:migrate -- --name init
npm run db:seed
npm run dev
```

Acesse `http://localhost:3000/dashboard`.

## Variaveis de ambiente

```env
DATABASE_URL="file:./dev.db"
N8N_WEBHOOK_DECISION_URL=
N8N_WEBHOOK_ML_LOOKUP_URL=
N8N_WEBHOOK_EXPORT_URL=
N8N_WEBHOOK_RANKING_URL=
N8N_WEBHOOK_PRICING_URL=
APP_BASE_URL="http://localhost:3000"
AI_API_KEY=
AI_BASE_URL="https://openrouter.ai/api/v1"
AI_MODEL="google/gemini-2.5-flash"
ML_QUOTE_USER_ID=23825292
ML_PRICING_QUOTE_TTL_MS=300000
```

Tambem e possivel configurar as URLs pela pagina `/settings`. A configuracao salva no banco tem prioridade sobre o `.env`.

### Cotacao oficial do Mercado Livre

A reputacao usada na cotacao (`verde`, `amarelo` ou `laranja_vermelho`) vem da rodada/projeto. A credencial central do Mercado Livre apenas autentica as chamadas e nao fornece o contexto comercial do projeto.

`ML_QUOTE_USER_ID=23825292` identifica o usuario tecnico ME2 usado no caminho da API de cotacao. As consultas fixam a logistica em `me2/drop_off`, e `ML_PRICING_QUOTE_TTL_MS=300000` mantem o cache de cotacoes por cinco minutos. Se a API falhar ou categoria, peso ou dimensoes estiverem incompletos, a cotacao fica indisponivel: nao existe tabela local como fallback.

## Testar importacao fake

Com o servidor rodando:

```bash
npm run mock:import
```

Ou envie um POST para:

```bash
POST /api/n8n/products/import
```

com o payload descrito na especificacao. O produto sera salvo em `ProductReview` e os candidatos em `MercadoLivreCandidate`.

## Integracao com n8n

Endpoints principais:

- `POST /api/curation/products/process`: recebe uma linha da planilha, decide no codigo o que buscar, chama o n8n apenas para consultar Mercado Livre, calcula score e salva a revisao.
- `POST /api/n8n/products/import`: compatibilidade legada para receber um pacote ja enriquecido.
- `POST /api/n8n/products/:id/decision`: salva decisao do operador e chama `N8N_WEBHOOK_DECISION_URL`.
- `POST /api/products/:id/generate-ai`: gera titulo e descricao dentro da Central usando `AI_API_KEY`.
- `POST /api/n8n/products/:id/ai-result`: recebe titulo SEO e descricao HTML gerados.
- `POST /api/n8n/products/:id/export`: envia aprovacao final para exportacao.
- `POST /api/n8n/ranking/search`: solicita ranking por nicho ao n8n.
- `POST /api/n8n/ranking/import`: recebe ranking por nicho.
- `POST /api/n8n/pricing/search`: solicita precificacao ao n8n.
- `POST /api/n8n/pricing/import`: recebe analise de concorrencia.

Toda chamada inbound e outbound relevante e registrada em `WebhookLog` para auditoria.

### Nova fronteira correta

A Central deve concentrar:

- Normalizacao da linha da planilha.
- Extracao de IDs dos links Mercado Livre.
- Escolha da rota de consulta.
- Score, confianca, conflitos e recomendacao operacional.
- Aprovacao humana.
- Chamada da IA.
- Geracao de titulo SEO e descricao HTML.
- Auditoria e exportacao.

O n8n deve ficar somente como proxy OAuth/rate-limit para Mercado Livre:

- Recebe da Central a lista de requests ML.
- Executa os HTTP Requests oficiais do Mercado Livre.
- Devolve as respostas brutas para a Central.

### Node para enviar linha da planilha para a Central

No workflow que le a planilha, depois de normalizar os campos basicos, adicione um HTTP Request:

Configuracao do node:

- Method: `POST`
- URL: `{{$env.APP_BASE_URL}}/api/curation/products/process`
- Send Body: `JSON`
- Body: `={{$json}}`
- Response Format: `JSON`

Esse endpoint salva o produto na fila da Central. Ele chama automaticamente `N8N_WEBHOOK_ML_LOOKUP_URL` para buscar dados no Mercado Livre.

### Webhook n8n: somente lookup Mercado Livre

Crie um workflow no n8n iniciado por Webhook e coloque a URL em:

```env
N8N_WEBHOOK_ML_LOOKUP_URL=https://seu-n8n/webhook/ml-lookup
```

A Central envia para esse webhook um payload neste formato:

```json
{
  "action": "ml_lookup",
  "route": "gtin",
  "input": {
    "RowId": "row_2_SKU123",
    "site_id": "MLB",
    "Nome": "Produto exemplo",
    "query": "Produto exemplo",
    "GTIN": "7890000000000",
    "gtin": "7890000000000",
    "LinkAnuncio": "https://..."
  },
  "requests": {
    "categoryDiscovery": {
      "method": "GET",
      "url": "https://api.mercadolibre.com/sites/MLB/domain_discovery/search",
      "query": { "q": "Produto exemplo", "limit": 5 }
    },
    "productByGtin": {
      "method": "GET",
      "url": "https://api.mercadolibre.com/products/search",
      "query": {
        "status": "active",
        "site_id": "MLB",
        "product_identifier": "7890000000000"
      }
    },
    "productByName": {
      "method": "GET",
      "url": "https://api.mercadolibre.com/products/search",
      "query": {
        "status": "active",
        "site_id": "MLB",
        "q": "Produto exemplo"
      }
    },
    "productByLink": null,
    "itemByLink": null
  }
}
```

No n8n, os HTTP Request nodes devem usar as URLs e query params enviados em `requests.*`. A resposta do webhook deve ser JSON bruto:

```json
{
  "categoryDiscovery": [{ "category_id": "MLB123", "category_name": "Categoria", "domain_id": "MLB-DOMAIN" }],
  "productByGtin": { "results": [] },
  "productByName": { "results": [] },
  "productByLink": {},
  "itemByLink": {}
}
```

Nao coloque score, validacao, prompt, IA ou descricao no n8n. Essa parte agora fica no codigo.

### Webhooks que o n8n deve expor para a Central

Crie workflows separados no n8n iniciando com `Webhook` node apenas para integracoes externas que ainda precisam do n8n:

- Decisao do operador: configure a URL em `N8N_WEBHOOK_DECISION_URL`.
- Exportar: configure a URL em `N8N_WEBHOOK_EXPORT_URL`.
- Buscar ranking: configure a URL em `N8N_WEBHOOK_RANKING_URL`.
- Buscar precificacao: configure a URL em `N8N_WEBHOOK_PRICING_URL`.

Quando o operador aprovar um candidato, a Central chama `N8N_WEBHOOK_DECISION_URL` com:

```json
{
  "productReviewId": "id interno",
  "rowId": "row_2_SKU123",
  "candidateId": "id interno do candidato",
  "decisionId": "id interno da decisao",
  "decision": "confirmed",
  "useTechnicalMl": "sim",
  "useQuestionsMl": true,
  "operatorNote": "Produto confirmado visualmente e por GTIN."
}
```

Quando o operador clicar para gerar ou ajustar texto, a Central usa `AI_API_KEY` e `AI_BASE_URL`; o modelo principal vem de `AI_MODEL_COPY` (padrão `z-ai/glm-5.3-flash`). Se a chamada principal falhar ou não retornar um JSON com título e descrição, tenta `AI_MODEL_COPY_FALLBACK` (padrão `deepseek/deepseek-v4.1-flash`) com JSON mode. O n8n não participa da geração de texto.

Para o n8n Cloud acessar a Central local, use uma URL publica como ngrok, Cloudflare Tunnel ou publique a app em um servidor interno. `localhost` so funciona quando n8n e a Central rodam na mesma maquina.

## Regras operacionais implementadas

- Dados tecnicos do Mercado Livre so sao usados apos decisao humana.
- A decisao registra `decision`, `useTechnicalMl`, `useQuestionsMl` e observacao.
- Baixa confianca aparece com destaque vermelho; media em amarelo; alta em verde.
- Dados ausentes, imagens quebradas, preco ausente e atributos incompletos possuem fallback visual.
- A previa de IA mostra titulo, contador de caracteres, alerta de 55-60 caracteres, HTML renderizado e codigo HTML.
- Exportacao registra status e payload/retorno do webhook.

## Piloto de oportunidades do catalogo fisico

A rota administrativa `/oportunidades` conduz uma amostra estratificada e reproduzivel de
exatamente 30 produtos. O fluxo separa fatos do catalogo, evidencias oficiais do Mercado
Livre, cards observados em paginas publicas e inferencias do sistema. A pesquisa nao estima
vendas e nao calcula margem antes de um produto ser promovido como finalista.

O relatorio CSV nao e um rascunho: ele so fica disponivel depois de clicar em
`Concluir análise` e de o servidor validar atomicamente o manifesto de 30 codigos, fotos e
perfis confirmados, consultas concluidas, resumo oficial reproduzivel e revisao humana de
todos os comparaveis. Promover um finalista para `/precificacao` tambem nao equivale a uma
aprovacao financeira; custo, frete, taxas, margem e preco final continuam sujeitos a revisao
na etapa oficial de precificacao.

O procedimento completo, os bloqueios esperados, a retomada de falhas parciais e o
checklist humano ainda nao executado estao em
[`docs/oportunidades-piloto-operacao.md`](docs/oportunidades-piloto-operacao.md).

## Rotas de interface

- `/dashboard`
- `/products`
- `/products/[id]`
- `/ranking`
- `/precificacao`
- `/settings`

## Migrar para PostgreSQL

1. Altere `DATABASE_URL` para uma URL PostgreSQL.
2. No `prisma/schema.prisma`, troque `provider = "sqlite"` por `provider = "postgresql"`.
3. Rode uma nova migracao:

```bash
npm run prisma:migrate -- --name postgres_init
```
