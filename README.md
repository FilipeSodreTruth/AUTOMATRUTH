# Central Visual de Curadoria Mercado Livre

Aplicacao interna em Next.js para revisar produtos vindos do n8n antes de usar dados do Mercado Livre, gerar texto com IA e exportar para Bling ou outros destinos.

## Stack

- Next.js App Router
- TypeScript
- Tailwind CSS
- Prisma ORM
- SQLite local por padrao, migravel para PostgreSQL trocando `DATABASE_URL` e o provider no schema Prisma
- API routes para webhooks do n8n

## Assistente interno do projeto

A página `/assistente` permite à equipe consultar produtos locais e da conta Bling
conectada, investigar erros registrados e conferir planilhas CSV/XLSX. É exclusiva
para `admin` e `operador` com acesso ao projeto ativo; conversas e relatórios são
privados do autor. As ferramentas funcionam em memória no servidor; as consultas
remotas usam aplicativo próprio da API do Bling, isolado por projeto.
Nenhum produto é cadastrado, corrigido, excluído ou sincronizado
pelo assistente.

O agente pode investigar perguntas variadas com um espaço de análise por resposta:
descobre fontes e campos, coleta páginas, filtra, cruza tabelas, agrupa, calcula
estatísticas e inspeciona resultados. As mesmas operações atendem perguntas novas;
não há roteamento por frases nem uma função por pergunta. Dados completos ficam
temporariamente no servidor, e a IA recebe amostras e resultados compactos.
Falhas trazem orientação segura para corrigir os argumentos; uma recusa de recurso
pode levar a outra consulta de leitura permitida da mesma conta, sem ampliar escopos.

O custo de cada execução e de sua revisão fica registrado por projeto, usuário e
modelo, mesmo se a conversa for excluída. O painel administrativo
`/usage?tab=assistentes` separa custo informado pelo provedor de reservas pendentes,
mostra falhas e avisos de orçamento e permite ajustar limites. As cotas são
aplicadas pelo servidor, inclusive entre conversas e usuários simultâneos;
reservas com custo desconhecido não são liberadas como se fossem gratuitas.
Os avisos são calculados ao abrir/atualizar esse painel, sem envio externo.

O espaço é descartado ao terminar. Mantém horário, filtros, cobertura e avisos de
dados parciais; uma referência incompleta não comprova ausência. Identificadores
preservam zeros e caixa. Há limites de 150 segundos, 40 ferramentas e 20 requisições
ao modelo por pergunta, com 15 segundos reservados para conclusão. Cargas têm limite
de 5.000 linhas, 50 páginas e 60 segundos; memória de análise limitada a 20.000 linhas
e 20 MiB. A API deve hospedar requisições de até 180 segundos. Não existe execução
arbitrária de código/SQL nem ferramenta de escrita.

Perguntas como “tem algum produto do AutomaTruth que não está no Bling?” executam
comparação direta por SKU, sem exigir planilha. O servidor consulta os SKUs locais
em lotes na conta conectada, incluindo variações e excluídos, e devolve presentes,
somente excluídos, ausentes, ambíguos e não verificados. Cadastros atuais com
históricos excluídos do mesmo SKU continuam presentes e não exigem conferência
manual por esse motivo. Limites: 2.000 registros locais, lotes de 100 SKUs,
50 requisições e 40 segundos; falhas e limites não viram ausências confirmadas.

O aplicativo **Automatruth Assistente — Consulta** usa somente escopos de
visualização escolhidos no cadastro do Bling. Configure seu Client ID e Client
Secret na área de conexão do assistente e depois clique em **Conectar Bling ao
assistente**. O token precisa informar exclusivamente IDs de escopos da lista
revisada; escopo ausente, desconhecido ou de escrita é rejeitado na autorização
e na renovação. Segredo e tokens são cifrados e não entram no contexto da IA.

As consultas cobrem produtos e variações, saldos de estoque, contatos, pedidos de
venda e compra, propostas, NF-e/entrada/NFS-e, financeiro, categorias e dados da
empresa conforme os escopos concedidos. Listagens são paginadas e não representam
totais. NFC-e, depósitos, campos customizados, transições e integrações ficaram
fora: os escopos observados misturam escrita ou não garantem consulta exclusiva.
Não há paridade integral com todas as ferramentas do MCP oficial.

Uma rota específica de variações retornou 403 com o acesso de consulta da Mega10.
No teste real, o agente consultou a listagem de produtos permitida e filtrou pelo
produto pai, preservando a mesma conta e permissões. Isso não concede acesso a
recursos que exijam escrita: uma negativa permanece uma limitação daquela operação.

Dados de negócio passam por GET em rotas e argumentos explícitos, com limites de
tempo/tamanho e sem redirecionamentos. Não há ferramenta genérica de HTTP ou SQL.
O MCP interno continua organizando as ferramentas, mas a nova conexão não usa o
servidor MCP oficial. Seu fluxo de autorização antigo foi bloqueado, pois
`bling:read` não reduziu a lista ampla solicitada pelo aplicativo oficial.
Não existem testes de escrita na conta real: rejeições usam transporte controlado.

Perguntas de quantidade usam uma ferramenta própria de contagem: o servidor
apura o total pela paginação do Bling e envia apenas o resultado à IA. Isso evita
confundir uma lista parcial ou o catálogo local do projeto com o total da conta.
A contagem permite separar ativos, inativos, excluídos, produtos simples, pais e
variações. O padrão replica a tela Produtos do Bling: situação **Últimos incluídos**
e tipo **Produtos**, contando simples e pais sem as variações individuais.
O total principal segue a intenção da pergunta. A ferramenta também consulta os
recortes Últimos incluídos, Excluídos e Todos os estados, mantendo o mesmo tipo,
para o agente explicar diferenças sem misturar produtos e variações. Cada recorte
preserva seu horário e completude; falha complementar não vira zero nem invalida
um total principal já verificado. A diferença só pode ser atribuída aos excluídos
quando as contagens medidas fecham entre si. As páginas de limite são reconferidas;
falhas, inconsistências ou prazo excedido não viram estimativas.
O total reflete o catálogo observado durante as consultas, sem garantia de um
snapshot transacional se outra operação alterar a conta simultaneamente.

O adaptador legado do MCP oficial reconhece quando o servidor omite inativos/excluídos mesmo no filtro Todos e avisa fora
do JSON. O leitor reconhece esse aviso como incompletude; para o total amplo,
mede ativos, inativos e excluídos separadamente no mesmo tipo e informa os
componentes da soma. Busca e planilhas também consultam essas situações quando
há aviso de omissão, para não declarar ausente um cadastro excluído.

Testes normais não chamam o provedor. A avaliação opcional em
`tests/assistant-reasoning.live.test.ts` usa `ASSISTANT_LIVE_EVAL=1` e `AI_API_KEY`
para testar o modelo real com catálogo controlado, MCP e ferramentas reais. Ela
consome créditos do provedor e não comprova o estado atual de uma conta Bling.

### Preparação do ambiente

- Aplicar as migrações `20261029120000_project_assistant`,
  `20261029180000_project_bling_mcp_connection` e
  `20261030090000_assistant_bling_readonly` pelo procedimento de
  deploy do ambiente e gerar o cliente Prisma. A implementação não aplica a
  migração automaticamente nem altera o banco de produção durante testes.
- Configurar `AI_API_KEY`, `AI_BASE_URL` e `AI_MODEL`, como na geração de texto.
  `ASSISTANT_AI_MODEL` substitui o modelo apenas no assistente. O modelo precisa
  suportar chamadas de ferramentas no formato Chat Completions; respostas sem
  consulta de fontes são apresentadas como não verificadas.
  Modelo escolhido para o piloto: `deepseek/deepseek-v4.1-flash-1017` no
  OpenRouter, reutilizando a mesma `AI_API_KEY` do projeto.
- Configurar `APP_BASE_URL` com a origem do aplicativo. Cadastrar no Bling o
  retorno exato `/api/assistant/bling-readonly/callback` nessa origem. No piloto:
  `http://localhost:3002/api/assistant/bling-readonly/callback`. O aplicativo privado
  da Mega10 serve essa conta; outras contas exigem cadastro próprio ou aplicativo
  público conforme as regras do Bling. A conexão é separada daquela usada nos
  cadastros manuais. `BLING_READONLY_ENCRYPTION_SECRET` é opcional e estável;
  quando ausente, a cifragem deriva de `AUTH_SECRET`. Trocar o segredo exige
  reconfigurar as credenciais e reconectar as contas.
- Ao configurar o aplicativo próprio, todas as consultas remotas usam essa conexão,
  inclusive planilhas; falhas ou desconexão não provocam retorno à conta REST/MCP
  anterior. Sessões anteriores são invalidadas ao mudar de configuração. Sem a
  configuração própria, mantém compatibilidade com conexões antigas e dados locais.
  Projetos Olist não estão incluídos.

### Conferência de planilhas

Escreva a primeira pergunta diretamente no chat; a conversa é criada no envio.
Para conferir arquivos, use o clipe do campo de mensagem ou o atalho de planilhas.
Envie CSV ou XLSX, selecione a aba e mapeie SKU ou GTIN no painel lateral.
Depois de criar a conferência, clique em **Retomar conferência** para processar os
lotes. **Pausar** interrompe os próximos lotes; fechar a página permite retomar
pelo histórico. O lote já iniciado pode concluir e salvar seu progresso. Ao
retomar após interrupção, o servidor usa os checkpoints persistidos.

Limites por arquivo: 5 MB, 2.000 linhas de dados, 100 colunas e 50.000 células
preenchidas; expansão XLSX limitada a 20 MB. Fórmulas, macros e vínculos são
recusados. Identificadores numéricos do XLSX exigem conversão prévia para texto
preservando os zeros. O arquivo original é descartado após a leitura.

O relatório diferencia encontrados, ausentes, ambíguos, conflitantes, inválidos e
não verificados. Falha ou consulta incompleta nunca confirma ausência. SKU é
comparado exatamente, preservando caixa e zeros; nomes não confirmam identidade.
O CSV registra a linha original e o horário da consulta. Resultados não
verificados devem ser conferidos novamente em uma nova operação após resolver
a conexão; a retomada processa apenas as linhas ainda pendentes.

As consultas usam limites de páginas e detalhes para evitar varreduras
ilimitadas. Uma conta Bling pode conter produtos de outros projetos da mesma
empresa; encontrar um produto na conta não comprova sua origem no projeto.

### Validação antes do piloto

Rodar `npx vitest run tests/assistant-*.test.ts` e `npm run build` no ambiente de
desenvolvimento. Depois da migração no ambiente escolhido, validar manualmente
com dois projetos, dois operadores e uma conta Bling autorizada: isolamento de
conversas/relatórios, consulta por SKU, erro registrado, planilha com faltantes,
falha de conexão e pausa/retomada. Confirmar que o catálogo não foi alterado.
Os testes automatizados usam mocks de banco e Bling; o piloto real é separado.

O [piloto local da Mega10](docs/assistant-pilot-2026-10-29.md) foi validado no
navegador com o modelo escolhido, consultas reais de leitura ao Bling e relatório
de conferência, usando banco local separado da produção.

Escopo e plano: [design](docs/superpowers/specs/2026-10-29-assistente-projeto-consulta-design.md)
e [implementação](docs/superpowers/plans/2026-10-29-assistente-projeto-consulta.md).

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
