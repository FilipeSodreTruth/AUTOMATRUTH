# Investigação autônoma — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development; TDD and independent review. Tasks1–3 independent with contracts below.

**Goal:** Agente combinar leitura e análise declarativa para perguntas variadas sem handlers por pergunta.

**Architecture:** Fontes seguras carregam tabelas paginadas em espaço efêmero; operador relacional declarativo calcula resultados e orquestrador mantém investigação com limites e recuperação.

**Tech Stack:** TypeScript, Prisma, Zod, MCP interno, API Bling somente GET, OpenRouter existente, Vitest. Nenhuma dependência nova.

## Global Constraints

- Somente leitura; não alterar permissões, credenciais existentes, produção ou branch principal.
- Nenhum eval/SQL/código/HTTP arbitrário; campos/recursos e operações validados.
- Escopo/horário/completude propagados; parcial não prova ausência/total; anti-join só com referência completa.
- Até5.000linhas/carga,50páginas,60s;100detalhes/carga;400ms entre chamadas;20.000linhas no workspace, saída até16kchars.
-150s/turno,40ferramentas,20rodadas,reserva15s; chatlease180s,rotamaxDuration180; planilhas70s preservadas.

### Task1: Fontes e coleta paginada

Own `lib/assistant/investigation/sources.ts`, `lib/assistant/bling-readonly/{client,tools}.ts` só se necessário, testes sources/client. Exportar contratos cedo:

```ts
type DatasetData={rows:Record<string,unknown>[];complete:boolean;scope:string;sources:{source:string;resource:string;checkedAt:string;filters:Record<string,unknown>}[];warnings:string[];binding?:string};
type CollectInput={source:'local'|'bling';resource:string;filters?:Record<string,unknown>;fields?:string[];mode?:'list'|'details';ids?:string[];limit?:number};
describeSources(context,options?:{signal?:AbortSignal}):Promise<unknown>;
collectRecords(context,input:CollectInput,options?:{signal?:AbortSignal}):Promise<DatasetData>;
```

- [x] RED para projeção local por projeto, filtros inválidos, paginação completa/partial, detalhes em lote e retrytransiente seguro. Teste antes da implementação.
- [x] Registrar fontes/aliases/campos list/detail explicitamente a partir dos contratos atuais; nenhum segredo/coluna arbitrária. Describe devolve recursos/filtros/campos, sem dados de negócio. Filtros usam schema estrito das ferramentas; erros estruturados com code/hint seguros.
- [x] Coletar páginas/detalhes em sessão própria, token pinado e binding privado hash por conta, sinais/prazos inclusive awaitsDB, limites/ritmo, validar IDs/duplicações. Retry até2transientes com erro HTTPtipado seguro sem corpo. Não repetir erro de permissão/argumento.
- [x] Testes cobrindo mudanças de conta, resposta inválida/incompleta, fonte de paginação não verificável, filtros/IDs/protótipo não permitidos. Comunicar interfaces aos demais agentes; commitar próprios arquivos e relatório.

### Task2: Workspace e álgebra declarativa

Own `lib/assistant/investigation/{engine,workspace}.ts`, testes engine/workspace. Consome contratos Task1. Interface `createInvestigationWorkspace(context,{signal?})` retorna `{tools,call(name,args,{signal?}),close}`. Ferramentas `workspace_describe`, `workspace_load`, `workspace_enrich`, `workspace_transform`, `workspace_inspect`.

- [x] RED para filter/select/derive(trim/lower/upper/arithmetic seguro opcional),join(inner/left/anti),union,group(count/countDistinct/sum/avg/min/max/median),sort,limit; gramática Zod explícita e estrita.
- [x] Guardar tabelas por IDs opacos sessão; carga inicial aceita somente `{source,resource,filters?,fields?,limit?}`. Enriquecimento separado `{datasetId,idField,resource,fields?}` resolve IDs de tabela existente no servidor e chama o coletor em modo detalhes. Transform `{datasetId,operations:[...]}` cria nova tabela; join referencia outro ID da mesma sessão. Inspect retorna campos/amostra/página limitada. Nenhuma expressão executável ou acesso a protótipo.
- [x] Propagar fontes/completude/escopo; anti-join com referência parcial rejeitado, chaves nulas não provam ausência, números sem coerção, junçãoexplosiva recusada. Manter tipos/zeros. Tokensbindingprivado não vão ao modelo; mudança invalida tabelas remotas.
- [x] Limitar memória20klinhas e saída16kchars/pequenasamostras com metadados e IDs, sem cortar JSON no meio. Capabilities não são evidênciafactual; dados inspecionados/analisados retornam verified:true+complete/escopo reais. Fechar limpa tudo; IDs de outra sessão rejeitados.
- [x] Testes de isolamento, maliciousobjects/argumentos, limites, total parcial/escopado, múltiplas fontes e operações combinadas com dados variados. Commits/relatório próprios.

### Task3: Investigação, MCP e orçamento coerente

Own `lib/assistant/{agent,mcp,store}.ts`, messagesroute/UIclient se necessário e testes correspondentes. Consome createInvestigationWorkspace Task2. Não modificar sources/engine/workspace alheios.

- [x] RED para investigação acima de8calls sem parar arbitrariamente, recuperação de argumento/falha, prevenção de loops iguais, encerramento com síntese, evidência parcial versus metadados, limites40calls20rounds150s.
- [x] Integrar workspace por sessão MCP, verificação de contexto em cada chamada e close; resultados não despejam catálogo bruto. Erros seguros estruturados preservam orientação para autocorreção. Atualizar sistema para estratégia geral de planejar/descobrir/coletar/analisar/validar, sem roteamento por pergunta. Remover afirmação de inexistência de análise declarativa; manter nenhum código/SQL/escrita.
- [x] Runner reserva tempo para conclusão e trata ciclos; não contar describe como verificação factual e não descartar dados verificados só por página parcial. Nenhum resultado inventado por falta de dados. Alinhar chatlease180s/route180s, manter planilhas70s. Evitar contexto crescente sem controle e repetição de catálogos enormes.
- [x] Atualizar regressões de8tools para orçamento novo justificado. TDD/TypeScript/relatório; não chamar provedor real pelo agente implementador. Commit próprios arquivos.

### Task4: Revisão e avaliação por capacidades

- [x] Revisão independente dos três componentes e integração; corrigir falhas sem inventar handlers de perguntas.
- [x] Rodar testes/TypeScript e suíte assistente. Testar com modelo real perguntas novas de agrupamento/mediana, filtro e ordenação, cruzamento local/remoto e pedidos/notas, examinando evidências/completude. Repetir comparação original para preservar capacidade.
- [x] Registrar perguntas/resultados/limites observados. Nenhuma escrita de negócio, migracão ou deploy. Deixar servidor local e branch preservados.
