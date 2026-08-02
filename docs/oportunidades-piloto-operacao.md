# Operacao do piloto de oportunidades no Mercado Livre

Este runbook descreve o fluxo implementado para o piloto administrativo de 30 produtos do
catalogo fisico. Ele foi preparado antes da execucao humana. Nenhuma caixa live abaixo deve
ser marcada com base apenas em teste automatizado, build, leitura de codigo ou expectativa.

## Limites e significado do resultado

O piloto responde quais produtos merecem investigacao ou teste com base em sinais
rastreaveis. Ele nao promete vencedores, nao estima unidades vendidas e nao usa AvantPro ou
qualquer outro fornecedor pago. Encontrar zero produtos priorizaveis e um resultado valido.

As fontes permanecem separadas:

- `catalog`: fato recebido no CSV/PDF e recorte confirmado pelo operador;
- `ml_official`: resposta coletada por API oficial do Mercado Livre, normalizada com
  `capturedAt` e disponibilidade;
- captura publica observada: cards que estavam visiveis na pagina aberta pela extensao,
  com titulo, preco, posicao, permalink e selos observaveis;
- inferencia do sistema: comparabilidade, demanda, pressao competitiva e conclusao derivada,
  sempre dependentes das fontes e da revisao humana.

Captura publica nao se torna evidencia oficial. Posicao, patrocinio, catalogo, Full, frete
gratis ou ausencia de selo nao provam venda. A feature nao expoe vendas estimadas.

A analise de mercado tambem nao e aprovacao financeira. Demanda, concorrencia, faixa de
preco e confianca sao decididas primeiro. Custo, estoque inicial, peso e embalagem so entram
quando o operador promove um finalista para a precificacao oficial. Essa promocao cria ou
atualiza um produto pendente e abre `/precificacao`; frete, taxas, margem e preco final ainda
precisam ser revisados e aprovados nessa outra etapa.

## Preparacao sem dados sensiveis

- [ ] Entrar como administrador e conectar a conta tecnica correta do Mercado Livre pela
  interface suportada pelo app.
- [ ] Selecionar o projeto administrativo correto antes de abrir `/oportunidades`.
- [ ] Confirmar externamente que o deploy atual usa o projeto Supabase aprovado e que as
  migrations de oportunidades foram aplicadas. Nao registrar connection strings, tokens,
  IDs internos sensiveis ou URLs privadas neste documento.
- [ ] Baixar `/api/extension/download`, instalar a pasta `truth-capture-extension` sem
  compactacao, conferir `2.2.0` em `chrome://extensions` e clicar em `Recarregar`.
- [ ] Separar o CSV fonte e `CATALOGO VERAO 2027 (3).pdf` usando o nome real com acentos no
  arquivo operacional: `CATÁLOGO VERÃO 2027 (3).pdf`.

O pacote de extensao recebe a unica origem confiavel a partir da configuracao do app. Nao
edite o callback no JavaScript e nao cole configuracoes de ambiente no checklist.

## Sequencia operacional exata

### 1. Criar e registrar a amostra

1. Na rota `/oportunidades`, confirme visualmente o projeto selecionado.
2. Informe um nome de estudo, envie o CSV e o PDF
   `CATÁLOGO VERÃO 2027 (3).pdf` e clique em `Criar amostra de 30`.
3. O servidor rejeita CSV vazio, PDF vazio/invalido ou maior que 50 MiB, menos de 30 linhas
   aproveitaveis, menos de 30 codigos unicos preenchidos e qualquer `targetCount` diferente
   de 30.
4. Registre o identificador do estudo, o hash do CSV, a estrategia
   `stratified_brand_segment_v1` e a seed persistida em `SourcingBatch.sampleSeed` usando
   acesso administrativo autorizado. A interface atual mostra o manifesto, mas ainda nao
   exibe a seed; nao invente nem reconstrua esse valor a partir da ordem.
5. Copie para a folha de execucao os 30 codigos na ordem do `Manifesto da amostra de 30`.
   Compare quantidade, unicidade e ordem com o registro persistido antes de pesquisar.

Campos da execucao live:

- Estudo/data: ____________________
- Identificador administrativo: ____________________
- Seed registrada: ____________________
- Hash abreviado do CSV, sem caminho privado: ____________________
- Codigos no manifesto: ____/30; codigos unicos: ____/30
- Divergencias/erros: ____________________

### 2. Confirmar foto, perfil e categoria dos 30 itens

Para cada codigo, abra o detalhe do item:

1. Confira a pagina indicada no PDF, ajuste o recorte e confirme manualmente que a foto e do
   codigo certo. Coincidencia de numero de pagina nao confirma a foto.
2. Revise fatos do catalogo e observacoes visuais. Nao aceite composicao, tecnologia ou
   beneficio que a foto nao demonstre.
3. Clique em `Confirmar perfil`. Isso persiste o perfil e de 3 a 5 consultas vinculadas ao
   hash da evidencia fotografica atual.
4. Execute a pesquisa oficial. Se a categoria ficar `Ambigua`, `Ausente` ou invalida,
   corrija/reconfirme antes de tratar a conclusao como confiante.

Contagens live: fotos confirmadas ____/30; perfis confirmados ____/30; categorias
confirmadas ____/30; ambiguas ____; ausentes/invalidas ____; erros ____________________.

### 3. Coletar evidencia oficial e captura publica

1. Clique em `Executar pesquisa`. O app coleta os sinais oficiais com um snapshot comum,
   persiste checkpoints e deixa o item em revisao ou em nova tentativa necessaria.
2. Na secao `Evidencia oficial e capturas`, confira fonte, chave, `capturedAt` e validade.
   Resumo oficial ausente, estruturalmente invalido ou sem data nao permite concluir.
3. Clique em `Abrir captura` com a Truth Capture v2.2.0 recarregada. A extensao abre as 3 a
   5 consultas publicas em sequencia e envia somente os cards visiveis.
4. Ao voltar ao app, nao misture o que foi retornado pela API oficial com o que foi observado
   no navegador. Registre pagina sem cards, DOM alterado, callback rejeitado ou fluxo expirado
   como erro da captura publica.

Contagens live: itens com resumo oficial valido ____/30; consultas publicas concluidas
____/____; capturas parciais ____; falhas de captura ____; erros ____________________.

### 4. Revisar comparaveis e concluir as decisoes

1. Em `Revisar comparaveis`, examine todos os anuncios pendentes e qualquer auto-incluido
   cuja identidade, publico, modelagem, tecido, tamanho, kit, condicao ou categoria seja
   ambigua.
2. Para cada anuncio, escreva um motivo significativo e clique em `Incluir` ou `Excluir`.
   Toda exclusao precisa de motivo; nenhum `included = null` pode restar.
3. Confira demanda, concorrencia, preco observado, confianca, justificativas, fontes e datas.
   Ausencia de evidencia deve permanecer `Insuficiente`, `Ausente`, `Pendente` ou
   `Analise inconclusiva`, nunca zero inventado.
4. Repita para os 30 itens. A lista deve mostrar todos em revisao, sem comparaveis pendentes.
5. Na bancada do estudo, clique em `Concluir análise`. Essa acao recalcula e persiste as 30
   decisoes em uma transacao serializavel; nao e apenas uma mudanca visual de status.

O CSV ainda nao existe neste ponto ate `Concluir análise` responder com sucesso. O link
`Baixar relatorio CSV` so aparece para o estudo `completed`, e a rota de download tambem
responde com bloqueio quando o estudo nao esta concluido.

### 5. Promover finalistas e executar a etapa financeira

Depois de revisar a decisao de mercado, promova somente `Investigar primeiro` ou outro item
explicitamente escolhido pelo operador. Informe custo e estoque inicial; preco minimo, peso
e as tres dimensoes da embalagem sao opcionais conforme a tela. Preencher apenas parte das
dimensoes e bloqueado.

`Promover para precificacao` registra o vinculo do finalista e abre a precificacao oficial.
Ali, valide cotacao, frete, taxas, margem e preco final. Registre separadamente:

- finalistas promovidos: ____
- finalistas aprovados financeiramente depois da precificacao: ____
- finalistas reprovados ou ainda pendentes financeiramente: ____
- erros: ____________________

Uma oportunidade de mercado pode falhar financeiramente, e uma promocao nao pode ser
reportada como aprovacao.

### 6. Exportar e arquivar

1. Volte ao estudo e confirme o status `completed`.
2. Clique em `Baixar relatório CSV` somente depois de `Concluir análise`.
3. Abra o CSV e confira uma linha por item na ordem do manifesto, conclusoes, fontes,
   `capturedAt`, motivos e indicacao de finalista.
4. Arquive o CSV junto da folha de contagens/erros. Nao arquive tokens, credenciais, payloads
   privados, URLs internas nem o PDF privado fora do canal autorizado.

## Bloqueios esperados

Ao tentar concluir, o app pode apresentar o resumo e o item afetado. Preserve o texto no
registro da execucao:

- `O estudo precisa estar integralmente em revisão antes da conclusão.` ou
  `O snapshot integral da pesquisa ainda não foi concluído.`: ainda existe item fora de
  revisao ou snapshot incompleto.
- `A amostra persistida não corresponde aos 30 itens do manifesto.`: quantidade, unicidade,
  ordem ou correspondencia dos codigos falhou; nao refaca silenciosamente a amostra.
- `Há pré-requisitos desatualizados ou incompletos.`: o item aponta pesquisa fora de revisao
  ou foto, perfil, consultas/hash desatualizados.
- `Todos os comparáveis precisam ser revisados.`: ha comparavel pendente ou ligado a consulta
  antiga.
- `Os sinais oficiais normalizados não permitem reprodução da decisão.`: resumo oficial
  ausente/invalido ou sem `capturedAt` reproduzivel.
- `O estudo mudou durante a conclusão; recarregue e tente novamente.`: houve alteracao
  concorrente; recarregue e revise o estado antes de repetir.
- `O relatório só pode ser exportado quando o estudo estiver concluído.`: o GET do CSV foi
  chamado antes da conclusao bem-sucedida.

Mensagens de pre-requisito como `Confirme o recorte e sua evidencia antes de pesquisar.`,
`Confirme o perfil do produto antes de pesquisar.` e `Confirme um perfil com 3 a 5 consultas
validas antes de pesquisar.` devem ser resolvidas no item indicado, sem contornar a UI.

## Falha parcial, retry e reproducibilidade

HTTP 429, indisponibilidade transitoria, timeout ou interrupcao do coletor nao zeram o item.
O app salva a evidencia ja aceita e informa que o progresso foi salvo, com nova tentativa
necessaria. Registre `partialEvidenceCount`, `retryAfterSeconds` e a consulta/item afetado
quando esses valores aparecerem.

Para recuperar:

1. nao crie outro estudo, nao troque a seed e nao reconfirme foto/perfil sem necessidade;
2. aguarde o intervalo indicado, recarregue o item e execute novamente;
3. o runner reutiliza evidencia nao transitoria do mesmo snapshot e retoma as consultas
   pendentes; uma lease antiga pode ser retomada depois de expirar;
4. se o callback da captura publica falhou, registre o erro, mantenha a aba na mesma consulta
   e recarregue-a: a extensao libera somente `inFlight`, preserva lock e estado e tenta
   novamente o mesmo indice. Use `Abrir captura` outra vez apenas para iniciar
   intencionalmente um novo fluxo, pois o novo substitui o anterior. O estado do fluxo
   preservado e removido depois que todas as consultas terminam;
5. confirme que o estado retornou a revisao e que todas as evidencias mantiveram a data do
   snapshot esperado antes de continuar.

Se foto, perfil ou plano de consultas mudou, o hash de pre-requisitos muda: confirme o perfil
e rode novamente. Nunca force uma conclusao baseada em checkpoints de outro perfil.

## Checklist de aceitacao humana — ainda nao executado

- [ ] 30/30 codes match the saved manifest
  - Observado: ____/30; erros/divergencias: ____________________
- [ ] 30/30 photos manually confirmed
  - Observado: ____/30; erros/divergencias: ____________________
- [ ] 0 confident recommendation with wrong category
  - Recomendacoes confiantes revisadas: ____; categorias erradas: ____; erros: __________
- [ ] >=85% auto-included comparables accepted by human review
  - Auto-incluidos revisados: ____; aceitos: ____; taxa: ____%; erros: ____________________
- [ ] Every conclusion has source and capturedAt
  - Conclusoes revisadas: ____/30; sem fonte: ____; sem `capturedAt`: ____
- [ ] Every exclusion has a reason
  - Exclusoes revisadas: ____; sem motivo: ____; erros: ____________________
- [ ] Re-running the same snapshot preserves conclusions
  - Itens reexecutados no mesmo snapshot: ____/30; divergencias: ____________________
- [ ] Partial failure appears as pending/inconclusive, never score zero
  - Falhas parciais observadas: ____; viraram zero: ____; erros: ____________________

Responsavel pela revisao: ____________________  Data: ____________________

Nao declarar vencedores de mercado nem marcar este checklist antes de revisar os 30 itens.

## Evidencia local automatizada desta entrega

Esta secao registra apenas verificacao local, sem live run, rede ou deploy.

- Base inspecionada: `83ecaff`.
- `npm test` no baseline e no gate final: codigo 0, 119 arquivos e 1.386 testes aprovados,
  sem rejeicao nao tratada. A saida inclui o
  warning de deprecacao da API CJS do Vite e mensagens `stderr` intencionais dos cenarios de
  falha de precificacao, validacao fail-safe de catalogo e log de imagem paga; elas nao foram
  omitidas nem tratadas como se nao existissem.
- A execucao literal
  `npx prisma validate && npx prisma generate && npx tsc --noEmit && npm run build` parou em
  `prisma validate`, codigo 1/P1012, porque `DIRECT_URL` nao esta definida no worktree. Sem
  usar credencial real, a sequencia foi repetida com URLs PostgreSQL locais ficticias apenas
  no ambiente dos processos: schema valido, Prisma Client 5.22.0 gerado, TypeScript com
  codigo 0 e build de producao com codigo 0 e 32/32 paginas estaticas. O build avisou que o
  Next.js inferiu a raiz por existirem multiplos lockfiles; o warning permanece pendente e
  nao foi normalizado como sucesso silencioso.
- `git diff --check`: codigo 0, sem whitespace error; repetido depois de registrar estas
  evidencias.
- Extensao: `tools/ml-pricing-extension/manifest.json` declara `2.2.0`. Um teste Vitest local
  temporario chamou `GET /api/extension/download`, abriu o ZIP em memoria e confirmou status
  200, `application/zip`, manifesto empacotado `2.2.0` e placeholder da origem removido. Com
  os seis testes permanentes da rota, foram 2 arquivos e 7 testes aprovados; o teste
  temporario foi removido depois da inspecao. Uma tentativa anterior via `tsx` foi bloqueada
  pelo sandbox com `listen EPERM` no socket IPC local, e esse erro nao foi ocultado.
- Migracoes `20260731120000_opportunity_study` e
  `20260801120000_opportunity_runner_lease`: inspecao SQL local classificou 17/17 e 1/1
  instrucoes, respectivamente, como aditivas, sem instrucao destrutiva. A primeira possui
  seis clausulas referenciais `ON DELETE`, que nao sao comandos `DELETE FROM`; nao ha `DROP`,
  rename, truncate ou alteracao destrutiva de coluna.
- EasyPanel apontando ao Supabase correto e migrations aplicadas no ambiente: **pendente de
  verificacao operacional externa**. Nao existe evidencia local segura suficiente e nenhuma
  consulta de rede/deploy foi autorizada nesta tarefa.

Warnings e mensagens em `stderr` da suite/build devem ser copiados para o relatorio, mesmo
quando o comando termina com codigo 0. Saida verde nao transforma warning em sucesso
silencioso.
