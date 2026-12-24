## Sessão 2026-12-24 — revisão do cadastro e ponte com o CRM

Spec: `docs/superpowers/specs/2026-12-24-integracao-crm-automatruth-design.md`. O CRM (edge function `automatruth`) chama `POST /api/crm` com `CRM_API_SECRET` para criar projeto, importar produto do portal com fotos, ler andamento e emitir a entrada do gestor. Sem o segredo no ambiente, a rota recusa tudo.

Telas: `/revisao/[id]` reaproveita a vitrine para apontar por título, descrição, foto ou geral, devolver e aprovar; os apontamentos aparecem no topo do produto; a vitrine do cliente ganha aprovar/pedir ajustes só depois da aprovação interna. A fase é calculada em `lib/review-phase.ts` a partir de `finalizeProduct`; só a decisão humana fica gravada (`Project.reviewStage`).

**Antes do deploy:** aplicar `20261224120000_revisao_cadastro` (`npx prisma migrate deploy`). Sem ela, as telas que leem `Project` quebram.

Validação: 364 arquivos e 3.768 testes aprovados (3/26 ignorados); `tsc --noEmit` e build sem erros. Fluxo completo rodado em Postgres local, inclusive com a função real do CRM. Fotos do Drive não foram testadas com o Drive real.

## Sessão 2026-12-11 — "Gerar variações" perdia o cadastro ao clicar fora

Em `/import`, o modal "Gerar variações" (`components/VariationBuilder.tsx`) fechava com qualquer clique no fundo escuro e era desmontado, apagando tudo o que tinha sido digitado. Agora o fundo não fecha mais (só o X), e o `SpreadsheetGrid` mantém o modal montado e só o esconde (`hidden`); por isso, fechar e reabrir mantém o rascunho. O formulário só é zerado (por `key`) depois de "Adicionar à grade". O rascunho não sobrevive a sair da página ou recarregar. Validação: `tsc --noEmit` sem erros nos dois arquivos. Os outros erros do worktree vêm de dependências novas da main ausentes no `node_modules` local. Não testado no navegador.

## Sessão 2026-12-03 — robô no Windows chamava um Codex antigo

Primeiro erro recebido pelo envio automático (#159): Werby, PC do Eduardo, `win32`, perfil compartilhado (#157 ativo), conta `contas.truthcommerce@…` (a mesma do Mac que gera normalmente), **codex-cli 0.154.0**; outro PC Windows com **0.146.0**. 409 e 320 execuções sem nenhuma foto, enquanto o token do Mac gerou 57/57 no mesmo projeto. Conclusão: a conta não era a causa; o robô chamava um Codex antigo que não conhece o `gpt-6.1-terra` (aviso "Model metadata not found") e o servidor responde 400 `model_not_in_accessible_catalog`.

Correção: `resolveCodexBin` no Windows junta todos os candidatos (PATH, `~/.codex/bin`, `Programs\codex`, npm `codex.js` e o nativo aninhado) e usa o de versão mais nova. Na abertura o robô mostra o Codex escolhido e, abaixo de 0.172.0, pede `npm install -g @openai/codex@latest`. O erro vira o tipo "Codex desatualizado" na aba de erros. Também corrigida a versão do robô no relatório (vinha "local"). Validação: 361 arquivos e 3.761 testes; `tsc` sem erros; e2e com Codex falso 0.154; workflow Windows instala 0.154 na frente do 0.172 no PATH e confere a escolha. Não confirmado: se o PC do Eduardo tem o 0.172 instalado (se não tiver, o robô agora diz para atualizar).

## Sessão 2026-12-02 — robô envia os próprios erros ao app

Antes a falha do robô (PC do operador) só aparecia no terminal; o servidor recebia apenas a liberação da foto. Agora cada falha (claim, download de referência obrigatória, geração do Codex, upload) é enviada para `POST /api/images/robot-error` (token do robô, liberada em `ROBOT_PATHS`) e gravada na `WebhookLog` com `type="robot_error"`, sem migration: `status` = tipo classificado, `statusCode` = HTTP do Codex, `error` = texto limpo (sem JWT, chaves, Bearer, token na URL e e-mails; até 1.500 caracteres, guardando o fim), `payload` = slot, fase, code, subreason, modelo, versão do Codex, sistema, modo do perfil, versão do robô e conta do Codex. Da saída do Codex vão só as linhas de erro (`codexErrorLines`), nunca o prompt. Teto de 300 registros/hora por projeto. Tela: `/usage?tab=erros` (admin), últimos 7 dias.

Validação: 360 arquivos e 3.756 testes aprovados (3/26 ignorados); `tsc --noEmit` sem erros. Teste ponta a ponta roda o robô real com Codex falso devolvendo o 400 `model_not_in_accessible_catalog` e confere o envio ao servidor antes da saída com código 3. O harness desse teste passou a apagar só pastas `.codex-automatruth-*` (o log mudou em #157). `npm run lint` não está configurado no repo (abre o assistente do ESLint). Robôs só começam a enviar após reabrir (atualização automática).

## Sessão 2026-12-01 — linha do TXT do Mac quebrava no Terminal

Colada no Terminal do Mac (zsh interativo), a linha do `LEIA-ME-MAC.txt` morria com `zsh: event not found: /bin/bash`: o `!` de `"#!/bin/bash"` entre aspas duplas é expansão de histórico. Os testes de #153/#154 usaram `zsh -c`, que não expande histórico. Agora o shebang vai entre aspas simples (`lib/robot-launcher.ts`). Teste novo cola a linha num `zsh -f -i` real com `curl` falso; falha com o código anterior e passa com o novo (pulado onde não há `/bin/zsh`). Quem já tem o TXT antigo precisa baixar o ZIP de novo para ter a linha nova.

## Sessão 2026-12-01 — robô no Windows preso na conta do primeiro uso

Causa provável do HTTP 400 `model_not_in_accessible_catalog` só no robô do Windows: sem modo desenvolvedor o symlink do `auth.json` falha e `isolateCodexHome` copiava o arquivo uma vez, sem nunca ressincronizar. O robô seguia na conta/workspace do primeiro uso (o Codex renova o token dentro da cópia), enquanto o Codex interativo usava o login atual. No Mac o symlink sempre acompanhou o login. Código do Codex 0.172 (`codex-rs/login/src/auth/storage.rs`, `storage_file.rs`): grava `auth.json` por temporário + rename, resolve symlink e recusa hard link; cópia/hard link não têm conserto.

Correção: o robô só isola o `CODEX_HOME` quando o `auth.json` é symlink para o real. Sem isso (Windows comum, cópia antiga ou credencial no cofre do sistema), usa o perfil normal do operador e separa o PNG e o uso de tokens pelo `session id` do `codex exec` (`generated_images/<id>/`, `rollout-...-<id>.jsonl`). Sem `session id` no perfil compartilhado, recusa em vez de escolher um PNG. Cópias antigas não são apagadas. O terminal do robô mostra o modo do perfil e a conta usada.

Validação: 359 arquivos e 3.744 testes aprovados (3 arquivos/26 testes ignorados); `tsc --noEmit` sem erros. Os testes novos falham com o código anterior. `scripts/diagnostico-perfil-windows.mjs` roda o Codex CLI real com chave falsa: reproduz a cópia congelada após novo `codex login`, confirma o perfil normal com symlink negado e o `session id` igual ao nome da sessão gravada; passou no Mac e roda no workflow `robo-perfil-windows.yml` (windows-latest). Não validado: geração real de foto por conta autenticada no Windows.

## Sessão 2026-11-17 — identidade amarela SOS Ponto Óleo e Filtro

Projeto `cmwko7s2m0p32hr8d313jmpnj`: cor de destaque fixa `#FFF805` e instrução de predominância em fundos, cenário e grafismos; preserva a cor real do produto e fundo branco da capa. Aplica em briefs novos e em cache na API do robô e no worker, inclusive fallback sem brief. Outros projetos mantêm suas regras. Imagens existentes não são alteradas automaticamente.

Validação: 355 arquivos de testes passaram (3 ignorados), 3.677 testes passaram (26 ignorados); `tsc --noEmit` sem erros. Cinco testes de identidade cobrem SOS, cache idempotente, fallback e isolamento. Modo padrão de cards é `ai`; o compositor opcional mantém sua limitação preexistente de contraste para cores claras. Sem migration ou escrita em dados de produtos.

# Handoff - Central de Curadoria e Precificacao Mercado Livre (AutomaTruth)

## Sessão 2026-11-12 — upload de fotos acima de 10 MB

O middleware do Next truncava uploads acima de 10 MB antes de as rotas de fotos próprias e referências da IA receberem o formulário. Configurado `experimental.middlewareClientMaxBodySize: "50mb"` no Next 15.5.18; o limite vale para a requisição inteira, somando todos os arquivos. A mudança permite mais memória de buffering por upload concorrente.

Validação na versão de produção isolada: reprodução com o carregador de configuração e o middleware reais do Next confirmou corpo de 11 MiB truncado em 10 MiB antes da mudança e íntegro depois; typecheck passou; suíte completa com 344 arquivos e 3.577 testes aprovados (3 arquivos e 26 testes pulados). Revisão independente sem achados impeditivos. A falha de conexões do Supabase foi tratada operacionalmente com reinício do projeto; não houve alteração de schema ou dados de produtos.

## Sessão 2026-11-05 — planilha de produtos e atributos do Bling

A aba Planilha usa uma grade escura única, com todas as colunas, seleção de blocos por arraste/Shift+setas, seleção por cabeçalhos, copiar/colar/recortar e desfazer/refazer. Famílias ficam agrupadas antes dos produtos simples, com recolhimento. As edições são rascunhos até Salvar alterações; erros mantêm os campos pendentes. Mudanças de tipo salvam filhos antes de converter o antigo principal. SKUs e vínculos são normalizados antes da validação; duplicações e trocas encadeadas que atingem códigos existentes são bloqueadas antes da primeira escrita (CSV transacional continua disponível).

Atributos explícitos ficam em rawSpreadsheetData.BlingVariationAttributes, sem migration e sem alterar nome/SKU. API e CSV Bling priorizam o valor manual; CSV da Central permite editar a coluna opcional Atributos no Bling. Ausente preserva o valor, presente vazia volta ao fallback automático. A navegação Lista/Planilha usa botões na mesma guia, trava contra cliques repetidos e indicação de carregamento; rascunhos pedem confirmação antes de descartar. Consultas otimizadas, perfilamento e configuração de fotos atuais da main foram preservados.

Validação: 3.577 testes aprovados em 344 arquivos, 26 testes em 3 arquivos ignorados pelas condições existentes; build de produção concluído. Regressão de SKUs com espaços falha sem a proteção e passa com ela. Revisão por agente sem bloqueadores após correção.

Detalhes de uso: docs/planilha-produtos.md. Entrega em branch isolada de origin/main; nenhuma rotina de reparo de dados ou backup de clientes incluída.


## Sessão 2026-11-05 — reprecificação de produtos ML prontos

Produtos prontos voltam a ser elegíveis no botão Gerar precificação: a rodada recebe todos os produtos marcados, inclusive aqueles com preço já gerado/aprovado. O envio ao Bling mantém a ação e a exigência de aprovação existentes. Rótulo acessível da seleção informa os dois usos. Sem alteração no motor de preço ou nas outras plataformas.

Teste anterior de exclusão de aprovados foi substituído por dois casos (pronto com/sem aprovação), verificando seleção, parâmetros, payload restrito aos marcados e bloqueio enquanto gera. Revisão independente sem achados. Validação na branch isolada: 340 arquivos / 3.560 testes aprovados, 3 arquivos / 26 testes ignorados; TypeScript e build passaram. A primeira execução com mais processos teve cinco timeouts em outros módulos; a suíte completa repetida com dois workers passou.

## Sessao 2026-10-26 (revogacao de quatro acessos)

Operacao no banco autorizada pelo dono: quatro contas removidas, sete projetos
transferidos para suporte@truthcommerce.com.br e 693 produtos preservados.
Importacoes/exportacoes preservadas; backup privado e recibo em
reports/access-removal-2026-10-26/ no checkout original, ignorados pelo Git.
AuditLog registra user.access.remove. Nenhuma migration foi aplicada.

Excluir User nao invalida tokens HMAC ja emitidos. lib/auth-token.ts passa a
recusar os quatro IDs antigos em todos os escopos, inclusive middleware,
robo e extensao. A revogacao dos tokens depende da publicacao deste commit.
Contas recriadas recebem novos IDs. Os demais usuarios mantem seus tokens.

Validacao na branch isolada sobre origin/main: 293 arquivos / 3047 testes
passaram, incluindo 13 novos testes de revogacao. Typecheck completo bloqueado
pelo Prisma Client compartilhado desatualizado em relacao ao schema de main
(requiredPhotoCount, specWarning e codexImageUsage); nenhum erro em auth-token.

## Sessao 2026-10-21 (PR: preparacao de planilhas com IA)

Usuario autorizou PR reunindo atualizacao de SKUs/vinculos, modelo com custo
e preparacao por IA, apos os testes locais. O checkout de trabalho continua
separado da branch isolada `feat/planilha-skus-vinculos` (base `97cd377`).

Importar > Organizar com IA recebe CSV/TXT ou texto colado. CSV/TSV e lido
antes do GPT-6 Luna (OpenRouter), em lotes de 25, ate 200 registros/150 mil
caracteres; texto livre limitado a 50 produtos. Usa AI_API_KEY/AI_BASE_URL
e modelo dedicado AI_SPREADSHEET_MODEL, padrao openai/gpt-6-luna. Nao usa o
prompt de anuncios e nao altera produtos: prepara a grade editavel, com
avisos de dados ausentes/ambiguos. Importar continua uma acao separada.

SKU, SKU do pai, GTIN e decimais canonicos sobrevivem ate a persistencia.
SKU do pai aparece junto do SKU na grade de importacao e na tabela de
Produtos; o editor de Produtos mantem a paginacao existente em main.
Aspas literais de polegadas, descricoes multilinha, TABs finais e colunas
sem titulo totalmente vazias sao aceitos; aspas quebradas e dados em
colunas sem titulo sao recusados. Modo texto preserva aspas e vinculos.
CSV manual antigo continua agrupando variacoes sob o principal anterior.

Verificacao na branch do PR: 283 arquivos / 2965 testes, TypeScript e build
passaram. Smoke real no localhost preparou os 7 produtos do modelo, texto
com pai/variacao/simples e a tabela de construcao de 10 produtos. Custo
ausente ficou vazio com aviso, preservando zeros, hifens, bitolas e EAN.
Nenhum produto foi cadastrado no smoke. Revisao independente final aprovada
apos corrigir uma regressao de vinculo manual com teste vermelho/verde.
Logs em /tmp/automatruth-import-pr-{tests,types,build}.log.

## Sessao 2026-10-21 (modelo de importacao com custo)

Usuario esclareceu que cadastra produtos novos pelo arquivo de exemplo antigo,
que nao tinha Custo, e pediu um botao para baixar o modelo. Incluido o link
"Baixar planilha de exemplo" no topo de SpreadsheetImportForm, em /import,
com download do CSV `public/modelos/planilha-exemplo-produtos.csv`.

Modelo derivado do arquivo fornecido pelo usuario: 18 colunas, Custo com valores
ficticios de exemplo, SKU do pai adjacente ao SKU, exemplos de principal,
variacoes e simples. Sem IDs de registros existentes. UTF-8 com BOM, delimitador
ponto-e-virgula e decimais brasileiros. Instrucao visivel pede substituir as
linhas pelos produtos reais e explica que Custo e salvo na importacao.

Testes verificam cabecalhos, parsing sem colunas perdidas, custo preenchido
chegando ao ProductReview e vinculos dos exemplos. Regressoes executadas antes
e depois da criacao do arquivo. Suite completa na branch: 279 arquivos / 2932
testes passaram; TypeScript, build e diff passaram. Download HTTP local retornou
200 text/csv, com Custo e SKU do pai presentes. Logs em
`/tmp/automatruth-template-{tests,types,build}.log`. Aplicado ao checkout local.
Sem consulta de catalogo externo, alteracao de produtos reais, PR ou deploy.

## Sessao 2026-10-21 (SKUs e vinculos pela planilha)

Desenho aprovado pelo usuario. Implementacao na branch isolada
`feat/planilha-skus-vinculos`, baseada na main `97cd377`, aplicada tambem ao
checkout local, preservando os outros trabalhos.

Produtos > Exportar CSV agora leva ID imutavel e ID Bling no fim; SKU do pai
fica ao lado de Codigo SKU, conforme ajuste solicitado durante o teste local.
Atualizar pela planilha permite trocar SKU do principal/variacao e reassociar
uma variacao a outro principal do projeto. Campo pai ausente/vazio/inalterado
mantem o vinculo e acompanha renomeacao do principal; mudanca explicita de pai
prevalece sobre cascata. Planejador resolve estado final por identidade antes
de gravar, independente da ordem das linhas, incluindo filhas fora do arquivo
e permutacoes dos codigos. IDs, fotos, textos e decisoes nao sao substituidos.

Validacoes bloqueiam ID desconhecido, identidades repetidas/conflitantes,
colisoes de SKU e pai inexistente/ambiguo/incompativel. Registros existentes
sao atualizados juntos em transacao serializavel; conflito retorna 409. Custo
em branco mantem o anterior. Linhas novas continuam no importador, com ID novo
para nao colidir com o ID historico linha+SKU de um produto renomeado, e com
normalizacao que preserva os codigos validados, inclusive hifens. Demais
chamadores da importacao mantem a normalizacao padrao. SKU normalizado legado
continua reconhecido quando nao ha ID. Novas variacoes exigem pai ja existente.
A barra exibe as instrucoes e o motivo dos erros por linha.

Verificacao: 278 arquivos / 2929 testes, TypeScript, build e diff passaram na
branch; 7 arquivos / 82 testes passaram apos aplicar no checkout local. Revisao
independente final sem achados materiais apos tres correcoes com regressoes.
Logs: `/tmp/automatruth-skus-{tests,types,build,local-tests}.log`.
Spec/plano: `docs/superpowers/{specs,plans}/2026-10-21-planilha-skus-vinculos*`.
Sem migracao, escrita em dados reais, PR, merge ou deploy nesta alteracao.

## Sessao 2026-10-21 (PR: selecao de anuncios e grade Olist)

Reunidas a selecao manual de anuncios em Oportunidades e a correcao da
exportacao de produtos com variacoes no Olist. Branch isolada
`feat/oportunidades-selecao-olist-grade`, baseada na main `ee46bec`, preserva
os demais trabalhos do checkout local.

O operador marca/desmarca anuncios ou usa "Usar so este" no detalhe do produto;
a escolha salva recalcula comparacao, quatro vereditos, resumo e CSV com os
precos-alvo oficiais ja gravados. Selecao vazia remove a comparacao; amostra
pequena manual recebe aviso. Transacao e revisao do snapshot impedem que uma
aba ou recalculo sobrescreva uma escolha concorrente. Simulacao e recalculo
completo respeitam a selecao salva. Falha de salvamento ou conflito mantem o
CSV bloqueado ate confirmacao do resultado; tres regressoes executadas vermelhas
e verdes. Revisao independente final sem achados materiais. Sem migracao nem
consulta externa na revisao.
Spec e plano: `docs/superpowers/{specs,plans}/2026-10-21-selecao-anuncios-oportunidades*`.

No New Store Reestruturacao, consultas somente leitura identificaram 49
tentativas com erro para 21 produtos: Olist recusava a criacao tipo V com
"A grade e obrigatoria para produtos com variacoes". Faltava declarar as
chaves da grade no pai, embora os filhos tivessem chave/valor. O builder agora
deriva `grade: ["Modelo"]` (ou demais chaves) das variacoes; o PUT omite esse
campo exclusivo da criacao, conforme o Swagger oficial. Regressao com os
colchoes SKUs 62/63/64 e teste da omissao no PUT executados vermelhos e verdes.

Verificacao na branch integrada: 276 arquivos / 2884 testes passaram,
`npx tsc --noEmit`, `npm run build` e `git diff --check` passaram. Baseline
main: 272 arquivos / 2845 testes e TypeScript passaram. Logs locais em
`/tmp/automatruth-pr-oportunidades-{tests,types,build}.log`. Sem merge,
deploy ou reexportacao ao ERP nesta preparacao.

## Sessao 2026-10-20 (login inicial na varredura de oportunidades)

O comando agora abre Chrome com perfil persistente, solicita login/verificacao
no inicio e aguarda Enter do operador sem prazo antes de buscar o primeiro item.
Sessao expirada pausa e retoma o mesmo item apos confirmacao. Ritmo minimo de
20 segundos entre buscas e pausa de 2 minutos a cada 10 tentativas; HTTP 403/429
interrompe a rodada, inclusive em paginas de verificacao. Sem contorno de CAPTCHA
ou garantia de ausencia de verificacoes do Mercado Livre.

Claims vencidos podem ser retomados. Captura exige a geracao do claim e valida
sua posse em transacao antes de gravar cards e concluir o item, impedindo que
um processo antigo sobrescreva trabalho recuperado. Sem migracao de banco.
Painel atualizado com comando unico e instrucoes de login/pausas.

Verificacao na branch isolada `feat/oportunidades-login-inicial`: 268 arquivos,
2817 testes passaram; TypeScript e sintaxe sem erros. Revisao independente sem
achados restantes. Fluxo exercitado no Chrome com paginas simuladas (login,
403 e 429), sem coleta ou conta real. Aplicado ao checkout local preservando
outros trabalhos; 6 arquivos focados, 32 testes passaram no checkout local.
Logs: `/tmp/automatruth-oportunidades-login-{tests,types}.log`.
Integracao apos PR #119: suite completa com 272 arquivos e 2845 testes
passando; TypeScript, sintaxe e build de producao sem erros. Revisao final sem
achados materiais.
Logs: `/tmp/automatruth-oportunidades-pr-{tests,types,build}.log`.
PR e merge solicitados pelo usuario, condicionados ao CI aprovado.

## Sessao 2026-10-20 (descricao manual final e titulo por IA)

O painel de descricao manual oferece duas acoes: salvar referencia e gerar
titulo/descricao, ou usar o texto informado como descricao final e gerar apenas
titulo. Nova rota `products/[id]/final-description` preserva palavras e quebras,
escapa HTML e salva geracao/status em transacao apos sucesso da IA. Falhas nao
alteram o texto anterior. Mantidos os modelos, tentativas, limite de titulo e
avisos de especificacoes da main; nenhuma chamada ao Jev.

O marcador em `promptUsed` preserva a descricao final nas exportacoes Bling
CSV/API e Olist, nas variacoes e nos ajustes posteriores de somente titulo.
Os editores compartilham conversao literal e acompanham texto salvo no outro
painel, com protecao para rascunho aberto. Requisicoes de previa do antigo teste
local retornam 410 sem gerar nem gravar. Adicionada novidade para o operador.

PR preparado na worktree `.worktrees/descricao-final-manual`, branch
`feat/descricao-final-manual`, a partir de main `27a057c`. Outros trabalhos do
checkout original preservados. Verificacao: 28 testes focados e 2822 testes da
suite completa (268 arquivos) passaram; TypeScript e build passaram. Revisao independente
sem achados. Testes sem conexao real de banco, sem deploy ou mudanca de dados.

## Sessao 2026-10-15 (custo atual do cadastro na precificacao)

Produto com custo atualizado continuava mostrando o custo congelado na ultima
rodada. Uma tentativa que falhou sem custo tambem virava card decidido, impedindo
o produto de voltar a aguardar geracao com os dados corrigidos.

`lib/pricing-current-cost.ts` compoe o custo cadastral atual sem alterar o historico.
Coluna `ProductReview.cost` tem prioridade; dados legados com coluna nula continuam
lendo o Custo do JSON. Cadastro sem custo em ambas as fontes nao recupera o custo
da rodada antiga. Resultados avulsos mantem o custo proprio.

Pagina ML/Shopee/TikTok, download XLSX, simulacao ML, confirmacao de categoria e
aprovacao usam a mesma fonte. Lucro e margem dos cenarios acompanham o custo atual;
o preco de venda permanece ate o operador gerar ou escolher outro. A pagina avisa
quando o custo mudou. So o erro especifico de falta de custo volta a aguardando:
falhas de cotacao manuais sem custo continuam visiveis. Ao confirmar categoria,
a nova cotacao salva o custo efetivamente utilizado.

Validacao: `npm test`, 264 arquivos e 2794 testes passando; `npx tsc --noEmit` e
`git diff --check` limpos. Regressao reproduzida antes das correcoes. Revisao
independente concluida sem achados pendentes. Branch isolada sobre `origin/main`;
sem migracoes, reprecificacao de projetos ou alteracao de dados nesta etapa.

## Sessao 2026-10-09 (produtos: relacoes da fila agrupadas)

Diagnostico na producao, Comel (998), PR #115/BUILD_ID FOZeu_GI1jBKDH3XhxMU4:
lista pronta 8,5s; dados concluidos no servidor 6,0s. Sessao 1,1s, projeto 0,8s,
fila base 3,9s e calculo 0,2s. Uso/categorias/cota em paralelo nao explicam a maior
espera. A fila usava consultas sucessivas do Prisma para cada relacao.

`loadPackedWorklist` le as chaves da fila com o mesmo filtro e intercala pais e
variacoes pelos helpers existentes. Mantem a escolha de candidatos pelo Prisma:
o prototipo lateral escolheu IDs diferentes em empates de score/data, entao essa
selecao nao foi migrada. Decisao/candidato vinculado, ultima geracao, imagens e
categoria sao buscados juntos pela SQL fixa e parametrizada em
`product-worklist-query.ts`, restrita ao projeto e IDs autorizados. Reconstroi
a ordem das chaves, sem limite no total de produtos. GetProductQueue legado e
dashboard continuam com o caminho anterior. Fotos sao ordenadas por slot unico;
os consumidores da lista ja usam o slot para mostrar e contar cada imagem.

QA read-only contra banco real em quatro projetos (100/335/998 e 30 com 5 var):
IDs, campos, fotos comparadas por slot e todos os contadores iguais. Fila e
contadores cairam de 9/13/10/19 SELECTs (antes da PR #114) para 3/4/3/5. Contra
o helper #114, Comel passou de 6 para 3. Isso nao comprova latencia do site.

Auditoria: nenhum empate de productReviewId/createdAt em ReviewDecision ou
AiGeneration nos quatro projetos, em todo o historico. Mantido o criterio
createdAt desc/take1 do legado; novos empates seguem uma ambiguidade herdada
sem desempate declarado. A ordenacao canonica foi preservada inclusive quando
a SQL retorna linhas fora de ordem. Parametros hostis nao entram no texto SQL.

Verificacao: 261 arquivos / 2751 testes, TypeScript e build passaram. Revisao
independente sem criticas/importantes comprovadas; ressalva de datas empatadas
auditada antes de merge. Sem migration ou escrita no banco. Validar versao e
tempos de servidor/lista pronta na producao depois de publicar.

## Sessao 2026-10-09 (produtos: diagnostico opt-in de etapas no servidor)

PR #114 publicada com BUILD_ID 9zX9oe4FFNMBbRquwzxHj. Na producao, Comel ainda
levou 11,3/12,6s; Real Print 7,7s; Ferrari caiu 5,7 -> 2,5s. Consultas reduzidas e
dados preservados nao demonstraram solucao consistente do incidente. Hipotese
de volume de descricoes nao sustenta o caso Comel: 49 geracoes / 65KB no total,
20 ultimas / 26KB; Ferrari tem 140KB e abriu mais rapido.

`/products?profile=1` agora mede sessao, projeto, fila, uso, cota, categorias e
time da cota. O loader de fila observa a leitura base, variacoes e calculo dos
contadores. Somente duracoes numericas sao anexadas ao atributo
`data-products-load-timing`, depois da validacao original de sessao e acesso.
Sem flag, o atributo nao existe. Nada visivel, sem novas consultas, logs de SQL,
conteudo de produtos, tokens, URLs de banco ou identificadores privados.

As medidas de fila incluem a espera do Prisma/rede e materializacao das relacoes;
nao sao tempo de execucao do SQL. `dados_concluidos` termina antes de renderizar e
transmitir a resposta, permitindo comparar essa etapa com o tempo ate lista pronta
no navegador. Planilha nao recebe o atributo; o diagnostico mira a lista.
Etapas em paralelo se sobrepoem e suas duracoes nao devem ser somadas.

Verificacao: 261 arquivos / 2749 testes, TypeScript e build passaram. Revisao
independente sem criticas/importantes. Observador preservou dados, contadores e
quantidade de SELECTs nos quatro projetos reais, com todas as duracoes finitas.
Observacao
de diagnostico; nenhuma nova alteracao funcional de desempenho presumida. Medir
na producao depois de confirmar a versao publicada, localizar a fase lenta e so
entao aplicar outra correcao.

## Sessao 2026-10-09 (produtos: contadores pelo mesmo snapshot da lista)

Usuario pediu continuar a investigacao. Com a PR #113 publicada, nova medicao
em producao ainda levou 11,0s para a lista completa do Comel (998) ficar pronta.
A pagina chamava `getProductQueue` e `getQueueCounts` em paralelo, repetindo
leituras de produtos, decisoes, geracoes e imagens para calcular os contadores.

`getProductWorklistData` compartilha os estados ja lidos para a fila com o mesmo
algoritmo de contadores, extraido sem alterar seu corpo. O select acrescenta o
status da ultima geracao e campos de proibicao somente para uso no servidor;
`queueForBrowser` remove esses metadados e o texto completo. O dashboard mantem
`getQueueCounts` com sua consulta enxuta, sem carregar candidatos ou descricoes.
Nao ha cache persistente nem nova API; os dados sao atuais em cada abertura.

Comparacao read-only contra o banco real, projetando dados completos e todos os
contadores antes/depois: igualdade exata em Ferrari100, Real Print335, Comel (998)
e um projeto de 30 linhas com 5 variacoes. SELECTs cairam de 9 para 5, 13 para 8,
10 para 6 e 19 para 14, respectivamente. Nao e uma comparacao de desempenho do
site: o ganho de latencia exige medicao apos publicar.

Verificacao: 261 arquivos / 2749 testes, TypeScript e build passaram. Cinco testes
novos cobrem fotos4/6, baseOnly, exportados, proibidos, pais/variacoes, estados
recentes, caminho do dashboard e ausencia das consultas duplicadas. Revisao
independente sem criticas/importantes; confirmou corpo do calculo identico.
Sem migration ou escrita no banco durante os diagnosticos.

## Sessao 2026-10-08 (produtos: tabela no navegador apos hidratacao)

Investigacao adicional solicitada pelo usuario apos as PRs #111/#112. HTTP
direto em producao, sem solicitar miniaturas, ainda demorou: Real Print (335),
HTML 11,9/7,8/5,9s, 1,69MB; RSC 3,5/5,1/3,7s, 551KB. Comel (998): HTML 26,8s,
3,74MB; RSC 3,3s, 651KB. Em uma requisicao de 10,8s, o delta global das consultas
relevantes no Postgres somou menos de 100ms de execucao. Amostragem nao mede
espera de conexao/rede nem todo o processamento Node; nao atribuir todo o atraso
ao SQL ou a um unico fator. A diferenca HTML/RSC sustenta testar evitar o HTML
da tabela completa no servidor.

`ProductsWorklist` agora monta o skeleton existente no servidor e na primeira
renderizacao do navegador. Um efeito monta `ProductsWorklistContent`, com os
hooks e corpo originais. A fila completa continua no RSC; nenhuma nova consulta,
API, paginacao ou limite de produtos. Props, filtros, selecao e editor permanecem
no componente interno estavel durante refresh de props.

Teste SSR com 1000 produtos falhou antes com 3.103.419 bytes; apos o ajuste o HTML
fica abaixo de 20KB. Hidratacao real sem erro, 40 linhas completas na ordem, fila
filtrada e selecao em massa verificadas. Suite: 260 arquivos / 2744 testes passou,
TypeScript e build passaram; revisao independente sem criticas/importantes.
O ganho em producao ainda precisa ser medido apos publicacao, incluindo lista
pronta e fotos. Criar todas as linhas no navegador ainda custa CPU, especialmente
em dispositivos lentos. Sem migration ou escrita em dados durante diagnosticos.

## Sessao 2026-10-08 (produtos: evitar pre-carregamento concorrente do menu)

PR #111 publicada e verificada no site de producao: rota do editor respondeu 200.
Navegacao planilha -> lista, mesmo Chrome/viewport/projeto, antes/depois: Real
Print (335), 13,5s -> 7,9s na primeira passagem e 2,4s na repeticao; Ferrari
02/10 (100), 6,9s -> 4,4s; Comel (998), 5,9s -> 4,9s. Tempos variam com
aquecimento e concorrencia; nao sao garantia de tempo para todos os usuarios.

O navegador tambem requisitava automaticamente varias telas do menu e o produto
do botao Continuar. Bloquear somente requests `next-router-prefetch` em producao
levou a lista Real Print a 1,37s com imagens e 1,32s sem imagens. A repeticao
normal de 2,4s indica que aquecimento tambem influencia a diferenca.

Desativado `prefetch` nos links do menu desktop/mobile e do WorklistHeader. Os
links continuam navegando pelo Next e exibindo feedback de carregamento; dados
de outras telas agora sao solicitados ao clicar. Nao houve mudanca nos dados,
filtros, permissoes ou exportacao. A melhoria desse segundo ajuste ainda exige
medicao apos publicacao, sem interceptacao no navegador.

Verificacao: 259 arquivos / 2742 testes passaram, TypeScript e build passaram;
revisao independente sem problemas criticos/importantes (mais 6 testes de menu e
feedback). Sem migration ou escrita no banco.

## Sessao 2026-10-08 (lentidao da lista: editor de texto sob demanda)

Incidente em varios projetos. Em producao, navegar da planilha para a lista de
335 produtos levou 16,1s; bloquear todas as imagens ainda levou 13,5s. Isso
mostra que os previews nao explicam toda a demora. A lista carregava galerias e
links dos candidatos para todos os produtos e serializava as descricoes inteiras,
embora esses dados sejam usados somente ao abrir o modal Texto.

`getProductQueue` agora consulta apenas os alertas de confianca dos candidatos e
envia `hasAi` em vez das geracoes completas. `TextEditModalLoader` busca o texto
atual e a foto da decisao vinculada em `/api/products/[id]/text-editor`. A rota
valida sessao/acesso e projetos ativos; o loader cancela ao fechar e permite
tentar novamente em caso de falha. Ordem, filtros e selecao em massa continuam
usando a fila completa.

Medicoes read-only contra os mesmos produtos: payload de 100 produtos passou de
430KB para 191KB; 335 produtos, de 1,60MB para 510KB (-68%); 998 produtos, de
1,61MB para 613KB. Comparacao local da mesma revisao de main, apos aquecer o dev
server: resposta HTML de 335 produtos caiu de 2,97MB para 1,76MB, e o tempo medio
de 2,23s para 1,74s. O editor abriu com titulo/descricao salvos, fechou normalmente
e nao registrou erros no navegador. O ganho em producao ainda requer verificacao
apos implantacao; as descricoes ainda sao lidas no servidor para calcular `hasAi`.

Verificacao: 259 arquivos, 2742 testes passaram; TypeScript sem erros. Revisao
independente sem problemas criticos/importantes. Sem migration ou alteracao de
dados dos produtos.

## Sessao 2026-09-17 (planilha: aba "Como preencher")

`addGuideSheet` em `lib/pricing-sheet.ts` (conteudo em `COMO_PREENCHER`, em ordem de
preenchimento) chamada pela rota da planilha como 4a aba. Margem desejada por produto
ja existia (linha 2 + valor digitado na linha), mas a celula do produto era `=$T$2` e o
cliente abria a formula achando que nao dava pra mudar. Agora a celula do produto que
segue a linha 2 sai VAZIA; digitar um valor vale so pra ela, apagar volta a seguir. As
contas leem 6 auxiliares escondidas novas (AJ-AO, `efTaxRate`...`efAffiliateShare`,
`IF(celula="",$X$2,celula)`), a planilha foi de 35 para 41 colunas. Margem da aba sem
valor fica vazia (sem preco-alvo). Kosmetique (150 ML + 150 Shopee) recalculada no
HyperFormula: 0 divergencias, 0 erros; linha 2 = 20% com um produto a 30% e depois
apagando os 30% fechou nas margens certas.

## Sessao 2026-09-17 (planilha: "Reserva p/ anuncios %" vira "Anuncio (% do preco)")

"10% do que?" - o nome nao dizia a base. So texto em `lib/pricing-sheet.ts`: cabecalho
da coluna N, avisos (com exemplo R$ 80 -> R$ 8 e leitura mensal = % do faturamento) e
patch note de 2026-09-16. Conta inalterada.

## Sessao 2026-09-16 (exportacao: foto propria tapa slot da IA)

Pedido: Vet Max Comprimido (Nova Nutre) nao exportava - "Faltam fotos aprovadas:
2-especificacoes, 3-avaliacoes". A geracao dos cards 2/3 bugou sem criar `ProductImage`
(sem linha, o botao Descartar nem aparece); operador descartou 1/4 e subiu 6 fotos
proprias (`extra-N`) aprovadas. `missingRequiredImages` (`lib/erp-export-shared.ts`)
agora libera quando as aprovadas que `countsAsRequiredPhoto` (4 da IA + extras
proprias, nunca referencia 5/6 nem tabela de medidas) cobrem o total exigido
(4 - descartadas, minimo 1) - mesma conta de `finalizeProduct`. Vale pra Bling e Olist.
Teste novo em `tests/foto-descartada.test.ts`.

## Sessao 2026-09-16 (planilha: TACOS vira reserva p/ anuncios)

Pedido: a Kosmetique ainda nao vende, entao nao tem TACOS nem % via anuncio pra medir,
e a planilha ficou complexa. `lib/pricing-sheet.ts`: coluna N renomeada "Reserva p/
anuncios %" (decisao do cliente; com vendas, gasto ads / faturamento total), "% via
anuncio" e "ROAS objetivo" escondidas no ML e na Shopee (formulas continuam, so
reexibir quando houver historico), aviso passa a indicar o ROAS minimo como meta da
campanha. Afiliado na Shopee sem mudanca. Patch note novo.

Depois (mesmo dia): Desconto/cupom saiu da linha de parametros (`PARAM_KEYS`) - e
decisao por produto; cada linha fica com o proprio numero (0 por padrao).

## Sessao 2026-09-16 (gpt-image-2.5: tarifas + A/B contra producao)

Pedido: avaliar os modelos novos da OpenAI (`gpt-image-2.5-sunburst`/`-flare`) pra trocar o
`gpt-image-2` dos cards 2/3.

**Mudancas**: `lib/image-cost.ts` cadastra os dois modelos 2.5 nas duas tabelas. Estimativa por
imagem vem da calculadora do guia `image-generation` (medium = 439 tokens de output x 1.756 do
gpt-image-2, mesmo preco por token); tarifa por token herdada da medida do gpt-image-2 (tabela
publica identica, recalibrar com dia fechado). Sem isso o worker gravaria so US$ 0,012
(referencia) no `PaidImageLog` por card. Teste novo em `tests/image-cost.test.ts`.

**A/B** (prompt real de producao, brief em cache, mesma referencia; script temporario
`scripts/diag-ab-modelo-imagem.ts`, read-only no banco): ducha Lorenzetti, lavagem a seco e
NexGard - sunburst/medium empatou ou ganhou nos 3, ~US$ 0,036 contra ~US$ 0,070 do card de
producao (input igual, ~4-5k tokens, domina o custo). Baby doll (moda intima) barrado `sexual` no
sunburst, no flare e TAMBEM no gpt-image-2 - nao e regressao do modelo novo.

**Nao feito**: troca da env em producao (`OPENAI_IMAGE_MODEL_TEXT=gpt-image-2.5-sunburst` no
worker, manual no EasyPanel); fotos 1/4 de cliente (`OPENAI_IMAGE_MODEL_PHOTO`) nao testadas.
Prazos: gpt-image-1 sai do ar 2026-10-23, gpt-image-1.5 (default do codigo em
`lib/image-roles.ts`) em 2026-12-01.

## Sessao 2026-09-14 (planilha de precificacao: TACOS/ROAS, afiliado, parametros por aba)

Pedido: conferir a planilha baixada (KOSMETIQUE, 150 produtos) e reservar ADS e
afiliado na Shopee e ADS no Mercado Livre. Primeira versao (abas separadas) e a
segunda (ADS %/Afiliado % descontados em toda venda) foram trocadas depois de
pesquisa: ads e cobrado por clique/impressao e afiliado so nos pedidos dele. Spec:
`docs/superpowers/specs/2026-09-14-planilha-tacos-afiliado-parametros-design.md`.

**Conferencia**: o arquivo salvo pelo Excel foi recalculado com HyperFormula - 0
divergencias entre formula e cache, taxas da Shopee batendo com `calculateShopeeFees`
e margem fechando na desejada no preco-alvo, nas 150 linhas de ML e de Shopee.

**Mudancas**:
- `lib/pricing-sheet.ts`, layout novo (30 colunas, A-AD): Embalagem (F), Desconto/cupom %
  (M), TACOS % (N) entram no lucro/preco-alvo; Preco minimo (U, lucro zero), ROAS minimo
  (W) e ROAS p/ margem desejada (X) = preco / (lucro + TACOS - preco x margem desejada);
  Comissao afiliado % (Y) NAO entra no lucro - vira Margem via afiliado (Z) e Comissao
  max. afiliado (AA), sobre o preco sem cupom. Tudo que nao existe no banco sai em 0.
- **Linha 2 = parametros da aba** (impostos, desconto, TACOS, margem desejada, afiliado),
  cada um acima da propria coluna. Valor = o mais comum entre as linhas; linha com o
  mesmo valor vira `=$T$2`, linha diferente fica com o numero (nao segue). Cabecalho
  foi para a linha 3, dados comecam na 4.
- `COL` passou de 26 colunas: `columnLetter` gera AA/AB. Escondidas: ML esconde as 3 de
  afiliado; TikTok esconde TACOS, ROAS e afiliado; Shopee mostra tudo.
- **Preco de venda (O) virou formula** `IF(alvo="",cotado,IF(ABS(alvo-cotado)<0.02,cotado,ROUNDUP(alvo,2)))`:
  no preco cotado fica o da tela; mudou margem/TACOS/custo, segue o alvo. Digitar um preco
  fixa a linha. Cache de todas as colunas usa esse preco (`precoDaPlanilha`). Pra nao virar
  referencia circular, `alvoPorFaixas` so aponta pra celula de frete sem lista de cenarios.
- ROAS/comissao max. com folga < 1% do preco mostram "sem espaço"/"sem lucro" (antes o
  preco exato na margem com TACOS 0 dava ROAS de 59060x).
- Teste de estresse (HyperFormula, 13 projetos reais + sintetico, ~500 mil verificacoes)
  achou e corrigiu: formula de preco-alvo passando de 8192 caracteres (Casa Polidor, ate
  12115 - o Excel apaga a formula) -> 4 colunas auxiliares escondidas (AE alvo bruto, AF
  minimo bruto, AG soma dos %, AH custos em R$), MIN sem duplicar; comissao da celula
  "igual" por 1 ponto enquanto o alvo usava a exata (margem fechava ate 0,1 ponto abaixo ao
  trocar cenario) -> tolerancia 0,01 ponto; ROUNDUP pulando 1 centavo em alvo exato ->
  ROUNDUP(ROUND(alvo,6),2); `fullCalcOnLoad` na rota. Margem 0% agora vale (ISNUMBER).
- Rota da planilha: continua com as 3 abas.
- **Revisao 2026-09-15** (conferindo a Kosmetique): no preco-alvo "ROAS p/ margem desejada"
  virava 1/TACOS em todas as linhas (TACOS 5% -> 20x nos 150 produtos), o que exige ACOS <=
  TACOS - so com 100% das vendas via anuncio. Trocado por premissa "% faturamento via anuncio"
  (X) + "ROAS objetivo" (Y) = % via anuncio / TACOS, vermelho abaixo do ROAS minimo. Afiliado
  ganhou "% faturamento via afiliado" (AA) e o preco reserva comissao x % via afiliado x (1 -
  desconto) (entra em taxas e na aux de %); "Comissao max. afiliado" saiu (viraria a propria
  premissa). Layout agora A-AE visiveis + AF-AI auxiliares. `scripts/stress-planilha-precificacao.ts`
  (one-off nao commitado) ainda confere as colunas antigas.

## Sessao 2026-09-14 (robo de fotos: modelo do Codex fixo em Terra)

Pedido: no primeiro dia da semana a cota Codex caiu rapido - suporte@ 13% e vitor@
66% ate ~10h. Diagnostico com os logs locais do Codex e o painel /usage:

- **O robo nao passava modelo** pro `codex exec`. Como `isolateCodexHome` faz symlink
  do `config.toml` do PC, valia o `model` de cada maquina; sem essa linha, o Codex
  0.154 abre no `gpt-6-astra` (testado com um CODEX_HOME contendo so o auth.json).
- **Cota por foto**: nesta maquina (config em Sol), 11/09 = 45 fotos em 1h, cota
  34->38%, ou seja <=0,09% por foto. Em 14/09: vitor@ 73 fotos / 66% (~0,9%),
  suporte@ 20 fotos / ~12% (~0,6%), com os mesmos ~50 mil tokens por foto. Mesmo
  volume de token com ~10x de cota = suspeita forte de modelo mais caro (Astra) nos
  PCs dos operadores. Nao confirmado PC a PC - o banco nao grava o modelo por imagem.
- `gpt-image-2`/`gpt-image-1.5` nas sessoes do robo e so texto de instrucao do Codex;
  a chamada `image_gen__imagegen` nao tem campo de modelo.
- A medicao do commit 3ae7b98 (233 fotos = 5%, ~0,02% por foto) estava otimista: os
  dias limpos desta maquina dao 0,07-0,10% por foto no Sol.

**Mudancas**:
- `scripts/codex-image-lib.mjs`: `-c model="${CODEX_MODEL || "gpt-5.6-terra"}"` em todo
  `codex exec` do robo, no mesmo padrao do `CODEX_REASONING`. Sol volta com
  `CODEX_MODEL=gpt-5.6-sol` se a revisao comecar a reprovar.
- `.env.example`: documenta `CODEX_MODEL`.

**Distribuicao**: no Mac o atalho (`robo-fotos-launcher.command`) baixa os scripts a
cada abertura - pega a correcao sozinho depois do deploy. No Windows o `iniciar.cmd`
nao baixa nada: cada operador precisa baixar o zip de novo.

**Confirmado depois**: o PC do Eduardo (68 fotos na vitor@ no dia) estava no
`gpt-6-astra`; o do Arthur em `gpt-5.6-sol` (xhigh no config, mas o robo sobrepoe o
raciocinio pela linha de comando).

**Teste do Terra** (Eritros Tabs, Nova Nutre, fotos 1 e 4 com o mesmo prompt do robo,
sem claim e sem upload, conta suporte@):
- Qualidade: igual as aprovadas de 30/08 - embalagem, logo, cores e cena fieis; o texto
  miudo do rotulo sai um pouco pior.
- Cota: sonda antes, entre e depois das 2 fotos = 22% -> 22% -> 22% (menos de 1 ponto
  somado; o Codex informa o % inteiro). 16-17 mil tokens novos por foto, igual ao Sol.
- O modelo de texto NAO so repassa o prompt: reescreve (~19k -> ~3k caracteres) e
  descreve o produto olhando a referencia. A fidelidade depende dele.
- Nenhum `gpt-image-2.5` citado: a skill de imagem do Codex so menciona gpt-image-2 e 1.5.

Testes: `codex-home-isolado` (1 arquivo, 12 testes, 2 novos: default Terra e troca por
`CODEX_MODEL`). `tsc --noEmit` sem erros. Suite completa nao rodada.

Pendente: acompanhar reprovacoes das fotos 1/4 com Terra nos primeiros dias; conferir o
`model` do `config.toml` dos PCs para o uso interativo; achar quem usa o Codex direto na
suporte@ (5 pontos em 1h30 sem nenhuma foto de robo).

## Sessao 2026-09-11 (varredura: card de catalogo ficava sem venda)

Pedido: a varredura da Samba Toys trazia "venda em 2/33", "12/60". Diagnostico no
banco (so leitura) comparando as 5 ultimas rodadas:

- **Mercado, nao bug**: o ML so publica `sold_quantity` a partir de 25 vendas (menor
  valor visto nas 5 rodadas). Brinquedo tem 15% dos anuncios acima disso; roupa, ~62%.
- **Bug**: card de catalogo linka `/p/MLB29338349` (id do PRODUTO); o anuncio vencedor
  vem em `wid=MLB7492066124`. A telemetria e indexada pelo anuncio, entao nenhum card
  de catalogo casava - 236 dos 309 cards sem telemetria na rodada. Roupa quase nao tem
  catalogo (0-2%), por isso so apareceu em brinquedo/aquecedor (17-19%).

**Mudancas**:
- `scripts/ml-search-dom.mjs`: id do card vem de `wid=` quando existe, senao do link.
  Tambem corrige o permalink salvo do card de catalogo.
- `PARSER_VERSION`/`SCAN_PARSER_VERSION` 6 -> 7.

Verificado numa busca real salva, extrator rodado offline: antes 53/60 cards casavam
com a telemetria (11 com venda), depois 59/59 (14 com venda - todos que o ML publica).
Testes: `ml-search-parse`, `scan-termo`, `scan-comparability` (3 arquivos, 20 testes).
Suite completa e `tsc` nao rodados (mudanca so em script do robo + constante).

## Sessao 2026-09-10 (precificacao ML: tipo de anuncio na rodada + preco simulado salvo)

Pedido: a geracao sempre calculava a margem pelo Premium, e o "Preco de venda" do
Simular anuncio voltava pro recomendado no F5.

**Mudancas**:
- `MlPricingPanel`: select "Tipo de anuncio" nas regras da rodada (padrao = tipo do
  ultimo resultado ok, senao Premium), enviado como `listingTypeId`.
- `generate-ml-prices`: escolha da rodada > `ProductReview.pricingListingTypeId` > `gold_pro`.
- `PricingProductResult.simulatedPrice` (migration `20260910120000_pricing_result_simulated_price`,
  so ADD COLUMN nullable) + `PUT /api/pricing/results/[id]/simulated-price`, chamado no
  `onBlur` do input em `ProductSimulator`. Nao mexe em `suggestedPrice` nem na aprovacao;
  rodada nova cria resultado novo, entao o preco simulado zera ao regerar.

## Sessao 2026-09-10 (aba Shopee da planilha de precificacao recalcula por faixa)

Pedido: planilha interativa da Shopee igual a do ML. A aba ja existia, mas com
comissao e taxa fixa congeladas no preco salvo - trocar o preco pra outra faixa
da Shopee (R$80/R$100/R$200) dava taxa errada.

**Mudancas**:
- `lib/shopee-pricing.ts`: `shopeeFeeBands(sellerType)` escreve a politica
  `shopee-br-2026-03` como faixas "comissao% + fixo" (abaixo de R$8 a taxa fixa e
  metade do preco -> +50%; CPF >450 pedidos -> +25% ate R$11,98, depois +R$3).
- `lib/pricing-sheet.ts`: `buildShopeeSheetRow` deixa de ser alias e usa essas
  faixas como `segments` (mesmo mecanismo do degrau do ML). `SHOPEE_BANNER` proprio
  (o banner do ML falava de categoria/cenario/cotacao). `addPricingSheet` ganhou os
  parametros opcionais do banner e de colunas escondidas: a aba Shopee esconde
  Categoria, Cenario e Frete (`SHOPEE_HIDDEN_COLUMNS`) - escondidas, nao apagadas,
  pra nao mudar a letra das formulas. Frete da Shopee e sempre 0 no nosso calculo
  (a geracao nunca preenche `sellerShippingCostCents`; o frete gratis sai da comissao).
- `lib/pricing-sheet-results.ts`: inclui `pricingRun.sellerType`.
- **Dois bugs antigos da planilha do ML corrigidos na raiz** (so apareciam quando o
  Excel recalcula - o `result` em cache feito em JS escondia os dois):
  1. `alvoPorFaixas`: denominador sem parenteses (`/1-taxa-...`) - preco-alvo de
     produto com degrau ou com lista de cenarios com degrau saia errado ao mexer.
  2. `faixaFormula`: `.reverse()` deixava a faixa mais baixa por fora da cadeia de
     IF; com 3+ faixas o preco caia sempre na segunda.
  Tambem: com frete igual em todas as faixas o alvo referencia a celula de frete.

**Verificacao**: `tests/pricing-sheet*.test.ts` 45 testes passando (inclui checagem
da tabela contra `calculateShopeeFees` centavo a centavo ate R$300), `npx tsc --noEmit`
limpo. Recalculo real das formulas com HyperFormula (fora do repo) numa planilha
com precos trocados para R$250/85/40 e CPF a R$50: taxas, lucro e preco-alvo batem
com o motor (alvo 1 centavo acima, do lado seguro). Suite completa nao rodada.

## Sessao 2026-09-09 (403/timeout no otimizador de imagem do Next)

Sintoma: log de producao cheio de `upstream image response failed ... 403` (pagina
de anuncio do ML entregue ao `/_next/image`), `_next/image?url=...easypanel.host/_next/image?url=...`
(proxy aninhado) e `TimeoutError code: 23` no download de imagem do Storage.

**Causa**: `rehostImageUrl` devolvia o PROPRIO link quando `fetchImageBytes` nao
conseguia baixar (link privado, pagina HTML, URL assinada expirada), e as rotas de
foto por URL gravavam esse fallback. Depois `imageThumb()` mandava qualquer
`http(s)` pro otimizador do Next, que baixava a pagina do ML e tomava 403 - ou
ficava baixando original de 1,5 MB ate estourar o timeout interno.

**Mudancas** (spec/plano: `docs/superpowers/{specs,plans}/2026-09-08-validacao-urls-imagem*`):
- `lib/image-rehost.ts`: `rehostImageUrl` agora devolve `string | null`; `null`
  significa "nao consegui provar que e imagem publica". Fallback de link cru removido.
- `app/api/products/[id]/reference-photo` e `.../manual-reference-photo`: recusam com
  `400` quando o rehost devolve `null` (nao gravam nem upsertam slot).
- `app/api/products/[id]/own-images` e `.../ai-reference-images`: mesmo `400` no lugar
  do `images.push(url)` cru - sem escrita no Prisma e sem debitar credito.
- `lib/image-thumb.ts`: classificacao pura da URL. Pagina do ML, `orgbling.s3.amazonaws.com`
  e qualquer `/_next/image` viram `undefined` (sem miniatura); so o Storage publico do
  Supabase passa pelo otimizador; outro host externo valido (ex. `mlstatic.com`) e
  exibido direto, sem custo de servidor.
- `components/products/ProductsWorklist.tsx`: usa `frameThumb` e cai no estado
  "sem foto" (`ImageOff`) em vez de renderizar `<img>` sem `src`.
- `lib/invalid-image-url.ts` + `scripts/diag-invalid-image-urls.ts`: diagnostico
  SOMENTE LEITURA dos dados legados. Nada e apagado automaticamente; rodar contra
  producao com `npx tsx scripts/diag-invalid-image-urls.ts` e conferir antes de
  qualquer limpeza.

**Verificacao**: `npm test` 242 arquivos / 2598 testes passando, `npx tsc --noEmit`
limpo, `npm run build` ok.

**Varredura de producao (read-only, 2026-09-09)**: 12.413 ProductReview + 61.359
MercadoLivreCandidate + PricingCompetitor/ProductMlCompetitorSelection: ZERO URL de
pagina do ML persistida hoje (as que apareciam no log 403 eram de produto ja
excluido). Unico caso legado real: 1 `ProductImage` (slot `extra-1`,
id `cmtizcfg300q2ef6fjqfoqttu`, produto `cmsrwowb206og92hqzf7ok6b4`) com `publicUrl`
= `/_next/image` DUPLAMENTE aninhado envolvendo a URL boa do Storage
(`.../airef/1788190104993-0.jpg`). Nao foi corrigido automaticamente: a URL real
sai de decodificar o parametro `url` duas vezes. Com o `imageThumb` novo esse
registro ja para de bater no otimizador (cai em "sem foto").

## Sessao 2026-09-09 (preco de venda editavel na simulacao de produto do ML)

Pedido do dono: na aba de precificacao, o modal "Simular produto" so ia de
margem desejada -> preco. Faltava o caminho inverso que a precificacao avulsa
ja tinha (`ProductSimulator`, `components/PricingDecisionTable.tsx`): digitar o
preco de venda e ver quanto a margem cai.

**Mudancas**:
- `app/api/projects/[id]/simulate-ml-price/route.ts`: aceita `price` no body.
  Com preco, chama `evaluateMlPriceScenario` (ja existia em
  `lib/ml-pricing-scenarios.ts`, cota comissao/frete oficiais naquele preco e
  devolve margem); sem preco, mantem `calculateMlPricingScenario`
  (margem -> preco). `marginPercent` so e obrigatorio no modo margem.
- `components/MlSimulateProductModal.tsx`: o tile "Preco sugerido" virou campo
  editavel "Preco de venda". Edicao recota com debounce de 500ms e descarte de
  resposta velha (`repriceId`), mesmo padrao do simulador avulso. O campo
  continua renderizado quando a cotacao fica indisponivel, senao o operador
  ficava sem como voltar o preco.
- Payload extraido pra `simulationBody()` - os dois modos mandam os mesmos
  campos, so muda o `price`.

Escopo: so Mercado Livre. Shopee e TikTok tem modais espelhados com a mesma
limitacao (`evaluateShopeePrice`/`evaluateTikTokPrice` ja existem) - nao
alterados nesta sessao.

**Verificacao**: `npm test` 237 arquivos / 2549 testes passando (inclui caso
novo do modo preco fixo em `tests/simulate-ml-price-route.test.ts`),
`npx tsc --noEmit` limpo.

## Sessao 2026-09-08 (exportacao Olist escolhia historico excluido)

Sintoma: o lote da `New Store 2° Parte` falhava em massa com `HTTP 404 —
Produto não encontrado` ao atualizar produtos no Olist/Tiny.

**Causa confirmada**: `GET /produtos?codigo={sku}` devolve tambem variacoes e
registros historicos excluidos que nao aparecem como produtos duplicados ativos
no painel do Tiny. A busca local escolhia o primeiro item com SKU igual. Nos 30
SKUs investigados, esse primeiro item era uma variacao excluida; havia exatamente
um produto normal ativo mais adiante na mesma resposta.

**Correcao** (`lib/olist-products.ts`):

- produto simples so aceita um unico candidato `tipoVariacao=N`, `situacao=A`;
- produto com variacoes so aceita um unico pai `tipoVariacao=P`, `situacao=A`;
- variacoes, excluidos, tipo incompativel e mais de um ativo bloqueiam antes de
  qualquer PUT/POST;
- todo modo, inclusive `create`, consulta o SKU; POST de criacao so acontece
  quando nenhum item tem o SKU exato;
- `olistProductId` salvo so e reutilizado depois de GET confirmar ID, SKU, tipo e
  situacao ativa; se falhar, volta para a busca segura;
- resolucao/criacao de marca acontece somente depois da validacao do produto;
- resposta 200 da busca com formato inesperado bloqueia em vez de criar.

**TDD**: `tests/olist-product-resolution.test.ts` cobre a classificacao pura;
`tests/olist-anexos.test.ts` prova que cenarios inseguros nao chegam a escrita e
que ID persistido excluido nao recebe PUT; a rota prova que encaminha o ID salvo.

**Verificacao somente leitura com dados reais**: 30/30 SKUs resolveram para um
unico produto normal ativo, zero bloqueados. `1153 -> 345455553` e `2846 ->
345455745`; os IDs de variacao/excluidos foram ignorados. Foram usados apenas GET
e consultas de banco, sem PUT/POST no Olist.

Suite Olist: 12 arquivos, 77 testes, verde. Suite completa: 238 arquivos, 2572
testes, verde. `tsc --noEmit` limpo.

## Sessao 2026-09-02 (busca do ML nao rodava em produto vindo do Bling)

Sintoma relatado: projeto Infinium (50 produtos importados do Bling) nao trazia
anuncio nenhum, e "rerodar a busca do ML" nao mudava nada.

**Causa**: `rawSheetPatch` (`lib/bling-import.ts`) gravava na linha so Custo,
PesoLiquido, PesoBruto, Largura, Altura, Profundidade e a descricao. Nome, codigo
e GTIN iam so pras COLUNAS do ProductReview. Mas a busca monta a consulta a partir
da LINHA (`normalizeSpreadsheetRow` le Nome/Codigo/GTIN de `rawSpreadsheetData`), e
`app/api/products/[id]/relookup/route.ts` tem a porta:

```ts
if (!row || (!row.LinkAnuncio && !row.Nome && !row.GTIN)) return { skipped: "sem_dados" }
```

Todo produto vindo do Bling batia ali e voltava `ok: true` - falha SILENCIOSA, sem
erro na tela. Prova: zero WebhookLog nos 50 produtos do Infinium (nenhuma chamada
saiu), contra 311 `ml_lookup` com sucesso no mesmo periodo em projetos de planilha.

**Fix**: `identityPatch` (Nome/Codigo/GTIN) entra na criacao SEMPRE; na atualizacao
so preenche chave FALTANTE - produto que veio de planilha mantem a identidade da
planilha, que e a que o operador curou em cima.

**Backfill**: `scripts/backfill-identidade-linha-bling.ts` (`--projeto X --apply`).
Rodado so no Infinium (50) por decisao do dono. Ficaram 833 produtos com o mesmo
buraco em 8 projetos: MegaAr 257, Loves Day 145, Mega10 129, Fellas 88, Real Print
75, Casa Polidor 74, HL Imports 47, Otica Redlux 18.

**Verificado com dado real** (2 produtos do Infinium, chamada de verdade a API do
ML): 6 candidatos cada. Os endpoints da busca (`products/search`,
`domain_discovery`) respondem normal - nao sao os que dao 403.

Um teste antigo (`preserva custo quando o Bling omite o campo`) travava "linha
vazia vira null"; com a identidade sempre presente isso mudou de contrato, e ele
passou a checar o que de fato protegia: o Custo sumir da linha.

Suite: 235 arquivos, 2531 testes, verde; `tsc --noEmit` limpo.


## Sessao 2026-09-02 (botao do menu ancorado no cabecalho)

Reclamacao do dono: "o posicionamento desse botao ta muito ruim aqui... tem que
ficar do lado de um titulo, nao algo solto, tem que achar um lugar onde ele
caiba". O botao flutuante (`fixed left-0.5 top-2`) encostava no breadcrumb em
todas as telas de lista.

- `NavReopenButton` (`components/AppShell.tsx`) virou componente unico - a tela do
  produto ja tinha uma copia inline dele em `ProductQueueNav`.
- O `Kicker` (`components/hud/index.tsx`) hospeda o botao. Foi o unico ancoro que
  pegava as ~24 telas de uma vez: praticamente todo cabecalho comeca com ele.
  Prop `semMenu` para os Kickers que NAO sao cabecalho de tela (PatchNotesPanel,
  ProjectsBoard, OpportunityWorkbench x2) - la sairia um segundo botao na pagina.
- Morreram junto o botao flutuante, a prop `botaoDeMenuNaPagina` do AppShell e a
  "canaleta" de 1,75rem: nao existe mais tela sem lugar pro botao.

**Armadilha que pegou no teste**: a regra `html.nav-collapsed .app-content` nao
era so a canaleta - era ela que ANULAVA o `lg:pl-56` (224px de recuo da sidebar).
Apagando a regra inteira o conteudo ficou com um buraco de 224px a esquerda com o
menu fechado. A regra continua existindo, agora com `padding-left: 0`.

Suite completa: 233 arquivos, 2521 testes, verde; `tsc --noEmit` limpo.
## Sessao 2026-09-02 (descartar foto sem regerar + marca d'agua no prompt)

### 1. Marca d'agua proibida nas imagens geradas (PR #53)

Pedido do dono: "nao pode possuir marca dagua nas imagens". O bloco `FIDELITY`
manda reproduzir rotulo/logo "exatamente como aparece na foto de referencia" - se
a foto do fornecedor tem marca d'agua (@ do vendedor, URL, selo de banco de
imagem), isso virava ordem de COPIAR. Uma linha nova em `COMMON_RULES_BASE`
(`scripts/image-prompt.mjs`) abre a excecao: marca d'agua nao e parte do produto,
gera sem ela e sem substituir por outra. Vale para as 4 imagens, robo local e
worker pago (as duas rotas passam por `commonRules()`).
Teste: `tests/image-prompt-marca-dagua.test.mjs` (a regra sobrevive aos filtros de
`commonRules()`: `sceneOnly`, `grade`, `comModelo`).

### 2. Botao de lixeira: descartar uma foto (status `discarded`)

Pedido do dono: "sempre que eu recuso ele gera outra, mas as vezes eu nao quero
usar aquela foto". Novo status `discarded` em `ProductImage.status` - sem
migration, o campo ja e `String`.

**Nao regera de graca**: as duas filas (`/api/images/pending` e
`pendingWorkerSlots`) so refazem `rejected`/`queued`/`generating` abandonado -
qualquer outro status ja bloqueia. Nada a mudar la; o teste tranca isso.

**O que precisou mudar** foi tudo que exigia as 4 fotos, senao o produto ficava
travado pra sempre (a descartada nunca vira aprovada e ninguem gera outra):
- `lib/erp-export-shared.ts` (`missingRequiredImages`): slot descartado sai dos
  obrigatorios - decisao do dono, exporta com 3 fotos.
- `lib/product-status-humano.ts`: `imageCounts` devolve `necessarios` (4 menos as
  descartadas, minimo 1); `statusHumano` e `imageCategory` usam isso no lugar da
  constante. Descartar as 4 NAO vira "pronto".
- `lib/product-report.ts` (`finalizeProduct`): mesma conta - sem isso o produto
  entregue com 3 fotos nunca aparecia como finalizado no relatorio E o credito do
  cliente nunca era debitado (`maybeConsumeCredit` passa por aqui).
- `lib/product-queue.ts`: contador "fotos para revisar" da lista.
- `components/ProductImagesPanel.tsx`: botao de lixeira nos 4 slots, selo
  "Descartada - fora do anuncio", chip `X/necessarias`, e "Aprovar todas" nao
  ressuscita descartada. Reversivel: Aprovar devolve a foto pro anuncio.

So os 4 slots principais ganharam o botao - 5/6 e tabela de medidas ja sao
opcionais e nunca seguram exportacao, entao deixar pendente basta.

Teste: `tests/foto-descartada.test.ts` (4 casos). Suite completa: 233 arquivos,
2521 testes, verde; `tsc --noEmit` limpo.


## Sessao 2026-09-01 (tela do produto: colunas rolam por dentro, abas na barra)

Varias rodadas de ajuste fino com o dono, todas na tela do produto.

### 1. Chegar no "Proximo" sem subir a tela

Reclamacao: "quando desco nao consigo ver mais a barra e tenho que subir tudo so
pra clicar no proximo".

**Primeira tentativa (descartada)**: `sticky` na barra. Ficou pior - ela passava
por cima do conteudo e o cabecalho da coluna esquerda sumia atras dela. Eram TRES
sticky brigando: a barra do menu (top-0), a nova (top-14, com um vao de 11px onde
o conteudo aparecia) e a coluna "Detalhes tecnicos", que ja era `xl:sticky
xl:top-6` - ou seja, grudava ACIMA das outras duas.

**O que ficou** (ideia do dono): no `xl` a PAGINA nao rola. Ela ocupa a altura da
tela (`xl:h-[calc(100vh-1rem)]` + `xl:flex-col`) e quem rola sao as DUAS colunas,
cada uma por dentro - a da esquerda ja era assim. Titulo e barra ficam sempre
visiveis sem `sticky` nenhum, sem z-index, sem nada se sobrepondo.

`min-h-0` nos filhos flex e obrigatorio: sem ele o item nao aceita encolher e o
`overflow` das colunas simplesmente nao dispara. A altura sai de uma CONTA, nao
de um numero chutado, entao nome de produto com 2 linhas nao quebra o layout.

### 2. Abas subiram para a barra

As etapas (Anuncio/Descricao/Imagens) ficavam acima dos paineis e sumiam ao rolar.
Foram para a barra do topo, ao lado do chip de status.

Isso obrigou a separar quem CONTROLA de quem EXIBE: as abas estao na barra e os
paineis na coluna da direita, dois pontos distantes da arvore. Nasceram
`ProductStageProvider` (contexto com a etapa ativa + atalhos 1/2/3, A e setas) e
`ProductStageTabs` (so a tablist). `ProductReviewTabs` ficou so com os paineis.
Passar callback pela pagina nao daria: ela e server component.

A barra de progresso era `flex-1` e comia a linha inteira; virou largura fixa com
`ml-auto`, encostada a direita, pra caber as abas.

### 3. Botao "Abrir GPT e baixar fotos" removido da tela do produto

"Funcionalidade que ninguem usa mais" (dono). Saiu tambem o texto de aviso, as
variaveis que so existiam pra ele (`gptPhotoCount`, `gptDisabledReason`,
`photoDescription`) e o helper `htmlToPlainText`, que ficou orfao.

**Continua no `TextEditModal`** (botao "Texto" da lista) - o dono nao respondeu se
aquele tambem sai. Se sair, da pra apagar `ProductPhotoGptButton` inteiro.

### 4. Espaco: a faixa do topo e o padding

A faixa `sticky` do AppShell tinha 45px de altura em TODA tela do app por causa de
um botao so. Removida. O botao de recolher voltou pra dentro do menu (ao lado da
marca) e o de abrir virou condicional (ver abaixo).

`<main>` foi de `lg:p-8` (32px em volta) para `lg:px-3 lg:py-2` (12/8px) - o
padding de baixo era a "barra" vazia que o dono via no rodape.

Cabecalho do produto: titulo `text-3xl` -> `text-2xl`, `mb-6` -> `mb-3`, e a barra
de navegacao de `p-4` -> `px-4 py-2.5`.

### 5. Onde mora o botao de abrir o menu

Tres tentativas ate acertar: flutuante no topo (cobria o titulo), no meio da
lateral ("ficou muito esquisito"), e enfim DENTRO da barra, colado a esquerda do
"Anterior" - onde o dono apontou.

`AppShell` ganhou `botaoDeMenuNaPagina`: a tela que hospeda o botao na propria
barra nao recebe o flutuante NEM a canaleta de 28px da esquerda (classe
`sem-canaleta`), entao o conteudo encosta na borda. As demais telas seguem com o
flutuante, agora no topo da canaleta.

`toggleNav` virou export do AppShell pra ser reusado pela barra do produto.

### Verificacao

232 arquivos / 2.517 testes, `tsc --noEmit` limpo.

**Teste instavel visto uma vez**: `tests/ml-pricing-extension-content.test.ts`
("rejeita duas abas no mesmo fluxo") falhou numa rodada da suite completa e passou
sozinho e na rodada seguinte. Nada a ver com este trabalho (e fluxo de abas da
extensao). Se reaparecer no CI, investigar de verdade.

## Sessao 2026-09-01 (fila de revisao segue o filtro da lista)

Pedido do dono: "quando a gente filtra e ve que tem 5 produtos pra revisar e
clica em revisar, deve criar uma fila so daqueles produtos. Se um produto que eu
preciso revisar e o 3 e o outro e o 100, eu tenho que passar 97 produtos ate
chegar la, ou sair da tela e voltar pro filtro."

`app/products/[id]/page.tsx` montava a navegacao com `getQueueOrder(projectId)` -
a fila do PROJETO INTEIRO - e andava por indice. O filtro da lista e client-side
(`visible` em `ProductsWorklist`) e nao chegava ali de jeito nenhum.

### Por que nao refazer o filtro no servidor

Seria duplicar `matchesFilter`/`imageMatches`/`relationBucket`/categoria na
pagina do produto E carregar a fila completa com imagens e geracoes pra
reaplicar - exatamente o que o PR #43 tirou de la (11,4 MB / ~21s num projeto de
998 pra ler dois campos). O que a lista mostra ja e a resposta; basta carregar.

### Como ficou

`lib/filtered-queue.ts`: a lista grava em localStorage, por projeto, os ids do
que esta na tela NA ORDEM EXIBIDA (`useEffect` sobre `visible`). A pagina do
produto le e usa pra Anterior/Proximo/contador/barra.

**Fila FIXA, nao viva** (o dono escolheu entre as duas): revisar um produto NAO o
tira da fila. O contador nao encolhe embaixo do operador e o "Anterior" ainda
volta pro que ele acabou de aprovar. Fila viva terminaria em zero, mas move o
chao durante o trabalho.

`posicaoNaFila` e uma funcao PURA em `lib/filtered-queue.ts`, separada do hook
`useFilteredQueue` de proposito: os testes do repo rodam em ambiente node e assim
a regra e testada sem arrastar React pra dentro deles.

`ProductQueueNav` (client) substituiu o bloco que o servidor renderizava. Os
valores calculados no servidor viram FALLBACK - produto fora da fila (link
direto, busca, fila de outro filtro) navega pela fila do projeto, como antes.
Nunca fica sem saida.

A leitura do localStorage fica em `useEffect`, nao no render: no servidor ele nao
existe e ler no render daria hydration mismatch. O primeiro paint mostra o
fallback e troca no mount - muda numero, nao muda layout.

### Detalhes

- **As setas do teclado usam a MESMA fila** (`ProductReviewTabs`). Botao numa fila
  e teclado noutra faria o operador parar em produtos diferentes conforme o que
  usasse.
- **"(filtrados)" ao lado do contador**: sem isso, "2 de 5" num projeto de 300
  parece produto sumido.
- **Ordem visual intocada**: `ProductQueueNav` recebe `children` pra que status,
  "N pendentes" e o botao de pular fiquem exatamente onde estavam, entre o
  contador e a barra.
- **`pendingCount` e "Proximo pendente" seguem do projeto inteiro** - sao
  informacao sobre o PROJETO, nao sobre a fila.
- **localStorage e nao sessionStorage**: abrir produto em outra aba e habito
  comum e sessionStorage nao atravessa aba. Fila velha nao atrapalha porque so e
  usada quando o produto atual esta DENTRO dela.

### Verificacao

232 arquivos / 2.517 testes, `tsc --noEmit` limpo. `tests/filtered-queue.test.ts`
(14 casos: storage bloqueado, JSON corrompido, entrada que nao e id, produto fora
da fila, fila nao lida, fila unitaria).

## Sessao 2026-09-01 (TimeoutError code 23 em producao: crash loop do otimizador)

Log de producao, repetido sem parar, colado pelo dono duas vezes ("continua dando
esse erro, pense mais sobre o problema"):

```
⨯ [Error [TimeoutError]: The operation was aborted due to timeout] { code: 23, ... }
⨯ upstream image response timed out for https://...supabase.co/.../4-ambientada.png
   ▲ Next.js 15.5.18  - Network: http://10.11.1.248:3000   ✓ Ready in 1448ms
   ▲ Next.js 15.5.18  - Network: http://10.0.2.209:3000    ✓ Ready in 1325ms
   ▲ Next.js 15.5.18  - Network: http://10.11.2.0:3000     ✓ Ready in 1282ms
```

### O ciclo (nao era o Supabase lento)

1. `ProductsWorklist` NAO pagina: 300 produtos x (1 miniatura de 96px + 4 de
   48px) = ate **1.500 chamadas a `/_next/image` no mesmo instante**. As tags sao
   `<img>` cru (`lib/image-thumb.ts` monta a URL do otimizador na mao), entao
   **nao havia `loading="lazy"`** - nada era adiado.
2. Cada chamada faz o CONTAINER baixar o original do Supabase (medido: 2.762.506
   bytes) e redimensionar com sharp.
3. `TimeoutError code: 23` e o proprio otimizador do Next: ele usa
   `AbortSignal.timeout` (7s) no fetch do upstream - por isso e um `DOMException`
   com a lista de constantes de DOM, e nao erro de rede. Confirmado que nao vem
   do nosso codigo: o unico `AbortSignal.timeout` do repo esta em
   `lib/bling-client.ts`.
4. **O HEALTHCHECK matava o container.** `/api/health` nao toca banco nem sessao
   (ver `app/api/health/route.ts`), entao ela so demora quando o EVENT LOOP esta
   ocupado. Com `--timeout=10s --retries=3`, 90s de resize enfileirado = 3
   strikes = reinicio. Bate com os IPs diferentes a cada `Ready in`.
5. **O reinicio reabria o ciclo**: `minimumCacheTTL: 31536000` guarda a miniatura
   em `.next/cache/images`, DENTRO do container, e o `Dockerfile` nao monta
   volume. Reiniciou -> cache vazio -> proxima abertura e fria -> passo 1.

Doenca destruindo o remedio. Por isso nao passava sozinho.

### De onde veio

PR #42 (`6d5e544`, hoje 11:49). Ele trocou `<img src={framePhoto}>` por
`<img src={imageThumb(framePhoto, 96)}>` e resolveu um problema real: a lista
baixava ~2,1 GB por abertura, caiu pra 1,12 MB. Mas MUDOU DE LUGAR quem faz o
trabalho - do navegador de um operador para o nosso container, 1.500x de uma vez.
Faltou o lazy e faltou ver que o cache do otimizador morre a cada reinicio.

### Correcao

1. **Causa**: `loading="lazy"` + `decoding="async"` nas duas miniaturas da lista.
   HTML nativo. 1.500 chamadas simultaneas -> as ~40 que cabem na tela.
2. **Ciclo**: `HEALTHCHECK` de `timeout=10s/retries=3` para `timeout=30s/retries=5`
   (e `start-period` 30s -> 60s). Nao afrouxa a deteccao de container morto:
   processo caido RECUSA a conexao na hora e nao consome o timeout. So para de
   confundir "ocupado" com "morto". `tests/docker-healthcheck.test.ts` trava
   esses limites com o motivo escrito.

### Descartado

- **Endpoint de transformacao do Supabase** (`/render/image/public/`): testado
  contra o Storage do projeto e FUNCIONA (2.762.506 -> 18.063 bytes, 0,66s, 200).
  Tiraria 100% do trabalho do container e dispensaria o volume. **Vetado pelo
  dono**: o Supabase cobra por imagem de origem unica/mes. Nao voltar a propor.
- **Paginar a lista em 50**: ajuda pouco pelo custo. Ainda seriam 250 chamadas
  com o mesmo trabalho no lugar errado, e a paginacao que resolveria de verdade
  (servidor) obriga a mover TODOS os filtros - hoje client-side, em cima do array
  inteiro - pro banco, e quebra o "Selecionar todos (300)" do PR #46.
- **Reverter o PR #42**: para o erro, mas traz de volta os 2,1 GB por abertura.

### Em aberto (nao e codigo)

**Volume em `/app/.next/cache/images` no EasyPanel.** Grátis (disco do servidor
que ja pagam), mas exige clique no painel - fora do alcance daqui. Sem ele, a
otimizacao e refeita a cada deploy e o `minimumCacheTTL` de 1 ano promete um
cache que nao sobrevive ao proximo rollout. Com o lazy isso deixou de ser
critico (sao ~40 imagens por vez, conforme rola).

Se voltar a acontecer, o caminho GRATIS e definitivo e gerar a miniatura de 96px
no upload e guardar no Storage - servidor nunca mais processa imagem, sem custo
de transformacao. Custa varios caminhos de upload + backfill das existentes.

## Sessao 2026-09-01 (foto de anuncio em 1200x1200 e o fundo cinza da foto 1)

Dois pedidos do dono, no mesmo assunto (foto de produto).

### 1. "Usar no cadastro" agora enquadra em 1200x1200 com fundo branco

Pergunta dele: "quando pego um anuncio e tenho fotos de fundo branco em varios
formatos e tamanhos, o botao usar no cadastro pega toda a foto igual, correto?
seria possivel tirar o fundo com biblioteca de python e redimensionar pra
1200x1200 com fundo branco?"

O que acontecia: `MercadoLivreCandidateCard` baixa a foto e posta em
`/api/products/[id]/extra-images`, que chama `normalizeForUpload` - o sharp ja
aplicava EXIF, limitava a 2048 (`fit: inside`) e re-encodava em JPEG 92, mas NAO
mexia na proporcao. Cada foto do anuncio entrava com a forma dela.

`normalizeMarketplaceSquare` (`lib/image-normalize.ts`): `fit: contain` com fundo
branco + `flatten` (sem ele o alpha de PNG transparente vira PRETO no JPEG).
`withoutEnlargement` mantido: foto de 600px vai pro CENTRO do quadro em vez de
ser esticada - esticada fica borrada, e foto borrada e pior que foto pequena e
nitida. Medido: 600x400 -> conteudo 600x400 centralizado; 1500x900 -> 1200x720;
saida sempre 1200x1200. 1200 e a mesma dimensao das 4 artes da IA.

**So no botao**, por decisao explicita do dono ("so para o usar no cadastro"): a
rota olha o campo de form `origem=anuncio`, que so o card do candidato manda.
Foto que o operador sobe do PC dele segue no caminho antigo. Sharp que nao abre
os bytes devolve null e o chamador cai no caminho antigo - zero regressao.

**Remocao de fundo com Python: NAO feita, e por que.** `rembg` puxa Python +
onnxruntime + modelo de ~176 MB pra dentro do container - que ja estava
reiniciando em producao naquele mesmo dia. E o problema descrito era de FORMA,
nao de fundo: se a foto ja e de fundo branco, nao ha o que remover. Se aparecer
foto com fundo real, o caminho e `@imgly/background-removal-node` (Node puro, sem
Python) rodando no worker, nao no site.

### 2. Fundo cinza na foto 1: o prompt AUTORIZAVA

Reclamacao: "as vezes a foto 1 fica com fundo cinza e nao branco".

Nao era desobediencia do modelo. `scripts/image-prompt.mjs:333`, no slot que se
chama `1-fundo-branco`, dizia: **"Fundo branco puro OU CINZA MUITO CLARO"**. O
modelo escolhia a segunda opcao. Mesma frase no slot 1 do conjunto roupa.

Trocado por "Fundo BRANCO PURO (#FFFFFF), liso e uniforme, ocupando todo o quadro
- PROIBIDO cinza, off-white, bege, degrade, vinheta, textura, piso, parede ou
mesa". A instrucao agora diz o mesmo que o nome do slot.

Segunda porta fechada: o campo `img1_fundo` do brief pedia "nuance da foto
principal" e o diretor de arte podia escrever a cor do fundo ali. O SCHEMA_HINT
agora manda explicitamente NAO descrever a cor.

O infografico de roupa (`:413`) segue com fundo cinza claro - la e decisao de
arte, nao e a foto principal.

**Trava mecanica NAO feita**: forcar cinza->branco no sharp mexeria em pixel de
produto claro e estouraria o branco onde nao deve. Se voltar a acontecer depois
do prompt novo, o caminho e detectar o cinza UNIFORME da borda e puxar so ele.

### Verificacao

231 arquivos / 2.500 testes, `tsc --noEmit` limpo. Testes novos:
`tests/image-normalize-marketplace-square.test.ts` (9, incluindo a medicao da
caixa de conteudo dentro do quadro) e 2 casos em
`tests/image-prompt-regra-dado-ficha.test.mjs`.

4 hashes da arte 1 em `tests/image-prompt-roupa.test.ts` atualizados (motivo
comentado no arquivo). So a arte 4 segue com o hash original desde a criacao.

**Deploy**: a foto 1 e gerada pelo ROBO NO PC DO OPERADOR - sem `git pull` la, o
prompt velho continua valendo e o cinza volta. Fotos ja geradas em cinza nao
mudam sozinhas.

## Sessao 2026-09-01 (peso, NCM e codigo de barras fora do texto e das fotos)

Regra do dono: "NUNCA colocar nas fotos informacoes como peso do produto que
vierem da planilha; peso so pode ser se tiver muito especificado na descricao. A
descricao NUNCA deve colocar medidas de tamanho e peso que vieram da planilha,
nunca colocar NCM e nunca colocar codigo de barras INDEPENDENTE DA FONTE."

Confirmado com ele: peso/medida da ficha tecnica do ML CONTINUA valendo (la e
especificacao do produto); o que nunca entra e o da planilha, que e medida de
EMBALAGEM pra frete. NCM e codigo de barras sao bloqueio total, texto e imagem.

### O caminho que ninguem tinha visto

O peso chegava na FOTO passando pela DESCRICAO. O prompt de imagem so recebe dois
campos - `title` e `desc` - e `desc` e `stripHtml(descriptionHtml)`. Ou seja: a
planilha ia inteira pro prompt de texto, a IA escrevia "Peso bruto: 0,45 Kg" na
Ficha Tecnica, e a Ficha Tecnica inteira virava a fonte de dados das 4 imagens
(o corte foi subido de 800 pra 4000 chars justamente pra ela caber). Cortar na
ENTRADA do prompt de texto resolve os dois de uma vez.

### Texto (lib/ai-copy.ts)

- `sanitizeSheetForPrompt` ganhou `PACK_KEY_PATTERNS` (peso/largura/altura/
  profundidade/comprimento) e `FISCAL_KEY_PATTERNS` (ncm/gtin/ean/codigo de
  barras). Comparacao por `normKey` (sem acento, caixa nem pontuacao) porque o
  mesmo campo aparece como "PesoLiquido", "Peso líquido (Kg)" e "Peso Liquido".
- `stripFiscalMlAttrs`: tira GTIN/EAN dos atributos do ML (la o GTIN vem como
  atributo normal). Peso/medida do ML segue passando, de proposito.
- `candidate.gtin` saiu do bloco do candidato no prompt.
- Duas regras novas no prompt (o filtro de entrada nao alcanca o texto do
  fornecedor, que vem em `descricao_do_link`).
- **Trava mecanica**: `normalizeDescriptionHtml` apaga a linha cujo ROTULO e
  NCM/GTIN/EAN/Codigo de Barras. Prompt e instrucao, nao garantia - mesma licao
  do `clampTitleSeo`. Casa so o formato "Campo: valor" que o proprio prompt
  impoe, entao numero de 13 digitos no meio de uma frase nao e afetado.

### Imagem

Descoberta: a proibicao JA EXISTIA, mas so no conjunto ROUPA
(`REGRA_DADO_ROUPA`, criada em 2026-08-28 depois do "Apenas 0,12 kg de puro
conforto"). O conjunto PADRAO nao tinha nada, e o prompt do diretor de arte ainda
INCENTIVAVA o contrario: "prefira SEMPRE o dado concreto da ficha (numero,
medida...)".

- `scripts/image-prompt.mjs`: extraido `REGRA_DADO_FICHA`, colado nos objetivos
  das artes 2 e 3 do conjunto padrao tambem. Roupa reaproveita em vez de
  duplicar. Colado NO OBJETIVO, nao num bloco geral - regra especifica vence
  generica (licao das 3 correcoes de 2026-08-20).
- `lib/image-art-direction.ts`: a EXCECAO ficou colada na propria linha "DADOS:"
  que mandava preferir a medida.
- **Trava mecanica**: `stripDadoDeFicha` age no BRIEF, ultimo ponto onde o texto
  ainda e texto (depois vira pixel). Escolhido o brief porque ele alimenta os
  DOIS modos: o prompt (`TEXT_CARD_MODE=ai`, padrao) e o compositor por codigo
  (`composite`, `lib/card-model.ts`).

### Furo antigo fechado junto (a pedido do dono)

`filtrarRodape` (promessa de logistica: "envio imediato", "garantia de
qualidade", "kit completo") so rodava em `renderArtDirection` - o modo
`composite` copiava `beneficios_rodape` cru do brief pro compositor. Era o unico
caminho sem filtro nenhum, e justamente o unico onde nao existe modelo pra
obedecer instrucao. `lib/card-model.ts` passou a usar o mesmo filtro.

### O que NAO foi feito (decisao do dono)

Produto com descricao ou brief JA gerados mantem o peso/NCM - as regras valem
daqui pra frente. Limpar o existente exigiria regerar.

### Verificacao

230 arquivos / 2.491 testes, `tsc --noEmit` limpo. Testes novos:
`tests/image-prompt-regra-dado-ficha.test.mjs` (7), acrescimos em
`tests/ai-copy-sanitize.test.ts` (6) e `tests/card-model.test.ts` (3).

8 hashes de `tests/image-prompt-roupa.test.ts` foram atualizados: aquele teste
trava o conjunto padrao byte a byte e as artes 2 e 3 mudaram de proposito. O
motivo ficou comentado no arquivo - se mudarem de novo sem intencao, e regressao.

## Sessao 2026-09-01 (excluir 300 produtos estourava a transacao)

Erro em PRODUCAO logo depois do PR #46, colado pelo dono:

```
Transaction API error: Transaction already closed: ... The timeout for this
transaction was 5000 ms, however 8741 ms passed since the start of the
transaction.
code: 'P2028'  em /api/curation/products/delete
```

`/curation/products/delete` fazia tudo numa transacao interativa so: o ledger
(`recordDeletedProducts`, que le CADA produto com 3 relacoes aninhadas), o
`webhookLog.deleteMany` e o `productReview.deleteMany` (que dispara cascade em
AiGeneration/ProductImage/ReviewDecision). O limite padrao de transacao
interativa do Prisma e 5s - com 300 produtos deu 8,7s.

Nao e regressao do PR #46, mas foi ele que tornou o caso alcancavel: antes o
checkbox "selecionar todos" so existia no cabecalho da tabela; agora tem botao
"Selecionar todos (300)" na coluna fixa de acoes. Bug latente que ninguem
disparava.

**Fix**: `deleteProductsInBatches` em `lib/deleted-product-log.ts` (o arquivo que
ja era o ponto unico das rotas que apagam produto). Lotes de 50, UMA TRANSACAO
POR LOTE. O lote e a unidade atomica, nao a requisicao: se um lote falha, os
anteriores ficam apagados e a resposta traz `ok: false` + `deleted` + "Apagou
150 de 300 produto(s) e parou: ...". Falha parcial muda vira reclique do
operador achando que nada funcionou.

**Nao subimos o timeout pra 30s de proposito**: seguraria uma conexao do pooler
por dezenas de segundos, que e exatamente como o incidente `P2024` /
`connection_limit=1` aconteceu (ver CLAUDE.md, Armadilhas).

**Mesmo bug latente em `/curation/products/reset`** (limpa o projeto inteiro):
mesma transacao unica sobre TODOS os produtos do projeto. Corrigido com o mesmo
helper. O `webhookLog.deleteMany` por `projectId` saiu de dentro da transacao -
e tabela append-only de auditoria e o projeto esta sendo limpo de qualquer jeito.
`DELETE /projects/[id]?permanent=1` nao usa transacao, entao nao tem o problema.

Testes: `tests/delete-products-in-batches.test.ts` (3 casos - quebra em 6 lotes
para 300 ids, lote que falha devolve o parcial, lista vazia nao abre transacao).
Suite completa 229 arquivos / 2.475 testes, `tsc --noEmit` limpo.

**Em aberto, NAO investigado**: no mesmo log de producao aparece `upstream image
response timed out` do `/_next/image` buscando originais no Supabase Storage, e
varios `Ready in` com IPs diferentes (10.0.2.203, 10.0.2.205, 10.11.1.248) - ou
seja, o container reiniciou varias vezes. Pode ser causa (Storage lento) ou
consequencia (otimizador de imagem estourando memoria). Precisa dos logs/metricas
do EasyPanel pra decidir.

## Sessao 2026-09-01 (filtros e acoes viraram colunas laterais)

Pedido do dono, comparando com o Bling: "essa aba tem que sair de cima dos
produtos, ela deve ficar na lateral, entao ele fica fixo, pq se eu selecionar os
produtos la de baixo, eu nao preciso subir tudo pra excluir". Depois: "filtros na
esquerda, por tipo de produto, categoria, etc, enquanto na direita fica os botoes
de excluir, exportar".

`ProductsWorklist` era um card unico com uma barra horizontal em cima (filtros +
acoes em massa). Virou tres colunas (`flex-col-reverse` no mobile,
`lg:flex-row`): filtros a esquerda (`lg:w-52`), tabela no meio (`flex-1
lg:order-2`), acoes a direita (`lg:w-56`). As duas laterais sao `lg:sticky
lg:top-14`, entao seguem na tela enquanto a lista rola - que era o pedido real.

Os botoes de acao agora ficam SEMPRE visiveis, so `disabled` quando nada esta
selecionado, em vez de aparecer/sumir - coluna que muda de altura a cada clique
fica pior do que botao apagado.

Filtro novo **Tipo** (`relationBucket` + um `if` no `visible`): Todos / Produto
simples / Com variacoes (pai + variacoes) / Produto principal / Variacao. Legado
sem `relationType` ou com lixo da importacao antiga cai em "simples", igual ao
resto do codigo, que so trata "parent"/"variation" como especiais. Ressalva: o
filtro "Variacao" so alcanca o que `getProductQueue` carrega - variacoes de pai
que clona dados do pai nunca chegam ao navegador (`lib/product-queue.ts:164-171`).

**Menu lateral recolhivel** (`AppShell`): classe `nav-collapsed` no `<html>` +
`localStorage` (`tc_nav`), restaurada pelo mesmo script anti-flash do tema em
`app/layout.tsx`. CSS puro de proposito - com estado de React o menu piscaria
aberto a cada navegacao. O botao mora numa barra fixa no topo do conteudo
(`sticky top-0`, desktop): a primeira versao era um botao flutuante que caia em
cima do titulo da pagina.

**Selecionar todos** ganhou botao na coluna de acoes (fixa), porque com 300
produtos o checkbox do cabecalho da tabela so era alcancavel rolando tudo pra
cima. Respeita o filtro ativo e fica sincronizado com o checkbox do cabecalho
(`todosVisiveisSelecionados`, derivado unico).

`app/products/(lista)/loading.tsx` acompanhou o layout novo - esqueleto que nao
bate com a tela final da um salto pior do que nao ter esqueleto.

Verificacao: `npx vitest run` 228 arquivos / 2.472 testes passando, `npx tsc
--noEmit` limpo.

**Ficou de fora**: cabecalho da tabela grudado no topo - o `overflow-auto` do
container mata o `position: sticky`, e o botao "Selecionar todos" na coluna fixa
resolve o caso que motivou o pedido. E o modo "so icones" do menu recolhido (aqui
ele some inteiro).

## Sessao 2026-09-01 (a foto ampliada encolheu)

Regressao da sessao anterior, apontada pelo dono: "ficou muito pequeno o tamanho
do card da foto, precisa ser como era antes".

Ao empilhar as duas camadas, quem passou a definir o TAMANHO do lightbox foi a
camada de baixo (a de cima e absoluta). Ela era `imageThumb(url, 384)`, ou seja
384px de largura REAL - e `max-h`/`max-w` so LIMITAM, nao esticam. Resultado: a
foto ampliada renderizava a 384px em vez de ocupar os 88vh.

Corrigido com `imageThumb(url, 1200)`: bate com a dimensao da arte gerada
(1200x1200), entao o lightbox volta a 880x880 numa janela de 1000px de altura -
exatamente o limite de 88vh, como era antes. Foto menor que 1200 continua no
tamanho dela, porque o `/_next/image` nao aumenta alem da fonte.

Custo: o placeholder passou de 32 KB para 224 KB. Continua 5,5x menor que o
original (1.219 KB) e, com a pre-carga das vizinhas, passar foto ficou em
29-50 ms.

**Licao**: ao empilhar imagens, conferir QUAL delas dita o tamanho da caixa. A
camada de baixo precisa ter a mesma dimensao natural da de cima, senao a de cima
(absoluta, `inset-0`) herda uma caixa errada.

## Sessao 2026-09-01 (passar foto no lightbox mostrava a foto errada)

Reclamacao do dono: "coloco pro lado, mostra 3/4 mas ainda ta mostrando a 2 foto
e ai demora um pouco e dps passa do nada para a 3".

Efeito colateral da sessao das imagens: o lightbox passou a abrir o ORIGINAL
(1,5 MB numa arte gerada), entao cada foto tem download no meio. E como e o
MESMO `<img>` trocando de `src`, o navegador continuava pintando a foto anterior
ate a nova terminar - o contador ja dizia 3/4 e a tela mostrava a 2.

Solucao em duas camadas: embaixo a MINIATURA (a mesma que a galeria ja baixou,
entao aparece na hora e mostra a foto CERTA), em cima o original, revelado so no
`onLoad`. Enquanto isso, aviso "carregando". Mais pre-carga das vizinhas quando o
index muda - mesmo truque do prefetch do Anterior/Proximo.

| | antes | depois |
|---|---:|---:|
| passar foto | download inteiro, pintando a foto errada no meio | **91-97 ms**, foto certa na hora |

Com a pre-carga funcionando o aviso nem chega a aparecer; ele existe para o caso
lento. Verificado segurando o download do Storage: miniatura visivel, original em
`opacity: 0`, aviso "carregando" na tela; ao terminar, `opacity: 1` e o aviso
some.

**Bug de empilhamento, achado por teste e quase enviado**: embrulhar as imagens
num `div relative` fez elas cobrirem as setas - clicar em "proxima foto" morria.
Elemento POSICIONADO pinta acima do que vem antes dele no DOM; antes nao
acontecia porque a `<img>` era estatica, e estatico sempre fica abaixo de
posicionado. Corrigido movendo o bloco das imagens para ANTES dos botoes no JSX
(nao com z-index). O Playwright pegou: "img ... intercepts pointer events".

## Sessao 2026-09-01 (passar produto: 1,6s -> 48ms)

Pendencia da sessao anterior. `Anterior`/`Proximo`/`Proximo pendente` na tela do
produto eram `<a>` puro: cada troca era uma RECARGA COMPLETA de pagina, ~1,6s.

O medo era o `CLAUDE.md` ("abas escondem por CSS e nunca desmontam; componentes
com poll de 30s ou estado nao salvo quebram se desmontados"). Mas o risco ja
estava tomado: as setas do teclado ja navegavam com `router.push`
(`ProductReviewTabs.tsx:82`), ou seja, a navegacao client-side ja era exercitada
nessa tela todo dia. Trocar para `<Link>` so faz o botao se comportar como a
tecla ja se comportava.

**`<Link>` sozinho nao mudou nada** (1.545-1.656ms, igual ao `<a>`): em rota
DINAMICA o Link so pre-carrega ate o `loading.tsx` mais proximo, e essa tela nao
tem um de proposito (placeholder piora a sensacao numa espera curta - ver a
sessao das imagens). Com `prefetch` explicito:

| | antes | depois |
|---|---:|---:|
| passar produto | ~1.600 ms | **48 ms** |

**Custo no servidor: zero.** Medido contando requisicao de pagina: abrir um
produto faz 2 (a tela + o proximo sendo preparado); passar pro proximo faz 1 (so
prepara o seguinte) - a navegacao em si nao pede nada, usa o que ja foi
preparado. O `Anterior` nem gera requisicao porque a tela de onde se veio ja esta
no cache do router. O servidor faz a MESMA quantidade de renderizacoes, so que
adiantadas.

Verificado que o conteudo nao fica preso no produto anterior (o risco real da
navegacao client-side): em 4 trocas seguidas, url, titulo, SKU, contador
"Revisao N de M" e as fotos trocaram todos, e zero erro de JS no console.

## Sessao 2026-09-01 (imagem: 2 GB por abertura de tela)

Depois de indexar o WebhookLog a reclamacao continuou ("abri 3 paginas e demora
mt pra carregar as imagens"). Nao era mais o banco - era a UI baixando o arquivo
cheio para desenhar miniatura.

Mapeei toda imagem que a UI mostra. So a arte gerada e pesada (PNG 1200x1200,
~1,5 MB); foto de referencia tem 23 KB (passa por `normalizeForUpload`) e as do
ML vem em miniatura do CDN deles. O estrago estava em onde a arte aparece muitas
vezes: a worklist (`/products`) NAO pagina e desenha ate 5 miniaturas por produto
(uma de 44px e quatro de 20px), cada uma puxando o arquivo inteiro.

| Tela | Imagens | Antes | Depois |
|---|---:|---:|---:|
| `/products` (Mecanica Forte) | 1.482 | ~2,1 GB | **1,12 MB** |
| `/products/[id]` | 14 | ~11 MB | **0,48 MB** |
| 2a visita | baixava tudo de novo | | **0** (cache) |

`/_next/image` faz o trabalho: 1.160.043 bytes viram 773 B em w=48 (1501x),
2.475 B em w=96 e 25.945 B em w=384. Medido em `next build` + `next start` - em
`next dev` o Next forca `max-age=0` nas imagens e o teste engana.

**Tres armadilhas tratadas** (as duas primeiras quebrariam calado):

1. **O lightbox lia a URL da `<img>`, nao do `href`.** Com a miniatura no lugar,
   ampliar a foto mostraria a versao de 48px reamostrada - o operador aprovaria
   olhando um borrao. `srcOf` agora prefere o `href` do `<a>` (o original).
2. **O caminho no Storage e deterministico** (`projeto/produto/slot.ext`) e o
   upsert sobrescreve no lugar. Com cache de 1 ano e URL fixa, regerar uma foto
   continuaria mostrando a antiga. `uploadObject` passou a devolver
   `...png?v=<timestamp>`, que e o que fica em `ProductImage.publicUrl` - assim
   miniatura, lightbox e export pro ERP apontam para a versao certa sozinhos.
   O `?t=` que o `rehostImageUrl` colava virou redundante e saiu.
3. **`minimumCacheTTL`**: as 25 mil artes ja no Storage foram gravadas sem
   `cache-control`, e sem o piso no `next.config` o otimizador re-baixaria e
   re-encodaria 1,5 MB de cada uma a cada 60s (o padrao).

Miniatura via `lib/image-thumb.ts` em 11 `<img>` de 6 componentes. O arquivo no
Storage nao e tocado: lightbox, "abrir em nova aba" e o export pro ERP
(`lib/erp-export-shared.ts:42`) seguem lendo o original em tamanho cheio.

### loading.tsx: onde ele ajuda e onde atrapalha

Com as imagens resolvidas sobrou a percepcao de clique morto: clicar em "Revisar"
ficava ~1,7s com a tela congelada, sem sinal nenhum (o app nao tinha `loading.tsx`
em lugar nenhum alem de `/relatorios`). Com esqueleto a tela reage em ~90ms.

Mas o esqueleto na tela do PRODUTO piorou a sensacao: passar de produto em
produto leva ~1,6s, espera curta demais - trocar o conteudo por um placeholder da
sensacao de mais lento do que segurar a tela anterior. Feedback do dono: "pra
passar produto nao faz sentido ter essa tela, parecia mais rapido antes; mas pra
primeira vez que entramos precisava".

`loading.tsx` cria um Suspense que cobre o segmento **e tudo abaixo**: solto em
`app/products/` ele vazava para `/products/[id]`, mostrando o esqueleto de TABELA
na tela do produto. Resolvido com o route group `app/products/(lista)/` - os
parenteses nao entram na URL. Verificado nos tres caminhos, cada um em contexto
limpo: passar produto = sem esqueleto; entrar na lista = com esqueleto; lista ->
produto = sem esqueleto.

**Aberto**: `Anterior`/`Proximo` (`app/products/[id]/page.tsx:342,360`) sao `<a>`
puro, nao `<Link>` - cada produto e uma recarga completa de pagina (~1,6s). Com
`<Link>` o Next pre-carrega o proximo e a troca fica quase instantanea, melhor do
que era antes. Nao foi feito porque essa tela e a que o CLAUDE.md marca como
fragil (abas escondem por CSS por causa dos polls de 30s e do estado nao salvo);
precisa de teste real, nao de suposicao.

### Medir velocidade no localhost engana

Rodando local, o servidor esta no Mac e o Postgres em Sao Paulo: **138 ms de ida
e volta por query** (medido com `select 1`, que no servidor custa ~0 ms). Mesma
sessao, mesmas telas, medidas do mesmo computador:

| Tela | localhost | producao |
|---|---:|---:|
| `/products` | 1.530 ms | 1.218 ms |
| `/products/[id]` | 1.520 ms | 458 ms |

Mesmo codigo, 3,3x mais lento local. Localhost serve pra conferir se a mudanca
esta CERTA, nao pra julgar velocidade.

## Sessao 2026-09-01 (WebhookLog sem indice: o app inteiro estava lento)

Reclamacao: "o automatruth esta tao lento". Nao era uma tela nem uma query -
era a maior tabela do banco sem NENHUM indice alem da PK.

`WebhookLog`: 290.696 linhas, 779 MB (58% do banco de 1.342 MB), e nem
`productReviewId` era indexado. Toda leitura de log virava varredura sequencial
da tabela inteira. `pg_stat_user_tables` mostrava **75.334 seq scans contra 1
index scan**, 8,8 bilhoes de linhas lidas a toa.

Medido em producao, antes:

| | |
|---|---|
| lookup de log por produto, no servidor | 40 ms (Seq Scan, ~16k blocos) |
| `/products/[id]` com `include: webhookLogs` | 3856 ms |
| a MESMA query sem o include | 562 ms |

Depois dos indices:

| | |
|---|---|
| lookup de log por produto | **3,6 ms** (Index Scan Backward) |
| `/products/[id]` com o include | **586 ms** |
| baseline sem o include | 513 ms |

O custo do log praticamente sumiu: a tela com log agora empata com a tela sem
log. `ReviewDecision` tinha o mesmo buraco em escala menor (124.175 seq scans).

Indices criados (migration `20260901120000_indices_webhooklog_reviewdecision`):
`WebhookLog(productReviewId, createdAt)`, `WebhookLog(type, createdAt)`,
`WebhookLog(projectId, createdAt)` e `ReviewDecision(productReviewId)`.

Aplicados em producao com `CREATE INDEX CONCURRENTLY` via `DIRECT_URL` (psql,
sessao) - o pooler em modo transacao recusa CONCURRENTLY, e o Prisma roda
migration dentro de transacao. Os 4 saem em ~1,5s cada e nao travam escrita.
A migration foi registrada com `prisma migrate resolve --applied`; o SQL
versionado usa `CREATE INDEX IF NOT EXISTS` para os outros ambientes.

**Apagar projeto antigo NAO ajuda no tamanho** (foi perguntado). `WebhookLog`
tem `onDelete: SetNull` para `ProductReview`: apagar projeto deixa os logs para
tras como orfaos, nao os remove. Ja ha 245.770 linhas orfas (88 MB), das quais
232.407 sao `ml_api`/`bling_api`, que nascem sem produto (`lib/meli-client.ts`
loga toda chamada a API do ML - 193.388 linhas). O maior projeto vivo pesa 40 MB
de log. Com os indices, o tamanho da tabela parou de importar para a velocidade;
podar `ml_api` antigo continua sendo uma opcao, mas nao e necessario.

## Sessao 2026-09-01 (Mecanica Forte: limpeza + 93 produtos por raspagem)

Excluidos 59 produtos do projeto Mecanica Forte que nao tinham foto gerada nem
foto de referencia para gerar (todos `ignored_ml`/`manual_source` abandonados,
nenhum exportado ao ERP). Mantidos os 15 que ja tinham referencia pronta ou
estavam na fila. Mesmo caminho da rota `/curation/products/delete`
(`recordDeletedProducts` -> apaga `WebhookLog` -> delete escopado por projeto,
em transacao). Backup em CSV antes.

Depois, importados 93 produtos novos de `mecanica-forte-93-produtos-modelo.xlsx`
(`scripts/import-mecanica-forte-93.ts`), com fotos e descricao capturadas dos
`LinkAnuncio` via Playwright. Estado final: 93 criados, 56 com foto de
referencia (122 fotos no Storage, `aiReferenceSource="own"`), 93 com descricao,
e **nada confirmado** - `imageGenApproved`, `AiGeneration` e `ProductImage` todos
em zero, como pedido.

Duas armadilhas da raspagem, que valem para a proxima:
- **Fallback largo mente.** Pegar "qualquer img grande da pagina" ou as imagens
  que a pagina baixou trouxe banner de categoria da loja, criativo de anuncio
  Criteo e o robo de erro do Magalu como se fossem foto do produto - e nem
  tamanho nem hash pegam isso sozinhos. So sobrou fonte confiavel: JSON-LD
  `Product.image`, `og:image` e galeria explicita, validadas por dimensao
  (>=250px) e hash repetido em 3+ SKUs = template do site.
- **Descricao da pagina as vezes e institucional** ("A Br Distribuidora trabalha
  em parceria..."). So entra se citar a marca ou 2+ palavras do nome do produto;
  senao usa a coluna `Principais informacoes do produto` da planilha, que e
  curada. Ficou 48 da pagina / 45 da planilha.

37 produtos entraram sem foto: 27 links estao mortos (404, "produto nao
encontrado", dominio inexistente, loja em manutencao) e 10 nao tem imagem
aproveitavel (mahle e canaldapeca so servem miniatura 150x150; compremann
redireciona para o site institucional da marca). Karhub e Mercado Livre bloqueiam
headless (Cloudflare/403) - resolvidos com Chrome com janela e perfil
persistente. Lista em `mecanica-forte-93-sem-foto.csv`.

**Bug encontrado, ainda NAO corrigido**: `fetchImageBytes` (`lib/image-rehost.ts`)
so aceita resposta com `content-type: image/*`. `images.cws.digital` e
`cdn.timken.com` mandam `application/octet-stream` em JPEG legitimo, e 4 produtos
perderam a foto silenciosamente (recuperados a mao farejando magic bytes). Afeta
todo upload por URL do app, nao so esse import.

## Sessao 2026-08-31 (escada: trocar a modelo antes de tirar)

O SKU 238 (Baby Doll feminino) esgotou a escada inteira - sem estampa, sem
modelo - e ainda assim foi recusado, terminando PAUSADO e com fotos da peca
sozinha. Regra do dono: "mude a modelo dai, nao precisa ser a mesma caso de esse
problema".

Faz sentido e o degrau que faltava: a fidelidade obrigatoria e do PRODUTO, e a
pessoa que veste NAO e o produto. Quando o filtro reclama, o gatilho costuma ser
o corpo/pose da modelo da referencia, nao a peca - trocar a pessoa resolve sem
perder a foto vestida, que e a que vende.

Escada agora tem 3 degraus (era 2):
- **1** `SCENE_NEUTRAL`: mantem a modelo, tira cama/pose deitada/close no corpo.
- **2** `OTHER_MODEL` (NOVO): outra pessoa - outro rosto, cabelo, tom de pele,
  tipo fisico. MESMA faixa etaria e publico (peca infantil veste crianca), senao
  a foto descreveria um produto que nao existe. A PECA nao muda em nada.
- **3** `NO_MODEL`: peca sozinha em manequim invisivel, ultimo recurso.

`comModelo` passou a ser `roupa && sensitiveLevel < 3`: ate o degrau 2 ainda ha
gente na foto, entao a proibicao generica de rosto so volta no ultimo degrau.
## Sessao 2026-08-31 (conexao Olist para operador e dono)

A tela `/olist` escondia o cadastro de Client ID/Secret de qualquer pessoa que
nao fosse admin. Por isso o dono operador do projeto `New Store` via apenas
"Nao configurado" e a orientacao para procurar um administrador, embora a API
aceitasse a alteracao de qualquer usuario com acesso ao projeto.

A politica agora e unica na interface e no backend: admin, dono do projeto e
operador com acesso podem configurar, conectar, reconectar e desconectar o
Olist. Cliente nao proprietario continua vendo o status, mas recebe HTTP 403
antes de qualquer gravacao, remocao ou emissao do state OAuth. Client Secret e
tokens permanecem apenas no servidor.

Verificacao: `npx tsc --noEmit` sem erros; `npm test` com 228 arquivos e 2.470
testes passando.

## Sessao 2026-08-31 (contorno degradava foto boa por azar)

O dono reparou que "todos" os produtos passaram a sair sem estampa. Eram DOIS
efeitos diferentes, e nenhum era o motor:

- 3 produtos SEM ESTAMPA (98, 786, 329): `plainPrintMode` ligado.
- 3 produtos SEM MODELO (269, 95, 384GV): degrau 2 da escada de sensivel. A
  estampa estava perfeita nesses - o que faltava era a pessoa.

PROVA de que o motor nao explica: o SKU 62 (pijama da MULHER-MARAVILHA, marca
licenciada) gerou as 4 artes inteiras, com estampa e com modelo, e as artes 1 e
3 dele sairam do CODEX. Mesmos dois motores do SKU 98. A diferenca era so o modo
ligado. O Codex reproduz estampa licenciada sem problema.

CAUSA: o contorno era ligado na PRIMEIRA recusa e nunca voltava. Mas o filtro e
PROBABILISTICO (documentado na propria sessao: a mesma referencia passou em 3
slots e foi recusada no 4o). Uma recusa de azar condenava o produto a sair sem
estampa - ou sem modelo - para sempre, mesmo que a tentativa seguinte passasse.
E o estado e do PRODUTO, entao um slot azarado degradava os outros tres.

CORRECAO (`ProductReview.blockRetryCount`, migration
`20260831180000_product_block_retry_count`, aditiva, ja aplicada): a primeira
recusa apenas RE-TENTA igual; so a segunda seguida liga o contorno. Zera a cada
imagem gerada com sucesso (worker e `/api/images/upload`) e quando o operador
re-libera a geracao - so recusa CONSECUTIVA conta.

LIMPEZA: os 7 produtos afetados tiveram os modos desligados e as 15 imagens
degradadas marcadas `rejected`, pra refazerem no modo normal.

## Sessao 2026-08-31 (hotfix: robo sozinho falhava com "2 PNGs novos")

Regressao introduzida na mesma sessao, junto com a checagem de ambiguidade do
`runCodexImage`. Com UM robo so rodando, toda geracao falhava:

    ✗ geracao falhou apos 66s: 2 PNGs novos apareceram durante esta geracao

Causa: `generatedImageDirs()` devolve `[home/generated_images, home]`, e
`listPngs` desce em `generated_images` nas DUAS varreduras - a direta e a que
parte de `home`. O MESMO arquivo entrava duas vezes na lista. Era inofensivo
enquanto o codigo so ordenava por mtime e pegava o primeiro; virou bug quando a
checagem passou a recusar mais de um PNG novo.

Confirmado com um unico arquivo em `generated_images/<sessao>/exec-x.png`:
`listPngs` devolve 2 entradas, 1 caminho distinto. Fix: dedup por caminho antes
de contar.

O teste que faltava era o que exercita `runCodexImage` de ponta a ponta com um
`codexBin` falso que cria o PNG na estrutura REAL do Codex
(`generated_images/<sessao>/exec-<id>.png`) - os testes anteriores so cobriam o
isolamento das pastas, nao a colheita. Agora ha os dois casos: um PNG (sucesso)
e dois PNGs de verdade (recusa, sem chutar).

## Sessao 2026-08-31 (robo Mac: um atalho por projeto)

Continuacao do incidente acima. Resolvido o CODEX_HOME, sobrou o launcher: ele
guardava UM token em `~/.automatruth-robo/.robot-token`, entao abrir o robo do
segundo projeto sobrescrevia o token do primeiro - nao dava pra deixar os dois
abertos. No Windows isso ja funcionava porque o `.cmd` grava o token ao lado de
si mesmo, e basta ter uma pasta por projeto.

Agora o launcher do Mac se identifica pelo PROPRIO NOME do arquivo: o usuario
duplica o atalho na Mesa e renomeia ("Robô de Fotos - Shop do Pijama.command"),
e cada copia vira um robo independente com token proprio em
`~/.automatruth-robo/tokens/<perfil>.token`. Os SCRIPTS seguem compartilhados -
um download, uma atualizacao pra todos.

- Nome padrao ("Robô de Fotos") continua no `.robot-token` antigo: instalacao
  existente nao precisa colar token de novo.
- `instalar-robo-mac.sh` aceita `AUTOMATRUTH_PERFIL` pra ja criar o atalho
  nomeado e gravar o token no arquivo do perfil.
- E o atalho JA VEM NOMEADO: `/api/images/robot-installer` le o token da linha
  de instalacao (que diz qual projeto e) e injeta `AUTOMATRUTH_PERFIL` no script
  servido. Rodar a linha do projeto X cria "Robô de Fotos - X.command" com o
  token de X. Renomear na mao virou fallback, nao o caminho normal.
- `LEIA-ME-MAC.txt` passo 5: pegar a linha de instalacao do outro projeto.

ARMADILHA de quoting na injecao: `: "${VAR:='x'}"` NAO serve - dentro de aspas
duplas as aspas simples entram LITERAIS no valor e o atalho sai como
"Robô de Fotos - 'Shop do Pijama'.command". Tem que ser a forma explicita
`if [ -z "${VAR:-}" ]; then VAR='x'; fi`. O teste unitario da rota nao pegou
isso (so comparava string); quem pegou foi o teste ponta a ponta do
`robo-mac.test.sh`, que roda o script servido de verdade.

Continua valendo: dois robos do MESMO projeto compartilham token e CODEX_HOME, e
a rede de seguranca do `runCodexImage` faz os dois falharem ("2 PNGs novos") em
vez de trocar imagem. Nao adianta duplicar robo do mesmo projeto pra ir rapido.

Verificacao: `bash scripts/robo-mac.test.sh` - 41 testes, 0 falhas (9 novos).

## Sessao 2026-08-31 (INCIDENTE: robo trocava imagem entre clientes)

### O que aconteceu

O dono viu um Short Doll infantil (Shop do Pijama, SKU 98) com foto principal de
uma BUCHA ESTABILIZADORA automotiva. Nao era cache do navegador nem registro
trocado no banco: `p98/1-fundo-branco.png` e o `1-fundo-branco.png` do SKU 12163
da Mecanica Forte tem o **mesmo sha256** - o mesmo arquivo salvo em produtos de
dois clientes diferentes.

### Causa raiz

`runCodexImage` (`scripts/codex-image-lib.mjs`) pegava o PNG assim:

```js
for (const dir of generatedImageDirs()) found = found.concat(listPngs(dir, startMs));
found.sort((a, b) => b.mtimeMs - a.mtimeMs);
return { ok: true, path: found[0].path };
```

O Codex salva em `~/.codex/generated_images`, diretorio GLOBAL da maquina, e o
robo pegava "o mais recente" - ele nunca soube qual PNG era o dele. Com um robo
por projeto rodando no mesmo PC (Shop do Pijama, Mecanica Forte, Pet City e
Habibi, visiveis intercalados segundo a segundo no `createdAt`), um robo levava
o PNG que o outro tinha acabado de gerar.

`latestSessionUsage` ja tinha um comentario sobre um bug ANALOGO (creditar tokens
de uma sessao interativa a uma imagem). Mesma classe: identificar o artefato por
"o mais recente" em vez de por identidade.

### Escopo medido

Varredura por ETag nas 821 imagens do dia: **11 pares** de arquivo identico entre
produtos de clientes diferentes, sempre com 12-40s de distancia. Pet City e
Habibi foram os mais atingidos; o Shop do Pijama foi so onde o dono reparou.
As 22 imagens envolvidas foram marcadas `rejected` (voltam pra fila do robo).

ATENCAO ao medir: `tokensTotal IS NULL` NAO serve de sinal (80 candidatos, e a
amostra deu quase toda correta). O sinal confiavel e arquivo duplicado (ETag/
sha256) entre productReviewId diferentes.

### Correcao

- `isolateCodexHome(seed)`: cada robo ganha um `CODEX_HOME` proprio derivado do
  token (que e por projeto), entao nao existe mais diretorio compartilhado. O
  `auth.json` vai por SYMLINK pro arquivo real - o Codex rotaciona o refresh
  token nele, e uma copia por pasta faria um robo invalidar o login dos outros.
  Fallback pra copia no Windows sem modo desenvolvedor.
- `runCodexImage` passou a identificar o PNG por DIFERENCA (snapshot antes/depois)
  em vez de "o mais recente", e a FALHAR quando aparece mais de um PNG novo, em
  vez de chutar. Rede de seguranca pra sessao interativa aberta ou robo duplicado.

Verificacao: 222 arquivos de teste / 2443 testes, `npx tsc --noEmit` limpo.

## Sessao 2026-08-31 (conjunto roupa: foto principal com modelo + modo sem estampa)

### Foto principal de roupa saia com a modelo decapitada

O conjunto roupa ligava `comModelo` so nos slots 2/3/4 - o `1-fundo-branco` era
a arte do padrao e herdava duas regras que brigam com vestuario: "Sem rosto
humano visivel ... cortada num limite natural (peito/ombro)" e `POSE_APOIADA`
(produto largado na superficie, respeitando a gravidade). Resultado real no SKU
7861ST: a peca saiu vestida numa crianca cortada no queixo.

Agora `comModelo = roupa` (as 4 artes) e o `IMAGE_SET_ROUPA` tem objetivo proprio
pro slot 1: modelo de corpo inteiro, de frente, 70-85% da altura, cabeca/rosto/
maos/pes dentro do quadro, e proibicao explicita de cabide, manequim e flat lay
(regra do dono: roupa precisa de modelo, nunca a peca sozinha).

### Rodape do infografico completava com rotulo inventado

O brief injeta "Faixa inferior de beneficios (use SO estes 3...)" e o objetivo da
arte roupa mandava "Rodape: faixa branca arredondada com 4 icones". A imagem
obedecia o 4 e completava a faixa sozinha - no 7861ST entrou "TAMANHOS 4 A 10"
como quarto icone. O objetivo agora pede UM icone por rotulo da copy, com
proibicao de completar.

### Modo "sem estampa" para produto de marca licenciada

`ProductReview.plainPrintMode` (migration `20260831140000_product_plain_print_mode`,
aditiva, ja aplicada em producao em 2026-08-31). Peca com personagem licenciado
(Minnie, Snoopy, Simpsons) fazia a OpenAI recusar a geracao inteira por politica
de conteudo e o produto ficava sem foto nenhuma. Com o modo ligado a IA gera a
MESMA peca com a area da estampa LISA - o operador compoe a arte real por cima
no Canva, ou publica com aviso de foto ilustrativa.

- `PLAIN_PRINT` (`scripts/image-prompt.mjs`) entra DEPOIS do `FIDELITY`, que manda
  o oposto (reproduzir logo/estampa exatamente). Regra generica longe perde pra
  especifica perto - a ordem esta travada por teste, inverter desliga o modo na
  surdina. O bloco proibe substituir por outra arte (nada de coracao/estrela
  inventados) e preserva poa/listra/textura, que sao da malha e nao da arte.
- Liga SOZINHO no primeiro bloqueio: worker pago (`text-image-worker.ts`, ramo
  `isSafety`) e robo local (via `/api/images/report-block`) ligam o modo e
  devolvem o produto pra fila em vez de pausar. Segunda recusa ja sem estampa ->
  pausa, porque ai o problema e outro. No robo o caminho de retry NAO marca
  `failCounts`: aquele Map vive na memoria do processo e travaria o produto ate
  reiniciar o `--watch`.
- Botao na aba Imagens (`ProductImagesSection`) + `POST /api/products/[id]/plain-print`
  pra ligar antes, num produto que o operador ja sabe que e licenciado.
- `comAvisoIlustrativo` (`lib/erp-export-shared.ts`) poe uma linha de aviso no fim
  da descricao exportada, nos tres caminhos (Bling API, Olist API, CSV Bling).
  Idempotente: re-exportar nao empilha o aviso.

Fora do escopo: os slots 5/6 (imagem por referencia de estilo) passam por
`buildReferenceStylePrompt` e NAO recebem o modo - produto licenciado que use
esses slots ainda pode bloquear.

### Escada de conteudo sensivel (camisola / moda intima)

`ProductReview.sensitiveSceneLevel` (migration `20260831160000_product_sensitive_scene_level`,
aditiva). A OpenAI recusa camisola/baby doll adulto com `safety_violations=[sexual]`.

DIAGNOSTICO (9 produtos do Shop do Pijama, 2026-08-31): NAO e a foto de
referencia. A mesma referencia gerou 3 slots com sucesso e foi recusada no 4o, e
variacoes do mesmo produto (384GAZC, 384GRC) conseguiram ate a 4-ambientada. O
filtro e probabilistico e depende da CENA - a 4-ambientada e a que mais cai,
porque empilha modelo adulta + peca de dormir + cama + quarto num quadro so.
A mensagem de erro sugere "troque a foto de referencia", que ataca a coisa
errada. E `moderation` ja esta em `low` no worker, o nivel menos restritivo que
a API oferece: nao existe alavanca de configuracao sobrando.

Escada (sobe sozinha a cada recusa, no worker pago e no robo via report-block):
- **0** normal.
- **1** `SCENE_NEUTRAL`: mantem a modelo, proibe cama/lencol/travesseiro/quarto,
  exige postura em pe e enquadramento aberto, proibe close em colo/quadril/coxa.
- **2** `NO_MODEL`: peca sozinha em manequim invisivel. ABRE EXCECAO deliberada a
  regra "roupa precisa de modelo" (decisao do dono na mesma sessao) - melhor foto
  de manequim do que produto sem foto. Aqui `comModelo` volta a false, entao a
  proibicao generica de rosto e o `POSE_APOIADA` voltam a valer.
- **3+** pausa o produto, como antes.

`sensitiveSceneLevel` volta a 0 quando o operador re-libera a geracao (senao o
produto ficaria preso no degrau 2 mesmo depois de trocar a referencia).
`plainPrintMode` NAO e zerado junto, de proposito: a estampa continua licenciada.

Efeito colateral aceito: slots gerados em degraus diferentes ficam com cena
diferente entre si (e no degrau 2, uns com modelo e outro sem). E o preco de ter
foto em vez de nao ter - o operador revisa slot a slot na galeria.

Verificacao: 221 arquivos de teste / 2432 testes passando, `npx tsc --noEmit` limpo.

## Sessao 2026-08-31 (editor de texto da lista + lightbox com navegacao)

### Editor de texto do botao "Texto" (lista de produtos)

`components/products/TextEditModal.tsx` ficou pra tras quando o modal da pagina
do produto foi refeito: usava altura livre (descricao com `min-h-[360px]`), o
que estourava a tela de notebook, e ainda mostrava "Atualizar e salvar". Agora
espelha `components/ProductAiPanel.tsx`: coluna flex de `h-[90vh]` com a
descricao em `flex-1`, contador de caracteres do titulo (50-60 = ideal), chips
de escopo do ajuste (`scope` ja era lido pela rota `generate-ai`) e os botoes
Aplicar ajuste / Aprovar texto (verde, salva e aprova) / Fechar (vermelho).
`saveManualAi` saiu junto com o botao.

O "Abrir GPT e baixar fotos" ficou: so existe nesse modal, nao faz parte do
conjunto de botoes que mudou.

### Lightbox: fotos de referencia e navegacao entre fotos

`components/ImageLightbox.tsx` so ampliava quando o clique caia na propria
`<img>`. As fotos de referencia/proprias (`OwnImagesPanel`) tem
`pointer-events-none` na imagem para o arrastar-para-ordenar funcionar, entao o
clique nunca chegava nela. O handler agora tambem resolve o clique pela
**celula** da galeria (`[data-lightbox-group] > *`).

Galeria: container marcado com `data-lightbox-group` vira um conjunto - setas na
tela, setas <- -> do teclado e contador `1/3`. Marcados a grade do
`OwnImagesPanel` e as cinco grades de slots do `ProductImagesPanel`. Sem grupo,
o lightbox segue mostrando uma foto so, como antes.

### Verificacao

`npx tsc --noEmit` limpo. `npm test`: 212 arquivos, 2.275 testes, todos
passando.


## Sessao 2026-08-28 (Fase 5 do conjunto de imagens de roupa: tabela de medidas)

Fase 5 de `docs/superpowers/plans/2026-08-28-conjunto-de-imagens-roupa.md`: o
operador de projeto Roupa passa a preencher a tabela de medidas do produto e
sair com a imagem pronta, sem IA e sem custo.

`ProductReview.sizeChart String?` (migration `20260828120000_product_size_chart`,
nullable, JSON com `columns`/`rows`/`note` opcional) guarda o que o operador
digitou. `lib/size-chart.ts` monta o esqueleto das linhas a partir das
variacoes do produto pai (`variationAttributes`, casa a chave `tamanho`/`size`/
`tam`), aceita colar direto do Excel (`sizeChartFromPaste`, detecta separador
tab/`;`/`,`) e valida sem nunca lancar excecao (`validateSizeChart` -
`parseSizeChart` so aceita `values` como array de string; tamanho numerico,
`values` ausente ou duplicado viram mensagem em pt-BR, nunca crash).
`lib/size-chart-card.ts` desenha o card 1200x1200 por codigo (satori) - grade
sem piso de altura (linha = area util / numero de linhas, so limitada por
cima) pra nunca estourar a area util e cobrir digitos com muitos tamanhos,
titulo clampado em 2 linhas pra planilha com nome longo.

Slot novo `tabela-medidas`, motor `codigo` (`lib/image-sets.ts`, so no
conjunto `roupa`) - **fica FORA de `ALL_SLOTS` de proposito**: nao entra na
contagem de "produto pronto" (4/4) nem no portao de exportacao
(`lib/erp-export-shared.ts`), porque e opcional e so existe pra roupa. Conta
cliente nunca recebe: `imageSetOf` forca `padrao` quando `owner.clientAccountId`
existe, entao o gate do conjunto ja barra antes de chegar na rota.

`/api/products/[id]/size-chart` (`GET` le tabela + esqueleto, `PUT` salva,
`DELETE` remove): o `PUT` salva a tabela, desenha e publica o slot
no mesmo request - sem fila, sem robo, sem worker pago. Tabela invalida nao
grava, nao desenha, nao sobe nada. Republicar (revisor ja tinha aprovado, e o
operador corrige uma medida) zera `approvedByEmail`/`approvedAt` tambem no
ramo update do upsert - o carimbo "aprovado por X em Y" so vale enquanto a foto
aprovada e a publicada (fix, ver `14740fa`). Tela em
`components/SizeChartPanel.tsx`, na aba Imagens de `/products/[id]`.

**Ordem de deploy obrigatoria**: a migration `20260828120000_product_size_chart`
precisa rodar com `npx prisma migrate deploy` ANTES de publicar a imagem nova
no EasyPanel - mesmo motivo da Fase 1: o Prisma emite lista explicita de
colunas, e o site subindo antes da coluna existir quebra as queries de
`ProductReview`.

### Fixes da revisao final da Fase 5

- **A contagem "X/4" tinha mudado pra roupa.** Os dois contadores de foto do
  sistema somavam qualquer slot nao rejeitado, entao a tabela de medidas fechava
  o "4/4": produto com 3 artes de IA + tabela aprovada aparecia como "Pronto
  para exportar" na worklist (e o portao de exportacao recusava depois) e
  entrava em finalizados do `/relatorios`, alem de inflar o ranking de fotos por
  usuario. Agora existe UM ponto - `countsAsRequiredPhoto` em
  `lib/image-roles.ts` - que diz se o slot vale como uma das 4;
  `lib/product-status-humano.ts` e `lib/product-report.ts` perguntam la, do
  mesmo jeito que `REFERENCE_SLOTS` ja era excluido.
- **Tabela orfa era impossivel de apagar.** O gate de conjunto (422) estava
  dentro do `ensureAccess`, valendo tambem no `DELETE`: depois de trocar o
  projeto de roupa pra padrao, o painel sumia mas o card continuava no
  `ProductImagesPanel`, aprovavel e indo pro ERP, sem caminho nenhum de UI ou
  API pra remover. O gate agora vale so em `GET`/`PUT`; `DELETE` sempre pode
  apagar (sessao e acesso ao projeto continuam obrigatorios).
- **Tabela em branco era publicavel.** `validateSizeChart` nao exigia valor de
  celula nem rotulo de coluna: `columns: [""]` passava e o esqueleto nasce com
  todas as celulas vazias - o PNG saia com cabecalho em branco e o numero
  alinhado embaixo dele. Recusado com mensagem em pt-BR dizendo o que preencher.
- **Menores**: celula de dado ganhou o mesmo `nowrap`/reticencias do cabecalho
  (valor longo quebrava em 2 linhas e passava por cima do numero da coluna
  vizinha - conferido renderizando 5 colunas com valor longo); `size` agora e
  normalizado (`normalizeSizeChart`, so tira espaco em volta - antes comparava
  com `trim` e gravava cru, e a arte desenhava `" 4"`); `PUT`/`DELETE` apagam o
  PNG anterior no Storage (o caminho leva `Date.now()`, nada sobrescrevia).

`npx vitest run`: 220 arquivos, 2413 testes, tudo passando. `npx tsc --noEmit`
limpo.

## Sessao 2026-08-28 (Fase 1 do conjunto de imagens de roupa)

Fase 1 de `docs/superpowers/plans/2026-08-28-conjunto-de-imagens-roupa.md`: o
projeto ganha um campo `imageSet` (`"padrao" | "roupa"`, default `"padrao"`),
com parser em `lib/image-sets.ts`, PATCH em `app/api/projects/[id]/route.ts` e
botao na tela `/projects`. **Nada da geracao de imagem muda ainda** - esta fase
so guarda a configuracao, as fases seguintes e que vao ler `imageSet` pra
decidir o que gerar.

Fix de revisao: o campo `imageSet` no PATCH so aceitava `ensureProjectAccess`,
que libera colaborador e qualquer usuario cliente da mesma `clientAccountId` do
dono - um cliente conseguia mudar a configuracao via fetch direto no console,
mesmo sem o botao aparecer pra ele. Agora exige `canManageCollaborators`
(`lib/project-context.ts`), o mesmo gate de "admin ou dono" ja usado pra
colaboradores; quem nao passa recebe 403 e nada e gravado. Mexeu so no bloco do
`imageSet` - o buraco equivalente em `baseOnly` e pre-existente e ficou fora do
escopo desta fase.

**Ordem de deploy obrigatoria**: a migration `20260828000000_project_image_set`
precisa rodar com `npx prisma migrate deploy` ANTES de publicar a imagem nova
no EasyPanel. O Prisma emite lista explicita de colunas no SELECT - se o site
subir antes da coluna existir, toda query que carrega `Project` quebra com
`column "Project"."imageSet" does not exist`, o que inclui `getCurrentProject`
e `resolveAccessibleProject` (`lib/project-context.ts`) - ou seja, praticamente
todas as telas do app, nao so `/projects`.

`npx vitest run`: 215 arquivos, 2316 testes, tudo passando. `npx tsc --noEmit`
limpo.

### Ajuste apos a primeira geracao real (conjunto roupa)

O dono gerou o primeiro produto de roupa (Shop do Pijama, baby doll infantil) e as
quatro artes sairam corretas: a grade parou em 3 cenas - as que a descricao
sustenta - e a prova social nao trouxe selo de "compra verificada" nem numero de
clientes, as duas regras que mais preocupavam.

Um defeito apareceu: a arte de callouts escreveu "Apenas 0,12 kg de puro conforto",
pegando o peso liquido da ficha. Peso, largura, altura, profundidade e NCM estao no
cadastro por causa de frete e nota fiscal - sao verdade e nao vendem. `REGRA_DADO_ROUPA`
(`scripts/image-prompt.mjs`) passou a proibir esses campos como argumento de venda,
mantendo liberados tipo de peca, material, estampa, cor, acabamento e faixa de tamanho
(esta ultima vem das variacoes e e dado real - foi usada corretamente na primeira
geracao).

## Sessao 2026-08-27 (simulacao sem custo, cor fixa por projeto, fotos extras)

Tres PRs independentes.

**Simular anuncio sem custo (PR #24)**: `/api/pricing/results/[id]/simulate`
deixou de exigir custo pra simular - comissao, frete e taxas do ML nao
dependem dele. Sem custo, `netProfit`/`netMarginPercent` voltam nulos e o
`ProductSheetDataPanel` mostra a cotacao com Lucro/Margem em branco, em vez de
bloquear a simulacao inteira.

**Cor de destaque travada por projeto (PR #25)**: `lib/card-accent-fixo.ts`
mapeia `projectId -> hex`, hoje so o Sao Miguel
(`cmt8zh3gu02k1i6r3582fqn1x` -> `#02327C`). Aplicada pelo worker de imagens
pagas apenas nos slots de texto (2/3), na hora de gerar - o brief salvo em
`imageArtDirection` nao e reescrito. Sem entrada em `patch-notes` de proposito:
e configuracao de um cliente so, nao uma novidade geral pro usuario.

**Fotos extras e revisao por referencia (PR #26)**: uploader com
arrastar/colar link em "Minhas fotos extras", mais Aprovar/Rejeitar/mini-prompt
nos slots 5/6 nos dois modos (categoria e foto manual) - antes esses slots
geravam e ficavam sem saida de revisao.

**Operacao**: a pedido do dono, a precificacao do projeto Casa Polidor
(`cmsg5b5qx00d46uuy419ltdlw`) foi apagada - 2 rodadas, 75 resultados em
cascade, e os agregados `mlSuggestedPrice`/`mlCompetitorAverage`/
`mlShippingCost`/`mlFeePercent`/`mlPricedAt` zerados em 75 produtos.

## Sessao 2026-08-27 (conta OpenAI a recarregar por time)

Pedido do Filipe: saber qual email precisa ser reposto com base no time. O painel
de times ja mostrava "🔴 sem credito" (`quotaBlocked`), mas nao dizia QUAL conta
recarregar - a relacao time -> conta OpenAI que paga so existia na cabeca de quem
configurou as envs.

`Team.billingEmail String?` (migration `20260826120000_team_billing_email`,
nullable, sem backfill) + coluna "Conta a recarregar" no `TeamsPanel`, editavel
inline (clica no valor, Enter salva, Esc cancela). O PATCH de `/api/teams/[id]`
aceita string vazia como LIMPAR (vira null) - por isso nao usa o mesmo `.trim()`
truthy dos outros campos, que so aceitam valor novo.

So o EMAIL entra no banco. A chave continua vivendo apenas no nome da env
(`Team.keyEnvVar`), como sempre - o painel segue mostrando so se a env existe,
nunca o valor.

**Descartado:** guardar tambem o final da chave (4 caracteres) que identifica a
chave dentro da conta OpenAI. A coluna "Env da chave" ja diz qual chave e de qual
time, e o email ja diz onde recarregar - o codigo seria uma terceira coisa a
manter em dia a cada rotacao de chave.

**Dado a preencher:** os emails NAO sao populados por migration - o admin cadastra
em `/settings`. Na configuracao atual, times 3, 4 e 5 tem conta conhecida
(vitor@, suporte@, contato@); times 1 e 2 ficam em "definir email" ate o Filipe
confirmar quais contas sao.

### Armadilha encontrada (para a proxima vez)

`npx prisma format` reformatou o `schema.prisma` INTEIRO - 455 insercoes / 451
delecoes, realinhando todos os models - e quebrou
`tests/opportunity-schema.test.ts` e `tests/pricing-scenario-schema.test.ts`, que
casam texto exato do schema. Revertido; o campo foi aplicado a mao, realinhando so
o bloco do `model Team`. **Nao rodar `prisma format` neste repo** enquanto esses
testes casarem string crua.

Segundo ponto: os worktrees compartilham `node_modules` por symlink, entao
`npx prisma generate` reescreve o client de TODOS. Aqui foi seguro porque a unica
divergencia de schema entre as branches ativas era um comentario (nenhum campo a
menos) - vale conferir isso antes de gerar, nao depois.

### Verificacao

`npx vitest run`: 212 arquivos, 2304 testes, tudo passando. `npx tsc --noEmit`
limpo. Branch sincronizada com a `main` pos-#18 antes de commitar.

## Sessao 2026-08-26 (planilha de precificacao viva + ciclo de preco no ML)

Duas mudancas independentes, as duas na precificacao.

### 1. A planilha `.xlsx` virou calculadora (`lib/pricing-sheet.ts`)

Antes as 3 abas gravavam valores mortos (SKU/Nome/Custo/Preco/Recebe/Margem).
Agora sao 15 colunas: as premissas da cotacao separadas (custo, comissao, taxa
fixa, frete, imposto, extras, margem desejada), o preco de venda como UNICA
celula editavel, e total de taxas / recebe / lucro / margem como FORMULA de
verdade - mexer no preco recalcula no Excel e no Google Sheets.

- **A comissao e derivada, nao lida de `marketplaceFeePercent`**:
  `(taxa total do marketplace - taxa fixa) / preco cotado`. Isso garante por
  construcao que, no preco cotado, `ROUND(J*D,2)+E` reproduz centavo a centavo a
  taxa que a tela mostra - a regra "a planilha espelha a tela, nunca recalcula
  por conta propria" continua valendo. A identidade se mantem mesmo se a
  premissa sobre o que esta dentro de qual campo estiver errada, porque
  `(total - fixa) + fixa = total`.
- Cada celula de formula grava `{ formula, result }`: sem o `result`,
  visualizador que nao recalcula ao abrir mostra celula em branco.
- Percentuais sao gravados como fracao com `numFmt "0.00%"` (0,16 e nao 16).
- Semaforo por formatacao condicional na margem (vermelho `$M<0`, amarelo
  abaixo da margem desejada, verde no resto) + borda vermelha na celula de
  PRECO nas linhas de prejuizo - e a resposta visual pra "onde eu mexo".
- **Mudanca de significado assumida**: "Recebe" no ML era `preco - comissao -
  frete`; agora as 3 abas usam `preco - todas as taxas - frete`. Lucro e margem
  continuam identicos ao que a tela mostra nas 3 plataformas.
- Rota, auth e os 3 botoes de download nao mudaram.

Spec com o estado atual e os candidatos da proxima leva:
`docs/superpowers/specs/2026-08-26-planilha-precificacao-viva-design.md`.

### 2. Ciclo de preco deixou de matar o produto (`lib/ml-pricing-scenarios.ts`)

Incidente real: projeto Fellas, rodada de 2026-08-26 11:15, 5 de 14 produtos
sem preco com "ciclo de preco detectado (R$ 147.76 se repete)". Todos bones,
custo R$76, margem desejada 15%, imposto 6%, tipo de anuncio Premium.

Causa: o frete que o vendedor paga tem degrau em R$150 (R$24,96 abaixo, R$21,35
a partir dali, esse ultimo confirmado na cotacao salva). Supondo o frete caro, a
conta pede R$150,46 - acima do degrau, contradicao. Supondo o barato, pede
R$147,76 - abaixo, contradicao. Nao existe preco com margem EXATA de 15%, e o
motor desistia.

Fix: a margem desejada e **piso**, nao igualdade. Num ciclo, para o maior preco
`p` a conta pede um valor `<= p`, e isso e exatamente "as taxas cotadas em `p`
ja cabem na margem". Entao a deteccao de ciclo passou a retomar pelo maior preco
do ciclo (`highestPriceInCycle`) e cair na fase de subida por centavo que ja
existia, em vez de abortar. Custo: 1 cotacao extra por produto que cicla. Vale
igual pro alvo de valor liquido. Nos bones do Fellas o resultado passa a ser
R$150,46 com margem 16,8%.

Teto conhecido, comentado no codigo: devolve o maior preco do ciclo, nao o menor
preco valido (que fica no proprio degrau, R$150,00 aqui) - achar esse minimo
exigiria busca binaria e ~8 cotacoes a mais por produto.

`scripts/diag-ciclo-preco.ts` (somente leitura, convencao dos `diag-*`) foi o
que levantou o caso e serve pra reconferir depois da proxima rodada.

### Verificacao

`npx tsc --noEmit` limpo. 12 arquivos de teste do motor/rotas de precificacao +
a planilha: 235 testes passando. `tests/ml-pricing-scenarios.test.ts` (24
testes) ganhou a regressao com os numeros reais do Fellas (degrau em R$150,
espera R$150,46) e teve os dois testes que congelavam o comportamento antigo
reescritos. NAO foi rodada uma precificacao de verdade contra producao.
## Sessao 2026-08-26 (fotos 5/6 por produto: link livre, sem "do anuncio")

Pedido do Filipe: o envio das fotos de referencia 5/6 POR PRODUTO precisa ter opcao
de link, como a foto de referencia padrao, e nao ter a opcao de escolher do anuncio.

**Por que a regra antiga nao fazia sentido.** `POST manual-reference-photo` aceitava
`sourceUrl` e validava contra `candidateImageUrls(linkedCandidate)` - a foto tinha
que pertencer ao anuncio ML vinculado AO PROPRIO PRODUTO. Mas o slot 5/6 e uma
referencia de ESTILO: o anuncio de OUTRO produto que o operador achou bonito. Por
definicao ela nunca esta na lista do anuncio deste produto. Na pratica a opcao so
servia pra copiar a composicao do proprio anuncio, que nao e o caso de uso.

**Servidor.** O ramo JSON passa a aceitar link livre. Some a validacao por candidato
e o import de `candidate-media`. O campo virou `url`, com `sourceUrl` ainda aceito
(aba aberta com o payload velho continua funcionando).

**Reuso.** `rehostImageUrl` (baixar o link -> re-hospedar no nosso Storage, com
fallback pro proprio link se o download falhar) vivia como funcao privada dentro de
`app/api/products/[id]/reference-photo/route.ts`. Virou export de
`lib/image-rehost.ts`, que ja e o modulo desse assunto, e agora serve as duas rotas.
O guard anti-SSRF nao mudou de lugar: continua dentro do `fetchImageBytes`
(`safe-fetch`), por onde o helper passa. O import do Storage/normalize dentro do
helper e dinamico de proposito - `lib/image-rehost.ts` tambem exporta helpers puros
(`normalizeImageUrl`) usados fora do caminho de upload, e nao vale arrastar as
credenciais do Supabase pra todo mundo que so quer normalizar url.

Efeito colateral bom pro slot 5/6: link que nao baixa deixou de ser erro 400 e passou
a guardar o proprio link, igual a foto padrao ja fazia. Faz sentido aqui porque quem
le essa URL depois e o extrator de estilo (OpenRouter), que busca da rede DELE - pode
alcancar o que nosso servidor nao alcanca.

**UI** (`ProductImagesPanel`, bloco do modo manual). O botao "Escolher do anuncio"
virou "Colar link" **na mesma posicao**, e a grade de miniaturas do anuncio deu lugar
a um campo de link + "Salvar link" (Enter tambem salva). `chooseManualPhoto` virou
`saveManualPhotoLink`; `pickerSlot` virou `linkSlot`/`linkUrl`. Com o picker fora, a
prop `referencePhotos` ficou morta no painel e foi removida dele e do
`ProductImagesSection` - o `ReferencePhotoPicker` (outro componente, que escolhe quais
fotos DO PRODUTO a IA usa) continua recebendo a sua normalmente.

**Verificacao.** `npx vitest run`: 211 arquivos, 2265 testes, tudo passando.
`npx tsc --noEmit` limpo. `tests/product-manual-reference-photo-route.test.ts`: os 3
casos de "foto do anuncio" viraram link livre, fallback de link que nao baixa,
compat do `sourceUrl` e rejeicao de texto que nao e http.

## Sessao 2026-08-26 (fotos de referencia 5/6: religadas, no robo e opcionais)

Tres pedidos do Filipe numa tacada, sobre a feature que estava em standby desde
2026-08-19 (`CATEGORY_REFERENCE_PHOTOS_ENABLED = false`): **religar** os slots 5/6,
**tirar da API paga** e passar pro robo local, e **tirar a obrigacao** de ter essas
fotos.

### 1. Religada

`lib/feature-flags.ts` -> `true`. Volta o item `/categorias` no menu, o bloco
"Imagens extras por referencia" na aba de Imagens e a classificacao de categoria na
importacao.

### 2. Saiu da chave paga, foi pro robo

O worker pago perdeu **123 linhas**: o bloco inteiro de slot 5/6 em
`scripts/text-image-worker.ts` e a flag `paused`, que so existia pra travar esses
slots. Nenhum `recordPaidImage` de 5/6 acontece mais - a GERACAO DE IMAGEM saiu da
chave paga. O que continua custando (pouco, e de proposito) e a extracao de estilo
por IA de texto, agora servida pela rota `/api/images/style-brief` - ver "Decisao de
prompt" abaixo.

Do lado do robo:

- `/api/images/pending` passa a devolver os slots 5/6 com o `styleReferences`
  (url da foto de estilo por slot). Eles ficam **fora** do filtro `roles` de
  proposito: "referencia" nao e papel (photographic/text) e o robo roda com
  `--roles photographic` - se respeitassem o filtro, nunca chegariam nele.
- `/api/images/claim` e `/api/images/upload` aceitam 5/6 (os dois tinham um
  `VALID_SLOTS` hardcoded duplicando `ALL_SLOTS`; agora importam de
  `lib/image-roles`). O claim recusa 5/6 **sem linha existente** - esse slot so
  nasce de uma referencia de estilo definida, nunca do robo.
- `scripts/codex-image-robot.mjs`: 5/6 nao estao no `IMAGE_SET` (catalogo fixo dos
  4), entao viram entrada propria a partir do `styleReferences`. O `codex exec`
  recebe SO as fotos do proprio produto; a composicao da referencia entra como texto
  (`fetchStyleBrief`).

**Decisao de prompt** (`buildReferenceStylePrompt`): a camada de texto FICA. Chegamos
a implementar a alternativa - anexar a foto de estilo direto no `codex exec` como
ultima imagem, de graca e mostrando a composicao real - e o Filipe vetou: "acho que o
correto e sim ter a camada de texto pra extrair a ideia, nao importa se temos que
gastar um pouco". O motivo e que a extracao (`lib/image-reference-style.ts`) proibe
citar marca/logo/texto, entao a marca da referencia **fisicamente nao chega** ao
gerador - a garantia e mecanica, nao uma instrucao que o modelo pode ignorar. Foi
revertido antes de qualquer teste real.

Como o robo consome isso: rota nova `POST /api/images/style-brief` (escopo `robot`,
adicionada ao `ROBOT_PATHS` do `middleware.ts`), espelhando `/api/images/art-direction`
- o robo chama 1x por slot 5/6 antes de gerar, e falha ali derruba so aquele slot. A
url lida pela IA vem do **banco**, nunca do corpo do request: o robo roda na maquina
do operador e nao pode escolher que imagem o servidor vai ler. Cache e por **URL**,
nao por produto (a mesma foto de categoria serve a todo produto dela - sem isso um
projeto de 100 produtos pagaria 200 extracoes da mesma imagem); e um Map em memoria
do processo, marcado com `ponytail:`, porque e dado derivado e barato de refazer.

### 3. Deixaram de ser obrigatorias

`missingRequiredImages` (`lib/erp-export-shared.ts`) exigia os 6 slots quando a
categoria tinha `needsExtraPhotos`. Agora exige `ALL_SLOTS` e ponto - some o ramo
`needsExtra`, o campo `category` do `ExportProduct` e os `select` de
`needsExtraPhotos` nas duas rotas de export. 5/6 nunca mais seguram exportacao.

### Status novo: `queued`

Mudanca que fez o resto encaixar. O slot 5/6 nascia em `generating`, o mesmo status
de "um robo esta gerando" - com os dois iguais, a linha recem-criada parecia
reivindicada e **nenhum robo conseguia pega-la** (o claim recusa `generating`
fresco). Agora `upsertReferenceSlot` cria em `queued`, e o robo troca pra
`generating` ao reivindicar. Efeito colateral bom: a UI tinha um `isQueued()` que
**adivinhava** "na fila" por tempo decorrido (>2min) - deletado, virou o status de
verdade. `ProductImage.status` e String livre, entao nao precisou de migration.

### Conta cliente nao tem essa funcionalidade

Decisao do Filipe, e fecha com a tecnica: conta cliente nao roda robo local
(`/api/images/pending` responde 403 pra ela), e 5/6 agora saem so do robo - criar a
linha ali deixaria a galeria em "Na fila" pra sempre. Guard em
`upsertReferenceSlot`, que e o **unico** ponto que cria 5/6 (as 8 chamadas de
`syncCategoryReferenceSlots`/`upsertReferenceSlot` passam por ele). Custa 1 SELECT
por produto - marcado com comentario `ponytail:`; os chamadores em lote ja rodam 1
query por produto, entao nao muda a ordem de grandeza. Na UI, `referenceSlotsEnabled`
e decidido no servidor (`app/products/[id]/page.tsx`) e desce como prop ate o
`ProductImagesPanel`; no `ProductsWorklist` a coluna/filtro de Categoria passou a
depender de `!isCliente`.

### Verificacao

`npx vitest run`: **211 arquivos, 2264 testes, tudo passando** (numeros ja com o
rebase em cima da main pos-#16/#17). `npx tsc --noEmit`
limpo. 2 arquivos de teste deletados (cobriam o caminho "flag desligada" que nao
existe mais), `tests/image-prompt-reference-style.test.mjs` reescrito e
`tests/image-style-brief-route.test.ts` novo (7 casos, cobrindo o 422 sem referencia,
a url vindo do banco e o cache por URL). `npm run lint` continua travando no
assistente interativo de setup do ESLint - pendencia antiga, nao introduzida aqui.

### Nao testado de verdade

Nenhuma imagem 5/6 foi gerada de ponta a ponta ainda: precisa do robo rodando com
`codex login` num produto que tenha categoria com as 2 fotos de referencia. O que
olhar no primeiro teste e se o `styleBrief` esta descrevendo composicao util (o
gerador so tem esse texto - brief vago = card generico), nao vazamento de marca, que
a camada de texto ja impede.
## Sessao 2026-08-25 (planilha da varredura)

Continuacao da sessao anterior (veredito compartilhado). Duas mudancas no motor
de competitividade e uma exportacao nova em cima do resultado gravado:

- **`evaluateCompetitiveness` foi de UMA cotacao pra QUATRO em paralelo**
  (`lib/opportunities/competitiveness.ts`): Classico/Premium x comprador
  paga/frete gratis, sobre a mesma faixa de mercado (a faixa nao depende da
  modalidade, so do que o robo capturou). Medido em 2026-08-25: ~19s por
  produto pra calcular os quatro contra ~15s pra um so - o gargalo e a
  convergencia do preco, nao a quantidade de cenarios, entao rodar os quatro
  sempre custa pouco a mais. A rodada de 162 produtos continua em 10-15 min.
- **Retry automatico de frete gratis obrigatorio saiu, entrou `cenarioUsado`.**
  Antes, quando o ML exigia frete gratis naquele preco, o motor recotava por
  baixo dos panos e devolvia um numero sem avisar que a base tinha mudado.
  Agora o cenario "Classico sem frete gratis" simplesmente fica vazio nesse
  caso, e o topo do resultado (`verdict`/`precoAlvo`) cai pro "Classico com
  frete gratis" via `cenarioUsado` - dado honesto em vez de recalculado em
  silencio. `CompetitivenessInput` perdeu `listingTypeId`/`buyerFreeShipping`:
  a modalidade deixou de ser parametro de entrada, os quatro cenarios sao fixos.
- **Efeito colateral que vale registrar**: o painel lia `freteGratisObrigatorio`,
  campo OPCIONAL no tipo do componente. Quando o back-end parou de manda-lo
  (substituido por `cenarioUsado`), o TypeScript nao acusou nada e o aviso
  "Cotado com frete gratis" morreu em silencio ate a revisao manual do diff.
  Campo opcional em contrato entre back e front esconde exatamente esse tipo
  de quebra - vale desconfiar de `?:` em tipos compartilhados entre rota e tela.
- **Planilha da rodada** (`lib/opportunities/scan-export-csv.ts`, funcao pura,
  26 colunas, `;`, decimal com virgula, BOM UTF-8): produto bloqueado nao some,
  sai com o motivo na coluna Observacao; top 3 usa a mesma ordenacao da tela.
  Rota `GET /api/opportunities/studies/[id]/competitiveness/planilha` devolve
  o CSV a partir do `competitivenessJson` ja gravado, sem disparar cotacao
  nenhuma. Botao "Baixar planilha" na tela, desabilitado quando a rodada nao
  tem os quatro cenarios gravados (rodada antiga, antes desta sessao).
- Verificacao final: `npx tsc --noEmit` limpo, `npm test` com 212 arquivos e
  2254 testes, todos verdes.

## Sessao 2026-08-25 (veredito compartilhado, streaming e frete obrigatorio)

Continuacao da varredura de mercado. O que quebrou e o que mudou:

- **O veredito era da aba, nao da rodada.** Ficava em `sessionStorage` com chave
  so por `studyId`: a tela auto-calculava no instante da importacao (0 coletados,
  categoria ainda nao resolvida) e servia aquele "sem veredito" pra sempre - o
  operador voltava depois de 40 min de coleta e via "Categoria nao definida" em
  162 produtos, com os 8.953 anuncios ja gravados no banco. Agora o resultado vai
  pra `SourcingBatch.competitivenessJson` (migration
  `20260825140000_scan_competitiveness_snapshot`): quem abre a tela ve o que a
  equipe calculou, com autor e horario, sem refazer 162 cotacoes oficiais.
- **Resposta virou NDJSON.** Uma linha por produto, transmitida assim que a
  cotacao fica pronta; `resumo` e `categoriasSemDimensao` na ultima linha, e a
  gravacao so acontece se a rodada fechar inteira. A tabela pinta linha a linha
  com numerador e contador em vez de ficar em branco por mais de 10 minutos.
  Auto-calculo removido: com resultado compartilhado, uma visita disparando 162
  cotacoes sozinha e armadilha.
- **Acesso: a rodada e do PROJETO.** Saiu o filtro `userId` da pagina, da rota de
  competitividade e da simulacao - outro admin do mesmo projeto via "estudo nao
  encontrado". A pagina passou de admin-only para "qualquer interno com acesso ao
  projeto" (cliente segue fora: a tela mostra custo e margem). Importar CSV e
  apagar rodada continuam admin.
- **Frete gratis obrigatorio deixou de virar "cotacao indisponivel".** Acima do
  piso do ML o frete gratis nao e escolha; `evaluateCompetitiveness` refaz a
  cotacao com frete gratis quando o motor devolve `mandatoryFreeShipping`, e a
  linha diz que foi cotada assim. Com isso sairam os seletores "Tipo de anuncio"
  e "Frete" da barra: a tabela tem uma base so (Classico, comprador paga) e os
  quatro cenarios continuam na simulacao por produto.
- **O motivo do bloqueio chegava na tela vazio.** `missingContext` do motor de
  preco era descartado; agora vai em `detalheBloqueio` e aparece sob o chip.
- **Painel "Novo estudo" (amostra de 30) saiu da tela** por decisao do dono. O
  modulo e os 3 estudos existentes continuam no banco e nas rotas.

Medido na rodada de 25/08 (162 produtos, margem 20%, imposto 6%, Classico):
88 competitivo, 51 nao competitivo, 15 muito competitivo, 6 sem dados, 2 que
davam "cotacao indisponivel" e passaram a fechar com frete gratis. Os 6 "sem
dados" nao tem conserto tecnico: o filtro de comparabilidade corta kit e plus
size, e nesses termos o mercado do ML e vendido em kit (o pior caso tinha 60
anuncios e sobrou 1 comparavel).

## Sessao 2026-08-24 (relationType confiavel na importacao)

Spec: `docs/superpowers/specs/2026-08-24-relationtype-confiavel-na-importacao-design.md`.

### Sintoma

Botao "Atribuir codigo" sumido no projeto MOC DISTRIBUIDORA. Nao era bug de
tela: 105 dos 106 "pais" do projeto nao tinham variacao nenhuma, e a regra
exclui pai de proposito (pai de verdade nao e vendido direto, quem carrega GTIN
e a variacao).

### Correcao pontual (dados)

`scripts/fix-pais-sem-variacao.ts` (novo, simulacao por padrao, so grava com
`--aplicar`, salva lista de rollback antes de escrever). Rebaixou para "simple"
os pais sem nenhuma variacao: MOC 105, Kosmetique 93, Mercado do colono 38,
Armarinho Paula2 12, projeto teste foto 1 = **249 produtos**.

**Nunca toca em produto com `blingProductId`**: o import do Bling so marca
"parent" quando o Bling devolveu variacoes, entao pai sem filha vindo dali e
pai de verdade no ERP do cliente (importacao bateu no limite ou variacao sem
SKU). 57 do Kosmetique ficaram de fora por isso - investigacao pendente.

### Causa raiz (4 frentes)

`relationType` tinha 24 valores distintos no banco, 21 invalidos, 1.764
produtos: "desconhecido" 1.521, "Variacao" com acento quebrado 190, e categoria
("MOTOR", "FREIO", "RODA") 53.

1. `curation-engine` lia `row.RelationType ?? row.TipoProduto ?? ...` -
   TipoProduto fora do template e CATEGORIA. Fallback removido.
2. Valor desconhecido era gravado como veio (`|| "desconhecido"`).
3. `lib/ml-import.ts` copiava a celula crua, sem normalizar - porta de entrada
   do acento quebrado.
4. "parent" aceito sem conferir se existe filha.

`lib/relation-type.ts` (novo) e fonte unica, substituindo DUAS copias
divergentes de `normalizeRelationType` (curation-engine e SpreadsheetImportForm).
Devolve null para invalido, **inclusive celula vazia** - sem default silencioso.

`app/api/curation/products/bulk/route.ts` recusa a planilha INTEIRA (400, em
pt-BR, citando os numeros de linha) quando ha tipo invalido/em branco ou
"Produto Principal" sem nenhuma variacao no arquivo. E o unico ponto que ve
todas as linhas de uma vez.

**Armadilha registrada**: valor invalido NAO pode virar NULL. No Postgres,
`relationType: { not: "variation" }` exclui NULL, e e assim que o
`getProductQueue` filtra - o produto sumiria da lista. Nos caminhos sem
validacao (n8n) o invalido cai em "simple".

### Bug encontrado no caminho: CSV latin-1 lido como UTF-8

`SpreadsheetGrid.tsx` usava `file.text()`, que decodifica SEMPRE como UTF-8.
CSV do Excel no Brasil vem em Windows-1252 -> todo acento da planilha vira lixo
(nome, marca, descricao, nao so a coluna de tipo). Os 190 "Varia??o" do banco
sao bug NOSSO, nao erro do cliente. Corrigido junto porque era pre-requisito:
com a validacao estrita ligada e a leitura errada, planilha correta passaria a
ser recusada por culpa do app. Agora tenta UTF-8 estrito e so cai pro 1252
quando os bytes nao sao UTF-8 validos.

**Decisao do dono**: nao migrar projeto antigo. A entrega fecha a porta pra
frente; os 1.764 produtos com valor invalido ficam como estao.

### Verificacao

`tests/relation-type.test.ts` (9 testes, valores reais do banco). Suite completa:
2.185 testes em 209 arquivos. `tsc --noEmit` limpo. Rota exercitada ponta a ponta
com 4 planilhas invalidas, todas recusadas com a linha citada - so o caminho de
recusa foi contra o banco real, que nao escreve nada.



## Sessao 2026-08-24 (custo real de imagem, relatorio por semana de calendario)

### Custo de imagem paga: tarifa por TOKEN, medida contra o painel da OpenAI

`lib/image-cost.ts` gravava um valor fixo por imagem (US$ 0,065 chutados em
jun/2026). Agora `imageUsdFromTokens` calcula pelos tokens que a API devolve, com
tarifa medida em dois dias FECHADOS do painel (19/08 e 23/08): output US$ 26,66/M,
input US$ 5,16/M, erro de 1,1% e -1,6% nos dois dias.

**Armadilha achada no caminho** (esta no comentario do arquivo): o "total" do
cabecalho do painel da OpenAI NAO fecha com a soma das barras diarias - da 25% a
menos. Calibrar por ele produz tarifa fantasma; eu conclui errado tres vezes antes
de perceber. So tooltip de dia FECHADO serve, e dia em andamento aparece atrasado
em relacao ao nosso ledger.

Resultado da investigacao: nao houve mudanca de preco nem chave vazando. O custo
por foto e estavel e a estimativa antiga estava 1,5% baixa - o gasto subiu por
VOLUME (3.566 fotos em 15 dias). Por isso `scripts/recalc-paid-image-cost.ts`
existe mas **nao foi rodado**: mexeria 1,5%, dentro da margem da propria calibracao.

### Tela de Uso: fora o Codex, dentro o dinheiro

Sairam os 3 tiles de tokens do Codex, o "por projeto (tokens)" e o "por produto
(top 30)": Codex e assinatura, custo R$0 por imagem, e medir token de algo gratuito
nao gera decisao. Ficaram 4 numeros (gasto, imagens, projetos com foto, custo por
PRODUTO entregue), o gasto por time/usuario/projeto e a serie por dia/semana/mes.
Agrupamento no fuso de Brasilia - a Usage da OpenAI e UTC, e lote que roda depois
das 21h cai no dia seguinte la.

### Produto apagado parou de sumir do relatorio (`DeletedProductLog`)

`ProductReview` e hard-delete e o cascade leva `AiGeneration`/`ProductImage` junto:
todo produto finalizado que alguem apagava sumia do relatorio como se nunca tivesse
existido (Adelso Costa: 19 vivos, 84 apagados). Ledger append-only sem FK, no padrao
de `CreditConsumption`/`PaidImageLog`, gravado ANTES do delete nas TRES rotas que
apagam produto (`curation/products/delete`, `curation/products/reset`,
`DELETE /projects/[id]?permanent=1`) por um helper unico.

`scripts/backfill-deleted-product-log.ts` reconstruiu 294 linhas do historico pelo
`PaidImageLog` (unica pista que sobrou), marcadas com `source` "estimado-paidimagelog"
- aproximacao que superestima e so cobre de 08/07 pra frente. Ja aplicado em
producao junto com as 3 migrations.

### Relatorio de produtos: 20s -> ~1s, e semana de CALENDARIO

Duas causas de lentidao, as duas medidas:

1. `descriptionHtml` vinha junto dos 7 mil produtos para um teste de "esta vazio?"
   - 7,4 MB por carga, 65% do tempo. O TRIM foi pro Postgres e volta so como lista
   de ids. `hasCopyContent` (`lib/product-report.ts`) guarda a regra unica; o gemeo
   em SQL esta em `lib/report-snapshot-db.ts`.
2. `AiGeneration` nao tinha indice NENHUM, nem na FK.

Depois disso a navegacao entre semanas ainda refazia a leitura inteira a cada
clique. `lib/report-snapshot-db.ts` monta um snapshot COMPACTO com cache de 60s e
`lib/report-snapshot.ts` recorta em memoria: **1,3-2,1s -> 0,2-0,4s**.

**Armadilha, mordeu duas vezes**: o snapshot e serializado a cada request, entao
cuid repetido dentro dele custa caro - 25 mil cuids de produto/projeto levaram a
navegacao de 0,3s para 1,5s nas duas vezes. Por isso `Marca` guarda INDICE numerico
e timestamp em ms, nunca chave nem Date. Esta escrito no tipo.

`lib/semana.ts` centraliza "semana de segunda a domingo em BRT" (o
`paid-image-report` usa a mesma). "Ultimos 7 dias" nao responde "quanto foi feito na
semana 1 de agosto"; agora a semana tem borda fixa e o calendario do mes mostra,
por dia, descricoes GERADAS e fotos APROVADAS - antes o produto so aparecia no dia
em que fechava, e um domingo inteiro gerando 130 descricoes e 398 fotos parecia
vazio.

A barra de progresso do projeto e o acumulado ATE O FIM da janela escolhida, nao o
de hoje: olhar a semana passada mostra onde o projeto estava naquele momento.

### `ProductImage.approvedByEmail`/`approvedAt`

Espelha `AiGeneration.approvedBy*`. Sem isso so dava pra saber QUANDO a foto foi
aprovada (pelo `updatedAt`, que qualquer alteracao movia), nunca quem. Vale so a
partir daqui; as 19,5 mil fotos ja aprovadas ficam sem dono e a leitura cai no
`updatedAt`.

### `suppressHydrationWarning` no `<body>`

Extensao de navegador (ColorZilla, Grammarly) injeta atributo no `<body>` antes do
React hidratar e isso virava erro de hydration em TODA pagina. O `<html>` ja tinha.

### Painel de codigo de barra: 5 projetos + "ver mais"

`BarcodePoolPanel` listava todos os projetos de uma vez.

### Verificacao

`npx tsc --noEmit` limpo. 79 testes nos arquivos tocados (`image-cost`,
`paid-image-report`, `product-report`, `report-snapshot`, `semana`). Paginas
renderizadas no navegador com sessao real (`/relatorios`, `/usage`, `/settings`,
`/codigo-barras`), todas 200, log do servidor sem erro.


## Sessao 2026-08-23 (performance de navegacao + fotos do anuncio no cadastro)

### Performance: /products e /products/[id] de ~9s para ~2s

Spec: `docs/superpowers/specs/2026-08-23-performance-navegacao-produtos-design.md`
(numeros completos, medicoes antes/depois e o que ficou fora).

Causa raiz: `productInclude` (`lib/product-queue.ts`) usava `include`, trazendo a
linha INTEIRA do candidato e do produto. Medido no projeto Comel (998 produtos):
`rawData` 57,9% + `attributes` 28,5% + `pictures` 6,9% do payload do candidato, e
`rawSpreadsheetData` 68,6% dos escalares do produto - nada disso lido por tela de
lista. `getProductQueue`: **21s / 11,38MB -> 1,6s / 1,47MB**.

Pior ofensor isolado: `app/products/[id]/page.tsx` chamava `getProductQueue` do
projeto inteiro pra ler `{ id, status }` de cada linha (prev/next). Virou
`getQueueOrder` - **21s / 11,38MB -> 220ms / 59KB**. A regra de ordem
(pais + variacoes de pai que nao clona) ficou em helpers compartilhados
(`nonCloningParentSkus`/`interleaveVariations`) pra lista e prev/next nunca
divergirem.

Tres telas ganharam `Promise.all` em consultas independentes que rodavam em
serie: `/products`, `/settings`, `/precificacao`.

Cronometragem ponta a ponta (dev server, admin, projeto Comel, media de 3
rodadas com rota ja compilada): `/products` 8.211ms -> ~2.300ms;
`/products/[id]` 9.207ms -> ~2.000ms; `/precificacao` 2.469ms -> ~1.520ms;
`/settings` 1.771ms -> 1.140ms. As outras 16 telas ja respondiam <1,5s.

**Armadilha que o `tsc` pegou**: `TextEditModal` le `pictures`/`imageUrl` do
candidato (botao "criar foto no GPT"). Estreitar o `select` sem esses campos
compila em runtime e quebra so na hora do clique - o typecheck e a rede de
seguranca desse tipo de mudanca, rodar `npx tsc --noEmit` nao e opcional aqui.

`resolveCandidateMainLink` (`lib/ml-links.ts`) passou a aceitar candidato sem
`rawData`. Conferido antes: dos 49.367 candidatos do banco, **zero** dependem do
`rawData` pro link.

### Feedback de navegacao: `useLinkStatus`, nao `loading.tsx`

O app tem 27 paginas e zero `loading.tsx`, entao o Next segurava a navegacao no
servidor sem nada na tela. O plano original (`app/loading.tsx`) foi **descartado
na implementacao**: o `AppShell` e renderizado DENTRO de cada pagina, nao num
`layout.tsx`, entao o loading da raiz apagaria a sidebar a cada navegacao. Em vez
disso, `<NavPending />` em `components/AppShell.tsx` usa `useLinkStatus` dentro
de cada `<Link>` do menu (sidebar + topbar mobile).

### Fotos do anuncio direto pro cadastro

Botao "Usar no cadastro" em cada foto do candidato
(`components/MercadoLivreCandidateCard.tsx`): baixa pela rota que ja existia
(`/api/candidates/[id]/images/[index]`, evita CORS do CDN do ML) e reposta como
multipart em `/api/products/[id]/extra-images`. A foto vira `ProductImage` slot
`extra-N` aprovado - mesmo caminho de "Minhas fotos extras", entao entra no
export junto das 4 da IA. Nenhuma rota nova.

### Lightbox global

`components/ImageLightbox.tsx`, montado uma vez no `AppShell`: clicar em foto (ou
em link de imagem) amplia na propria pagina, com X e Esc. Guardas: imagem dentro
de `button`/`label`/`[role=button]` nao amplia, link com `download` e
Ctrl/Cmd+clique seguem como estavam. O botao "Ver" das fotos do candidato saiu.

### Modal de texto do produto (`ProductAiPanel`)

Bug: `generate()` e `applyAdjustment()` trocavam o texto sem atualizar o
`baseline`, mesmo com o servidor ja tendo salvo. Fechar sem editar acusava
alteracao nao salva, e "Descartar" voltava pro texto ANTERIOR (vazio) - o
usuario perdia a descricao inteira. Baseline passou a acompanhar as duas
funcoes; a instrucao de ajuste digitada nao conta mais como alteracao de texto.
Botoes: "Atualizar e salvar" removido (Aprovar ja salva), "Aplicar ajuste" sem
cor, "Aprovar texto" verde, "Fechar" vermelho - **na posicao original**, dentro
da coluna do meio (mover pro rodape foi tentado e o dono mandou desfazer).

### Verificacao

`npm test`: 2.176 testes em 208 arquivos, todos passando. `npx tsc --noEmit`
limpo. Smoke das telas tocadas conferindo nome de produto real no HTML
renderizado (nao so status 200).



## Sessao 2026-08-21 (robo do Mac: repo privado matou instalacao E auto-atualizacao)

`curl: (56) ... 404` ao rodar a linha de instalacao do LEIA-ME-MAC.txt. Causa: o
repo virou privado e `raw.githubusercontent.com` responde **404** (nao 403) sem
token. Dois pontos dependiam do GitHub publico:

1. `raw.githubusercontent.com/.../scripts/instalar-robo-mac.sh` - a linha do
   LEIA-ME. Falha visivel: bloqueia a instalacao.
2. `codeload.github.com/.../tar.gz/refs/heads/main` - usado pelo instalador
   (`instalar-robo-mac.sh:39`) E pela auto-atualizacao do launcher
   (`robo-fotos-launcher.command:32-51`). Falha **silenciosa**: `atualizar_scripts`
   retornava erro, o launcher caia no `else` ("usando a versao local") e seguia
   rodando prompt velho. Quem ja tinha o robo instalado nunca atualizou desde que
   o repo fechou - e nao tinha como saber.

O (2) e o grave: explicava fotos saindo com padrao antigo mesmo depois de mudanca
de prompt implantada.

Fix: tirar o GitHub do caminho. O app ja tem `scripts/` dentro da imagem Docker
(mesmo `process.cwd()/scripts` que o `/api/images/robot-launcher` usa pra montar o
zip), entao ele serve a versao publicada:

- `app/api/images/robot-scripts/route.ts` (novo): zip dos `ROBOT_RUNTIME_FILES` +
  `robo-fotos-launcher.command`, sob o prefixo `automatruth/scripts/` - dois niveis,
  pra manter o `find -mindepth 2 -maxdepth 2 -type d -name scripts` que os dois
  scripts ja usavam. Zip (nao tar.gz) porque JSZip ja e dependencia; mac extrai com
  `unzip`.
- `app/api/images/robot-installer/route.ts` (novo): o `.sh` como `text/plain`.
- `middleware.ts`: as duas rotas entram em `ROBOT_PATHS` (token scope "robot", que ja
  vai embutido na linha de instalacao gerada por `buildReadmeMac`).
- `robo-fotos-launcher.command`: bloco do token movido pra ANTES da atualizacao (o
  download agora e autenticado); fallback deixou de mentir ("usando a versao que ja
  esta no seu Mac" + pedido pra avisar o suporte).
- `instalar-robo-mac.sh`: erro claro em vez de `curl: (56)` mudo.
- `lib/robot-launcher.ts`: `buildReadmeMac` passou a receber `baseUrl`.

Verificacao: `scripts/robo-mac.test.sh` 32/32 (fixture migrada de tar.gz pra zip;
L5 agora grava token antes, ja que o token e lido primeiro), `tests/robot-launcher.test.ts`
12/12, `tests/robot-scripts-route.test.ts` (novo, trava o nivel do prefixo do zip)
1/1, `npx tsc --noEmit` limpo. Sem patch note: e infra, nao muda nada que o operador
veja alem de voltar a funcionar.


## Sessao 2026-08-21 (varredura de mercado + veredito de competitividade)

Planilha de **nome + custo** -> anuncios do Mercado Livre -> "com a margem que eu
quero, meu preco cabe no mercado?". PR #12, mesclado.

### Como o Mercado Livre bloqueia (o que definiu TODO o desenho)

Cada linha custou um teste que falhou primeiro. Sem isto, qualquer refactor
futuro repete a tarde inteira:

| Tentativa | Resultado |
|---|---|
| `/sites/MLB/search` com token valido | **403** - bloqueio POR APLICACAO, nao por conta |
| Pagina publica, do servidor | **403 do PolicyAgent** (IP de datacenter) |
| `curl` com User-Agent + Accept + Sec-Fetch-* de navegacao | **302 -> /gz/account-verification** |
| `fetch` de extensao, com sessao | **302 -> /gz/account-verification** |
| Navegador headless (Playwright) | **403**; o proprio UA diz "HeadlessChrome" |
| Headless + UA mascarado | 200, mas 38 KB de pagina de desafio, sem conteudo |
| **Navegador com janela** | **200, 1,88 MB, 60 anuncios** |

Ou seja: **so navegacao real de navegador com janela visivel passa**. Nao existe
modo oculto que funcione - por isso o robô nao tem flag pra isso.

Depois de ~15 buscas anonimas o ML passa a exigir conta (`loginType=negative_traffic`).
Por isso `--login` + perfil persistente existem como saida.

### As duas variantes da mesma URL

A MESMA busca, com minutos de diferenca:
- **perfil novo**: `<script __NORDIC_RENDERING_CTX__>` de **1,35 MB** com o payload
  `printed_result` - telemetria do proprio ML, um registro por anuncio, com
  `sold_quantity`, `first_shipping_logistic_type`, `price`, `price_base`,
  `discount_pct`, `type` (PAD = patrocinado), `has_free_shipping`, `position`.
- **perfil usado a exaustao**: o mesmo script com **3 KB**, sem payload nenhum.

Por isso **cada rodada abre um perfil de navegador novo** (e o apaga no fim) e o
**DOM e a BASE** da captura, com a telemetria só enriquecendo quando aparece.
Apostar na telemetria fez TODA captura falhar no primeiro teste real.

Um perfil limpo entregou a variante completa em 8 buscas seguidas.

### A grade de fornecedor envenenava a busca

O caso que mais enganou. "VESTIDO ALCA VISCOLYCRA COM BABADO 10-12-14" e um
vestido ADULTO, mas a busca voltava cheia de vestido de menina - e os anuncios
NAO estavam errados, eram vestidos de menina de verdade. O "10-12-14" e a grade
da planilha, e o ML le como tamanho infantil.

```
com "10-12-14"  ->  48 organicos, 43 INFANTIS (90%), mediana R$66,76
sem a grade     ->  47 organicos,  0 infantis (0%), mediana R$77,90
```

`termoDeBusca` (espelhado em `scripts/ml-search-parse.mjs` e
`lib/opportunities/scan-termo.ts`) remove SEQUENCIAS de tamanho antes de buscar.
So sequencias: numero solto fica, senao quebraria "Kit 3", "UV 50+" e "M170".

### O que NAO da pra saber pela pagina

- **Classico x Premium por concorrente**: `listing_type_id` tem ZERO ocorrencias
  na pagina de busca e nao ha `gold_special`/`gold_pro` no HTML. So vem da API,
  que responde 403. A tela DIZ isso - ausencia sem explicacao parece bug.
- **Flex x Correios x Agencia** aparece so quando a variante rica e servida
  (`first_shipping_logistic_type`); a pagina em si so diz se chega rapido.
- **Venda exata**: o ML publica FAIXA ("+500"). Somar da um MINIMO, nunca o total
  - por isso o rotulo na tela diz "minimo".

### Comparabilidade: o risco maior nao e falhar, e acertar errado

A primeira rodada real comparou "BABY LOOK VISCOLYCRA" (peca avulsa) com "Kit 6
Blusa Baby Look" a R$77,30 - que sao R$12,88 por peca. `scan-comparability.ts`
descarta kit x unidade, outra familia de peca, outro publico, outra grade e outro
tecido, reusando o vocabulario de `comparables.ts` (o classificador do estudo de
30 nao serve direto: exige perfil confirmado por humano).

**Regra de ouro: so exclui em CONFLITO EXPLICITO.** Sinal ausente nunca exclui -
sem perfil confirmado, rigor esvaziaria a amostra. A UNICA excecao anotada e plus
size: ele e sempre declarado no titulo (e argumento de venda), entao silencio no
produto significa regular.

Armadilhas que passaram batido e viraram teste:
- `Kit2` COLADO virava um token so ("kit2") e escapava do set KIT; `Kit 2` com
  espaco era pego.
- `jardineira`/`salopete` nao existiam no vocabulario - por isso uma jardineira
  entrou numa busca de vestido sem ser barrada.

### Frete de produto que ainda nao existe

A cotacao oficial exige dimensao e nao tem fallback; a planilha so tem nome e
custo. `CategoryPackageDimension` (migration nova) guarda peso/dimensao POR
CATEGORIA, estimada pela IA a partir do NOME da categoria e reusada nas rodadas
seguintes. Limites de sanidade descartam estimativa absurda - descartada significa
produto SEM VEREDITO, nunca veredito sobre frete inventado. `source` distingue
"ia" de "manual" e a tela mostra a diferenca.

> A migration **ja foi aplicada no banco de producao** nesta sessao (o `.env`
> local aponta pra la). So `migrate deploy`; contagens conferidas depois - 21
> usuarios, 80 projetos, 9.654 ProductReview, 47.277 candidatos, intactos.

### Decisoes de produto

- **Mediana, nao media**: o mercado real tinha um anuncio a R$170 no meio de
  R$30-90.
- **Patrocinado fora da faixa**: esta no topo porque pagou, nao porque vende.
- **Zero anuncio e falha de leitura, NUNCA mercado vazio**: o ML nao tem tela de
  "nenhum resultado" - busca sem sentido devolve dezenas de sugestoes. Produto sem
  concorrente pareceria "muito competitivo", o modo de falha mais perigoso daqui.
- **Bloqueio do ML para a RODADA inteira**, nao so o produto: depois que ele pede
  login, toda busca seguinte cai igual - insistir queimaria os outros 99 e ainda
  reforcaria o sinal de trafego automatizado na conta do operador.
- **Simulacao por produto**: frete e tipo de anuncio sao decisao POR ITEM. Os
  quatro cenarios aparecem lado a lado, nao num botao que alterna - a pergunta so
  se responde comparando.

### Armadilhas de implementacao que custaram caro

- **Pacote da extensao com lista fixa de arquivos**: a varredura foi empacotada
  sem os `scan*.js` e o `importScripts` derrubou o service worker INTEIRO, levando
  junto o fluxo de oportunidades que funcionava. Virou teste que le o manifest e
  exige que todo `.js` referenciado esteja na lista. (A extensao depois saiu desta
  feature, mas o teste ficou.)
- **`sessionStorage` sem versao de formato**: campo novo na resposta chegava
  `undefined` pra quem tinha cache antigo e a tela mostrava "—" como se o dado nao
  existisse. A chave passou a carregar a versao.
- **`prisma format` reformatou 919 linhas** do schema e quebrou dois testes que
  conferem texto exato. Revertido - o schema so ganha o model novo.
- **`npm run build` com o `next dev` no ar** corrompe o `.next` e derruba o dev
  com "Cannot find module './4996.js'". Aconteceu duas vezes; a saida e matar o
  dev, apagar `.next` e subir de novo.

### Como rodar

```bash
npm run market-scan -- --login                      # uma vez por maquina
npm run market-scan -- --base-url ... --token ... --batch ...
```

O comando completo, com token, sai da tela `/oportunidades`. Token e o MESMO do
robô de imagens (`/api/images/robot-token`). Detalhes em `ROBO-IMAGENS.md`.

`playwright-core` (nao `playwright`) + `channel: "chrome"`: dirige o Chrome que o
operador ja tem, sem baixar Chromium. Os Dockerfiles rodam `npm ci` SEM
`--omit=dev`, entao o pacote cru inflaria ~150 MB CADA imagem por nada.

### Em aberto

**Quantos produtos um perfil limpo aguenta.** Confirmado: 8 buscas seguidas sem
bloqueio. 100 e outra escala e ainda nao foi testado. Se o ML pedir login no meio,
a rodada para, o que faltou volta pra fila, e da pra retomar com `--login`.

## Sessao 2026-08-20 (angulo/pose das fotos: pose de repouso, rotulo por foto, card barrado)

Auditoria dos 4 slots de `10534` e `10534AZUL` (projeto Real Print, `cmt1fm0mj00ao3cym...`)
depois da mudanca de angulos. Quatro defeitos reais nas imagens geradas em 2026-08-20:
mouse **em pe equilibrado no bico** sobre a mesa (card 2 do pai), **base do produto
inventada** com sensor, chave ON/OFF e tampa de pilha que nenhuma referencia mostra
(card 3 do AZUL), e mao em angulo errado nas duas ambientadas.

Causa dos dois primeiros, que sao os graves:

1. **Pose vs angulo.** O `FIDELITY` ja proibia copiar o angulo da referencia
   (`scripts/image-prompt.mjs:50`), mas a regra vira contradicao quando a foto entregue
   JA E o angulo pedido - o modelo recebeu a lateral + "mostre a lateral" e copiou tudo,
   inclusive a pose de estudio (produto flutuando girado 90 graus). Nao existia nenhuma
   regra sobre apoio/gravidade. Linha 50 reformulada (fidelidade de produto, nao de
   enquadramento) + regra nova de POSICAO NATURAL DE REPOUSO.
2. **`imagens_sem_angulo_real` mentiu.** O diretor devolveu `[]` nos DOIS produtos,
   afirmando cobertura de frente/lateral/verso/topo - nenhum dos dois conjuntos tem foto
   da base. Julgamento agregado o modelo erra; observacao por item ele acerta. O brief
   agora traz `fotos: [{n, angulo, tipo}]` e `deriveSemAngulo()`
   (`lib/image-art-direction.ts`) DERIVA a lista em codigo, em **uniao** com o que o
   modelo declarou - errar pra mais custa variedade, errar pra menos desenha face que
   ninguem fotografou. A rede antiga (`reusaReferenciaDeSlotAnterior`) nao pegava: ela
   detecta "dois slots na mesma foto", e aqui os 4 slots tinham fotos distintas.

Junto, tres correcoes menores:

- **Card de infografico barrado como referencia** (`eligibleReferenceUrls`,
  `lib/candidate-media.ts`). `candidateImageUrls` devolvia TODAS as `pictures` do anuncio
  sem filtro; anuncio do ML mistura arte do vendedor com foto limpa. A API de imagem nao
  le a referencia pra se informar, ela redesenha - card como referencia unica sai card
  reproduzido, com texto e logo do concorrente. Nao aconteceu nesses dois produtos (as 5
  fotos do M170 sao limpas), e o filtro nunca devolve lista vazia.
- **Cap do diretor 5 -> 8 fotos** (`image-art-direction.ts`). O corte e na ordem do
  anuncio: com 5, anuncio que poe a foto de topo na posicao 7 nunca mostrava aquele
  angulo. Continua devolvendo 4 mapeamentos (um por slot).
- **Robo: slot 4 passa a receber 1 foto, a mapeada.** Ele baixava as 3 primeiras na ordem
  crua e ignorava `referencia_por_imagem` - no AZUL o diretor apontou a foto 4 e o robo
  so tinha 1-3, entao a ambientada gerou sem a referencia dela. O slot 1 mantem ate
  `CODEX_REFS`. Como o robo e `.mjs` no PC do operador e nao importa TS, quem resolve a
  ordem/filtro e o servidor: `/api/images/art-direction` passa a devolver `refsPorSlot`.
- **Auditoria**: `ProductImage.refImageUrl` do robo gravava sempre a capa. Agora grava a
  foto que aquele slot usou de fato. Achado na revisao do PR (commit `0998842`): a
  primeira versao ainda mentia quando um download falhava - `baixarLista` devolvia so os
  paths e as urls vinham de `allUrls.slice()`, entao `paths[0]` e `urls[0]` podiam apontar
  pra fotos diferentes. Agora a lista de urls que baixaram sai junto dos paths.

**Brief e cacheado**: produto que ja tem `imageArtDirection` continua com o brief antigo
(sem `fotos`) e cai no caminho de compatibilidade - `deriveSemAngulo` devolve o que o
modelo tinha mandado e `eligibleReferenceUrls` nao filtra nada. Pra valer nos produtos ja
processados, regerar com `?force=1`.

### A regra de pose so funcionou na POSICAO certa (PR #9, commit `d4aa51a`)

Primeira tentativa: regra de posicao de repouso so no bloco `FIDELITY`. **Nao resolveu** -
o mouse saiu em pe de novo e, na segunda regeracao, o modelo ate inventou um PEDESTAL
embaixo dele pra justificar a pose. Motivo e de POSICAO, nao de texto: na montagem do
prompt o `objective` (que carrega a linha de layout do brief, "produto em angulo lateral
(foto 2)") entra ANTES do `FIDELITY` (`image-prompt.mjs`, ~426 vs ~431). A instrucao
especifica e proxima venceu a generica e distante.

Resolveu movendo a MESMA regra pra dentro do `objective`, colada na linha de angulo
(`POSE_APOIADA`). Texto praticamente igual, posicao diferente. **Confirmado em producao**:
card 2 do `10534` regerado as 16:05 saiu com o mouse deitado, apoiado na mesa, perfil
correto, sem pedestal - e paleta/copy/layout intactos.

Isso refina a regra que ja estava no `HANDOFF` de 2026-08-19 ("proibicao no prompt perde
pro brief"). O correto e: regra **mecanica e verificavel** (filtrar rotulo, escolher foto,
decidir se um angulo existe) -> codigo, igual `clampTitleSeo`. Regra **perceptual** que so
o modelo julga (pose, enquadramento, atmosfera) -> prompt funciona, desde que fique
IMEDIATAMENTE ao lado da instrucao que ela corrige, nunca num bloco compartilhado longe.

### Correcao: o modelo que roda em producao NAO e o default do codigo

`lib/image-roles.ts` tem `text: gpt-image-1.5` como default, mas o `PaidImageLog` mostra
que os cards 2/3 rodam **`gpt-image-2`/medium** - producao sobrescreve com
`OPENAI_IMAGE_MODEL_TEXT`. **Sempre conferir o ledger antes de estimar custo pelo default
do codigo.** Consequencia: nao existe upgrade facil de modelo, `gpt-image-2` ja e o topo
de `lib/image-cost.ts`, e o gerador nao passa pelo OpenRouter (bate direto em
`api.openai.com/v1`, endpoint `/images/edits`; OpenRouter so atende o texto).

Vale registrar por que e `/images/edits` e nao `/images/generations`: anuncio precisa do
produto REAL. Geracao pura desenharia um produto plausivel. O efeito colateral e que a
ancoragem na foto de entrada - a mesma que garante o logo certo - e a que faz o modelo
copiar a pose errada. E um botao so. Por isso, quando a pose sai errada, a alavanca e
QUAL FOTO mandamos, nao o prompt nem o modelo.

### Custo medido (nao estimado)

Base real do `PaidImageLog`, 30 dias / 2758 produtos / 5637 chamadas: **$0.1328 por
produto** (2 cards pagos de $0.065 + 2% de retrabalho por rejeicao). Retrabalho medido:
1.02 chamada por card.

Efeito destas mudancas, medido no MESMO produto e slot (`10534` / `2-especificacoes`):

| | tokens de input | custo no ledger |
|---|---|---|
| 14:30, prompt antigo | 3266 | $0.065 |
| 16:05, prompt novo   | 3524 | $0.065 |

+258 tokens (+7.9%), ~$0.002/card na cobranca real (~$8/M, a taxa que o proprio
`image-cost.ts` usa). **Isso NAO aparece no painel de custos**: `estimateImageUsd` e
formula fixa (output por qualidade + $0.012 da referencia) e nunca contou prompt - antes
tambem nao contava, a divergencia so cresceu um pouco.

Para 100 produtos, cambio 5.5 (o hardcoded de `usdToBrl`):

| | USD | BRL |
|---|---|---|
| Antes | $13.28 | R$ 73,04 |
| Depois | $13.69 | R$ 75,30 |
| Diferenca | $0.41 | **+R$ 2,26** |

Contraste com a alternativa descartada de mandar 3 fotos de referencia por card
($0.053 + 3 x $0.012 = $0.089/card): daria **R$ 99,88 por 100 produtos**. Manter 1 foto
economizou ~R$ 25 por 100, contra os R$ 2,26 que o prompt custou.

Ressalvas: cambio 5.5 e premissa do codigo, nao cotacao. E **projeto de CLIENTE custa o
dobro** - quando `owner.clientAccountId` esta preenchido, o worker gera os 4 slots
(`isClient`, `text-image-worker.ts:172`) em vez de 2, tambem em `gpt-image-2`: $0.26/produto,
R$ 143 por 100. Os R$ 75 valem para projeto interno, onde o robo Codex faz 1/4 de graca.

Os `+258` tokens sao maiores que a regra em si porque ela entrou DUAS vezes (`objective` e
`FIDELITY`). Como os dois commits subiram no mesmo PR, nao da pra saber qual venceu -
remover a copia do `FIDELITY` recuperaria ~metade, mas e apostar as cegas por $0.001/card.
Deixado como esta de proposito.

### O que ainda NAO foi exercitado

A geracao que confirmou a pose usou o brief ANTIGO. O rotulo por foto, o `deriveSemAngulo`
e o filtro de card nunca rodaram em producao - so entram com `?force=1`. O teste que falta
e o **card 3 do `10534AZUL`** (base inventada com sensor e tampa de pilha): aquele defeito
a regra de pose nao toca, depende da derivacao em codigo.

Verificacao: `npx tsc --noEmit` limpo, `npx vitest run` 184 arquivos / 2007 testes
passando (novo: `tests/rotulo-fotos-referencia.test.ts`, 9 casos; mais um caso de
posicionamento em `tests/image-prompt-angulo-sem-referencia.test.mjs`). `npm run lint` nao
roda nesta maquina - abre o wizard de configuracao do ESLint do Next.

## Sessao 2026-08-19 (standby: imagens extras por referencia, slots 5/6)

O Filipe reportou que a funcionalidade de fotos 5/6 de referencia, que ele tinha pedido
pra tirar, continuava aparecendo em produto do projeto do Adelso Costa. Causa: a remocao
nunca chegou em producao. O standby foi feito no commit `be509ae`, que vive so na branch
`worktree-categorias-fotos-referencia` (PR #4, ainda OPEN e nem pushado - 17 commits a
frente do origin). A `main` - que e o que o EasyPanel roda - nunca viu o desligamento, e
por isso o bloco aparece em TODO produto, nao so nos do Adelso.

Kill switch minimo direto sobre a `main`, sem apagar codigo (`lib/feature-flags.ts`,
`CATEGORY_REFERENCE_PHOTOS_ENABLED = false`, mesmo nome/arquivo do PR #4 pra nao brigar
num merge futuro):

- `components/ProductImagesPanel.tsx`: o bloco "Imagens extras por referencia" some da
  aba de Imagens. `refGenerating` tambem passa a ser `false` com a flag desligada - sem
  isso, produto com slot 5/6 preso em `generating` nunca ficaria "completo" e o poll de
  30s rodaria pra sempre.
- `lib/text-image-eligibility.ts`: `pendingReferenceSlots()` devolve `[]`. E o ponto
  UNICO por onde `scripts/text-image-worker.ts` descobre trabalho de slot 5/6 - zerando
  ali, nenhuma referencia antiga presa em `generating`/`rejected` volta a gastar credito
  da chave paga.
- `app/api/products/[id]/style-reference-images/route.ts`: `POST` responde 404 antes de
  qualquer coisa. Sem isso, um POST direto criaria linha em `generating` que o worker
  nunca pega -> "Gerando..." pra sempre. `DELETE` continua liberado, pra limpar
  referencia antiga que sobrou.

Dados existentes ficam intactos: imagem 5/6 ja gerada segue no Storage e no banco, so nao
tem mais UI. Religar = trocar a flag pra `true`.

Testes: os 3 arquivos que cobriam a logica real ganharam
`vi.mock("@/lib/feature-flags", ...)` ligando a flag (preserva a cobertura); novo
`tests/text-image-eligibility-feature-flag.test.ts` cobre o caminho desligado.
`npx tsc --noEmit` limpo.


## Sessao 2026-08-19 (fix: cards 2/3 genericos - conteudo, layout, angulo e rodape)

Diagnostico partiu de uma queixa concreta do Filipe: os cards 2/3 saiam "com aquele
mesmo estilo, parece ctrl-C ctrl-V, sem nada pensante por tras". Quatro causas
independentes, todas medidas antes de mexer:

**1. `desc` cortada em 800 chars** (`scripts/text-image-worker.ts`). A descricao tem 4
secoes (geral / Ficha Tecnica / Conteudo da Embalagem / Modo de Uso) e o corte caia no
MEIO da ficha. Medido numa descricao real de 1408 chars: 43% perdido, levando a ficha
inteira. Como `buildArtDirectionPrompt` declara a descricao "unica fonte de dados reais"
e proibe inventar spec, os cards sobravam so com a prosa de marketing e generalizavam
("Design Militar", "Navegacao Fluida"). Subiu pra 4000 (+$0.00008/produto). Efeito
imediato: os cards passaram a trazer 466x466, 300 mAh, 2ATM, Android/iOS e Peso 45g.
Os 2 scripts one-off que copiaram o 800 foram junto.

**2. Layout fixo no codigo.** A composicao era string literal igual pra TODO produto do
sistema. Virou decisao do diretor de arte (`img2_specs.layout` / `img3_avaliacoes.layout`),
com o molde antigo como `defaultLayout` de fallback. **Nao bastou adicionar o campo**: o
layout decidido era 1 linha disputando com ~25 de posicao hardcoded, vindas de 3 fontes
(`defaultLayout`, `COPY_HINT_*` e o modelo JSON de `modelos-json.md`) - e perdia, por
elas virem depois e serem mais especificas. Uma linha de "PRECEDENCIA" no `BRAND_STYLE`
NAO resolveu. So funcionou partindo `COPY_HINT_*` em `COPY_LAYOUT_*` (so entra sem
layout decidido) + `COPY_RULES_*` (sempre), e omitindo o bloco de modelo JSON quando ha
layout. Prompt do slot 3: 115 -> 68 linhas, com UMA instrucao de posicao.

**3. Angulo inventado.** `FIDELITY` mandava literalmente "mesmo que so exista UMA foto de
referencia, NAO copie o angulo exato dela" - ou seja, extrapolar lado/verso/topo nunca
vistos (caso observado: verso de smartwatch fabricado, texto ilegivel, sensores
inventados). A API recebe 1 foto so (`fetchFirstReference`). Agora o diretor informa qual
foto cobre qual slot (`referencia_por_imagem`) e quais slots nao tem angulo real
(`imagens_sem_angulo_real`); `orderReferencesForSlot` (lib/candidate-media) poe a foto
certa na frente. O diretor marcou de menos num caso real, entao ha rede de seguranca por
codigo: slot que reusa a foto de um slot anterior e marcado automaticamente
(`reusaReferenciaDeSlotAnterior`).

**4. Rodape inventado.** `img3_avaliacoes.beneficios_rodape` pedia "4 rotulos" (cota
fixa, diferente do "ate 4" da img2). A img2 gastava as specs reais e a img3 completava
inventando: saiu "Envio Imediato | Produto Original | Garantia de Qualidade | Kit
Completo", os QUATRO ausentes da descricao. Adicionar ao `FORBIDDEN_COPY` **nao
resolveu** - mesma licao do layout, a instrucao especifica do brief vence a proibicao
generica. Virou filtro de codigo (`filtrarRodape`), que funciona ate com brief antigo em
cache; sem rotulo real o prompt diz explicitamente pra NAO ter faixa.

**Bug encontrado no caminho:** o brief novo nao cabia em `max_tokens: 2000` -> JSON
truncado -> parse falha -> `generateArtDirection` lanca -> catch degrada pro modo antigo
(sem paleta/copy/layout) SEM erro visivel. Ou seja: a falha aparecia como "imagem
generica", nao como erro. Subiu pra 4000 e o aviso no log virou explicito.

**Licao transversal (2x no mesmo dia):** no prompt de imagem, instrucao especifica vence
proibicao generica. Regra mecanica e verificavel tem que ser codigo, nao texto de prompt
- mesmo motivo do `clampTitleSeo` em `lib/ai-copy.ts`.

**Validacao:** 1 produto real (smartwatch, projeto de teste), 5 geracoes pagas
(~$0.45). Confirmados nas imagens: ficha tecnica nos cards, layout da img3 invertido
conforme o brief, angulo frontal sem verso fabricado, rodape inventado ausente. NAO
validado: multiplas fotos de angulos diferentes (so teste unitario), variedade de layout
na img2 (o diretor escolheu o arranjo classico por conta propria - a instrucao
anti-inercia e nova e exige brief novo), outras categorias de produto.

**Custo:** +$0.00085/produto (~R$0,005). Nenhuma imagem a mais, nenhuma chamada de IA
nova - tudo entrou na chamada de direcao de arte que ja existia. O prompt enviado a API
de imagem inclusive encolheu ~25% quando ha layout decidido.

**Extra:** `scripts/diag-comparar-codex-vs-api.ts` (read-only no banco) gera os cards 2/3
de um produto pelo Codex local com o MESMO prompt do worker pago, pra comparar qualidade.
Primeira comparacao: qualidade equivalente, R$0 vs $0.13/produto, 92s vs 27s por imagem,
~55k tokens de assinatura por imagem. Desvios do Codex: estrelas na cor de destaque em
vez de douradas, selo "Compra verificada" azul em vez de verde.

Suite: 181 arquivos, 1988 testes, todos passando. `tsc --noEmit` limpo.

## Sessao 2026-08-18 (feat: categoria na aba de Produtos - follow-up da PR #4)

Follow-up no mesmo branch (`worktree-categorias-fotos-referencia`), motivado por teste
manual da PR #4 (categorias de produto com fotos de referencia, sessao logo abaixo -
mesmo branch, mesmo incidente de banco ja documentado nessa entrada, nao repetido aqui).
Fluxo: spec (`docs/superpowers/specs/2026-08-18-categorias-aba-produtos-design.md`) ->
plano (`docs/superpowers/plans/2026-08-18-categorias-aba-produtos.md`) ->
subagent-driven-development, revisao por task (todas aprovadas de primeira, sem rodada
de fix) antes desta verificacao final.

- **Task 1**: fix no classificador por IA - categoria quase-duplicada (variacao de
  espaco/maiuscula, ex. "Roupa Infantil" vs "roupa infantil") deixa de virar categoria
  nova, casa com a existente.
- **Task 2**: categoria do produto chega nos dados de `ProductsWorklist` (a aba de
  Produtos).
- **Task 3**: rota `POST /api/products/category/assign-bulk` - reatribui categoria a
  varios produtos selecionados de uma vez, servidor-side.
- **Task 4**: `ProductsWorklist.tsx` ganha coluna de categoria, filtro por categoria e
  botao "Mudar categoria" (bulk, com opcao de criar categoria nova na hora).
- **Task 5** (esta): verificacao final - suite completa, `tsc --noEmit`, tentativa de
  lint (segue quebrado, sem config, pre-existente), build, changelog.

Suite completa: 191 arquivos / 2046 testes, `tsc --noEmit` limpo, `npm run build` completo
sem erro.

## Sessao 2026-08-18 (feat: categorias de produto com fotos de referencia)

Fluxo completo: spec (`docs/superpowers/specs/2026-08-18-categorias-fotos-referencia-design.md`)
-> plano (`docs/superpowers/plans/2026-08-18-categorias-fotos-referencia.md`, 13 tasks) ->
subagent-driven-development num worktree (`.claude/worktrees/categorias-fotos-referencia`,
branch `worktree-categorias-fotos-referencia`, criado via `EnterWorktree`), revisao por task
(algumas com uma rodada de fix) antes do merge. Suite completa: 188 arquivos / 2006 testes,
`tsc --noEmit` limpo.

**INCIDENTE (Task 1, ~10:2x local)**: o passo de fallback do plano pra Task 1 incluia
`npx prisma migrate reset --skip-seed --force` como recurso caso a migration precisasse ser
reaplicada apos edicao manual do SQL de backfill. O subagente da Task 1 caiu nesse fallback e
rodou o comando contra o `DATABASE_URL` do `.env` copiado pro worktree - que aponta pro
Supabase de **producao** (`aws-1-sa-east-1.pooler.supabase.com`, mesmo host documentado como
producao neste `CLAUDE.md`), nao um banco de dev isolado. `migrate reset` derruba o schema
inteiro e recria vazio; com `--skip-seed`, nada foi re-populado depois. Verificacao direta
(select count, so leitura) confirmou toda tabela zerada: `project`, `productReview`, `user`,
`team`, `productImage`, `pricingRun`, `aiGeneration` todas com 0 linhas. O dono foi avisado na
hora; **resolvido no mesmo dia via restore de backup do Supabase** (o dono confirmou que havia
backup). A partir desse ponto,
toda dispatch de subagente desta sessao passou a incluir a regra explicita "nenhum comando que
conecte no banco real" (nem `prisma migrate`/`db push`/`db seed`, nem script solto
instanciando `PrismaClient`) - as Tasks 2-13 rodaram inteiramente contra mocks de
`@/lib/prisma`, confirmado em cada revisao de task. **Nao rode `prisma migrate reset` (ou
qualquer variante destrutiva de migration) contra o `.env` deste repo sem antes confirmar
explicitamente com o dono se aquele `DATABASE_URL` e mesmo um banco descartavel.**

Categoria de produto deixa de ser upload manual por produto e passa a ser um conceito de
projeto: a IA classifica cada produto importado numa categoria, e cada categoria carrega
suas proprias 2 fotos de referencia (reaproveitadas automaticamente nos slots extra de
imagem). Projetos novos tambem passam a exigir o conjunto completo de fotos pra exportar
pro ERP, com excecoes por categoria/projeto.

- **Task 1**: schema - `ProductCategory`, `Project.requiresFullImageSet`/`baseOnly`,
  `ProductReview.categoryId`.
- **Task 2**: `parseAiJson` extraido de `lib/ai-copy.ts` pra reuso no classificador.
- **Task 3**: `lib/product-category-classifier.ts` - classificacao de produto por IA.
- **Task 4**: `lib/product-category-import.ts` + hook no bulk import (classifica no fim
  da importacao da planilha).
- **Task 5**: `missingRequiredImages` em `lib/erp-export-shared.ts` - gate das 6 fotos
  por categoria.
- **Task 6**: gate plugado nas rotas de exportacao viva `bling-api`/`olist-api`.
- **Task 7**: rota `PATCH /api/products/[id]/category`, substitui o upload manual de
  referencia.
- **Task 8**: `ProductImagesPanel` - aba Imagens troca upload manual por seletor de
  categoria.
- **Task 9**: API de gestao de categorias (CRUD + foto por slot, regenera 5/6 em lote).
- **Task 10**: painel de gestao de categorias (UI) - criar, renomear, fotos, toggle.
- **Task 11**: toggle de projeto "cadastro base" (criacao + card do projeto).
- **Task 12**: aba de Imagens escondida em projeto `baseOnly`.
- **Task 13**: verificacao final - suite completa, `tsc --noEmit`, tentativa de lint
  (segue quebrado, sem config, pre-existente), build, changelog.

**Decisao de escopo (Task 6)**: o gate `missingRequiredImages` foi plugado SOMENTE nas
duas rotas de exportacao "ao vivo" pro ERP, `bling-api` e `olist-api`. Deliberadamente
NAO foi plugado na rota de download de CSV (`app/api/export/bling/route.ts`) nem na rota
legada de webhook n8n - essas duas ficaram fora do escopo por decisao documentada na
propria Task 6.

## Sessao 2026-08-18 (feat: planilha de precificacao unificada, 3 marketplaces)

Implementado o spec `docs/superpowers/specs/2026-08-17-planilha-precificacao-3-marketplaces-design.md`
(ja revisado e commitado na sessao anterior). Substitui o antigo botao "Baixar planilha
com Preco ML" (CSV so de ML, lendo campos desatualizados de `ProductReview`) por um unico
`.xlsx` com 3 abas (Mercado Livre / Shopee / TikTok Shop), baixado do mesmo botao "Baixar
planilha" duplicado nos 3 paineis de precificacao.

- Dependencia nova: `exceljs`.
- Rota nova `GET /api/projects/[id]/pricing-sheet` (substitui e remove
  `app/api/projects/[id]/price-sheet/route.ts`): busca a `PricingRun` mais recente do
  projeto por marketplace e monta a aba a partir dos `PricingProductResult` dessa rodada -
  aba existe vazia (so cabecalho) quando o marketplace ainda nao tem rodada nenhuma.
- `lib/pricing-sheet.ts`: funcoes puras que montam cada linha (SKU, Nome, Custo, Preco de
  venda, Recebe, Margem) reaproveitando exatamente o que a tela mostra, sem recalcular por
  conta propria - ML via `toPricingDecision()` (`lib/pricing-decision-view.ts`) +
  `marginPercentValue()` (`components/pricing/PricingWorkspace.tsx`), igual ao card
  decidido de `MlPricingPanel.tsx`; Shopee/TikTok via `persistedPresentation()`, exportada
  de `ShopeePricingTable.tsx`/`TikTokPricingTable.tsx` (mesma funcao que os paineis usam
  pra exibir o card default, ja faz a conversao reais<->centavos e chama
  `evaluateShopeePrice`/`evaluateTikTokPrice`).
- Botao replicado em `MlPricingPanel.tsx`, `ShopeePricingPanel.tsx`, `TikTokPricingPanel.tsx`
  apontando pra rota nova, rotulo generico "Baixar planilha" (nao menciona um marketplace
  so, ja que baixa os 3).
- Teste novo `tests/pricing-sheet.test.ts`: as 3 funcoes de linha (ML/Shopee/TikTok) + aba
  vazia com so cabecalho quando nao ha `PricingRun`. Suite completa: 179 arquivos / 1971
  testes, `tsc --noEmit` limpo.
- Fora do escopo desta leva (ver secao do spec): qualquer coluna alem das 6, persistir
  resultado calculado de Shopee/TikTok no banco, formatacao visual alem do minimo legivel.

## Sessao 2026-08-17 (revisao final do branch `custo-peso-medidas-planilha`)

Revisao final encontrou um bug critico na sessao abaixo: `norm.Custo` e SEMPRE uma
string (nunca `undefined`), entao a celula "Custo" em branco de qualquer CSV antigo
(sem coluna de custo) fazia `parseBrazilianNumber("")` devolver `null`, e a rota
`sheet-sync` zerava `cost` + o espelho `rawSpreadsheetData.Custo` de produto **real**,
alem de invalidar toda `MarketplacePriceApproval` aprovada - exatamente o fluxo
promovido pela propria pagina ("Exporte o CSV, edite e re-suba"). Fix:

- `app/api/products/sheet-sync/route.ts`: celula "Custo" em branco agora significa
  "nao mexer" (`hasCusto` guarda o `parseBrazilianNumber`/`sheet.Custo`), nunca "zerar".
- `lib/import-row.ts`: mesma classe de bug no upsert do bulk import (sem invalidacao
  nenhuma antes). Agora busca o custo atual por `projectId_rowId` antes do upsert,
  aplica a mesma regra "em branco = nao mexer" e invalida aprovacoes quando o custo
  de um produto **existente** muda de verdade (helper `upsertAndInvalidateCost`,
  compartilhado pelos 3 pontos de upsert do arquivo).
- Teste de round-trip novo em `tests/sheet-csv.test.ts` (export -> reimport) e teste de
  regressao em `tests/sheet-sync-route.test.ts` (linha com Custo em branco nao apaga
  custo existente nem invalida aprovacao).
- Achados menores corrigidos junto: comentario "6 colunas editaveis" desatualizado
  acima de `handlePaste` em `ProductSheetEditor.tsx` (agora diz 12); descricao da UI
  em `app/products/page.tsx` passou a citar custo/peso/medidas; secao
  "Compatibilidade" do spec corrigida (ver bullet correspondente na sessao abaixo).
- Achado pre-existente, nao corrigido por decisao de escopo (fora do pedido da
  revisao): SKU duplicado dentro do MESMO CSV le `cost` desatualizado na segunda
  ocorrencia - caracteristica do design "snapshot antes do loop" da rota
  `sheet-sync`, nao introduzida por esta sessao nem pela revisao.

## Sessao 2026-08-17 (feat: custo/peso/medidas na planilha editavel e no CSV)

Fluxo completo: spec (`docs/superpowers/specs/2026-08-17-custo-peso-medidas-planilha-design.md`)
-> plano (`docs/superpowers/plans/2026-08-17-custo-peso-medidas-planilha.md`, 6 tasks) ->
subagent-driven-development num worktree (`.worktrees/custo-peso-medidas-planilha`, branch
`custo-peso-medidas-planilha`), revisao por task antes do merge. Suite completa: 178
arquivos / 1962 testes, `tsc --noEmit` limpo.

Investigacao inicial mostrou que peso/medidas **ja existiam** ponta a ponta no CSV
(exportar + "Atualizar pela planilha") desde que a importacao por planilha foi
construida - vivem dentro do JSON `ProductReview.rawSpreadsheetData`. O unico campo
genuinamente ausente em tudo era **custo**: nao estava na tabela editavel, nao estava
no CSV de exportacao, nem era lido na importacao. Escopo real ficou bem menor que o
pedido original sugeria.

- **Tabela editavel** (`components/ProductSheetEditor.tsx`): ganhou 6 colunas (custo,
  peso liquido, peso bruto, largura, altura, profundidade) - so front-end, a rota
  `sheet-data` ja aceitava todos os 6 campos, so nao eram expostos na UI.
- **CSV exportar**: coluna "Custo" nova, lendo o campo real `cost` com fallback pro
  JSON antigo (mesmo padrao de `Preço`/`Estoque`).
- **CSV "Atualizar pela planilha"**: `normalizeSpreadsheetRow` le "Custo"; produto
  **novo** grava o campo real; produto **existente** (casado por SKU) grava o campo
  real **e** invalida `MarketplacePriceApproval` aprovadas quando o custo muda -
  reaproveitando exatamente o mesmo efeito colateral que a edicao celula-a-celula
  (`sheet-data/route.ts`) ja tinha, envolvendo update + invalidacao no mesmo
  `prisma.$transaction`.
- **Compatibilidade** (corrigido na revisao final do branch - ver bullet abaixo): "Custo"
  virou coluna obrigatoria no CSV (cabecalho precisa existir), mas a celula pode vir
  vazia sem problema - `emptyCanonicalRow()` (`lib/spreadsheet-grid.ts`) ja inicializa
  toda coluna obrigatoria, inclusive "Custo", com `""`, entao um CSV exportado antes
  desta mudanca (ou qualquer planilha sem coluna de custo) NUNCA e rejeitado; a
  celula em branco so significa "nao mexer no custo existente". Reimportar esse CSV
  deixa o custo do produto como estava.

## Sessao 2026-08-17 (feat: imagem extra gerada a partir de referencia visual)

Fluxo completo: spec (`docs/superpowers/specs/2026-08-17-imagem-por-referencia-design.md`)
-> plano (`docs/superpowers/plans/2026-08-17-imagem-por-referencia.md`, 9 tasks) ->
subagent-driven-development num worktree (`.worktrees/imagem-por-referencia`, branch
`imagem-por-referencia`), revisao por task + revisao final de branch antes do merge.
Suite completa: 175 arquivos / 1945 testes, `tsc --noEmit` limpo.

Operador pode subir ate 2 imagens de referencia visual por produto (de qualquer
produto/nicho, nao precisa ser da mesma categoria) - a IA extrai so o
estilo/composicao dela (nunca marca/logo/texto literal) via uma chamada multimodal e
gera uma imagem nova do produto do cliente nesse estilo, como um 5o/6o slot opcional
(`5-referencia-1`/`6-referencia-2`) alem dos 4 de sempre. Sempre worker pago (nunca
robo local) - `modelForSlot` ja cai no padrao de texto automaticamente porque esses
slots nao estao em `IMAGE_ROLES`.

- **Task 1 (bugfix antes de qualquer coisa)**: `finalizeProduct` (`lib/product-report.ts`)
  contava QUALQUER `ProductImage` aprovada pra bater a contagem "4 fotos". Corrigido
  pra filtrar por `ALL_SLOTS` antes de contar - senao um produto com 2 dos 4 slots
  principais + os 2 extras aprovados liberaria credito do cliente sem as 4 fotos reais.
- **Schema**: campo `ProductImage.styleReferenceUrl` (URL da referencia subida,
  preservado entre regeneracoes) + `REFERENCE_SLOTS` em `lib/image-roles.ts`,
  deliberadamente FORA de `ALL_SLOTS`/`TEXT_SLOTS` pra nunca virar geracao universal.
- **Extracao de estilo** (`lib/image-reference-style.ts`): espelha
  `lib/image-art-direction.ts`, uma chamada multimodal OpenRouter, sem cache (roda de
  novo a cada regeneracao). Falha na extracao = `status="error"`, nunca gera "sem
  estilo nenhum".
- **Prompt** (`buildReferenceStylePrompt` em `scripts/image-prompt.mjs`): combina o
  briefing de estilo + a paleta ja definida do PRODUTO (nao da referencia) + guarda-corpos
  existentes (`FORBIDDEN_COPY`/`commonRules`) + correcao de rejeicao. Deliberadamente
  sem `BRAND_STYLE` (o molde fixo dos cards 2/3) - o objetivo e destoar do padrao de
  sempre.
- **Worker** (`scripts/text-image-worker.ts`): segundo loop por produto, gated por uma
  flag `paused` setada nos 3 pontos de `break` do loop principal (sem credito OpenAI,
  erro permanente 4xx, falha ao baixar fotos de referencia do produto) - evita gastar
  dinheiro gerando slot de referencia pra um produto que ja esta em erro conhecido no
  ciclo.
- **Rota** `POST/DELETE /api/products/[id]/style-reference-images`: escolhe a primeira
  posicao livre (nao existe ainda OU `status="rejected"`), 400 se as 2 ja ocupadas.
  Aprovacao/rejeicao reaproveitam 100% o `PATCH /api/products/[id]/images` existente,
  sem mudanca nele.
- **UI** (`components/ProductImagesPanel.tsx`): secao nova com upload/aprovar/
  rejeitar/remover, mesmo padrao visual dos slots 1-4. Achado na revisao de task: o
  poll de 30s parava assim que um slot de referencia era rejeitado (a linha some do
  `visible` antes do worker regenerar) - corrigido lendo do array bruto `images` pra
  saber que ainda ha trabalho em andamento.
- **Achado parcado (nao e bug desta feature)**: a rota nova herda o mesmo padrao
  `if (product.projectId) { ensureProjectAccess(...) }` sem `else` que ja existe
  identico em 10+ rotas `app/api/products/[id]/*.ts` - produto sem projeto (estado
  transitorio de legado, `adoptLegacyProducts` adota automaticamente no login) pula a
  checagem de acesso alem de estar logado. Mesma classe de achado ja vista e parcada
  pelo Filipe na sessao do banco de codigo de barras ("nem era pra existir produto sem
  projeto") - vale considerar um hardening separado que cubra as 10+ rotas de uma vez,
  nao so a nova.
- Verificacao manual no navegador (upload real -> worker gera -> aprova/rejeita) **nao
  foi feita nesta sessao** - exigiria rodar o worker pago contra o Supabase de producao
  (nao ha banco de dev separado neste projeto) e gastar credito OpenAI de verdade; ficou
  pra confirmacao do Filipe.

## Sessao 2026-08-12 a 2026-08-14 (feat: banco de codigo de barras interno + atribuicao em massa; spec de mais fotos pendente)

**Pedido original do Filipe**: duas ideias novas. (1) banco de codigo de barra proprio,
porque o Bling exige codigo de barra pra exportar e nem todo produto vem com GTIN do
fornecedor - a empresa ja compra codigo e mantinha numa planilha do Sheets, sem uso no app.
(2) mais fotos geradas por produto e uma trava de visualizacao na foto ambientada, que e a
que mais sai com erro de IA e os operadores aprovam no automatico sem reparar.

Passou pelo fluxo completo: brainstorm -> spec -> plano -> subagent-driven-development num
worktree (`.claude/worktrees/banco-codigo-barras`, branch `worktree-banco-codigo-barras`),
com revisao por task + revisao final de branch (Opus) antes do merge pro `main`.

### 1. Banco de codigo de barra interno (`BarcodePoolCode`, feito e em producao)

Spec: `docs/superpowers/specs/2026-08-12-banco-codigo-barras-design.md`. Plano (8 tasks):
`docs/superpowers/plans/2026-08-13-banco-codigo-barras.md`.

- **Model novo** `BarcodePoolCode` (`prisma/schema.prisma`) - uma tabela unica serve de pool
  E de log (cada codigo muda de `available` pra `assigned` UMA vez, permanentemente, sem FK
  nos campos `assigned*` - mesmo padrao de `PaidImageLog`/`CreditConsumption`). Pool unico
  compartilhado entre projetos, nunca lote reservado por cliente.
- **Atribuicao manual**, nunca automatica no export. Botao "Atribuir codigo interno" em
  `components/ProductSheetDataPanel.tsx`, so aparece quando `product.gtin` esta vazio.
  Qualquer operador com acesso ao projeto pode clicar - **cliente nao pode** (bloqueado
  server-side em `app/api/products/[id]/barcode/assign/route.ts` via `isCliente(user)`,
  achado na revisao final de branch, nao estava no escopo original).
- **Compare-and-swap com retry** (`lib/barcode-assignment.ts`, `assignBarcodeToProduct`):
  `findFirst` + `updateMany` condicional no `status`, dentro de `prisma.$transaction`,
  garante que dois operadores clicando ao mesmo tempo nunca saem com o mesmo codigo. Um
  segundo compare-and-swap (na gravacao do `gtin` do produto) fecha uma corrida mais sutil:
  duas requisicoes pro MESMO produto ao mesmo tempo cada uma pegando um codigo diferente -
  a perdedora devolve o codigo pro pool (unico caso em que isso e permitido; fora disso o
  codigo e permanente, nunca reaproveitado mesmo se o produto for apagado ou o GTIN
  reescrito depois com o valor real do fornecedor).
- GTIN atribuido e espelhado em `rawSpreadsheetData.GTIN` (mesmo padrao de todo outro writer
  de GTIN no repo, ex. `sheet-data/route.ts`) - sem isso, reimportar a planilha original do
  cliente (que por definicao nao tem GTIN) apagaria o codigo atribuido.
- **Importacao de lote** (`POST /api/admin/barcodes/import`, admin-only): cola lista de
  codigo (1 por linha), valida formato `\d{8}$|\d{12,14}$` (tamanhos reais de GTIN, sem
  checksum de verdade) via `lib/barcode-pool.ts`, dedup contra o que ja existe.
- **Painel admin** em `/settings` (`components/BarcodePoolPanel.tsx`): contador disponivel/
  atribuido (aviso visual `--warn` abaixo de 50), tabela por projeto expansivel mostrando
  codigo/SKU/usuario/data de cada atribuicao - **e o log de "quem usou quanto por projeto"**
  que o Filipe pediu.
- Revisao final de branch achou 3 Important (cliente bloqueado - acima; formulario ficava
  stale depois de atribuir e o proximo "Salvar" zerava o GTIN recem-atribuido, corrigido
  gravando o form local logo apos a atribuicao; GTIN nao espelhado em `rawSpreadsheetData`,
  corrigido) + 2 Minor corrigidos (crash raro no painel admin com `assignedAt` vazio; regex
  aceitava tamanho de GTIN invalido tipo 9/10/11 digitos). Um achado (produto sem projeto
  pula a checagem de acesso, mesmo padrao ja existente em `sheet-data/route.ts`) foi parcado
  por decisao do Filipe: "nem era pra existir produto sem projeto".
- **Testado ao vivo com Playwright contra o banco de producao** (autorizado pelo Filipe - o
  `.env` aponta pro mesmo Supabase de producao, nao ha banco de dev separado neste projeto):
  import de lote, atribuicao individual, contadores/tabela do painel admin. Projeto/produto/
  codigo de teste sempre criados e apagados na mesma sessao, banco confirmado de volta ao
  estado original depois.

### 2. Atribuicao em massa (pedido logo depois, mesma sessao)

Filipe perguntou se dava pra "preencher os que estao faltando" em vez de so individual.
Decisao: um clique, sem selecionar linha, pega TODOS os produtos sem GTIN do PROJETO ATUAL
(nao precisa marcar - diferente do padrao de selecao por checkbox que o resto da worklist
usa pra export/exclusao). Se o pool nao tiver codigo pra todos, atribui o quanto der e
avisa quantos ficaram de fora (nao recusa tudo).

- `lib/barcode-assignment.ts` extraido da rota individual pra ser reaproveitado - unica logica
  de compare-and-swap, sem duplicar a parte sensivel a corrida.
- Rota nova `POST /api/products/barcode/assign-bulk` (sem params, usa `getCurrentProject`
  do cookie), processa produto por produto num loop, para assim que o pool esgota.
- Botao "Atribuir codigo (N sem GTIN)" em `components/products/ProductsWorklist.tsx`,
  sempre visivel (nao dentro do bloco de selecao), com `ConfirmDialog` antes de rodar e
  banner de resultado depois ("X de Y produtos receberam codigo... pool esgotou...").
  Mesma regra de bloqueio pra cliente (prop `isCliente` nova, repassada de
  `app/products/page.tsx`, nunca decidida pelo client component sozinho).
- Testado ao vivo (Playwright, banco de producao): projeto de teste com 3 produtos sem GTIN
  e só 2 codigos no pool de proposito, pra confirmar o cenario de pool esgotando no meio do
  lote ("2 de 3 produto(s) receberam codigo... pool esgotou..."). Tudo removido depois.

Implementacao feita direto no `main` (sem worktree - escopo pequeno o suficiente), commit
`907346f`, ja em producao.

### 3. Pendente pra outra sessao: mais fotos + revisao forcada da foto ambientada

**So a spec existe, nada implementado ainda**:
`docs/superpowers/specs/2026-08-12-mais-fotos-e-revisao-forcada-ambientada-design.md`.

Resumo do que a spec define (ver o arquivo pro detalhe tecnico completo):
- **+2 cards de texto novos** (slots `5-extra-1`/`6-extra-2` em `lib/image-roles.ts`, role
  `text`, mesmo worker pago dos slots 2/3 ja existentes) - total de imagem por produto passa
  de 4 pra 6. Conteudo/prompt de cada card fica pra DEPOIS (o Filipe ainda vai definir o que
  cada um mostra) - essa leva so entrega o encaixe tecnico com conteudo placeholder minimo.
- **Trava de visualizacao so na foto ambientada** (slot `4-ambientada`, e a que mais erra):
  modal in-app precisa ser aberto pelo menos 1 vez (sem zoom interativo, so imagem grande)
  antes do botao Aprovar desse slot destravar. Os outros 5 slots continuam aprovar em 1
  clique como hoje. Estado de "ja vi" fica so em memoria (reseta no F5, nao precisa persistir
  no banco).
- Toques principais: `lib/image-roles.ts` (slots novos), `lib/card-model.ts` (2 casos novos
  no discriminated union, conteudo placeholder), `lib/ai-copy.ts` (`ArtDirection` ganha 2
  campos opcionais, prompt de geracao ainda NAO pede esse conteudo - TODO explicito),
  `components/ProductImagesPanel.tsx` (novo `ImageZoomModal`, reaproveitando o padrao de
  acessibilidade de `ConfirmDialog.tsx`/`useDialogA11y.ts`).
- Ainda nao tem plano de implementacao (`docs/superpowers/plans/`) - so a spec aprovada.
  Proximo passo e rodar `writing-plans` em cima dela antes de implementar.

## Sessao 2026-08-06 a 2026-08-09 (incidente Supabase egress + workaround local de imagem)

**Contexto:** dia 06/08 o Storage de producao (`hdscprcplumxjfhbdnap.supabase.co`) travou
com `402 exceed_egress_quota` - a organizacao gastou **3.915GB no periodo contra 250GB
inclusos no plano Pro** (~R$2.000 de excedente, spend cap ligado impede cobranca extra mas
tambem trava o servico). `pg_stat_statements` (ativo desde 01/07) mostrou a causa: a rota
`app/api/images/pending/route.ts` resolvia `decisions.candidate` via relacao aninhada do
Prisma, o que fazia buscar **todos os candidatos de CADA produto pendente** (nao so o
vinculado pela decisao), trazendo o JSON pesado de `pictures` (fotos brutas do ML) em
excesso - com o robo de imagem consultando essa rota o dia inteiro em ~60 projetos, isso
inflou a banda de saida a nivel de TB/mes.

**Fix aplicado e no ar** (commit `b339ab0`, push feito): a rota agora busca so os
`candidateId` vinculados, deduplicados, com uma segunda query por `id IN (...)` em vez da
relacao aninhada - no projeto com a fila mais cheia, caiu de ~1695 linhas de candidato por
chamada pra 159 (91% a menos). O time (Matheus) tambem reduziu o poll do worker de imagem
pago de 60s pra 180s (`Dockerfile.worker`, commit separado, ja mesclado). **Nao resolvido:**
o excedente ja gasto continua sem definicao - avaliar com o suporte do Supabase se
desligar o spend cap cobra retroativo ou so daqui pra frente antes de decidir.

**Segundo Storage criado** (`inqbllocxmihtnveijzc.supabase.co`) foi apontado como novo
`SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` em producao (EasyPanel) pra destravar upload de
foto enquanto o antigo nao resolve - **mas esse tambem ja bateu na propria cota** (mesmo
erro 402) depois de pouco uso, entao nao da pra contar com ele pra lote grande agora. Nota:
so o Storage foi trocado, o Postgres (dados de produto/texto/preco) sempre continuou
disponivel o tempo todo - so imagem que ficou intermitente.

**Enquanto isso, fluxo de trabalho normal (curadoria, texto por IA, precificacao, export de
dado) nao depende de Storage e funcionou o tempo todo** - so visualizar/subir/gerar imagem
que fica bloqueado.

### Projeto "Mauricio Quimica" (cliente novo, ver `scripts/import-mauricio-quimica-csv.ts`)

77 produtos importados da planilha do cliente (com fotos do Google Drive na coluna "Fotos
do Produto"), decisao "fonte manual" gravada usando a propria descricao que o cliente
mandou (sem usar candidato ML nao confirmado - regra do dono), titulo/descricao gerados
por IA pros 77 (`scripts/generate-descriptions-mauricio-quimica.ts`). **Fotos de
referencia NAO subiram** (Storage bloqueado nessa janela) - ficou pendente, nenhum script
de backfill rodado ainda pra esse projeto especificamente.

### Projeto "Oba Oba Utilidades" -> "Oba Oba Utilidades 2" (migracao + geracao local)

Como o app passou a apontar pro Storage novo (que so vale pra upload FUTURO, nao pros
dados ja existentes), os 145 produtos do projeto antigo (`cmshevs4o01bj13jz9f90r090`,
descricoes ja prontas em boa parte) foram **clonados** pro projeto novo
(`cmslwiwyq0030zhukyb7sq6gs`) via `scripts/migrate-oba-oba-to-project-2.ts` - produto,
candidatos ML (todos, nao so o confirmado), decisao e geracao de IA preservados; tudo de
imagem resetado (sera gerado de novo). Resultado: 145 migrados, 109 com decisao, 106 com
descricao pronta.

**Fotos de referencia** (pra alimentar o gerador): `scripts/fill-photos-from-links-oba-oba-2.ts`
abre o `LinkAnuncio` de cada produto (link do FORNECEDOR gravado na planilha original, **nao**
e anuncio do ML) e extrai `og:image`/`twitter:image`/JSON-LD `Product.image` da pagina -
achou foto pra 73 de 145 produtos automaticamente (o resto: paginas sem meta de imagem,
bot-blocked, ou link generico tipo `campineira.com.br/produto.php` sem SKU na URL - precisam
de foto manual). Quando o upload pro Storage falha, cai no link original direto (o robo de
imagem baixa a URL na hora, nao precisa estar no nosso Storage).

**Geracao 100% local** (contorna o Storage): como Bling so aceita imagem por URL publica
mas o robo local baixa a referencia de QUALQUER URL e o Codex roda no PC sem precisar de
Storage nenhum, criamos um modo "salva no disco em vez de subir":
- `scripts/codex-image-robot.mjs` ganhou a flag `--local-dir <pasta>` (gera os 4 slots
  pelo fluxo normal do app - `/api/images/pending`+`/claim` - mas salva local em vez de
  fazer upload).
- `scripts/watch-local-refs-and-generate.ts` (script novo, mais usado): vigia uma pasta de
  fotos de referencia soltas manualmente (arquivo nomeado com o SKU, ex. `1703.jpg`),
  casa com o produto pelo SKU direto no banco (Prisma, sem passar pelo Storage nem pelo
  `/pending`), gera as 4 imagens via Codex e salva em `<out-dir>/<SKU>/<slot>.png`. Suporta
  `--shard N --shard-total M` pra rodar **2+ instancias em paralelo** sem duplicar trabalho
  (confirmado ~2x mais rapido, tempo por imagem nao aumentou).

**Pastas locais** (na Mac do Filipe, `/Users/filipesodredasilva/Documents/`):
- Referencias (usuario solta as fotos aqui): `AutomaTruth - Oba Oba Utilidades 2 - Fotos de Referencia`
- Geradas (saem aqui, 1 subpasta por SKU): `AutomaTruth - Oba Oba Utilidades 2`

**Estado ao pausar (09/08 ~16:50)**: 160 imagens geradas, 40 de 145 produtos com os 4 slots
completos. Processos parados a pedido (Filipe trocou de maquina, sem Codex logado no
Windows - **esse workflow so roda nesta Mac especifica**, precisa retomar nela).

**Gaps que ainda faltam pra rodar os 145 completos**:
- 72 produtos sem foto de referencia (extracao automatica nao achou) - Filipe ia soltar
  manualmente na pasta de referencias.
- 39 produtos sem descricao (nem decisao ML confirmada nem dado proprio no formato
  planilha - Bling nao trouxe descricao pronta) - cogitado puxar do Bling via
  `getBlingProductDetail`/`extractBlingDescription` (`lib/bling-import.ts`, mesmo padrao de
  `scripts/backfill-bling-reference-photos-and-descriptions.ts`), nao feito ainda.

**Para retomar** (nesta Mac, com `npm run dev` rodando em `localhost:3000` e Codex logado -
`codex login` se a sessao expirar):
```bash
REF_DIR="/Users/filipesodredasilva/Documents/AutomaTruth - Oba Oba Utilidades 2 - Fotos de Referencia"
OUT_DIR="/Users/filipesodredasilva/Documents/AutomaTruth - Oba Oba Utilidades 2"
npx tsx scripts/watch-local-refs-and-generate.ts --ref-dir "$REF_DIR" --out-dir "$OUT_DIR" --interval 15 --shard 0 --shard-total 2 &
npx tsx scripts/watch-local-refs-and-generate.ts --ref-dir "$REF_DIR" --out-dir "$OUT_DIR" --interval 15 --shard 1 --shard-total 2 &
```
Depois de completo: fotos ainda precisam ser revisadas/aprovadas e subidas pro Storage (ou
manualmente no Bling) - esse passo final nao foi automatizado, Storage bloqueado na epoca.

**Diagnostico de lentidao geral do app** (perguntado durante a sessao): achamos queries
lentas (5-106s) rodando contra o banco, incluindo duas contagens em `ProductReview` SEM
filtro de projeto - padrao tipico de ferramenta de navegacao de banco (Prisma Studio ou
similar) usada direto contra producao, nao achamos origem no codigo atual do app. Com
`connection_limit=5` no `DATABASE_URL`, poucas queries lentas competindo pelo pool ja
bastam pra deixar o resto do app na fila. Vale checar se alguem deixou uma ferramenta assim
aberta contra producao.


Data: 2026-06-15 - inclui migracao para Supabase/Postgres, grade editavel de importacao, o **pipeline de imagens IA (Codex) completo** (gerar em lote -> Supabase Storage -> galeria de revisao, multi-usuario) e melhorias de curadoria (modal de texto em 3 colunas, navegacao livre, sticky da planilha, dedup de candidatos, filtro de status no dashboard) + regras do export Bling (Unidade UN, sem categoria)

## Sessao 2026-08-07 (feat: categoria rica e concorrentes via extensao no simulador ML)

No simulador de produto de teste do Mercado Livre (`components/MlSimulateProductModal.tsx`),
duas melhorias: (1) a categoria escolhida agora mostra o caminho completo (trilha com
separadores, nao so nome final + ID) tanto na categoria confirmada quanto na lista de
sugestoes de busca; (2) depois de simular, um botao "Abrir ML" abre a busca do Mercado
Livre numa aba nova e deixa capturar concorrentes reais via extensao Chrome ja existente
(`tools/ml-pricing-extension/`, reaproveitada **sem nenhuma mudanca** - mesmo payload fixo
que ela ja manda pro fluxo real). Depois de capturado, mostra quantidade de concorrentes,
preco medio e um selo "Acima do mercado"/"Abaixo do mercado"/"Dentro da media" (limiar de
±5%, mesma logica de `classifyCompetitiveness` em `lib/pricing-engine.ts`).

A ponte entre a aba da extensao e a aba do simulador e um **cache em memoria do processo
Node** (`lib/ml-simulation-competitor-cache.ts`, singleton via `globalThis` igual o
`lib/prisma.ts`, TTL de 15min) - nada persiste no banco. Token novo de curta duracao
(`extension_pricing_simulation`, mesmo mecanismo HMAC sem tabela) autentica o callback da
extensao. Poll automatico no cliente (a cada 3s) busca o resultado sem precisar recarregar
a pagina (o modal e so estado React, um reload apagaria tudo que o usuario digitou).

**Revisao final encontrou 5 achados Important, todos corrigidos numa unica leva antes do
merge**: (1) trocar o nome do produto depois de ja ter capturado concorrentes nao limpava
esse estado (violava a propria constraint do plano - corrigido); (2) o cache em memoria
nunca expirava sozinho no caminho feliz (so expirava se o mesmo flowId fosse lido de novo
depois do TTL) - corrigido varrendo entradas expiradas a cada escrita nova, mais um limite
de 30 concorrentes por captura (mesmo limite que a extensao ja aplica do lado dela); (3) um
item malformado (`null`) na lista de concorrentes derrubava o modal no render, e um corpo
JSON literal `null` na rota de captura dava 500 em vez de 400 - ambos corrigidos com
validacao defensiva; (4) faltava entrada em `PATCH_NOTES`; (5) o botao "Abrir ML" travava
ate 15min sem jeito de cancelar nem aviso se a extensao nao estivesse instalada - agora
detecta a extensao (`data-truth-capture` no DOM, que o content script ja marca em toda
pagina) antes de abrir a aba, e ganhou botao "Cancelar".

**Testado**: subagent-driven-development completo, 7 tasks + revisao final com 1 fix wave.
Suite completa (158 arquivos / 1811 testes) e `tsc --noEmit` limpos. `tools/ml-pricing-extension/`
confirmado intocado (nenhum arquivo modificado).

**Pendencia notada, nao bloqueante**: fluxo de captura de concorrentes NUNCA testado
ponta-a-ponta num navegador de verdade nesta sessao - tentei duas vezes copiar o `.env`
pro worktree e logar via Playwright pra testar manualmente, mas as credenciais do `.env`
nao bateram contra o banco Supabase real ("E-mail ou senha incorretos") nas duas tentativas
(sessoes diferentes) - abortei sem tentar mais credenciais nem resetar senha real, por
prudencia (CLAUDE.md pede aviso explicito antes de testar contra producao). Toda a
verificacao veio de `tsc` + suite automatizada + revisoes de codigo (a revisao final leu o
caminho completo hash -> content.js -> background.js -> rota de captura -> cache -> poll ->
render e nao achou incompatibilidade de formato). Recomendo um teste manual real (extensao
instalada, login de verdade) antes de considerar o fluxo 100% validado. `npm run lint`
continua travando no assistente interativo do ESLint (condicao pre-existente do repo, ja
notada em sessoes anteriores).

## Sessao 2026-08-07 (feat: simulador de produto de teste na precificacao ML/TikTok/Shopee)

Nos 3 paineis de precificacao (`MlPricingPanel`, `TikTokPricingPanel`, `ShopeePricingPanel`
em `/precificacao`), botao novo "Simular produto" abre um modal onde da pra testar o preco
de venda de um produto que ainda nao existe no projeto - preenche custo, margem, imposto e
encargos (mais peso/dimensao/categoria so no ML, unico marketplace onde esses campos afetam
o calculo hoje) e ve o resultado na hora. Nada e persistido no banco - cada simulacao e um
calculo isolado que some ao fechar o modal.

4 rotas novas (`POST /api/ml/category-search`, `POST /api/projects/[id]/simulate-ml-price`,
`simulate-tiktok-price`, `simulate-shopee-price`), cada uma chamando DIRETO a funcao de
motor de calculo ja existente (`calculateMlPricingScenario`, `findMinimumTikTokPrice`,
`findMinimumShopeePrice`) em vez do pipeline completo de geracao em lote - evita buscas de
categoria/concorrentes reais desnecessarias pra um produto que nao existe de verdade.
3 componentes de modal espelhados (`MlSimulateProductModal.tsx`,
`TikTokSimulateProductModal.tsx`, `ShopeeSimulateProductModal.tsx`), com Escape/focus-trap
(padrao de `ConfirmDialog.tsx`). Entrada nova em `PATCH_NOTES`.

**Achado da revisao final que valeu a pena**: as 3 rotas originalmente exigiam
imposto/encargo extra preenchidos, mas os 3 modais comecam com esses campos em branco por
decisao de design - ou seja, o primeiro clique em "Simular" em qualquer um dos 3
marketplaces sempre retornava 400. Bug no proprio codigo de referencia do plano, pego pela
revisao de codigo (nao por teste manual) e corrigido antes do merge: esses 3 campos agora
sao opcionais (ausente/vazio = 0), custo e margem continuam obrigatorios.

**Testado**: subagent-driven-development completo, 8 tasks + revisao final com 1 fix wave
(bug acima + guard de digito faltando na rota ML + gate de conta cliente faltando na busca
de categoria). Suite completa (154 arquivos / 1792 testes) e `tsc --noEmit` limpos.

**Pendencia notada, nao bloqueante**: `npm run lint` trava no assistente interativo de setup
do ESLint (condicao pre-existente do repo, nao desta sessao - ver sessao 2026-08-05 abaixo,
mesmo apontamento). Tentei a checagem manual no navegador copiando o `.env` do checkout
principal pro worktree e subindo `npm run dev` com Playwright - login falhou (as credenciais
`ADMIN_EMAIL`/`ADMIN_PASSWORD` do `.env` nao bateram contra o banco Supabase real, que nao e
descartavel) e abortei em vez de tentar mais credenciais ou resetar senha de admin de
verdade, por prudencia (CLAUDE.md pede aviso explicito antes de testar contra producao).
Nenhum dos 3 modais foi clicado de fato num navegador - a cobertura vem de `tsc` + suite
automatizada + duas revisoes de codigo independentes que leram o source real (uma delas
achou o bug critico acima). Recomendo um clique manual real em cada painel antes de
considerar a feature 100% validada.

## Sessao 2026-08-05 (feat: tela do robo de layout Nuvemshop)

Nova pagina interna `/robo-layout` (item "Robo de layout (Nuvemshop)" na sidebar, grupo
"Conexoes", escondido pra `role === "cliente"`) ensinando o time a instalar o agente separado
que ajusta CSS/JS/HTML de temas Nuvemshop (`github.com/FilipeSodreTruth/robo-de-fotos-truthcommerce`).
Entrega via comando `curl` copiavel (Mac/Windows) em vez de link de download direto - o guia do
proprio repositorio externo (`COMECE-AQUI.md`) avisa que um arquivo baixado pelo navegador vem
bloqueado (Gatekeeper/Windows) e da erro de permissao; o comando ja baixa liberado. Painel avisa
pra sempre escolher Codex (nao Claude) quando o `nova-loja` perguntar qual agente usar na
primeira vez que for aberto (uso do dia a dia, nao durante a instalacao), e reserva um espaco pro
video de uso (ainda sem video real). Entrada nova em `PATCH_NOTES` (`lib/patch-notes.ts`).

**Testado**: 3 arquivos de teste novos/estendidos (`tests/appshell-role.test.ts` +3 casos,
`tests/robo-layout-install-panel.test.ts` 2 casos, `tests/robo-layout-page.test.ts` 4 casos).
Suite completa (145 arquivos / 1691 testes) e `tsc --noEmit` limpos.

**Pendencia notada, nao bloqueante**: `npm run lint` disparou o assistente interativo de setup
do ESLint (nenhum `eslint.config.*`/`.eslintrc*` foi commitado nesse repo em nenhum momento do
historico - nao e algo introduzido por esta sessao). Nao rodei a verificacao manual no navegador
com login real porque o worktree isolado nao tem `.env` (credenciais de banco) - a cobertura de
teste automatizado acima exercita a mesma logica de redirect/renderizacao que o clique manual
verificaria.

## Sessao 2026-08-04 (fix: export Bling nao atualizava fotos no re-export)

**Problema (relatado pelo Filipe):** ao exportar de novo um produto que JA EXISTE no
Bling, titulo e descricao atualizavam normal, mas as fotos ficavam as mesmas de antes -
mesmo com fotos novas aprovadas no app.

**Investigacao (testada AO VIVO contra producao, produto real: Smartwatch Haylou,
projeto HL Imports, blingProductId 16680193046 - documentacao oficial do Bling bloqueia
scraping/fetch automatizado, Cloudflare 403 mesmo via curl):**
- Confirmado que `PUT /produtos/{id}` com `midia.imagens.imagensURL` preenchido retorna
  200 OK mas **nao muda nada** quando o produto ja tem imagem - comparado hash interno
  do arquivo no S3 do Bling antes/depois, identico.
- Tentado `PATCH` (update parcial) - mesmo resultado, ignorado silenciosamente.
- Tentado endpoint separado de imagem (`/produtos/{id}/imagens`, `/midias`, `/anexos` -
  mesmo padrao que resolveu isso no Olist/Tiny, `lib/olist-products.ts`
  `syncOlistAttachments`) - todos 404, nao existem no Bling.
- Tentado o campo `midia.imagens.externas` (achado numa lib TS de terceiros que
  documenta o schema real do Bling, `AlexandreBellas/bling-erp-api-js`) - **CUIDADO:
  isso APAGOU as fotos do produto de teste por alguns minutos** (o Bling aceitou,
  validou o payload inteiro dessa vez, mas zerou `internas`/`externas` sem repor -
  restaurado na mesma sessao mandando `imagensURL` de novo).
- **Causa raiz confirmada:** o Bling SO baixa a imagem de `imagensURL` quando o campo
  esta VAZIO antes (funciona na criacao, que comeca vazia). Num produto que ja tem
  imagem, o UPDATE e silenciosamente ignorado. Confirmado reproduzindo de proposito:
  mandar `imagensURL: []` (limpar) e DEPOIS mandar `imagensURL` preenchido de novo faz
  o Bling baixar as fotos atuais corretamente.

**Fix (`lib/bling-products.ts`, `upsertBlingProduct`):** no modo `update`, quando o
payload tem `midia` (produto e/ou alguma variacao), manda um PUT extra ANTES do update
real so pra ZERAR `imagensURL` (mesmo payload completo, so a midia trocada por vazio) -
o PUT seguinte (o de verdade, com a foto nova) ai sim e tratado como "campo vazio,
preenche". Best-effort: se o PUT de limpar falhar, segue pro update normal mesmo assim
(pior caso e a foto continuar como estava, igual comportamento de hoje - nunca pior).
Confirmado ao vivo com o codigo final (sem nada manual): fotos do Haylou renovaram
sozinhas rodando `upsertBlingProduct` normal.

**Testado**: `tests/bling-products-upsert.test.ts` (5 casos novos - PUT extra so quando
ha midia, variacao tambem zerada, falha no limpar nao trava o update, create sem PUT
extra). Suite completa (142 arquivos / 1680 testes) e `tsc --noEmit` limpos.

## Sessao 2026-08-04 (validacao ao vivo do padrao de titulo + trava de tamanho maximo)

Continuacao direta da sessao anterior (2026-08-03), depois do merge/push. Testei a feature AO VIVO
contra producao pela primeira vez, a pedido do Filipe.

- **Regeracao em massa no projeto MegaAr**: identifiquei os 223 de 259 produtos do projeto que tem
  >=1 parecido (familia) e regerei o titulo/descricao de todos, um por um, via script pontual
  reusando o pipeline real (`buildProductCopyPrompt`/`generateCopyWithAi`/`findTitlePatternExamples`).
  223/223 OK, 0 erro. Resultado confirmado manualmente: familias inteiras (Curvas de Cobre, Uniao
  Regular Flare, Valvula de Servico Reta Split, Tampao Valvula Schrader, Capacitores, Dutos
  Flexiveis etc.) saíram com a MESMA estrutura de titulo, so a medida/valor mudando. **Efeito
  colateral esperado**: os 223 produtos voltaram de `ai_approved` pra `ai_generated` (precisam de
  re-revisao humana - e o comportamento normal de regerar, nao bug).
- **Bug achado na validacao (nao pego pelas revisoes automaticas, so testando com dado real)**: o
  limite de "55-60 caracteres" no prompt de `lib/ai-copy.ts` e so INSTRUCAO pra IA, nunca foi uma
  trava de verdade. 3 dos 259 titulos gerados no MegaAr sairam com 61 caracteres. Fix:
  `clampTitleSeo` (nova funcao exportada em `lib/ai-copy.ts`), aplicada dentro de
  `generateCopyWithAi` - unico lugar por onde toda geracao de copy passa (`generate-all`,
  `generate-ai`, e tambem `browser-source`, que ganha a trava de graca). Corta na ultima PALAVRA
  INTEIRA que caiba (nunca no meio de uma palavra), tira pontuacao solta no final e, se sobrar uma
  conjuncao/preposicao pendurada (ex.: "...Refrigeracao e"), tira ela tambem - achado numa segunda
  olhada nos 2 primeiros títulos corrigidos, que sem essa parte ficavam com um "e" solto no final.
  Os 3 titulos ja gravados no banco foram corrigidos direto (sem gastar chamada de IA de novo,
  so reaplicando a mesma funcao). Confirmado: 259/259 produtos do MegaAr com titulo <=60
  caracteres apos o fix.
- **Testado**: suite completa (141 arquivos / 1675 testes) e `tsc --noEmit` limpos. Scripts
  pontuais usados pra regeracao/validacao/fix NAO foram comitados (rodados e apagados na mesma
  sessao).

## Sessao 2026-08-03 (Padrao de titulo entre produtos parecidos na geracao de copy)

**Problema (relatado pelo Filipe com exemplo real do projeto MegaAr):** ao gerar titulo/descricao
por IA produto a produto, dois produtos da MESMA familia (ex. "Uniao Regular Flare 7/8 SAE Latao..."
e "...3/4 SAE Latao...") saiam com titulos estruturados de jeitos diferentes - a IA reinventava a
ordem das palavras a cada geracao em vez de manter um padrao consistente dentro do mesmo projeto.

**Solucao adotada (spec em `docs/superpowers/specs/2026-08-03-padrao-titulo-produtos-parecidos-design.md`,
plano em `docs/superpowers/plans/2026-08-03-padrao-titulo-produtos-parecidos.md`, via SDD com
worktree isolado, 6 tasks):** SEM chamada de IA extra e SEM schema/migration novo -
comparacao lexical pura antes do prompt de copy. Quando a IA vai gerar/regerar o titulo de um
produto, o app busca ate 2 outros produtos JA GERADOS no MESMO projeto que sejam parecidos pelo
nome (tokeniza, Jaccard >= 0.5 com >= 2 palavras significativas em comum) e injeta os titulos deles
no prompt como referencia de ESTILO - a IA reusa a mesma estrutura/ordem de palavras em vez de
reinventar. **So o TITULO e afetado, a estrutura da descricao continua igual.**

- **`lib/title-pattern-reference.ts`** (novo): `pickTitlePatternExamples` (funcao pura - tokeniza,
  Jaccard, top 2) + `findTitlePatternExamples` (consulta Prisma - mesmo projeto, exclui o proprio
  produto e variacoes, exclui produtos cuja ultima geracao foi REJEITADA, limitado aos 500 produtos
  mais recentes do projeto antes de aplicar a similaridade - ver bug real abaixo sobre esse numero).
- **`lib/ai-copy.ts`**: `buildProductCopyPrompt` ganhou `opts.titlePatternExamples` (campo opcional,
  puramente aditivo - prompt sem esse campo fica byte-a-byte igual a antes).
- **`app/api/products/generate-all/route.ts`** (geracao em lote) e
  **`app/api/n8n/products/[id]/generate-ai/route.ts`** (geracao individual/regeneracao): as duas
  rotas passam a chamar `findTitlePatternExamples` antes de montar o prompt.
- **Bug real achado na revisao da Task 2, corrigido antes do merge**: o filtro inicial de
  candidatos usava `relationType: { not: "variation" }`, que no Postgres **exclui silenciosamente
  linhas com `relationType` NULL** tambem (mesma pegadinha de NULL do SQL ja documentada acima, na
  sessao de import do Bling, item 1). Fix: `OR: [{ relationType: null }, { relationType: { not:
  "variation" } }]`, no mesmo padrao ja usado em varias rotas de precificacao.
- **Escopo conhecido, decisao do Filipe**: a revisao final da branch achou um TERCEIRO lugar que
  gera titulo/descricao automaticamente (`app/api/curation/browser-source/route.ts`, disparado
  apos capturar um anuncio pela extensao) que NAO foi ligado ao padrao de titulo - o spec original
  so cobria as 2 rotas acima (lote e individual). Decisao: deixar de fora por enquanto, documentado
  aqui como lacuna conhecida (nao e bug, e escopo nao coberto).
- **Achados da revisao final de branch, corrigidos nesta mesma sessao antes do merge**: (1) a janela
  de 50 candidatos buscava os produtos mais recentes do projeto SEM filtrar por "ja tem geracao
  utilizavel" - num projeto com mais de 50 produtos, o `generate-all` processa do mais antigo pro
  mais novo, entao a janela ficava cheia de produtos novos ainda sem titulo, e o padrao nao pegava
  pra boa parte do lote; fix: filtro `aiGenerations: { some: { status: { in: [...] } } }` direto na
  query. (2) a busca de padrao de titulo podia derrubar o lote inteiro num erro transitorio de
  banco; fix: `.catch(() => [])` nos 3 pontos de chamada, mesma filosofia de degradacao graciosa
  ja usada em `observeProductPhotos`.

**Ressalva importante**: isso so vale pra geracoes NOVAS a partir de agora - **nao reprocessa nem
corrige titulos que ja foram gerados antes desta mudanca** (sem script de backfill nesta sessao).

**Bug real achado DEPOIS do merge, testando ao vivo contra producao (janela de 50 era curta
DEMAIS na pratica)**: regerando ao vivo os 12 produtos da familia "Uniao Regular Flare"/"Valvula
de Servico Reta Split" do projeto MegaAr (real, ja tinham titulo aprovado antes), NENHUM usou
exemplo de padrao - o fix da revisao final (filtrar so quem ja tem geracao) ajuda mas nao e
suficiente: o MegaAr tem 259 produtos com titulo gerado, e 212 deles foram criados DEPOIS da
familia (mesmo dia, mais tarde) - a janela de "50 mais recentes" ficava cheia desses 212 produtos
sem relacao nenhuma e a familia nunca entrava como candidata. Fix: `take: 50` -> `take: 500` em
`lib/title-pattern-reference.ts` (mesma query, so a janela maior - sem schema/migration).
Confirmado ao vivo depois do fix: os 5 produtos "Valvula de Servico Reta" saem todos no formato
"Valvula de Servico Reta [medida] para Ar Condicionado Split", e os 7 "Uniao Regular Flare" saem
todos "Uniao Regular Latao SAE [medida] Polegadas Rosca Flare" - mesma estrutura, so a medida
muda. **Se um projeto crescer alem de ~500 produtos com titulo gerado, essa mesma limitacao pode
voltar** - nesse ponto vale a abordagem B do spec (embeddings) em vez de so aumentar o numero de
novo.

**Testado**: suite completa (140 arquivos / 1670 testes) e `tsc --noEmit` limpos apos o fix da
janela. Teste AO VIVO contra producao (projeto MegaAr, 12 produtos reais regenerados, resultado
comparado antes/depois manualmente) - unico teste real desta sessao, feito via script pontual
(nao commitado, so pra validacao).

## PROXIMAS IMPLEMENTACOES (registrado 2026-07-30, TODAS IMPLEMENTADAS na sessao 2026-07-31)

Os tres pedidos abaixo (registrados em 2026-07-30) foram implementados na sessao seguinte
(2026-07-31) - ver "Sessao 2026-07-31" logo abaixo pra detalhe de arquitetura, testes e
commits. Texto original mantido so como referencia do pedido original.

1. ~~Mercado Livre: calculadora de cupom (preco/margem alvo pos-desconto)~~ **FEITO.**
2. ~~TikTok Shop: coluna "Lucro (afiliado)"~~ **FEITO.**
3. ~~Segunda opcao de geracao por PRECO manual (nao so margem)~~ **FEITO, nos 3 marketplaces.**

## DEPLOY PENDENTE (atualizado 2026-07-31)
1. **EasyPanel -> Implantar** o ultimo commit em `main` (empurrado ate `573736a`). O Filipe confirmou por print que o EasyPanel ja tinha implantado ate `c18c429` (aba "Clientes" e toggle "Por preco manual" ja visiveis em producao) - falta implantar os 4 commits SEGUINTES: `7c4b300` (fix: calculadora de cupom ML estava no componente errado, invisivel em producao), `0a78ada` (fix: paineis "Descricao enviada" nao mostravam descricao importada do Bling), `787b148` (feat: filtro por lista de codigos/SKUs no import do Bling - ver "Sessao 2026-07-31") e `573736a` (feat: coluna "Lucro (afiliado)" no TikTok Shop). **SEM migration nova nesses 4** - nenhum toca `prisma/schema.prisma`.
2. **Migration de contas-cliente (`20260731120000_client_accounts`) JA FOI APLICADA MANUALMENTE em producao** durante a sessao 2026-07-31 (ver detalhe abaixo) - nao precisa rodar `prisma migrate deploy` de novo por causa dela. **Lembrete geral**: este Dockerfile **NAO roda migrations sozinho no boot** (decisao deliberada, ver comentario em `Dockerfile:20-23` - evita que uma oscilacao do pooler derrube todas as replicas num rollout) - toda migration nova precisa de `npx prisma migrate deploy` manual, como job controlado, ANTES ou logo apos implantar o commit que a introduziu. Isso diverge do que este doc dizia antes (`prisma migrate deploy roda automatico no boot` - **essa frase esta DESATUALIZADA em todas as secoes antigas abaixo**, o Dockerfile mudou depois).
3. Repo ainda PUBLICO no GitHub (tornar privado - pendencia antiga).
4. Extensao/robo de imagens: sem mudanca nesta sessao, nada novo pra recarregar.

## Sessao 2026-07-31 (cupom ML, preco manual nos 3 marketplaces, incidente de producao, import Bling melhorado)

Sessao longa, varios ciclos completos de brainstorm -> spec -> plano -> implementacao via
subagentes (SDD), cada um com worktree isolado, revisao por task + revisao final de branch +
merge local. Specs/planos em `docs/superpowers/specs/2026-07-31-*` e
`docs/superpowers/plans/2026-07-31-*`.

### 1. Calculadora de cupom ML (preco/margem alvo pos-desconto)
Novo bloco "Calculadora de cupom" na tabela de decisao ML (por produto, expandir a linha),
toggle "Preco alvo"/"Margem alvo". **Premissa de negocio adotada** (nao confirmada 100% contra
doc oficial do Bling/ML, decisao do Filipe): a comissao ML incide sobre o preco JA COM o
desconto do cupom aplicado - ou seja, "preco final pos-cupom" se comporta como um preco normal
pro motor de calculo, sem regra nova nenhuma. `cupom = precoDeTabelaAtual - precoFinalResolvido`.
Modo "preco alvo" e conta pura no client (sem chamada); modo "margem alvo" chama uma rota nova
(`POST /api/pricing/results/[id]/coupon`) que reusa `calculateMlPricingScenario` (motor ja
existente, sem alteracao). **Sem persistencia** - simulacao ao vivo, igual ao simulador de
afiliado do TikTok.
- **Bug real achado DEPOIS do deploy** (o Filipe reportou "cade a calculadora de cupom?"):
  o componente `MlCouponCalculator` tinha sido integrado em `components/PricingDecisionTable.tsx`,
  que **nao e usado por nenhuma pagina** (dead code). A tela real de ML (`/precificacao`) usa
  `components/pricing/PricingWorkspace.tsx`. Fix: `MlCouponCalculator` movido pro lugar certo
  (logo apos `ProductSimulator` em `PricingWorkspace.tsx`), commit `7c4b300`.
- Arquivos: `app/api/pricing/results/[id]/coupon/route.ts` (novo), `components/MlCouponCalculator.tsx` (novo).

### 2. TikTok Shop: coluna "Lucro (afiliado)"
Pequeno - extraiu `affiliateProfitCentsFor(presentation, affiliateBps)` de dentro de
`affiliateMarginBps` (calculo ja existia, so nao tinha coluna propria) e adicionou
`<Header>`/`<Cell>` em `components/TikTokPricingTable.tsx`. A pedido do Filipe, sem teste novo
("demoramos mt com eles" - preferencia registrada pra sessoes futuras: testes leves nesta app).

### 3. Segunda opcao de geracao por PRECO manual (nos 3 marketplaces)
Toggle "Por margem" / "Por preco manual" em "Regras desta rodada" (ML, TikTok, Shopee). No modo
manual, uma grade nova (`components/ManualPriceGrid.tsx`) pre-preenchida com o preco
atual/sugerido de cada produto aparece antes de gerar; a rota de geracao de cada marketplace
passa a AVALIAR o preco digitado (funcoes que ja existiam - `evaluateMlPriceScenario`/
`evaluateTikTokPrice`/`evaluateShopeePrice` - nenhum motor de calculo novo) em vez de resolver
a partir da margem. `desiredMarginPercent` fica `null` no resultado quando gerado por preco
manual (**cuidado**: o parsing padrao de margem ausente no resto do app resolve pra `0`, nao
`null` - teve que sobrescrever explicito nas 3 rotas, senao a UI trata diferente). Sem migration.
**Bug achado na revisao final de branch, corrigido antes do merge**: confirmar categoria ML
num resultado de modo manual reconvergia via `quoteMlPricingMatrix` com `desiredMarginPercent ?? 0`,
sobrescrevendo o preco digitado por um preco de margem ZERO - fix usa `evaluateMlPricingMatrix`
(nova, so avalia no preco existente) quando o resultado veio do modo manual
(`app/api/pricing/results/[id]/category/route.ts`).
- Arquivos: `lib/manual-pricing.ts`, `lib/product-cost.ts` (novos, helpers compartilhados),
  `lib/ml-pricing-result-matrix.ts` (`evaluateMlPricingMatrix`), os 3 paineis de regras e as
  3 rotas `generate-*-prices`.

### Incidente de producao: coluna `User.clientAccountId` nao existe
Durante a sessao, o Filipe reportou erros em producao (`prisma:error ... The column
User.clientAccountId does not exist`, mais deadlocks em `blingPricePushBatch` e um blip de
"Can't reach database server"). **Nao tinha nada a ver com o trabalho desta sessao** - outra
sessao/pessoa tinha mergeado em paralelo uma feature grande de "contas cliente" (branch
`feat/comercializacao-cliente`, ~20 commits, ja no `origin/main`) com uma migration nova
(`20260731120000_client_accounts`, aditiva: `User.clientAccountId` + tabelas `ClientAccount`/
`CreditGrant`/`CreditConsumption`) que **nunca foi aplicada no banco** (confirma o ponto 2 do
DEPLOY PENDENTE acima - este Dockerfile nao roda migration sozinho). Fix: `npx prisma migrate
deploy` rodado manualmente contra producao (via worktree temporario checkado no `origin/main`,
pra ter a migration que a `main` local ainda nao tinha) - `prisma migrate status` confirmou
"Database schema is up to date!" depois. A `main` local (que estava atrasada em relacao ao
origin) foi trazida em dia com `git pull` (merge, nao ff - tinha 2 commits so-locais de docs
de outra sessao) antes de mergear o trabalho desta sessao em cima.

### 4. Import do Bling: foto vira referencia de IA + descricao + filtro por lista de codigos
Tres melhorias no import do Bling (`lib/bling-import.ts`), pedidas em sequencia:
- **Foto do Bling deixa de ser "minhas fotos"**: antes gravava em `ownImages`+`useOwnImages:true`
  (fazia o robo PULAR a geracao de imagem por IA). Agora grava em `aiReferenceImages`+
  `aiReferenceSource:"own"` (mesmo campo que a tela de produto ja usa pra referencia manual) -
  a IA gera as 4 fotos usando ela como base. **Guarda nova**: so entra se o produto NAO tiver
  nenhum candidato ML CONFIRMADO vinculado (decisao do Filipe apos a revisao final apontar que
  a foto do Bling podia sobrescrever silenciosamente a referencia de um anuncio ja confirmado) -
  e reseta `imageArtDirection`/`imageArtDirectionAt` (outro achado da revisao final: os outros
  5 pontos de escrita desses 2 campos ja faziam isso, o import nao fazia).
- **Descricao do Bling** (`descricaoCurta`/`descricaoComplementar` - **nomes de campo NAO
  confirmados contra uma resposta real da API, hipotese documentada no codigo** - confirmar
  antes de confiar 100%) passa a alimentar a coluna "Principais informacoes do produto" em
  `rawSpreadsheetData` (mesma coluna que o import manual por planilha ja usa, com HTML
  removido - `descricaoComplementar` no Bling e rich-text). So grava se a coluna estiver vazia,
  nunca sobrescreve. **Dois paineis "Descricao enviada" (`ProductSheetDataPanel.tsx` e o modal
  de edicao de texto) foram corrigidos separadamente** (`0a78ada`) - liam so a chave antiga
  `DescricaoCliente`, nunca a coluna nova, entao mostravam "Sem descricao" mesmo com a
  descricao do Bling ja gravada.
- **Script de backfill** (`scripts/backfill-bling-reference-photos-and-descriptions.ts`,
  `--dry` disponivel) corrige produtos ja importados ANTES dessas mudancas - so mexe quando o
  estado bate exatamente com "ainda e so o que o Bling trouxe" (nunca desfaz curadoria manual).
  **Ainda nao rodado em producao** - rodar com `--dry` primeiro.
- **Filtro por lista de codigos/SKUs** (pedido: conta com 3k+ SKUs, Filipe so precisava de 259):
  campo de texto opcional no botao "Importar do Bling" (`components/BlingImportButton.tsx`,
  um codigo por linha ou separado por virgula/ponto-e-virgula/tab). **Tag do Bling NAO e
  filtro suportado pela API de listagem** (pesquisado, so filtro por lista de codigos/IDs e
  documentado) - o filtro acontece do NOSSO lado, sobre a listagem de resumos (que ja e barata),
  antes de qualquer chamada cara de detalhe/foto. Variacoes de um pai que bateu entram
  automaticamente. Codigos colados sem correspondencia aparecem truncados (max 10 + "e mais N")
  na mensagem final, com dica de causa provavel (codigo de variacao em vez do pai / produto
  inativo no Bling).

**Testado**: suite completa (109 arquivos / 1040 testes) e `tsc --noEmit` limpos apos cada
merge. **Nao testado ao vivo contra uma conta Bling real** nesta sessao (sandbox sem
credenciais) - o nome exato do campo de descricao do Bling e o comportamento do filtro por
codigo/da grade "por preco manual" merecem uma passada manual na proxima sessao.
## Sessao 2026-08-02 (Oportunidades do catalogo fisico — operacao do piloto)

Foi documentado o fluxo real da rota administrativa `/oportunidades` em
`docs/oportunidades-piloto-operacao.md`. O piloto exige uma amostra persistida de 30 codigos
unicos, confirmacao manual das 30 fotos, confirmacao de perfil e consultas, coleta oficial,
captura publica pela Truth Capture v2.2.0, revisao motivada de todos os comparaveis e a acao
`Concluir análise` antes de liberar o CSV.

Pontos de operacao que nao devem ser abreviados:

- Evidencia `ml_official` vem das APIs oficiais; captura publica registra somente os cards
  visiveis na pagina, com URL/data, e nao prova vendas.
- Ausencia, conflito ou falha parcial permanece pendente/inconclusiva; nunca vira demanda ou
  score zero. A retomada reaproveita checkpoints do mesmo snapshot e tenta novamente apenas
  o que ficou transitorio.
- O projeto nao usa AvantPro nem outro fornecedor pago e nao estima unidades vendidas.
- Nao ha margem na analise de mercado. Somente finalistas recebem custo/estoque/embalagem e
  seguem para `/precificacao`; promover nao significa aprovar financeiramente.
- A seed e persistida em `SourcingBatch.sampleSeed`, mas a interface ainda nao a exibe. O
  operador deve registra-la por acesso administrativo autorizado, sem copiar credenciais ou
  caminhos privados para o relatorio.
- A Truth Capture deve ser baixada pelo app em `/api/extension/download`, carregada sem
  compactacao e explicitamente recarregada no navegador. O pacote e o manifesto locais estao
  em v2.2.0.

O piloto humano de 30 itens **nao foi executado nesta sessao**. Todas as caixas de aceitacao
live permanecem desmarcadas e os campos de contagem/erro estao vazios no runbook. Tambem nao
houve deploy nem consulta de rede. A migracao de oportunidades foi inspecionada localmente
como aditiva; confirmar migrations aplicadas e o projeto Supabase efetivamente selecionado
pelo EasyPanel continua sendo um gate operacional externo.

## Sessao 2026-07-24/25 (Importacao de produtos do Bling - fluxo inverso do export)

**Objetivo do Filipe:** puxar os produtos ja cadastrados no Bling do cliente pra dentro do AutomaTruth (continuar cadastro + alimentar a precificacao com o custo real). Ate esta sessao a integracao Bling era so de SAIDA (export); nao existia leitura.

**Arquitetura** (spec: `docs/superpowers/specs/2026-07-24-importar-produtos-bling-design.md`; plano: `docs/superpowers/plans/2026-07-24-importar-produtos-bling.md`):
- `lib/bling-import.ts` (novo): `listBlingProducts` (pagina `GET /produtos`), `getBlingProductDetail` (`GET /produtos/{id}` - so o detalhe traz custo/variacoes/peso/dimensoes), `mapBlingProductToReview` (funcao pura), `importBlingProducts` (orquestrador: lista -> detalha -> mapeia -> upsert).
- `app/api/import/bling/route.ts` (novo): `GET` = status da conexao (sem contar produtos - ver bug #1 abaixo); `POST` = roda a importacao completa, devolve `{created, updated, skipped, errors}`.
- `components/BlingImportButton.tsx` + botao "Importar do Bling" em `app/bling/page.tsx` (aparece so quando o projeto ja tem Bling conectado).
- `ProductReview` ganhou coluna **`cost`** (Float?, migration `20260724120000_add_product_review_cost`) - custo gravado la E em `rawSpreadsheetData.Custo` (pra `lib/pricing-engine.ts` funcionar sem mudanca nele).

**3 bugs reais encontrados testando AO VIVO contra producao (nao pegos pelas revisoes automaticas, so por teste manual com dados reais):**
1. **Produtos importados sumiam da fila de revisao / navegacao prev-next quebrada.** Causa: o import nao gravava `relationType` nos produtos pai/simples (so nas variacoes). No Postgres, `relationType: { not: "variation" }` (usado por `lib/product-queue.ts` e pela pagina do produto) **EXCLUI linhas com valor NULL** (semantica de 3 valores do SQL) - produto sem `relationType` some da Lista mesmo existindo. Fix: import agora grava sempre `"parent"` (tem variacoes) ou `"simple"` (sem variacoes), nunca deixa null. Commit `3dce123`.
2. **Peso, peso bruto e dimensoes nao eram capturados.** O `BlingProductDetail`/mapeamento so lia `preco`/`precoCusto`/`estoque` - `pesoLiquido`, `pesoBruto` e `dimensoes.{largura,altura,profundidade}` (que a API do Bling TAMBEM devolve no detalhe) nunca eram lidos. Fix: mapeados pra `rawSpreadsheetData` com as chaves curtas que `components/ProductSheetDataPanel.tsx` ja le (`PesoLiquido`, `PesoBruto`, `Largura`, `Altura`, `Profundidade`). Commit `2dd9c15`.
3. **CUSTO vinha sempre zerado (o mais importante).** O campo `precoCusto` no NIVEL RAIZ do produto/variacao do Bling fica sempre 0/ausente na pratica. **O custo real que o cliente cadastra fica em `fornecedor.precoCusto`** (aba "Fornecedores" na tela do produto no Bling) - confirmado ao vivo: o Filipe cadastrou R$133,90 de custo la, reimportou, e o valor so apareceu depois do fix. `mapBlingProductToReview` agora le `detail.fornecedor?.precoCusto ?? detail.precoCusto` (raiz mantida so como fallback, nunca populada nos testes). Vale pra variacoes tambem (`variacao.fornecedor.precoCusto`). Commit `f288ba0` (o mais recente, **CONFERIR SE JA FOI IMPLANTADO** - foi corrigido DEPOIS do merge da feature, direto na `main`).

**Todos os produtos ja importados no projeto de teste "HL Imports" precisaram ser REIMPORTADOS depois de cada fix** (o botao "Importar do Bling" e idempotente - upsert por `blingProductId`/`sku`, nunca por `rowId` - entao rodar de novo so atualiza, nao duplica). **Se o cliente ja importou produtos ANTES do deploy do commit `f288ba0`, oriente a rodar "Importar do Bling" de novo depois do deploy** pra trazer os custos certos (o botao existente ja resolve, nao precisa de script).

**Testado ao vivo e validado**: import completo (76 upserts, 0 erros), Lista mostrando os 50 produtos certos, navegacao prev/next funcionando, peso/dimensoes/custo aparecendo na tela de detalhes do produto.

## Sessao 2026-07-24/25 (Precificacao por projeto: confiabilidade de concorrentes)

**Objetivo do Filipe:** o botao "Gerar precos ML" (por projeto, usado com os produtos do Bling) tinha achado de concorrentes fragil (heuristica de titulo erra ou nao acha nada) e nao tinha revisao nenhuma - so o fluxo avulso (planilha propria, `/precificacao`) tinha `PricingCompetitorReview`.

**Decisao chave: NAO mexer na formula de preco sugerido** (continua custo+taxas+margem; concorrente e so comparacao). O que mudou foi SO a confiabilidade de achar os concorrentes certos, e o fluxo por projeto ganhou a MESMA revisao que o avulso ja tinha (reaproveitando os componentes, sem construir UI nova).

**Arquitetura** (spec: `docs/superpowers/specs/2026-07-24-precificacao-concorrentes-confiabilidade-design.md`; plano: `docs/superpowers/plans/2026-07-24-precificacao-concorrentes-confiabilidade.md`):
- **Escada de prioridade** pra achar a fonte de concorrentes, nova em `lib/pricing-engine.ts` (`resolveCatalogProducts`, so ativa quando `calculatePricingForRow` recebe um `productReviewId` - o fluxo avulso, que chama SEM esse 3o argumento, fica byte-a-byte igual a antes):
  1. Produto ja tem anuncio **confirmado** na curadoria (`ReviewDecision.decision === "confirmed"`, via `lib/pricing-competitor-source.ts` -> `resolveCompetitorSource`)? Usa direto (resolve `catalog_product_id` via `mlProductId` ou, se so tiver `mlItemId`, busca `GET /items/{id}`), **pula a validacao por IA**. Vinculo quebrado (item/produto removido do ML) -> lista de concorrentes VAZIA, nao cai pra busca heuristica.
  2. Vinculo fraco (`partial_reference`/`visual_reference`/`manual_source`) -> vira candidato-semente de alta prioridade, mas passa pela validacao por IA como os outros. **(Decisao parcial do Filipe: se o vinculo fraco so tem `mlItemId` sem `catalog_product_id`, HOJE nao semeia - se comporta como "sem vinculo". Filipe topou deixar assim por enquanto - ver ideia da extensao abaixo.)**
  3. Sem vinculo -> GTIN (ja existia, sem mudanca) -> busca por dominio/titulo (heuristica existente, tambem sem mudanca no algoritmo em si).
  4. Candidatos que vieram de (2) ou (3) sao filtrados por `lib/pricing-catalog-validation.ts` (`validateCatalogCandidates`) - uma chamada de IA (mesma infra de `lib/enrich-product.ts`, OpenRouter) que confirma se cada candidato E DE FATO o mesmo produto antes de aceitar como concorrente. **Fail-safe**: qualquer erro (rede, HTTP, parse, sem `AI_API_KEY`) -> lista vazia, NUNCA lanca excecao nem aceita um candidato por causa de falha.
- **`app/api/projects/[id]/generate-ml-prices/route.ts` reescrito**: em vez de so gravar agregados no `ProductReview`, agora cria um `PricingRun` (com `projectId` preenchido - migration `20260724180000_pricing_run_project_link`) + um `PricingProductResult`/`PricingCompetitor` POR PRODUTO, reaproveitando 100% o modelo/UI que o fluxo avulso ja tinha. Os agregados continuam espelhados no `ProductReview` (mlSuggestedPrice etc, mantem CSV/paineis antigos funcionando).
- **Acesso por PROJETO, nao por quem clicou**: `PricingRun.projectId` + `ensureProjectAccess` (em vez de `userId` dono da rodada) - qualquer um com acesso ao projeto revisa. `app/precificacao/page.tsx`: com projeto aberto, mostra a ultima rodada DAQUELE projeto (nao mais a global do usuario). Sem projeto aberto, comportamento antigo intacto.
- **Logging adicionado na revisao final** (achado real, ja se provou util no teste ao vivo - apontou na hora um `ML_CLIENT_SECRET` faltando local): `console.warn` em `pricing-catalog-validation.ts` quando falta `AI_API_KEY` ou a chamada de IA falha; `console.error` por produto em `generate-ml-prices/route.ts` quando a precificacao daquele produto falha.

**Testado ao vivo E VALIDADO** (projeto "HL Imports", 24 produtos com custo real apos os fixes de import do Bling acima): 23 precificados/0 falhas; produto com anuncio confirmado achou **9 concorrentes reais** confirmados pela IA (mesma marca/modelo, precos R$155-R$319); produtos sem match confiavel mostraram corretamente "sem concorrente" em vez de chutar errado; tela "Revisar concorrentes" abriu normal (Salvar e recalcular / Buscar no navegador / Abrir ML).

**Ideia futura registrada (nao implementada, Filipe quer conversar depois):** extensao de navegador que abre os anuncios do ML direto e deixa o usuario ESCOLHER manualmente os concorrentes (resolveria o caso do item 2 da escada acima - vinculo fraco sem catalog_product_id). Provavelmente reaproveita `tools/ml-pricing-extension/` (ja existe scraping de busca livre + `PricingBatchBrowserSearch`).

## Sessao 2026-06-27 (Proibidos: excecoes + botao Liberar; Descricao IA com FOTO em 2 passos)

### Produtos proibidos: falsos positivos de autopeca + botao "Liberar"
O detector de proibidos (`lib/prohibited-products.ts`, matching por palavra-chave normalizada) pegava AUTOPECAS como proibidas: "tampa do tanque da gasolina", "cachimbo da vela", "bomba/filtro de gasolina" -> casavam "gasolina"/"cachimbo". Falso positivo (autopeca e permitida; o proibido e o combustivel/cachimbo de tabaco). Duas frentes (decisao do Filipe: as DUAS):
- **Excecoes na regra** (anulam o match): regra do `cachimbo` ganhou `cachimbo da vela/de vela`; regra de inflamaveis (`gasolina`) ganhou `tampa do/de tanque, bomba/filtro/mangueira/bocal/sensor/boia/medidor/aditivo/valvula/registro de gasolina|combustivel`. Combustivel a granel / cachimbo de tabaco / narguile SEGUEM proibidos (testado).
- **Botao "Liberar"** (rede de seguranca p/ qualquer falso positivo): `POST /api/curation/products/[id]/liberar` (limpa `status:"prohibited"` + `prohibitedMarketplaces/Reason`, re-roda o lookup do ML do `rawSpreadsheetData`, cria candidatos, volta pra fila `pending_review`; auditado `product.unblock` + `WebhookLog prohibited_released`). UI: `components/dashboard/UnblockProductButton.tsx` no banner de proibidos do dashboard. **Excecoes valem so p/ imports NOVOS; produtos ja barrados usam o botao Liberar** (a excecao nao desbloqueia retroativo).

### Descricao IA agora "VE" a foto do produto (multimodal em 2 passos) - `lib/ai-copy.ts`
**Problema**: produto sem GTIN/match no ML (so titulo + foto) gerava descricao fraca/inventada (a IA escrevia sobre algo que nao via). Construido em iteracoes, com varios diagnosticos AO VIVO contra o banco de prod:
- **Foto do produto na aba DESCRICAO** (`ProductReferencePhotoPanel` com prop `forCopy`, no topo, quando `!linkedCandidate`): sobe/cola foto -> grava `manualPhotoUrl` (MESMO campo da aba Imagens, que reusa - `showReference={false}` na Imagens agora). Sem ping-pong entre abas. Google Drive: o endpoint `reference-photo` normaliza link do Drive (`file/d/ID/view` -> download direto) e **re-hospeda no Supabase** (a IA/robo leem URL publica nossa).
- **Pipeline de 2 PASSOS** (espelha o diretor de arte das imagens): **(1)** `observeProductPhotos(nome, fotos)` - chamada de visao DEDICADA, prompt CURTO e so a foto -> descricao objetiva do que o produto E fisicamente (material/construcao/partes visiveis). Baixa a imagem no SERVIDOR e manda **base64** (nao depende do fetcher do provedor). Best-effort: erro/timeout/"nao vejo imagem" -> "". **(2)** `generateCopyWithAi(prompt)` escreve usando a OBSERVACAO como verdade fisica, **sem a imagem** (no prompt grande o modelo SUB-PRESTA atencao na imagem e fabrica - prompt curto e focado le certo). Fallback: se a visao falhar mas ha foto, manda a imagem direto pro copy (modo multimodal) em vez de escrever as cegas. Rotas `generate-ai` e `generate-all` (pai+variacao) fazem observar->escrever. **CUSTO: 2 chamadas de IA por produto** (Gemini Flash, barato/rapido; no lote dobra). `generate-ai` grava `WebhookLog vision_observation` (diagnostico: rodou? o que viu?).
- **Travas anti-invencao no prompt**: NAO inventar APLICACAO/finalidade (pra que serve/em que veiculo/sistema), FORMATO (ex.: "em T"), COMPONENTES/PECAS (registro, valvula...), CATEGORIA - "isto e FATO, nao estilo". Usa NCM so como PISTA da natureza (nunca escreve o codigo). Nao trata codigo de modelo/SKU (PCA20/16, U4427) como marca. Bloco da foto manda descrever as partes VISIVEIS (gatilho, trama, conexao) mas NAO o proposito.

### BUG do anuncio NAO confirmado (a saga da "mangueira preta em T")
**Sintoma**: a mangueira trançada cinza (foto manual do usuario) gerava "mangueira PRETA em formato T com valvula borboleta / ar quente". **Diagnostico no banco de prod** (o `.env` aponta pro Supabase - da pra inspecionar `AiGeneration.promptUsed`, `WebhookLog`, baixar a foto real): a visao NUNCA esteve quebrada nem era falta de deploy - ela descrevia FIELMENTE a foto ERRADA. **Causa-raiz**: o GTIN do cliente e generico (nao acha por codigo), o lookup cai no titulo e da match FUZZY ruim ("Conexao C/ Registro Mangueira Ar Quente"). Esse candidato NAO estava confirmado, mas `pickDecisionCandidate` caia em `candidates[0]` mesmo sem confirmacao -> a foto do candidato errado (T preto) era usada no lugar da foto manual. **Fix (pedido do Filipe: "se eu nao confirmei, nao considera")**: anuncio NAO confirmado nao entra de jeito nenhum na descricao:
  - `lib/candidate-media.ts` `resolveCopyPhotoUrls(source)`: prioridade **proprias > candidato CONFIRMADO (`decision.candidateId`) > foto MANUAL**. Sem confirmar e sem foto manual -> usa so a planilha (NAO cai mais em sugestao nao-confirmada). Substitui o uso de `pickDecisionCandidate`+`resolveAiReferenceUrls` nas rotas de copy.
  - `buildProductCopyPrompt`: `candidate = decision?.candidateId ? confirmado : null` (antes caia em `candidates[0]`). Bloco de candidato fica vazio quando nao confirmado.
  - (O `resolveAiReferenceUrls` original segue igual p/ o pipeline de IMAGENS/robo - so a copy mudou.)
**Validado ao vivo**: o "ar quente" sumiu do prompt, a foto voltou a ser a manual, texto saiu fiel ("plastico translucido, malha trançada, conexoes estriadas"). Filipe aprovou o texto final.

## Sessao 2026-06-26 (Export Bling por selecao + variacoes no Bling + link /up/ + plano Shopee)

**Dashboard: acoes em LOTE por SELECAO** (igual ao excluir). Checkbox por linha + "selecionar todos"; quando ha selecao aparecem **Excluir / Enviar pro Bling / Baixar planilha**. Sem selecao, os botoes nem aparecem. Removidos os botoes "exporta tudo" antigos (`BlingApiExportButton` no topo - virou orfao - e o "Baixar Bling" do `WorkflowActions`). `POST /api/curation/products/delete` (escopado ao projeto + auditado `product.delete`). `/api/export/bling` ganhou `POST { ids }` (CSV so dos selecionados). Mensagem do envio agora e COLORIDA (verde sucesso / vermelho erro) + lista de erros por produto.

**Export de VARIACOES pro Bling (varios fixes encadeados, descobertos ao vivo):**
- Cada variacao e um "produto" pro Bling e exige campos proprios (nao herda do pai): **`tipo`(P), `unidade`(UN), `situacao`(A), `formato`(S)**. Faltando qualquer um -> erro de validacao. `lib/bling-api-export.ts` (`buildBlingProductPayload`).
- **Variacao tambem leva imagens**: antes so o pai recebia `midia.imagens`; agora cada variacao manda as proprias fotos aprovadas (ou herda as do pai).
- **Update reconcilia variacoes**: re-exportar um produto que ja existe dava "variacao ja cadastrada" porque mandavamos a variacao sem o `id` do Bling. Agora, no PUT, busca o produto (`/produtos/{id}`), casa cada variacao por SKU/atributo e injeta o `id` -> Bling ATUALIZA no lugar (`attachVariationIds` em `lib/bling-products.ts`).
- **Erros do Bling legiveis**: o `blingError` desce nos campos ANINHADOS - o Bling aninha os erros de variacao em **`collection`** (nao `fields`). Em erro de variacao, anexa o que foi ENVIADO por variacao (atributo/sku/gtin/preco) + **SEMPRE anexa o JSON cru** (`raw:{...}`, mantido a pedido do Filipe pra diagnostico). Falha de export grava `WebhookLog` `bling_export_error` (payload + resposta crua).
- **CAVEAT que sobra (dado, nao codigo)**: conflito de SKU entre produtos DIFERENTES (ex.: GR0046 ja cadastrado em outro produto no Bling) - limpeza manual no Bling. Reconciliacao de id nao resolve isso.

**Fotos proprias ("Ja tenho minhas fotos") agora REORDENAVEIS por ARRASTAR** (`OwnImagesPanel`): drag-and-drop (HTML5) com feedback visual, badge CAPA na 1a, numero da posicao. A ordem definida E a que vai pro Bling (1a = capa). `PUT { images }` nas rotas `own-images` e `ai-reference-images` (so reordena as existentes). **Botao "Abrir GPT"** ja aceitava fotos proprias quando nao ha anuncio (sessao anterior) + galeria da IA aceita **fotos extras** (slots `extra-N`, entram no export aprovadas).

**Lookup de link /up/ (produto universal) CORRIGIDO** (`lib/curation-engine.ts`): link `/up/MLBU...` NAO e catalogo - chamavamos `products/{MLBU}` (404). Agora usa **`user-products/{id}`**, que traz nome/foto + `catalog_product_id` (o produto de catalogo real, com concorrentes/preco). O candidato do link usa o `catalog_product_id` quando existe. `itemByLink` nao tenta mais o 403 quando ha universal/catalogo pra resolver. **Diagnostico (projeto Studio Imperio da Beleza)**: a maioria dos links que "nao pegaram" e **Shopee/outros sites** (nem e ML); dos ML, `/p/` funciona, `/up/` era esse bug, `/MLB-` de outro vendedor da 403 (so extensao). VALIDADO ao vivo: o `/up/` passou a casar o candidato (nome/categoria/7 fotos).

**Dois fixes pos-validacao do /up/:**
- **"Abrir no ML" abria BUSCA** (`lib/ml-links.ts`): `resolveCandidateMainLink` nao reconhecia id UNIVERSAL (`MLBU` - o "U" quebra o `looksLikeProductId`), caia no fallback de busca por titulo. Agora trata `MLBU` -> `/up/{id}` (conserta ate os ja importados). `userProductToCandidate` tambem grava o permalink `/up/`.
- **Foto principal do candidato /up/ nao aparecia (mixed content)** (`lib/candidate-media.ts` `toHttps`): o ML devolve `thumbnail`/`url` em **http://**; o app e https -> o navegador BLOQUEIA (a galeria de 7 fotos vinha em `secure_url`/https e aparecia, so a thumb principal quebrava). Agora forca **http->https** nas imagens do candidato (card `MercadoLivreCandidateCard` + `candidateImageUrls` + persistencia em `ml-import` que passou a preferir `secure_thumbnail`/`pictures` antes do `thumbnail` http). Conserta os ja importados (e fix de RENDER).

## Extensao v2.1.0 — Captura AUTOMATICA (Shopee + ML) = Opcao A do plano Shopee IMPLEMENTADA (2026-06-26)

Na pagina de produto reconhecida, o painel Truth Capture mostra **"Capturar produto automatico"** (1 clique, sem seletor manual): **Shopee** via API interna v4 (`/api/v4/item/get`, same-origin no content script) -> nome/preco/descricao/imagens/**VENDIDOS**; **ML** reusa `collectPdpSource`; fallback og:tags + seletor manual seguem de rede de seguranca. Preco/vendidos viram **atributos** (anexados a descricao no `/api/curation/browser-source`). `renderPreview`/`sendCapture` carregam titulo+atributos. **manifest 2.1.0** (cliente precisa `git pull` + recarregar a extensao em `chrome://extensions`, OU re-baixar o .zip pelo app apos deploy).

**Iteracoes ate v2.1.4 (VALIDADO ao vivo na Shopee):**
- **Multiplas fotos**: o `truth-source-submit` passou a mandar `images` (todas), `background.js` repassa, e `/api/curation/browser-source` grava em `candidate.pictures` (http->https). Antes so a capa ia.
- **BUG corrigido**: `runAutoCapture` montava o source pro preview SEM o `images` -> as fotos eram descartadas. Agora propaga.
- **Fotos da Shopee = SO a galeria do produto** (`collectShopeeImagesFromDom`): escopa na `<section>` da imagem principal (`img[alt^="Imagem do produto"]` / `elementtiming="shopee:heroComponentPaint"`) e extrai o hash ate `@resize`, tirando `_tn`. Antes pegava icone de pagamento (VISA/Pix) + produto recomendado (regex de hash so aceitava hex; a foto Shopee e `br-...-...`). Quando a API v4 falha (anti-bot), usa essa coleta do DOM. Preview mostra **"via API Shopee / via pagina · N foto(s)"** (diagnostico).
- **CaptureRefresh** (`components/CaptureRefresh.tsx`): a pagina do produto atualiza sozinha ao voltar pra aba do app (Page Visibility) - nao precisa mais recarregar na mao.

**Mais fixes do /up/ (link universal):**
- Foto principal do candidato `/up/` quebrava (mixed content): `toHttps()` em `lib/candidate-media.ts`, aplicado no card/`candidateImageUrls`/persistencia (`ml-import` preferindo `secure_thumbnail`/`pictures` antes do `thumbnail` http). VALIDADO.
- `manual-ml-link` parou de rejeitar link `/up/` (agora suportado via user-products).

## Re-rodar busca do ML em lote (projetos antigos) - 2026-06-27

`POST /api/products/[id]/relookup` + **`RelookupButton`** no dashboard: re-roda SO o lookup a partir do `rawSpreadsheetData` ja salvo (tem o LinkAnuncio - nao precisa da planilha) e atualiza **so os candidatos da API** (mantem extensao). PULA anuncio confirmado (`decision.candidateId`), variacao e sem-resultado. **NAO remove texto gerado** (`AiGeneration` e tabela separada, ligada ao produto - nao ao candidato; `ReviewDecision.candidate` e `onDelete: SetNull`), nem status/imagens. Serve para projetos antigos onde o `/up/` nao casava antes do fix. Client-driven (progresso/parar).

## Ordem da planilha memorizada = POR PROJETO - 2026-06-27

A chave do localStorage passou a levar o projectId: `automatruth.pasteColumnMapping.v1:<projectId>` (`lib/spreadsheet-grid.ts`). Cada fornecedor/projeto tem seu mapa de colunas; `readSavedMapping`/`writeSavedMapping` recebem `projectId` (import page -> `SpreadsheetImportForm` -> `SpreadsheetGrid`). Leitura cai no mapa global legado se ainda nao houver do projeto (migracao suave). Continua por NAVEGADOR (localStorage) - nao sincroniza entre maquinas.

## A FAZER (pedido do Filipe 2026-06-27): vincular OLIST (Tiny ERP) como o Bling

Cliente quer a **Olist Tiny ERP v3** como mais um destino de export, do jeito do Bling. A API e quase um ESPELHO do Bling (REST JSON + OAuth2 + produtos simples/variacao + estoque + imagens) -> reaproveita toda a stack do Bling. **Pesquisado em 2026-06-27, NAO iniciado.**

**API Olist Tiny v3 (confirmado na doc):**
- **OAuth2 (OpenID/Keycloak):** authorize `https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth` (`client_id`,`redirect_uri`,`scope=openid`,`response_type=code`); token `.../openid-connect/token` (authorization_code + refresh_token). App criado no painel Olist gera client_id/secret (igual Bling). **ATENCAO: access token 4h, REFRESH token so 24h** -> se ficar >24h sem usar, precisa RECONECTAR (no Bling o refresh dura mais; tratar o "Reconectar Olist" com carinho).
- **Produto `POST /produtos`:** `sku` (obrig), `descricao` (=nome), `tipo` (`S` simples/`V` variacao), `precos.preco`/`precoCusto`, `ncm`, `gtin`, `dimensoes` (peso/altura/largura/comprimento). **Imagens: `anexos:[{url}]`** (por URL, Supabase). **A CONFIRMAR**: se aceita anexo URL SEM o "modo URL" chato do Bling (seria vantagem). **Variacoes (mais limpas que Bling):** `tipo:"V"` + `grade:["Cor","Tamanho"]` + `variacoes:[{sku,gtin,precos,estoque,grade:[{chave,valor}]}]`.
- **Estoque:** endpoint proprio (`PUT /estoque/...`).
- **Base URL v3 A CONFIRMAR** (provavel `https://api.tiny.com.br/public-api/v3`).

**Plano (espelha Bling):** (1) model `ProjectOlistApp` (clientId/secret+tokens por projeto, como `ProjectBlingApp`); (2) `lib/olist-client.ts` (OAuth start/callback + refresh single-flight + `olistFetch`); (3) `lib/olist-export.ts` (`buildOlistProductPayload` - reusa o mapeamento de produto/dimensoes/imagens do Bling, so muda formato + grade chave/valor); (4) `lib/olist-products.ts` (achar por SKU, upsert, estoque); (5) rotas `app/api/olist/oauth/{start,callback}`, `/olist/status`, `/olist/app`, `app/api/export/olist-api`; (6) UI `OlistProjectPanel` + botao "Enviar pro Olist" na barra de selecao do dashboard (ao lado do Bling). **RECOMENDADO: POC primeiro** (OAuth + criar 1 produto) pra validar base URL, imagens via anexos e o refresh de 24h, antes de montar tudo. Docs: api-docs.erp.olist.com (autenticacao.md, produtos/criar-produto.md).

## Extensao v2.1.0 — Captura AUTOMATICA (Shopee + ML) = Opcao A do plano Shopee IMPLEMENTADA (2026-06-26)

## PLANO: integracao com a Shopee (decidido em 2026-06-26 - Opcao A JA EM IMPLEMENTACAO, ver acima)

**Muro:** a API oficial da Shopee (Open Platform) e ESCOPADA na propria loja (gerencia seus pedidos/produtos) - NAO deixa consultar produto de vendedor qualquer por link (mesmo muro do ML `/sites/MLB/search` 403, mais fechado). Entao "pegar link da Shopee" NAO sai pela API oficial.

- **Opcao A (RECOMENDADA, menor esforco):** estender a **extensao Truth Capture** (ja roda em `<all_urls>`, inclusive Shopee) pra **auto-detectar pagina de produto Shopee** (`shopee.com.br/...i.{shopid}.{itemid}` ou `/product/{shopid}/{itemid}`), extrair titulo/preco/imagens/descricao do DOM (ou do JSON da pagina) e mandar pro mesmo `/api/curation/browser-source` -> vira `manual_source` + candidato, igual ML. Roda no navegador logado (IP residencial, sem bloqueio). Semi-manual mas casa com o sourcing (API peneira -> extensao confirma).
- **Opcao B (automatica, fragil):** API INTERNA v4 (`GET shopee.com.br/api/v4/item/get?itemid={itemid}&shopid={shopid}`) devolve nome/preco/imagens/VENDAS/descricao em JSON. Extrai shopid/itemid do link (regex dos 2 formatos), chama de **IP residencial** (o PC do robo de imagens - de datacenter a Shopee bloqueia 403/captcha). NAO oficial (ToS-cinza), muda sem aviso, exige headers anti-bot; manutencao continua. Vantagem: traz vendas reais (o que o ML nao da).
- **Opcao C (so pra exportar PRA Shopee):** API oficial com OAuth da loja do cliente - util so quando o objetivo virar VENDER na Shopee (criar produtos la, como o Bling), nao pesquisar.

**Recomendacao:** Opcao A primeiro (reusa tudo, sem bloqueio de IP). Opcao B se precisar escala/vendas reais. Opcao C so pro futuro "exportar pra Shopee".

## Sessao 2026-06-25 (Sourcing FASE 2 por planilha/GTIN + botao GPT com fotos proprias)

**Decisao do Filipe:** o sourcing tem que ser POR PLANILHA (igual a importacao) e casar por CODIGO DE BARRAS (GTIN), nao por nome fuzzy. Achado-chave: a IMPORTACAO ja casa por GTIN (`buildMlLookupRequest` -> `products/search?product_identifier=<gtin>`), e o `sourcing-analyze` antigo tinha REINVENTADO um matcher pior (fuzzy, sem GTIN). Fix = aposentar o fuzzy como principal e reusar a maquina de lookup da importacao.

- **`lib/sourcing-analyze.ts` refatorado**: separei MATCH de SINAIS DE MERCADO. `applyMarketSignals(base, catalogId, categoryId)` = a metade boa (concorrencia/preco/comissao/highlight/trends/score/veredito), reusada pelos dois caminhos. Novo **`analyzeSourcingRow(row)`** casa via `buildMlLookupRequest -> executeMlLookup -> resolveMlLookupToImportPayload` (GTIN primeiro, nome fallback). GTIN exato (`gtin_match`) -> confianca **alta**. Sem catalogo no lookup -> cai no fuzzy legado (`analyzeSourcingProduct`, que tem o fallback dos mais vendidos). Novos campos no tipo: `matchVia` ("gtin"|"nome"|"link") e `candidateOptions[]` (id/nome/foto/categoria) pro desempate. `opts.forceCatalogId` analisa um catalogo escolhido a mao.
- **Schema**: `SourcingItem` ganhou `gtin`, `rawRow` (JSON da linha pra re-rodar), `chosenCatalogId`, `matchVia`, `confidence` (migration **`20260625120000_sourcing_row`**, ALTER TABLE ADD COLUMN - aplica sozinha).
- **APIs**: `POST/GET /api/sourcing/batches` (cria lote da grade / lista), `GET/DELETE /api/sourcing/batches/[id]`, `POST /api/sourcing/batches/[id]/analyze-item` (analisa 1 item, client-driven), `POST /api/sourcing/items/[id]` (action `choose` = desempate via pick-list / `toggle-chosen` = marca pro shortlist). O `/api/sourcing/analyze` (testar 1) segue intacto.
- **UI**: `/sourcing` virou abas (`SourcingWorkbench`): **Lista (planilha)** = `SourcingBatchPanel` (grade leve Nome/Codigo de barras/Custo + colar da planilha + lote com progresso/parar + resultados ranqueados por score + badge GTIN/nome + **desempate de 1 clique** nos de baixa confianca) e **Testar 1 produto** = `SourcingTester` antigo. Helper `lib/sourcing-store.ts` (`analysisToItemUpdate`, `parseCost`).
- **Enviar pra curadoria**: botao "Enviar marcados pra curadoria (N)" no painel chama o MESMO `/api/curation/products/process` por item marcado (reusa lookup+candidatos+ProductReview do import; cai no projeto atual). Marca "enviado". **Limitacao**: re-roda o match no import (nao pre-linka o `chosenCatalogId` do desempate manual - quase sempre casa por GTIN de novo). **Custo**: vai como coluna `Custo` no row; o import normaliza e pode nao persistir (curadoria nao usa custo; a precificacao le de `rawSpreadsheetData`).
- **Teto honesto (lembrar):** `/sites/MLB/search` da 403, entao produto SEM catalogo continua invisivel pra API - a EXTENSAO (Truth Capture) e o caminho pra esses + pro "+X vendidos" real. O hibrido combinado: API peneira a lista; extensao confirma os finalistas/sem-catalogo. Ainda NAO construido.
- **STATUS**: tsc limpo + `npm run build` OK. **FALTA teste ao vivo** (precisa ML conectado + lista real).

**Botao "Abrir GPT e baixar fotos" agora aceita FOTOS PROPRIAS** (pedido do Filipe): antes so funcionava com anuncio vinculado. Agora usa as fotos do anuncio OU, sem anuncio (ou anuncio sem fotos), as **fotos proprias** ("Ja tenho minhas fotos" - `ProductReview.ownImages`, as que pulam a IA, NAO as `aiReferenceImages`). Basta >=1 foto propria + descricao.
- `components/ProductPhotoGptButton.tsx`: props novas `ownImageProductId` + `ownImageUrls`; prioriza anuncio, cai nas proprias. Download generico via `downloadPhotos(baseUrl, count)`.
- Novo proxy **`GET /api/products/[id]/own-images/[index]`** (espelha `/api/candidates/[id]/images/[index]`): baixa a i-esima foto propria com `Content-Disposition` (forca download, contorna CORS). 
- `app/products/[id]/page.tsx`: `gptDisabledReason` relaxado (anuncio OU 1 foto propria). Dashboard (`DashboardProductGrid`) usa as props antigas - sem mudanca (so anuncio).

## Sessao 2026-06-23 (Bloqueio de IP na geracao de imagem)

**Problema:** produtos LICENCIADOS (Harry Potter, Disney/Stitch, etc.) tem a geracao de imagem RECUSADA pela politica de conteudo da OpenAI ("rejeitado pelo sistema de seguranca"). O robo gastava 90-150s por slot × 4 × N produtos sem nunca dar certo. NAO e bug do codigo - e content policy (personagem/marca registrada). Fix:
- `runCodexImage` (`scripts/codex-image-lib.mjs`): captura o stdout do Codex (`stdio` stdout pipe) e DETECTA a recusa (regex de "rejeitado/bloqueado pelo sistema de seguranca", "politica de conteudo", etc.) -> retorna `{ ok:false, blocked:true }`.
- `scripts/codex-image-robot.mjs`: ao detectar `blocked`, PULA o produto inteiro na hora (seta failCounts de todos os slots no MAX, `break`), loga "use Ja tenho minhas fotos" e chama `reportBlocked` -> `POST /api/images/report-block`.
- `POST /api/images/report-block` (token robot, liberado no middleware): seta `ProductReview.imageGenError` + `imageGenApproved=false` (pausa) e limpa slots presos em "generating". `imageGenError` (migration `20260623170000`). `image-approval` (re-liberar) limpa o erro.
- UI: `ProductImagesSection` mostra banner vermelho com o motivo + sugestao de usar "Ja tenho minhas fotos". (Reusa o fluxo de fotos proprias que ja existe.)
- **Limitacao:** mesmo "gerar a partir das proprias fotos" tende a ser bloqueado (a foto de referencia mostra o personagem). Pra produtos licenciados, o caminho e "Ja tenho minhas fotos" (fotos reais, pula a IA).

## Sessao 2026-06-23 (Sourcing - analise de produtos, FASE 1)

Nova secao "Analise de produtos" (sourcing): passar a lista de produtos do cliente, analisar no marketplace e escolher os melhores pra vender. **Escopo: so Mercado Livre, sinal de demanda por HEURISTICA (proxies), listas ate ~200 (lote no proprio app).** Construido em fases; **Fase 1 = analisador de 1 produto + validar sinais**.
- **STATUS (fim da sessao 2026-06-23)**: o MATCH funciona (testado ao vivo: "iPhone 17" casa certo via mais vendidos, "alta confianca", top 11). **CONFIRMADO AO VIVO: `/products/{id}/items` NAO expoe `sold_quantity`** (vem "nao exposta pela API") - o "+X vendidos" mora no item (`/items/{id}`), que da **403** pra nossa API. Entao o numero exato de vendas NAO e alcancavel com nosso acesso atual. **Solucao adotada**: a DEMANDA passou a ser ancorada na POSICAO nos mais vendidos (`highlightPosition`) como sinal principal - `demandScore = MAX(soldScore[se vier], highlightDemand[100-(pos-1)*4, min 35], competitorProxy) + trendsBonus`. `fetchCompetitorPricing` ja extrai `soldTotal/soldMax` (fica 0 hoje, mas se a API um dia expor, ja entra). **DECISAO PENDENTE com o Filipe** (perguntada, sem resposta ainda): (1) seguir pra FASE 2 com a posicao-nos-mais-vendidos como demanda (ja ordena bem pra comparar a lista) OU (2) antes, construir captura do "+X vendidos" via EXTENSAO/site (contorna o 403; a extensao Truth Capture/n8n ja existe) - mais trabalho, mas vendas reais.
- **Ajuste 2026-06-23 (match de lancamentos)**: `products/search` (catalogo) e FUZZY e nao retornava modelos recentes (busquei "iPhone 17" e so veio iPhone 15/16; o `candidates` debug provou). 2 fixes: (1) `tokens()` agora mantem numeros de modelo curtos (antes filtrava `length>=3`, derrubando "17"/"15" -> casava modelo errado como "alta confianca"); (2) FALLBACK: quando o products/search nao acha o modelo (reject), busca os MAIS VENDIDOS da categoria (`highlights` via `categoryBestsellers`, cacheado) e junta ao pool - lancamentos bestseller (iPhone 17/S26 = "mais vendido") aparecem la. `/sites/MLB/search` continua 403, por isso o highlights e o caminho.
- **Ajuste 2026-06-23 (match + UI)**: "iPhone 15" casava com um POWER BANK (titulo recheado de keywords). `pickBest` agora: filtra por DOMINIO (`domain_discovery.domain_id`; +60 mesmo dominio, -50 dominio diferente), PENALIZA acessorios (-70 se "capa/carregador/power bank/cabo..." no titulo mas nao na busca), e calcula confianca do match. Busca o `/products/{id}` p/ NOME+FOTO (confere o match). `verdict` (otima/boa/razoavel/fraca/sem_dados) + `hasData` (so avalia se ha concorrentes/preco). UI reescrita: miniatura do produto casado + confianca do match + veredito colorido + trata "sem dados" (antes mostrava score 12 sem sentido e chips contraditorios).
- `lib/sourcing-analyze.ts` `analyzeSourcingProduct(name, cost?)`: reusa `meliFetchCached` (domain_discovery + products/search por nome) + `fetchCompetitorPricing` (concorrentes/preco) + `fetchListingFee` (comissao Classico/Premium -> quanto sobra) + `fetchCategoryTrends` (demanda). Score 0-100 = 0.4*demanda + 0.25*concorrencia(espaco) + 0.35*margem (pesos ajustaveis). NAO usa `/sites/MLB/search` (403).
- `POST /api/sourcing/analyze` (sessao + ML conectado): devolve a analise (Fase 1 nao persiste ainda).
- Tela `/sourcing` (`components/SourcingTester.tsx`): testa 1 produto, mostra score + sub-scores + concorrencia/preco/comissao/sobra/margem/trends. Link "Analise de produtos" na sidebar.
- Schema PRONTO p/ Fase 2: `SourcingBatch` + `SourcingItem` (migration `20260623150000_sourcing`) - ainda nao escritos.
- **FASE 2 (proxima)**: importar a lista (reusa a grade), rodar em lote (padrao do BulkEnrich, client-driven com progresso/parar), persistir nos SourcingItem, ranquear top N, tela de resultados + "enviar pra curadoria". **FASE 3**: refinar score/demanda, outros marketplaces.

## Sessao 2026-06-22 (importacao + curadoria/imagens)

- **Aba inicial do produto = SEMPRE "Anuncio"** (`defaultStage = "anuncio"` em `app/products/[id]/page.tsx`). Antes tentava pular pra Descricao (por `hasSource`, depois por `linkedCandidate`) - o Filipe quer sempre comecar na etapa 1, mesmo com tudo pronto.
- **Botao "Revisar fotos (N)"** no `WorkflowActions` (ao lado de "Continuar revisao"): linka pra `/dashboard?img=review#grid-produtos`. `DashboardProductGrid` le `?img=` (via `useSearchParams`) e ja abre o filtro de imagens em "IA a revisar" (categoria `review` = tem foto pending_review/aprovada parcial). Contagem `photosToReview` computada no dashboard (server).

- **Estimativa do enrich melhorada (2026-06-22)**: (1) peso/medida com valor ZERO ("0", "0,000") era tratado como preenchido -> a estimativa nem rodava ("Planilha ja completa"). `isMeaningful` em `lib/enrich-product.ts` usa `parseWeightKg/parseDimCm` (<=0 = vazio), entao zeros viram "faltante" e sao estimados. (2) Medidas agora SEMPRE do produto EMBALADO: `mlNames` das dims priorizam atributos "da embalagem"/"do pacote" do anuncio antes do produto nu, e o prompt da IA pede explicitamente dimensoes da EMBALAGEM (na caixa) e peso bruto = produto embalado. CAVEAT: dims ja preenchidas (nu) nao sao sobrescritas - so vale para estimativas novas; produto antigo precisa editar/limpar a celula pra re-estimar.
- **BUG do "Preencher dados faltantes" - peso/medidas nao apareciam (CORRIGIDO)**: o `rawSpreadsheetData` guarda chaves CURTAS (`PesoLiquido`, `Largura`...) do `normalizeSpreadsheetRow`, mas o `applyEnrichment` (`lib/enrich-product.ts`) gravava so a chave LONGA canonica (`"Peso líquido (Kg)"`...). O painel da planilha le as curtas -> peso/medidas (5 dos 8 campos) entravam mas nao apareciam (marca/GTIN/NCM apareciam por usarem coluna escalar). Fix: `FieldDef.store` (chave curta) e o apply grava `key` + `store`; skip de "ja preenchido" passou a usar `currentValue` (consistente com o compute). `ProductSheetDataPanel` tambem le peso/medidas com fallback curta->longa (cobre dados ja gravados antes do fix).

- **Pos-importacao -> dashboard**: o link "Ver produtos" do resultado da importacao (`SpreadsheetImportForm`) aponta pra `/dashboard` (era `/products`).
- **Hover do "porque" no anuncio sugerido**: `ScoreBadge` ganhou prop `title` (cursor-help, como o `ConfidenceBadge` ja tinha). `MercadoLivreCandidateCard` passa `candidateMatchReason(...)` (novo `lib/candidate-reason.ts`) nos dois badges: score + correspondencias (gtin_match/marca_match/domain_match), conflitos (gtin/marca_conflitante) e alertas (nome_com_baixa_similaridade), explicando score baixo / confianca baixa. (Dashboard mantem seu proprio `confidenceReason` - nao mexido.)

- **Importacao: memorizar a ordem das colunas** (ver secao "Importacao de planilha"). Cola 1x com cabecalho -> aprende o mapa -> depois cola SO a linha do produto.
- **Rejeitar imagem com motivo (mini-prompt de correcao)**: ao clicar no X de um slot na galeria (`ProductImagesPanel`), abre um campo de motivo; "Rejeitar e refazer" salva em `ProductImage.rejectionReason` (migration `20260622200000`). O `/api/images/pending` devolve `corrections[slot]` e o robo injeta no prompt daquele slot como bloco "CORRECAO PEDIDA PELO REVISOR (PRIORIDADE MAXIMA)" (`buildPrompt(..., {correction})` em `codex-image-lib.mjs`, no topo do prompt). O `upload` limpa `rejectionReason` ao subir a versao corrigida. Motivo opcional (vazio = rejeicao simples, como antes).
- **Secoes recolhiveis sem card-dentro-de-card**: `StatusTimeline` (Historico) ganhou prop `bare`. O **enrich (dados faltantes) saiu da secao recolhivel**: virou um botao COMPACTO ("Preencher dados faltantes", prop `compact` no `EnrichMissingPanel`) ao lado de "Abrir link informado" dentro do `ProductSheetDataPanel` (coluna esquerda). A proposta aparece inline ao clicar. No dashboard, o `BulkEnrichButton` foi alinhado a esquerda (`items-start`).
- **Pausar geracao** = so impede novas (nao apaga imagens) - confirmado.
- **Gerar imagens com IA a partir das PROPRIAS fotos (2026-06-23)**: alem das fotos do anuncio, da pra subir fotos proprias como REFERENCIA pra IA gerar (diferente de "Ja tenho minhas fotos", que pula a IA e usa as fotos como finais). Campos `ProductReview.aiReferenceImages` (JSON array) + `aiReferenceSource` ("own" | null) (migration `20260623120000`). Endpoint `POST/DELETE /api/products/[id]/ai-reference-images` (upload/url/remover; body `{source}` so alterna; invalida o brief do diretor). `lib/candidate-media.ts` `resolveAiReferenceUrls` (prioridade: proprias -> anuncio[selecao] -> foto manual) usado por `/pending` e `/art-direction`. UI: sub-toggle "Referencia: Do anuncio | Minhas fotos" no modo IA do `ProductImagesSection` (uploader = `OwnImagesPanel` generalizado com prop `endpoint`). `readyForImages` considera as fotos proprias.
- **Portao de confirmacao da geracao de imagens**: o robo NAO comeca mais a gerar sozinho. `ProductReview.imageGenApproved` (migration `20260622190000_product_image_gen_approved`, default false, **backfill true p/ quem ja tem imagens**) gateia o `/api/images/pending` (`if (!imageGenApproved) continue`). Na aba Imagens (modo IA), depois de escolher as fotos no `ReferencePhotoPicker`, aparece "Confirmar e gerar imagens" -> `POST /api/products/[id]/image-approval {approved}` (libera/pausa). A galeria so aparece depois de liberar (ou se ja ha imagens). UI no `ProductImagesSection` (prop `imageGenApproved` + `readyForImages` = tem anuncio/foto + descricao).
- **Selecionar quais fotos do anuncio vao pra IA** (antes de gerar): `components/ReferencePhotoPicker.tsx` (grade das fotos do anuncio vinculado, clica pra marcar/desmarcar; default = todas; mantem ao menos 1). Salva em `ProductReview.referencePhotoUrls` (JSON array; migration `20260622170000_product_reference_photos`) via `POST /api/products/[id]/reference-photos` (vazio = todas; **invalida `imageArtDirection`** pra o diretor regerar com as novas fotos). `lib/candidate-media.ts` ganhou `selectReferenceUrls(allPhotos, selectedJson)` (fallback p/ todas se a selecao nao casar), usado por `/api/images/pending` e `/api/images/art-direction`. Aparece na `ProductImagesSection` (modo IA) so quando o anuncio tem >1 foto.
- **Candidatos (anuncios) no TOPO ate escolher**: na pagina do produto, enquanto NAO ha anuncio vinculado, a secao de candidatos (renomeada "Escolha o anuncio correto") vai pro topo da coluna direita; depois de confirmar, volta pra posicao normal (abaixo dos paineis). Implementado extraindo `candidatesSection` e posicionando por `!linkedCandidate` / `linkedCandidate` em `app/products/[id]/page.tsx`.
- **Pagina do produto reorganizada (menos poluida)**: a coluna direita virou **abas** pro fluxo principal + **secoes recolhiveis** pros secundarios. `components/ProductReviewTabs.tsx` (abas Anuncio/Descricao/Imagens, faixa verde "anuncio em uso" sempre visivel acima, aba inicial = Descricao se ja ha fonte/anuncio senao Anuncio, check por aba via `hasSource/hasDescription/hasImages`) e `components/CollapsibleSection.tsx` (Dados faltantes, Historico). **CRITICO**: abas/secoes escondem o conteudo via CSS (`hidden`), NUNCA desmontam - senao o poll de 30s da galeria (`ProductImagesPanel`) para e o texto nao salvo (`ProductAiPanel`/`ManualMlLinkPanel`/`ProductReferencePhotoPanel`) se perde. Coluna esquerda (planilha+variacoes sticky) e a barra de nav (com `ProductPhotoGptButton`) ficaram iguais. A logica antiga de "candidatos no topo ate escolher" virou "aba default = Anuncio". O antigo `ManualMlLinkPanel` (que misturava "buscar fontes/anuncio" + "texto manual pra IA") foi DIVIDIDO: `ManualMlLinkPanel` ficou so com buscar link/capturar (aba Anuncio) e o novo `components/ManualDescriptionPanel.tsx` (texto manual pra IA) foi pra aba Descricao, ao lado do `ProductAiPanel`. O `link` no save do texto manual e so metadado de origem (`descricao_do_link_url`), entao a divisao nao perdeu comportamento.
- **Tag/grupo do Bling por projeto**: `Project.blingTag` (migration `20260622180000_project_bling_tag`; vazio = padrao **"Truth Commerce"**). Input `components/BlingTagInput.tsx` no dashboard (debounce -> `POST /api/projects/[id]/bling-tag`). No **CSV** (`lib/bling-export.ts` -> `blingTagCell`), a coluna "Grupo de Tags/Tags" vira **`Grupo: <tag>`** (variacao herda do pai -> vazio); se a planilha do produto trouxer a coluna "Grupo de Tags/Tags"/`GrupoTags` (lida em `normalizeSpreadsheetRow`), ela sobrescreve. Botao "Preencher dados faltantes" foi pra ESQUERDA (`justify-between`); tag + "Enviar direto pro Bling" a direita. **API (`buildBlingProductPayload`): tag NAO enviada** - a v3 do Bling nao documenta campo de tags no create de produto e nao quis arriscar quebrar o export; a tag entra pelo CSV. Confirmar o campo da API com o Bling pra ligar la tambem.

## Sessao 2026-06-21 (Diretor de Arte das imagens)

**Objetivo (pedido do Filipe):** o robo de imagens gerava as 4 imagens com identidades visuais DIFERENTES (cores que nao batiam) porque cada uma era uma chamada Codex independente que LIA a base de conhecimento e DECIDIA sozinha cor/tema/estilo. Solucao: espelhar o fluxo do texto - **UMA chamada ao mesmo modelo de IA (OpenRouter/Gemini, `lib/ai-copy` usa o mesmo) atua como DIRETOR DE ARTE**, analisa descricao + **TODAS as fotos do produto** (multimodal) e decide a identidade visual UNICA das 4 imagens, devolvendo um brief. O brief e injetado nas 4 geracoes -> consistencia.

- **`lib/image-art-direction.ts`** (novo): `buildArtDirectionPrompt` (le a base `scripts/*.md` - resumo+categorias+direcao-de-cena+personas+copy, ~28k chars) + `generateArtDirection({title,desc,photoUrls})` chama OpenRouter MULTIMODAL (manda ate 5 fotos como `image_url`), retorna o brief JSON (`ArtDirection`): categoria, `cor_destaque/secundaria/neutro` (hex+nome, paleta TRAVADA), tema_mundo, tipografia, tom, beneficios, e a COPY de cada imagem (img2 specs, img3 avaliacoes, img4 cena de uso). `max_tokens=2000`, timeout 45s.
- **Persistencia**: `ProductReview.imageArtDirection` (JSON) + `imageArtDirectionAt` (migration `20260621160000_product_image_art_direction`). Cacheado: regerar 1 slot rejeitado depois reusa a MESMA identidade dos outros 3.
- **`POST /api/images/art-direction`** (token scope robot, liberado no `middleware.ts`): gera-e-cacheia o brief por produto; `?force=1`/`body.force` regera. Reune as fotos igual ao `/pending` (anuncio vinculado via `candidateImageUrls` - TODAS - ou `manualPhotoUrl`).
- **`/api/images/pending`**: passou a devolver `refImageUrls` (todas as fotos, ate 6) alem de `refImageUrl` (compat = capa).
- **Robo** (`scripts/codex-image-robot.mjs`): pede o brief 1x por produto (`fetchArtDirection`; falha -> null = fallback modo antigo) e baixa as fotos (`downloadRef` por url) pro Codex. **Quem ve TODAS as fotos e o DIRETOR (server-side, Gemini barato, ate 5); pro Codex so capa + ate 2 angulos** (`CODEX_REFS`, padrao 3) - passar todas a cada uma das 4 geracoes multiplicaria o token de entrada do Codex sem ganho de fidelidade. Passa `artDirection` + as fotos (capadas) pro `buildPrompt`/`runCodexImage`.
- **`scripts/codex-image-lib.mjs`**: `buildPrompt(img, {..., artDirection})`. Com brief: header "direcao JA decidida, NAO redecida", injeta `renderArtDirection` (paleta travada + copy literal por imagem) e **NAO manda a base de conhecimento** pro Codex (o diretor ja analisou) -> consistencia + queda grande na entrada de tokens do Codex. Sem brief: modo antigo intacto (compat).
- **Imagem 4 (ambientada) = produto EM USO** (pedido do Filipe): objetivo reescrito p/ produto sendo USADO/em funcionamento na cena, ocupacao 45-70% (antes 30-60%, estatico); o brief detalha cena/uso/luz/escala.
- **Pendente de validacao ao vivo**: rodar o robo com `--dry`/`--limit 1` num produto real e conferir as 4 imagens com a mesma paleta. (TSC limpo; smoke test do prompt OK.)

## Sessao 2026-06-18 a 20 (resumo das mudancas)

- **Extensao v2.0.0 "Truth Capture"** (`tools/ml-pricing-extension/`): roda em QUALQUER site (`<all_urls>`), seletor de elemento para capturar a secao/descricao de produtos sem anuncio no ML -> vira `manual_source` e ja GERA a descricao na hora (em `app/api/curation/browser-source`). Botao "Capturar de um site" na pagina do produto abre o link da planilha. Auto-deteccao de instalacao + download do .zip (`/api/extension/download`). Removido o modo "Buscar descricoes" antigo.
- **Robo de imagens**: 403 no download da foto de referencia resolvido (cabecalho de navegador); input por produto cortado ~64% (fotos puras 1 e 4 sem base de conhecimento; `scripts/base-conhecimento-resumo.md` destila os 5 .md; checklist removido). Roda no Terminal normal (o limite de 1h era do Codex, nao do robo).
- **Preencher dados faltantes** (peso/medidas/NCM/marca/GTIN): `lib/enrich-product.ts` (anuncio + IA, sinaliza estimado, GTIN nunca por IA), `EnrichMissingPanel` (por produto) + `BulkEnrichButton` (lote no dashboard). Campo `ProductReview.enrichedFields`.
- **Bling export DIRETO via API** (`lib/bling-api-export.ts`, `lib/bling-products.ts`, `app/api/export/bling-api`, `components/BlingApiExportButton.tsx`): cria/atualiza por SKU + estoque. **FOTO**: campo correto e `midia.imagens.imagensURL[].link` (NAO `externas`) - confirmado pelo suporte: com a conta em modo normal o Bling BAIXA a URL e guarda interna, sem precisar do modo "URL de imagens". CSV tambem leva fotos em "URL Imagens Externas" separadas por `|`. Toggle "Clonar dados do pai" por produto (`cloneParentData`).
- **"Ja tenho minhas fotos"** (`ProductReview.ownImages` + `useOwnImages`): sobe fotos proprias, robo PULA (mesmo sem foto ainda), export usa elas. Toggle salvo (`/api/products/[id]/image-mode`); `ProductImagesSection` com toggle "Gerar com IA / Ja tenho minhas fotos". `ManualMlLinkPanel` tem toggle "fonte do texto" (manual / planilha).
- **Produto unico POR PROJETO**: `rowId` deixou de ser unico global -> `@@unique([projectId, rowId])`. Importar o mesmo produto em outro projeto cria registro independente (antes MOVIA e carregava dados de outro projeto).
- **Variacoes**: quando o pai NAO clona, as variacoes aparecem na fila e GERAM descricao herdando a fonte do pai (`buildProductCopyPrompt(..., inheritFrom)`); pai que clona -> so o pai aparece. Dashboard respeita a ordem da planilha (pai -> variacoes); filtro por imagem de IA; toggle clone com `router.refresh()`.
- **Grade de importacao**: atributo de variacao livre (nao comeca em "Cor", sempre deletavel); botao "preencher abaixo" por celula; colar coluna do Excel ja descia.
- **Integracoes** em Configuracoes (`components/IntegrationsPanel.tsx`): status + conectar Bling e ML por botao.
- **Bling por projeto (FEITO)**: cada projeto cadastra o PROPRIO app Bling (clientId/secret) e conecta, configurado num painel colapsavel NO DASHBOARD (e tambem em Configuracoes) - ver secao "Bling por projeto" abaixo.

## Contexto

Aplicacao Next.js/Prisma para curadoria, precificacao e cadastro de produtos usando dados do Mercado Livre, planilhas, extensao Chrome e revisao humana. Producao no EasyPanel, OAuth proprio do ML, **login** e **projetos por usuario**.

## Estado Atual (producao)

- **URL**: https://automatruth-automatruth.wflubn.easypanel.host
- **Infra**: EasyPanel no VPS 31.97.29.83, projeto `automatruth`, build via Dockerfile
- **GitHub**: https://github.com/FilipeSodreTruth/AUTOMATRUTH (branch `main`) - **ainda publico, tornar privado e pendencia**
- **Banco**: **Supabase (Postgres)** - projeto `automatruth` regiao sa-east-1, **ref `hdscprcplumxjfhbdnap`** (TROCOU em 2026-07-24/25 - o ref antigo `dhukxyfbtdnzjyakkexj` morreu, ver "DEPLOY PENDENTE" no topo; **confirmar que o EasyPanel ja foi atualizado pro ref novo**). Migrado de SQLite em 2026-06-13 porque o volume `/data` nao persistia e cada deploy "resetava" tudo. Agora o banco e externo: deploy nao encosta nos dados. Conexao via pooler (DATABASE_URL na 6543 com `pgbouncer=true`; DIRECT_URL na 5432 para migracoes). `prisma migrate deploy` roda no boot. O volume `/data` SQLite foi aposentado.
- **OAuth ML**: conta vendedora MEGAAR (user 3260845918), refresh automatico
- **App ML (DevCenter)**: ID no DevCenter (nao repetir aqui - ver EasyPanel)
- **Login**: middleware global; tudo exige sessao exceto `/login`, `/api/auth/login`, `/api/ml/oauth/callback` e os callbacks da extensao (token HMAC proprio na query, gerado pelo app logado em `/api/auth/extension-token`)

### Como publicar mudancas

```bash
npx tsc --noEmit                # validar antes
git add -A && git commit -m "..." && git push
# depois: EasyPanel -> servico automatruth -> Implantar
```

### Variaveis de ambiente (EasyPanel, aba Ambiente)

```env
# Banco Supabase (ref hdscprcplumxjfhbdnap - trocou em 2026-07-25, ver DEPLOY PENDENTE; senha precisa estar URL-encoded: # / ! ? viram %23 %2F %21 %3F):
DATABASE_URL=postgresql://postgres.hdscprcplumxjfhbdnap:<senha-encoded>@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true
DIRECT_URL=postgresql://postgres.hdscprcplumxjfhbdnap:<senha-encoded>@aws-1-sa-east-1.pooler.supabase.com:5432/postgres
APP_BASE_URL=https://automatruth-automatruth.wflubn.easypanel.host
ML_CLIENT_ID=...   # DevCenter do Mercado Livre
ML_CLIENT_SECRET=(DevCenter)
N8N_WEBHOOK_ML_LOOKUP_URL=https://n8n-n8n.wflubn.easypanel.host/webhook/ml-lookup
AI_API_KEY=... / AI_BASE_URL=https://openrouter.ai/api/v1 / AI_MODEL=google/gemini-3-flash-preview
BLING_CLIENT_ID=... / BLING_CLIENT_SECRET=...   # API v3 do Bling (OAuth)
# Supabase Storage (imagens geradas pela IA) - server-side, NUNCA expor no client:
SUPABASE_URL=https://hdscprcplumxjfhbdnap.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...   # Project Settings > API > service_role (secret)
# Login (OBRIGATORIOS):
AUTH_SECRET=...   # gerar com `openssl rand -hex 32` - NUNCA reusar um valor antigo
ADMIN_EMAIL=...   # email do primeiro admin (bootstrap no 1o login)
ADMIN_PASSWORD=...   # senha do primeiro admin (bootstrap no 1o login)
```

**Rotacao de segredos (2026-08-19)**: `AUTH_SECRET` e a senha admin apareceram em texto
puro numa versao anterior deste arquivo, ja publicada no repo publico no GitHub -
foram removidas daqui e precisam ser trocadas em producao (EasyPanel) o quanto antes,
independente de qualquer limpeza de historico do git (o valor exposto ja pode ter
sido copiado por qualquer um antes da remocao).

**ATENCAO CRITICA**: na ultima verificacao as 3 envs de login ainda NAO estavam salvas em producao - o login retornava "Nenhum usuario cadastrado". SEM elas ninguem entra apos o deploy. Primeiro login com ADMIN_EMAIL/ADMIN_PASSWORD cria o admin (role=admin) por bootstrap. Falta o usuario confirmar que salvou e validou o primeiro acesso.

## Sistema de Login e Usuarios

- `lib/auth.ts` (scrypt), `lib/auth-token.ts` (token HMAC via Web Crypto, funciona no middleware edge), `lib/session.ts` (`getSessionUser`, `isAdmin`).
- `middleware.ts`: cookie de sessao 30d; rotas publicas e de extensao tratadas a parte.
- Tela de login `/login`; botao Sair na sidebar; bootstrap do admin no primeiro login.
- **Gestao de acessos** em Configuracoes (so admin): criar usuario (email+senha+papel), trocar senha, alternar admin/operador. Tambem ha o script `npx tsx scripts/create-user.ts email "senha" "Nome"`.
- Papeis: `operador` ve so o que e dele; `admin` ve tudo.

## Projetos por usuario (implementado, fases 1/2/3/4/5/6)

Decisoes do Filipe: **projeto tem dono unico**; **precificacao e global mas cada usuario so ve as proprias rodadas** (admin ve todas).

- `lib/project-context.ts`: `getCurrentProject` (cookie `automatruth_project`), `ensureProjectAccess` (async: admin ve tudo, dono ve o seu, usuarios `cliente` da mesma `ClientAccount` compartilham projetos), `adoptLegacyProducts` (admin abrindo /projects adota produtos sem projeto para um projeto "Geral").
- Tela **Projetos** (`/projects`, primeiro item da sidebar): criar/abrir/arquivar/excluir + botao **Historico** por card; cards com contagens; admin ve de todos com dono identificado.
- **Tudo escopado pelo projeto aberto**: dashboard, lista de Produtos, pagina do produto, fila da extensao, "Gerar descricoes", "Baixar Bling". Sem projeto aberto -> redireciona para /projects; APIs respondem "Selecione um projeto".
- **Logs**: `ImportBatch` (cada importacao: quem/quando/origem/contagens/detalhe linha a linha), `ExportRecord` (cada Bling: copia do CSV salva em `/data/exports`).
- Precificacao: `PricingRun.userId`; paginas e filas filtram por usuario (admin ve tudo).
- **Fase 4 (2026-06-16, FEITA)**: tela de historico DENTRO do projeto - `/projects/[id]/history` (`components/ProjectHistory.tsx`), aberta pelo botao "Historico" no card. Duas abas: **Importacoes** (data/usuario/origem/contagens + detalhe linha a linha expansivel a partir do JSON `ImportBatch.detail`) e **Exportacoes** (data/usuario/arquivo/qtd + **re-download** do CSV via `GET /api/projects/[id]/history/export/[exportId]`, que le `ExportRecord.filePath`). API `GET /api/projects/[id]/history`. Tudo protegido por `ensureProjectAccess`.

## BUG CRITICO de perda de dados - CORRIGIDO (2026-06-16)

**Sintoma relatado**: "todos os produtos de um projeto sumiam do nada". **Causa-raiz**: o botao **"Resetar produtos"** do dashboard (`components/dashboard/WorkflowActions.tsx`) chamava `POST /api/curation/products/reset`, que fazia `prisma.productReview.deleteMany()` **SEM filtro de projeto e SEM checagem de auth** - ou seja, apagava os produtos de **TODOS os projetos de TODOS os usuarios** de uma vez. O texto do confirm ("Remover todos os produtos importados") fazia o operador achar que limpava so a propria fila. Evidencia no banco: 5 `ImportBatch` ficaram com `projectId=null` (so o `onDelete: SetNull` de um projeto apagado faz isso) e o projeto "Adelso Costa" tinha 0 produtos apesar de imports de 12 e 43 linhas.

**Correcao**: `reset/route.ts` agora exige sessao, exige projeto aberto e apaga **so o projeto atual** (`where: { projectId }`), idem `WebhookLog`. O confirm nomeia o projeto e avisa que os outros nao sao afetados. Os outros `deleteMany` do codigo foram auditados e ja eram escopados (relacao `candidates` do proprio produto, etc.). **Produtos ja perdidos nao tem recuperacao** (hard-delete, sem backup/trilha antes desta data).

## Trilha de auditoria (2026-06-16)

Criada para rastrear quem apaga/altera projetos (antes nao havia rastro de "quem fez o quê"). Tabela **`AuditLog`** (migracao `20260616150000_audit_log`, **ja aplicada em producao**): campos desnormalizados em texto (`actorEmail`, `targetName`) de proposito - a trilha sobrevive mesmo se o usuario/projeto for apagado depois, por isso **sem FK** (uma FK com SetNull apagaria o rastro). Helper `lib/audit.ts` (`logAudit`, nunca lanca - auditoria nao derruba a acao principal). Registra `project.delete`, `project.reset`, `project.archive`, `project.restore` (com quem/quando/quantos produtos). **Painel "Trilha de auditoria"** em Configuracoes (`components/AuditLogPanel.tsx`, so admin, ultimas 100). So captura acoes a partir de 2026-06-16 (quando a tabela passou a existir).

Script read-only `scripts/diag-projects.ts` reaudita o estado (projetos vivos, imports orfaos = projetos apagados, produtos por projeto).

## Curadoria / pagina do produto

- **Confirmar produto em 1 clique** (sem modal; `DecisionModal.tsx` foi removido): vincula candidato, `useTechnicalMl: "sim"`, e busca a descricao via API ML se nao houver fonte (`lib/ml-description.ts`: anuncio -> short_description do catalogo -> anuncio vencedor). Removidos "Apoio visual", "Uso parcial", "Abrir catalogo". Candidato em uso nao mostra Confirmar/Ignorar.
- **Painel verde "Anuncio em uso no cadastro"**: foto/titulo/origem/link do vinculado + origem da descricao.
- **Confirmar/salvar fonte permanece na pagina** (nao pula mais para o proximo).
- **Painel "Descricao do produto"** (`components/ProductAiPanel.tsx`): "Gerar descricao" + "Ver/editar texto". O modal de edicao tem **3 colunas** (2026-06-14): planilha (esq) | descricao criada/editor (meio) | dados do anuncio usados (dir), cada uma com scroll proprio. A coluna da direita ("Dados do anuncio - fonte da IA") mostra so o que de fato foi pra IA conforme `useTechnicalMl` (sim=ficha completa, parcial=8, senao nenhuma) - espelha `lib/ai-copy`; deixa flagrar conflito (ex.: cor do anuncio != planilha, que a IA NAO deve copiar).
- **Painel "Variacoes deste produto"** (`components/ProductVariationsPanel.tsx`, coluna esquerda): so aparece em produto pai; lista cor/atributo + SKU + estoque de cada variacao (carregadas por `parentSku == pai.sku`). Curadoria e feita so no pai.
- **Layout (2026-06-14)**: coluna esquerda = **barra fixa (sticky) com scroll proprio** (so a planilha + variacoes), pra conferir contra os candidatos sem subir a tela. `ScoreSafetyPanel` e `StatusTimeline` sairam da esquerda e foram pro fim da coluna direita.
- **Navegacao (2026-06-14)**: botoes **Anterior / Proximo** andam pela lista por indice (volta e avanca, antes so ia pra frente) + **StatusBadge** do produto. A acao de revisao ("Pular produto" se pendente, "Proximo pendente" se ja trabalhado) continua.
- **Deduplicacao de candidatos (2026-06-14)**: o mesmo anuncio (mesmo MLB) era achado por varios caminhos (link/catalogo, GTIN, nome) e virava cards repetidos, todos "Do seu link". Agora a pagina agrupa por `mlItemId/mlProductId` e mostra um card por anuncio (mantem o vinculado, senao o de maior score). So na exibicao - o banco mantem todos.

## Geracao de descricao (IA) - `lib/ai-copy.ts`

- **Modelo**: `AI_MODEL=google/gemini-3-flash-preview` via OpenRouter (default no codigo tambem). Escolhido em A/B (jun/2026) contra Claude Haiku 4.5, Gemini 2.5 Flash e DeepSeek V4 Flash: **DeepSeek descartado** (25s, estoura o timeout de 25s, nao gera titulo); **Haiku** escreve muito bem mas **inventava conteudo de embalagem e estatisticas** (risco de anuncio errado); **Gemini 3 Flash** respeitou as travas ("1 unidade do produto", nao inventar), persuasivo e rapido (~3,5s). Trocar e so mudar `AI_MODEL` no EasyPanel.
- **Prompt focado em venda, generico p/ qualquer nicho**: apresenta o produto, explica como funciona/usa, traduz caracteristica em beneficio, **aproveita os diferenciais do nome e do texto-fonte**, antecipa/remove a objecao mais provavel e convence a comprar - **sem inventar**, priorizando a planilha, sem promessa absoluta/emoji/hype. Formato fixo mantido (descricao geral >=4 frases -> Ficha Tecnica -> Conteudo da Embalagem -> Modo de Uso). `temperature=0.3`, `max_tokens=900`.
- **Pai cita as variacoes**: `buildProductCopyPrompt` recebe `variations[]`; em produto pai, instrui citar as opcoes (cores) na descricao geral. `generate-ai` (`app/api/n8n/products/[id]/generate-ai`) e `generate-all` carregam as variacoes por `parentSku`. Helpers em `lib/variation-display.ts`.
- **Nao envia URLs pra IA (2026-06-14)**: o JSON da planilha mandado no prompt remove `LinkAnuncio`/`product_link` e qualquer valor que seja URL. A IA minerava o slug da URL e inventava "Modelo"/codigo dele (ex.: `sl0236d` -> `SLO236D`, 0 virou O). O vinculo com o anuncio vem do candidato, nao da URL.

## Integracao Bling (API v3) - `lib/bling-client.ts`

- OAuth 2.0 (start/callback/status em `app/api/bling/oauth/*` e `app/api/bling/status`), token em `BlingCredential` (Supabase), refresh automatico. Espelha o `meli-client`. `blingFetch` para chamar a API. Redirect: `{APP_BASE_URL}/api/bling/oauth/callback`. Conectar em `/api/bling/oauth/start`.
- **Fluxo INVERSO (importar do Bling pro AutomaTruth) - `lib/bling-import.ts`, implementado 2026-07-24/25.** Ver secao de sessao dedicada logo no topo do arquivo (3 bugs reais de mapeamento de campo do Bling documentados la - relationType null, peso/dimensoes faltando, e principalmente **custo fica em `fornecedor.precoCusto`, nao em `precoCusto` da raiz**). Botao "Importar do Bling" em `/bling`.
- **ACHADO IMPORTANTE sobre imagens (2026-06-13):** a API v3 do Bling **so aceita imagem por URL externa** (`midia.imagens.externas[].link`) - confirmado na lib oficial e em teste ao vivo (externas/internas com link e internas com base64 retornam 200 mas NAO salvam). **Subir arquivo via API nao existe** (so pela tela). E imagem por URL exige a conta em modo "URLs de imagem" (parametro global que desativa upload de arquivo dos outros produtos) - o que o cliente NAO quer.
- **Decisao de canal de imagem adiada.** Opcoes: (a) Bling em modo URL hospedando tudo no Supabase; (b) **Olist Tiny** - doc indica que aceita imagem como anexo/arquivo via API v3 (a investigar no Swagger/conta); (c) empurrar foto direto no ML (risco de conflito com sync do Bling). Tiny e o mais promissor para arquivo via API.
- Conta Bling antiga foi inativada; rodando com conta nova (credenciais no EasyPanel/.env).

### Bling POR PROJETO (2026-06-20)

- **Cada projeto cadastra o PROPRIO app Bling** (clientId/secret) e conecta via OAuth - nao usa mais o `BlingCredential` global nem as envs `BLING_CLIENT_ID/SECRET`.
- Modelo `ProjectBlingApp` (migration `20260620180000`, aplicada em prod): `projectId @unique`, `clientId`, `clientSecret`, tokens (`accessToken/refreshToken/expiresAt/scope`) nullable ate conectar. Relacao `Project.blingApp`.
- `lib/bling-client.ts` reescrito: funcoes recebem `projectId`. `getProjectBlingApp`, `saveProjectBlingApp`, `buildBlingAuthorizationUrl(clientId, state=projectId)`, `exchangeBlingAuthorizationCode(code, projectId)`, `getBlingConnectionStatus(projectId)`, `getBlingAccessToken(projectId)`, `blingFetch(path, opts, projectId)`. Refresh single-flight por projeto (Map). `bling-products.ts` e o export `bling-api` passam `project.id`.
- Rotas (aceitam `?projectId=` / `body.projectId` para agir num projeto especifico, senao usam o atual; checagem via `resolveAccessibleProject(user, id)` em `lib/project-context.ts`): `GET /api/bling/oauth/start` (redirect com clientId + state=projectId), `GET /api/bling/oauth/callback` (le state=projectId, troca e salva no projeto - rota publica no middleware), `GET /api/bling/status`, `POST/DELETE /api/bling/app` (salva clientId/secret; DELETE desconecta ou `?remove=1`).
- UI: `components/BlingProjectPanel.tsx` (prop opcional `projectId`; sem ela usa o projeto atual) - instrucoes (criar app em developer.bling.com.br, redirect URI = `{origin}/api/bling/oauth/callback`), campos Client ID/Secret, Salvar, Conectar/Reconectar, Desconectar, status. Aparece em 3 lugares: **(1)** painel colapsavel no DASHBOARD (`collapsible`), **(2)** card a card na tela de **Projetos** (`ProjectsBoard` -> botao "Bling" abre um modal com `projectId` daquele card, sem precisar abrir o projeto), **(3)** Configuracoes. `IntegrationsPanel` ficou so com o ML.
- O `BlingCredential` global antigo continua no schema (legado/sem uso). O redirect URI e o mesmo para todos os apps; o `state` identifica o projeto.

### Exportacao DIRETA pro Bling via API (2026-06-18)

- **Objetivo**: cadastrar produtos direto no Bling pela API (criar/atualizar), sem CSV, **com as fotos aprovadas**. O CSV continua existindo (decisao do Filipe: manter os dois).
- `lib/bling-api-export.ts`: `buildBlingProductPayload(parent, variations[])` monta o corpo de `POST/PUT /produtos` (tipo "P", situacao "A", formato "S" ou "V" com `variacoes[]`), reutilizando o mapeamento do CSV (peso, dimensoes, ncm em `tributacao.ncm`, gtin, marca, descricao em `descricaoComplementar`). `approvedImageLinks(images)` -> `midia.imagens.externas[].link` so com slots **aprovados** (capa = fundo branco).
- `lib/bling-products.ts`: `findBlingProductIdByCode` (GET /produtos?codigo), `upsertBlingProduct(payload, mode)` (mode `update` = atualiza se SKU existe / cria se nao; tambem `skip`/`create`), `setBlingStock` (best-effort via GET /depositos + POST /estoques operacao "B"; estoque do pai).
- `app/api/export/bling-api/route.ts`: GET = `{connected, products[]}` exportaveis do projeto; POST `{productId, mode}` exporta UM (pai + variacoes), POST `{finalize, applied}` grava `ExportRecord`. Client-driven (1 produto por request) para nao estourar o limite do Bling nem o timeout.
- `components/BlingApiExportButton.tsx` (dashboard): checa conexao (se off, mostra "Conectar Bling" -> `/api/bling/oauth/start`); botao "Enviar direto pro Bling (N)" com progresso (criado/atualizado/pulado/erro) e lista de erros. Mantem o "Baixar Bling" (CSV).
- **CAVEAT das fotos (ver achado de 2026-06-13 acima)**: o payload manda `midia.imagens.externas` (URLs do Supabase), mas o Bling so SALVA imagem por URL se a conta estiver no modo "URLs de imagem". Sem esse modo, a criacao/atualizacao do produto funciona e os DADOS entram, mas as imagens nao sao salvas (retorna 200 sem erro). Decisao do modo de imagem ainda pendente com o cliente.
## IA geradora de imagens (Codex) - IMPLEMENTADO (2026-06-13)

Objetivo: gerar fotos de marketplace **em lote**, usando a assinatura ChatGPT/Codex do cliente (sem custo por imagem), nao API paga. **Validado ao vivo** (gerou as 4 imagens fieis ao produto: fone TWS e ar-condicionado Agratto) e funcionando ponta a ponta: confirmar anuncio -> robo gera -> Storage -> galeria.

**Arquitetura (decidida e construida):**
- **Robo roda na maquina do cliente** (Codex CLI logado), NAO no servidor (login headless instavel, IP datacenter toma bloqueio, risco ToS). Hoje no notebook; alvo e um Mac mini sempre ligado.
- Codex CLI **0.137.0**: `image_gen` (gpt-image) headless. **Atencao de versao:** `--full-auto` saiu; usar `--dangerously-bypass-approvals-and-sandbox`. E `--image` e **variadico** (engole o prompt) -> o prompt vai pelo **stdin**. Salva PNG em `~/.codex/generated_images/<uuid>/`.

**As 4 imagens (conjunto por produto)** - prompts em `scripts/codex-image-lib.mjs` (fonte unica): `1-fundo-branco`, `2-especificacoes` (so dados reais), `3-avaliacoes` (sem rostos), `4-ambientada`. Travas de fidelidade (nao mudar cor/rotulo/embalagem, nao inventar) + regras gerais (1:1, sem preco/selo, sem montagem). **Prompts enriquecidos (2026-06-18)** com o material de criativos do cliente (arquivos `.md` de referencia em `scripts/`: `prompt.md`, `modelos-json.md`, `arquivo-5-direcao-de-cena.md`, `arquivo-6-copy-visual.md`, categorias/checklist/personas): por imagem agora tem ocupacao no quadro (60-80/40-60/30-50/30-60%), angulo/lente (3/4 frontal, 50mm, nunca worm/top-down), iluminacao especifica, profundidade de campo, escala real (img 4) e regras de copy (headline <=8 palavras de beneficio, 3-5 specs reais, avaliacoes genericas sem rosto). Novos blocos compartilhados `FORBIDDEN_COPY` (preco/oferta/promessas) e instrucao de deduzir categoria/beneficio/persona antes de compor. O prompt.md descreve o agente CONVERSACIONAL (GPT) com aprovacao por etapa; o robo do app e automatico (1 imagem por chamada), entao a inteligencia foi portada pro `codex-image-lib.mjs`. **Template premium (2026-06-18)**: comparado ao GPT do cliente, o Codex saiu minimalista demais. Bloco `BRAND_STYLE` (so nas imagens com grafismo - flag `withGraphics`) + `COPY_HINT_SPECS`/`COPY_HINT_REVIEWS` agora prescrevem o template: cor de destaque da MARCA usada consistente (icones/headline/avatar/selo), headline em DUAS cores, icones de linha duotone; img 2 = 2 colunas (5-7 itens com icone+titulo+descricao a esq, produto a dir, faixa de beneficios embaixo); img 3 = cards de avaliacao EMPILHADOS com circulo de avatar+iniciais + 5 estrelas cheias + selo verde "Compra verificada" + faixa de 4 beneficios embaixo. Produto = foto fotorrealista, resto = design de infografico. Referencias visuais do cliente: ver imagens em `criativos/` e `generated_images/` (Agratto). **Usa o material REAL do cliente (2026-06-18)**: `codex-image-lib.mjs` LE os `.md` de `scripts/` em runtime e injeta no prompt do Codex - NAO e mais parafrase minha. (a) `loadJsonModels` embute o MODELO JSON EXATO por imagem (`modelos-json.md`); (b) `KNOWLEDGE` carrega a BASE DE CONHECIMENTO (`arquivo-8-analise-estrategica`, `categorias-visuais`, `arquivo-5-direcao-de-cena`, `arquivo-7-casos-especiais`, `personas-e-objecoes`) + `COPY_KNOWLEDGE` (`arquivo-6-copy-visual` + `checklist-qualidade`) nas imagens com texto. O agente LE a base e DECIDE a direcao de arte POR PRODUTO (a base e condicional - nao forca estilo de brinquedo em produto serio). Prompt ~8-11k tokens/imagem (base inclusa). Por isso os .md PRECISAM estar em `scripts/` no PC do robo (versionados). Antes era a minha parafrase condensada - por isso saia diferente do GPT. Os `.md` precisam estar em `scripts/` no PC do robo (estao versionados; `git pull` traz). Limitacao restante: o GPT e conversacional (analisa + itera com aprovacao por etapa); o robo da 1 tiro por imagem, entao pode haver diferenca residual mesmo com o mesmo material.

**Custo de token + qualidade (2026-06-18):** o robo gastava ~600k tokens em 4 imagens. Diagnostico (token entrada/saida por imagem) mostrou que o custo e quase TODO de ENTRADA (ex.: 124k = 122k entrada / 2,5k saida) - a geracao de imagem em si e barata. CAUSA: o `codex exec` rodava DENTRO do repo, carregava o contexto do projeto (AGENTS.md/arquivos) e ficava explorando + rodando shell (mkdir/cp/ls/file) em varios turnos, reenviando o contexto a cada turno. FIX em `runCodexImage`: (1) roda numa PASTA TEMPORARIA VAZIA (`mkdtempSync`, com `--image` em caminho absoluto) - sem repo pra carregar/explorar; (2) prompt proibe shell ("chame $imagegen UMA vez e PARE, nao rode comandos"); (3) `-c model_reasoning_effort="low"` + `model_reasoning_summary="none"` (env `CODEX_REASONING`). Deve derrubar a entrada de ~122k pra ~poucos k (so a foto de referencia + prompt). Qualidade: `BRAND_STYLE` reforcado (fundo TEMATICO por categoria com texto em paineis legiveis, headline display bold em duas cores, beneficios em CARDS arredondados com icone colorido, produto + CAIXA juntos, badges de idade/ribbon) + novo `CATEGORY_AMBIANCE` (resumo de `categorias-visuais.md`, aplicado nas imagens 2/3/4). Referencias do nivel-alvo: criativos Giramille (infografico com fundo tematico, cards de beneficio, selo 3+). Mesmo assim, 1-shot pode nao igualar layout de agencia - calibrar prompt por categoria se precisar.

**Scripts (`scripts/`, rodam no PC do cliente):**
- `codex-image-lib.mjs`: prompts das 4 + `runCodexImage` (chama o Codex, acha o PNG novo).
- `codex-image-prototype.mjs`: teste manual a partir de uma foto local (`--image ref.png --title --desc`). Salva em `./codex-output`.
- `codex-image-robot.mjs`: o robo de verdade. Pega `/api/images/pending`, baixa a foto de referencia, gera os slots faltantes, faz POST em `/api/images/upload`. **Modo vigia**: `--watch [--interval 30]` fica rodando e pega sozinho o que for confirmado. Tem retry-cap por slot e trata 401.
- `setup-storage-bucket.mjs`: cria o bucket `product-images` (rodar 1x local).

**App (`app/api/images/*`, auth por token scope "robot" - userId+projectId, 30 dias):**
- `robot-token` (sessao): gera o token amarrado ao **projeto aberto** (o `projectName` volta na resposta pra confirmar).
- `pending`: produtos do projeto com **anuncio vinculado + foto** e **algum dos 4 slots faltando** (rejeitado conta como faltando -> regera; `generating` recente < 10min segura o slot, abandonado libera). Devolve `slots` faltantes.
- `claim`: o robo reivindica um slot ANTES de gerar (cria `ProductImage` com status `generating`); a constraint unica garante atomicidade -> **trava anti-duplicacao** para dois robos no mesmo projeto.
- `upload`: recebe o PNG base64 + tokens + rate_limits -> Supabase Storage (`{projectId}/{productId}/{slot}.png`) -> upsert em `ProductImage` (status `pending_review`, `tokensTotal/Input/Output`) + upsert do snapshot `CodexUsage` (por usuario).
- `products/[id]/images` (sessao): GET lista + PATCH aprova/rejeita um slot (com checagem de acesso ao projeto).

**Multi-usuario:** funciona com varias pessoas, cada uma rodando o robo no proprio PC com a conta Codex dela. Projetos diferentes nao colidem; mesmo projeto usa a trava `claim`. O snapshot de limites e **por usuario** (`CodexUsage.id = userId`), entao cada um ve os limites da propria conta. **Guia completo de onboarding: `ROBO-IMAGENS.md`.**

**Uso/custo (`/usage`, item "Uso (Codex)" na sidebar):** barras das janelas de limite (5h e semanal) do usuario logado + total de imagens/tokens + consumo por projeto e por produto (top 30; escopado: admin ve tudo). Relatorio no terminal: `scripts/codex-usage-report.mjs` (le `~/.codex/sessions`).

**Storage:** `lib/supabase-storage.ts` (via fetch, sem SDK). Bucket **publico** `product-images` (criado). Envs `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`.

**Galeria de revisao** (`components/ProductImagesPanel.tsx`, na pagina do produto): grade dos 4 slots com thumbnail, status (aguardando/aprovada/rejeitada) e Aprovar/Rejeitar. **Rejeitar devolve o slot pra fila do robo** (regera no proximo ciclo). **Auto-refresh 30s** (poll do `GET /api/products/[id]/images` ate completar) + botao "Atualizar" + **"Baixar todas (.zip)"** (jszip, pasta com o nome do produto) - tudo sem recarregar a pagina.

**Foto manual p/ produto SEM anuncio ML (2026-06-18)**: campo `ProductReview.manualPhotoUrl` (migracao `20260618170000_manual_photo`, aplicada). Painel `components/ProductReferencePhotoPanel.tsx` (aparece na pagina do produto quando NAO ha candidato vinculado): envia foto (upload -> Supabase via `uploadImage`, path `{projectId}/{productId}/reference.ext`) OU cola um link de foto -> `POST /api/products/[id]/reference-photo` (DELETE remove). O `/api/images/pending` usa `manualPhotoUrl` como `refImageUrl` quando nao ha anuncio vinculado, entao o robo gera as 4 imagens mesmo sem ML (ainda exige descricao gerada). Resolve o caso "produto que nao existe no ML".

**Fluxo "confirmar ja gera"** (modo escolhido pelo cliente): confirmar o anuncio na curadoria ja coloca o produto na fila (`/pending`); o robo em `--watch` no PC pega em ~30s e gera as 4; a galeria mostra "aguardando revisao". Sem botao extra: confirmar = enfileirar.

**Entrega final no ERP** ainda depende da decisao de canal (Bling URL vs Tiny arquivo). As imagens ja tem URL publica no Supabase (serve pro modo Bling-URL). Prompt base antigo segue em `components/ProductPhotoGptButton.tsx`.

## Precos ML a partir da planilha de curadoria (2026-06-18)

Unifica precificacao com a curadoria: a MESMA planilha base (a da descricao) ganha uma coluna **`Custo`** e o app gera o **Preco ML** de cada produto, exportando uma planilha com a coluna nova. NAO precisa mais da planilha de precificacao separada (o peso pra tabela de envio ja vem da curadoria - `PesoBruto`/dimensoes).
- **Schema** (`ProductReview`): `mlSuggestedPrice`, `mlCompetitorAverage`, `mlShippingCost`, `mlFeePercent`, `mlPricedAt` (migracao `20260618130000_ml_pricing_fields`, aplicada).
- **Botao "Gerar precos ML"** no dashboard (`components/MlPricingPanel.tsx`) com config margem%/imposto%/reputacao -> `POST /api/projects/[id]/generate-ml-prices`: roda `calculatePricingForRow` em TODOS os produtos do projeto (nao-variacao, nao-proibido) que tenham `Custo` na planilha; monta a linha com nome/sku/gtin/preco + peso (`PesoBruto` kg->g) + categoria do candidato casado; grava os campos ml*. Custo lido de `Custo`/`Custo (R$)`/`Custo do produto`/`Preco de Custo` no `rawSpreadsheetData`. Concorrencia 4. Sempre gera o preco (custo+margem+comissao+envio); quando ha concorrentes, grava tambem a media de mercado.
- **"Baixar planilha com Preco ML"** -> `GET /api/projects/[id]/price-sheet`: CSV (`;`, BOM, decimal virgula) = colunas base da planilha (uniao das chaves do `rawSpreadsheetData`) + `Preco ML` / `Preco medio mercado` / `Custo de envio ML` / `Comissao ML %`.
- Validado: aquecedor (peso 1,69kg da planilha, custo R$90) -> Preco ML R$161,81, envio R$21,65, mercado R$253,44, comissao 11%.
- **Custo NAO vaza pra IA**: `ai-copy` passou a excluir do prompt as colunas de custo/margem (`Custo`, `Custo (R$)`, `Margem`, `Imposto %`, `Custo frete gratis`...) - a IA de descricao nao ve nem cita custo.
- **FUTURO**: seletor de reputacao no painel do produto (`MarketIntelPanel`) - hoje fixo em "verde" la (no dashboard de precos ja e configuravel). Avaliar tambem CEP/regiao se um dia voltar a usar frete real.
- **ATUALIZADO 2026-07-24/25**: a descricao acima ("grava os campos ml*") ficou parcialmente desatualizada - a rota agora TAMBEM cria `PricingRun`/`PricingProductResult`/`PricingCompetitor` (revisao de concorrentes) e usa uma escada de prioridade pra achar concorrentes mais confiavel. Ver secao de sessao dedicada no topo do arquivo ("Precificacao por projeto: confiabilidade de concorrentes").

## Inteligencia de mercado (API ML direta) - 2026-06-17

**REMOVIDOS da pagina do produto (2026-06-18)**: os paineis "Inteligencia de mercado" (`MarketIntelPanel`) e "SEO do titulo" (`SeoTitlePanel`) sairam da pagina do produto (`app/products/[id]/page.tsx`) - davam resultado ruim em varios produtos (ex.: custo de envio "180 kg" num champignon 100g por peso cubado errado; buscas de "sardinha" em categoria errada). Os componentes e endpoints (`/api/products/[id]/market` e `/seo`) continuam no codigo (so nao sao renderizados) - reavaliar antes de reativar. O dashboard de precos (`MlPricingPanel`) e a precificacao em lote NAO foram afetados.

Com o OAuth do ML conectado (ver pendencia 6), a pagina do produto ganhou o painel **"Inteligencia de mercado"** (`components/MarketIntelPanel.tsx`, client, lazy-fetch de `GET /api/products/[id]/market`), que aparece quando ha candidato casado. Helper `lib/ml-market.ts`:
- **Preco de concorrentes** (`products/{id}/items` do `mlProductId` do candidato): menor/mediana/maior preco, nº de anuncios, quantos com frete gratis, e compara com o preco da planilha (acima/na/abaixo da mediana). E a forma legitima de ver concorrencia SEM `/sites/MLB/search` (que da 403).
- **Comissao + valor a receber, CLASSICO e PREMIUM (2026-06-17)**: `/sites/MLB/listing_prices` com `categoryId`+preco, chamado pros DOIS tipos (`gold_special` e `gold_pro`). O `sale_fee_amount` ja e a comissao TOTAL (percentual + custo fixo residual de itens muito baratos; confirmado: R$12 -> 13%*12 + R$5,99). **Custo de envio** (NAO "frete" - distincao importante): "frete" e o que o COMPRADOR paga; "custo de envio" e o que o VENDEDOR paga quando da frete gratis. **O custo de envio segue a TABELA oficial do ML** (`lib/shipping-tables.ts` -> `lookupShippingCost(pesoKg, preco, reputacao)`), por **peso x faixa de preco x reputacao** (verde/amarela/laranja-vermelha; fontes ajuda/40547,40545,40538). **NAO e frete por CEP** - nao usa `shipping_options` (isso e o frete do COMPRADOR). O painel pega o peso da planilha (`PesoBruto`/dimensoes, peso cubado AxLxC/6000) e aplica a tabela (reputacao verde por padrao). Campo EDITAVEL. (Tentativa anterior com `shipping_options`/`list_cost`/CEP foi DESCARTADA - era frete, conceito errado.) **Regra dos R$79** (`FREE_SHIPPING_THRESHOLD`): preco >= 79 -> frete gratis OBRIGATORIO (sempre desconta o frete); < 79 -> checkbox "Oferecer frete gratis?" (opcional). `valor a receber = preco - comissao - (frete se aplicavel)`. UI deixa o vendedor ajustar o custo do frete (confirmar no Seller Center). **Pesquisa de base**: ML reformulou tarifas em 02/03/2026 (custo fixo < R$79 virou custo operacional variavel por peso/dimensao, NAO exposto na API; comissao Classico ~10-14% / Premium ~15-19% por categoria; frete gratis obrigatorio >= R$79; desconto de frete por reputacao verde ~50-70%).
- O `categoryId` vem do `domain_discovery` salvo no candidato (catalogo nao expoe category_id no `/products/{id}`). Validado ao vivo (ex.: aquecedor Ventisol - 16 concorrentes, comissao 11%).
- **Atributos obrigatorios: removido (2026-06-17)** - pro fluxo de catalogo+Bling o anuncio herda os atributos do catalogo, entao o bloco dava sempre verde e virava ruido. O helper `fetchRequiredAttributes` foi removido; `/categories/{id}/attributes` continua disponivel via `meliFetch` se um dia for util (ex.: produtos sem catalogo).

## Ranking de mais vendidos (API ML direta) - 2026-06-17

Reconstruido pra rodar direto na API do ML (antes era 100% n8n). `lib/ml-ranking.ts` (`searchBestsellers`): nicho -> `domain_discovery` (categoria) -> `highlights/MLB/category/{categoryId}` (top mais vendidos por categoria, com posicao) -> resolve cada via `/products/{id}` (nome/marca/foto/permalink) + `/products/{id}/items` (faixa de preco real: min/mediana/max + nº de anuncios). `POST /api/ranking/search` (exige login) executa e salva em `RankingResult` (historico/cache). `highlights` traz id de PRODUTO de catalogo (resolve em `/products/{id}`, nao `/items/{id}`). `/sites/MLB/search` continua 403 - nao usamos. Botao **"Copiar referencia"** no card (era "Usar como referencia" sem acao): copia "nome | marca | mediana R$X (min-max) | permalink" pro clipboard. Rotas n8n de ranking (`app/api/n8n/ranking/*`) REMOVIDAS. Validado ao vivo (~6,5s p/ 8 itens; UI avisa que demora alguns segundos). **Anuncios por produto (2026-06-17)**: cada item guarda `listings[]` (ate 8 anuncios reais do `/products/{id}/items`: preco, frete gratis, tipo, link). Link do anuncio e MONTADO pelo `item_id` (`produto.mercadolivre.com.br/MLB-XXXX`) porque `/items/{id}` de outro vendedor da 403 e o `/products/{id}/items` nao traz `permalink` nem titulo. Card tem expander **"Ver N anuncios"**. **Tipos de highlight tratados**: `PRODUCT` (resolve `/products/{id}` + competidores) e `USER_PRODUCT` (resolve `/user-products/{id}` - nome/foto; so tem preco/anuncios se tiver `catalog_product_id`); `ITEM` e ignorado (403). Antes so `PRODUCT` era tratado, entao nichos cujo highlight e USER_PRODUCT (ex.: "aquecedor") vinham vazios. **`kind` no item (2026-06-17)**: `catalog` (PRODUCT ou USER_PRODUCT com `catalog_product_id`) tem preco/concorrentes/anuncios; `seller` (USER_PRODUCT sem catalogo) so tem nome/foto - a API NAO expoe preco/concorrentes/permalink desse tipo. Por isso alguns cards do ranking aparecem "Sem preco" e sem "Ver anuncios" mesmo com foto+titulo (nao e bug). O card rotula esses como "Produto de vendedor (sem catalogo)" e troca "Ver no ML" por **"Buscar no ML"** (link de busca `lista.mercadolivre.com.br/{nome}`). **Buscador de oportunidades (2026-06-17)**: cada `RankingItem` guarda `categoryId`; o card tem botao **"Quanto sobra? (taxas do ML)"** -> `POST /api/ranking/opportunity` ({categoryId, price: priceMedian, itemIds}) -> comissao dos 2 tipos + custo de envio (so desconta se preco >= R$79) -> mostra quanto SOBRA depois das taxas (espaco p/ custo+lucro) em Classico e Premium + nº de concorrentes. Vira ferramenta de sourcing. Sob demanda por card. Ex.: fone #1 mercado R$34,20, sobra R$29,75 classico.

## Limpeza de codigo morto (precificacao) - 2026-06-17

Removidos orfaos confirmados: `components/PricingSearch.tsx` e `components/PricingCompetitorCard.tsx` (nunca importados), `app/api/n8n/pricing/search` (so o PricingSearch chamava), funcao duplicada `uniqueCatalogProducts` em `lib/pricing-engine.ts` (a usada e `uniqueCatalogProductsFromResponses`), e o campo "Webhook de ranking" em Configuracoes (ranking nao usa mais n8n). **MANTIDOS de proposito**: o fallback n8n do pricing-engine (`pricingWebhookUrl`/`N8N_WEBHOOK_PRICING_URL` em `pricing/process` - e fallback legitimo, igual ao do lookup) e a tabela `PricingAnalysis` + `app/api/n8n/pricing/import` (orfaos mas inofensivos; dropar a tabela exigiria migracao).

## Precificacao - visualizacao em cards (2026-06-17)

A tabela larga de 13 colunas (scroll horizontal, `min-w-1260px`, revisao de concorrente embutida em cada linha) era poluida. Trocada por **cards por produto** (`components/PricingResultCard.tsx`, grid 2 colunas): cabecalho + selo de status (competitivo/acima/sem concorrente/erro), fluxo **Custo -> Sugerido -> Voce recebe** (liquido = sugerido - taxa - custo fixo - envio; margem alvo), barra de mercado (min-mediana-max com marcador do seu preco) e expander "ver mais" (preco atual, taxa ML, custo de envio, nº concorrentes + `PricingCompetitorReview`). Cards de resumo enxugados de 6 -> 4 (tirou "Media concorrente" e "Status"). **Fix (2026-06-17)**: "Voce recebe" contava o custo fixo DUAS vezes (o `marketplaceFeeAmount` do engine ja inclui o fixo, e o card subtraia `fixedFeeAmount` de novo) - corrigido p/ `suggested - marketplaceFeeAmount - shipping`. **Custo de envio no engine = TABELA oficial** (`lookupShippingCost`, peso x preco x reputacao), aplicada quando preco >= R$79 (frete gratis obrigatorio). **NAO e shipping_options/CEP** (uma tentativa com `fetchRealShippingCost`/`shipping_options` foi feita e REVERTIDA - era frete do comprador, conceito errado). **Precisa do PESO**: vem da coluna `Peso (g)` da planilha de precificacao OU do "Peso padrao (g)" do form; SEM peso -> envio 0 (a tabela nao roda). < R$79 -> 0 (frete nao obrigatorio). O envio entra no numerador da formula do preco sugerido, entao a margem se mantem depois do envio. Validado: peso 2kg, R$215, margem 20% -> envio R$21,65 (valor exato da tabela verde), sugerido R$176,30. **Importante**: pra precificacao mostrar o custo de envio, a planilha precisa ter peso (a maioria das planilhas de teste nao tinha -> aparecia R$0 nos >= R$79).

## Historico de precos (view) - 2026-06-17

`TrackedProduct`/`PriceSnapshot` ja eram gravados a cada rodada de precificacao (`savePriceSnapshots` em `app/api/pricing/process`), mas eram write-only (ninguem via). Agora ha tela: `GET /api/pricing/history` agrega os snapshots por DIA (min/mediana/nº de anuncios) por produto rastreado; `components/PriceHistoryView.tsx` (lazy-fetch) mostra cada produto com mini-sparkline da mediana + variacao % (primeira vs ultima captura); pagina `/precificacao/historico` (link "Historico de precos" no topo de /precificacao). Estava zerado quando feito (ninguem rodou precificacao recente) - popula conforme as rodadas acontecem.

## SEO do titulo (API ML direta) - 2026-06-17

Painel **"SEO do titulo"** na pagina do produto (`components/SeoTitlePanel.tsx`, lazy-fetch de `GET /api/products/[id]/seo`), aparece em produto casado. Usa `trends/MLB/{categoryId}` (buscas em alta da categoria - ex. fones: "fone bluetooth iphone", "qcy t13", "fone xiaomi") via `fetchCategoryTrends` + atributos-chave do candidato (BRAND/MODEL/COLOR/VOLTAGE...). Marca quais termos/atributos o titulo atual (ultima geracao IA, ou nome original) JA cobre (verde) e sugere os que faltam (sem repetir, <=60 chars). Matching com normalizacao (lowercase + tira acentos). Ideia futura: alimentar a geracao de titulo da IA (`lib/ai-copy`) com os trends pra ja sair otimizado.

## Dashboard

- Cores de status por etapa (ambar=pendente, azul=fonte definida, violeta=texto gerado, verde=finalizado, vermelho=problema/proibido).
- Coluna **Confianca** (substituiu Score) com motivo no hover (score + conflitos de marca/GTIN). "Baixa confianca" = score<65 OU conflito.
- **Ordenacao por status** clicando no cabecalho Status (confirmado -> texto gerado -> ML pulado -> pendente; clique inverte).
- **Filtro de status estilo Notion (2026-06-14)**: um funil no cabecalho Status abre um mini dropdown com checkbox de cada status presente (+ contagem); desmarcar esconde aquele status da lista; "Todos" limpa. Convive com a ordenacao. So no grid do dashboard (`DashboardProductGrid`), nao na aba `/products` ainda.
- **Banner vermelho de produtos proibidos** no topo.
- **Variacoes nao aparecem na fila de curadoria** (`where: relationType != "variation"`): a revisao e feita so no pai. A pagina `/products` ainda lista variacoes (tem aba de filtro propria).

## Extensao Chrome v2.0.0 — "Truth Capture" (`tools/ml-pricing-extension/`)

- **A partir da v2.0.0 roda em QUALQUER site** (`content_scripts` em `http://*/*` + `https://*/*`, antes so ML). Fica inerte em paginas comuns: so renderiza UI quando ha lote (`truthBatchState`) ou captura (`truthCaptureTarget`) armados no `chrome.storage`. Permissao continua so `storage`.
- **NOVO — Captura universal de qualquer site** (produto SEM anuncio no ML): na pagina do produto, painel "Buscar fontes do produto" → botao "Capturar de um site (extensao)" (`components/ManualMlLinkPanel.tsx`, prop `productName`). Gera token de extensao, abre o Google buscando o nome do produto com o alvo `{mode:"capture", id, name, callbackUrl}` no hash `#tmCaptureInit=`. A extensao guarda o alvo, mostra o painel "TRUTH CAPTURE" (canto inf. dir.) em todo site (menos a origem do app), com **seletor de elemento** (hover destaca, clique seleciona, ESC cancela) → preview do texto → "Enviar esta secao". Mensagem `truth-source-submit` (background.js) cai no MESMO endpoint da curadoria (`/api/curation/browser-source?token=`, scope extension) sem candidatos — so a fonte selecionada (description+link+title+thumbnail). Vira `manual_source` + candidato `extension`, pronto para gerar descricao/imagens.
- **Modo precificacao** (lote, ML): captura concorrentes da busca.
- **Modo descricao** (ML): SEMPRE hibrido (o automatico foi removido da UI; codigo dormente). Usuario clica "Usar este anuncio" em cada resultado; banner com "Pular produto" e "Capturar este anuncio" em PDPs; captura de descricao+ficha+foto e envio sao automaticos. Anuncio capturado vira `MercadoLivreCandidate` (sourceType `extension`) vinculado; top 10 da busca vira `extension_search`. Botao no dashboard: "Buscar descricoes (baixa confianca)" + "Todos".

## Preencher dados faltantes da planilha (2026-06-18)

- **Objetivo**: completar campos vazios da planilha (peso, medidas, NCM, marca, GTIN) que vieram em branco da importacao.
- **Fonte (escolha do usuario)**: ficha tecnica do anuncio casado PRIMEIRO; o que faltar, a IA estima e fica marcado como estimado. GTIN nunca e estimado por IA (`noAi`).
- `lib/enrich-product.ts`: `FIELDS` (coluna canonica + aliases + nomes de atributo ML + chave IA + tipo text/weight/dim). `computeEnrichmentProposal(id)` (dry-run: nao grava) le candidato vinculado -> `attrsFromCandidate` -> `matchMl`; resto vai pra `estimateWithAi` (OpenRouter, mesmo padrao do ai-copy, max 300 tokens). `applyEnrichment(id, accepted[])` grava na coluna canonica + escalar (brand/gtin/ncm) + `enrichedFields` (procedencia), e seta tambem `Peso (g)` quando preenche peso liquido (a precificacao le em gramas). NUNCA sobrescreve valor ja presente.
- `app/api/products/[id]/enrich/route.ts`: GET = proposta (com auth `ensureProjectAccess`), POST `{accepted}` = aplica.
- `components/EnrichMissingPanel.tsx` (na pagina do produto): botao "Analisar campos vazios" -> lista com checkbox + selo "do anuncio" / "~ estimado (IA)" -> "Aplicar selecionados". `router.refresh()` apos aplicar.
- `components/BulkEnrichButton.tsx` (dashboard): preenche em LOTE percorrendo os produtos do projeto, um por requisicao (evita timeout da IA), com progresso e "Parar". Auto-aplica proposta (anuncio + IA); estimativas ficam marcadas para revisao.
- Schema: `ProductReview.enrichedFields String?` (JSON `{ "<coluna>": "anuncio" | "ia" }`), migration `20260618190000_product_enriched_fields` (aplicada em prod).

## Importacao de planilha

- **Grade editavel tipo Sheets** (`components/SpreadsheetGrid.tsx`, desde 2026-06-13): a fonte de verdade deixou de ser um textarea cru e virou uma lista de linhas canonicas editaveis. Colar/CSV/drag-drop caem direto na grade; da pra editar qualquer celula, colar bloco multi-celula (Ctrl/Cmd+V expande a partir da celula), adicionar/duplicar/remover linha, e alternar "ver como texto" (TSV). Coluna Tipo e dropdown; variacoes aparecem agrupadas (faixa violeta + ↳). Helpers em `lib/spreadsheet-grid.ts` (`parseTableToCanonical` mapeia cabecalho ou cai em posicional; `rowsToTsv`).
- **Colar / CSV / drag-and-drop**; .xlsx avisa para exportar CSV.
- **BUG: descricoes multi-linha embaralhavam TODAS as colunas (CORRIGIDO 2026-06-23)**: `parseTableToCanonical` fazia `text.split(/\r?\n/)` ANTES de tratar aspas, entao uma descricao com quebras de linha dentro de aspas virava varias "linhas" e desalinhava tudo (ex.: Aguia Top50 -> 152 linhas-lixo em vez de ~50). Novo `parseDelimited(text, delimiter)` em `lib/spreadsheet-grid.ts` tokeniza o CSV/TSV inteiro respeitando aspas em quebras de linha E delimitadores. NAO era a memorizacao de colunas (essa so age em paste SEM cabecalho; com cabecalho o nome sempre vence).
- **Memorizar a ordem das colunas (2026-06-22)**: a planilha do cliente tem sempre a MESMA ordem. Ao colar/arrastar UMA vez COM cabecalho, o app APRENDE o mapa coluna->canonica (`deriveMappingFromHeader`) e salva no `localStorage` (`PASTE_MAP_KEY`, helpers `read/writeSavedMapping` em `lib/spreadsheet-grid.ts`). Dai em diante da pra colar SO a linha do produto (sem cabecalho): `parseTableToCanonical(text, savedMapping)` aplica o mapa por posicao (`usedSavedMapping`). Antes, sem cabecalho, caia no posicional pela ordem CANONICA (errava se a planilha tinha outra ordem - por isso o cliente precisava copiar o cabecalho). Chip de status na grade ("Ordem memorizada — pode colar so a linha" + "Esquecer"). O "ver como texto" NAO re-salva (o TSV sempre tem o cabecalho canonico, sobrescreveria o mapa do fornecedor). Mapa unico global (cliente usa 1 template).
- Colunas obrigatorias em `lib/spreadsheet.ts` (inclui `LinkAnuncio`, pode vir vazia mas a coluna precisa existir). Colunas extras sao ignoradas.
- **Detector de proibidos ML/Shopee** (`lib/prohibited-products.ts`): matching normalizado com plurais/excecoes. Produto proibido importa com status `prohibited`, sem lookup, fora das filas, banner no dashboard. Bebidas alcoolicas FORA da lista de proposito (restritas, nao proibidas).
- Importacao exige projeto selecionado; gera `ImportBatch`.

### Variacoes (estruturado em 2026-06-13)

Tres formatos aceitos, todos via mesma planilha:
1. **Linha por variacao com SKU do cliente** (ex. oculos OT27076 C1/C2/C3): nome pode ser comum ("...- Vermelha") ou ja em formato atributo ("Cor:Preto;Tamanho:P"). SKU do cliente preservado.
2. **Grade no nome** (`lib/variation-grid.ts`): "Cor:Preto;Tamanho:P,M,G,GG" expande 1 linha por combinacao na importacao (SKU base + sufixo do valor; GTIN limpo nas expandidas). Aviso "grade expandida: N->M".
3. **Montador visual** (`components/VariationBuilder.tsx`): agora e um **modal** aberto pelo botao "Gerar variacoes" na barra da grade (o card separado foi removido) - formulario do pai + tabela de variacoes (SKU do cliente + atributos + estoque/preco/GTIN) + atalho "Gerar combinacoes"; via `onAppendRows` escreve as linhas (pai + variacoes) direto na grade, onde ainda da pra ajustar.

- Vinculo pai<->variacao: pela ORDEM (variacao pertence ao ultimo Produto Principal acima). Alerta ambar quando SKU da variacao nao compartilha prefixo com o do pai (sem falso positivo no padrao "BASE C1/C2").
- Variacao pula lookup do ML (curadoria so no pai).
- **`parentSku` agora e gravado** no `ProductReview` (de `CodigoPai`, sem hifen, em `curation-engine.normalizeSpreadsheetRow`). Antes ficava nulo; e o que liga "variacoes deste pai" no painel e na descricao.

### Aliases de cabecalho (`lib/spreadsheet-grid.ts` - `HEADER_ALIASES`)

Cabecalhos alternativos comuns mapeiam pras colunas canonicas, evitando perda de dado. Ex.: `Largura/Altura/Profundidade do produto` -> `*Embalado(cm)` (antes a medida se perdia!), `SKU`/`Codigo` -> Codigo SKU, `EAN`/`GTIN`, `Link`, `Marca`, `Peso liquido/bruto`, `Informacoes`/`Descricao`. O parse tenta nome exato e cai no alias.

### Export Bling (`lib/bling-export.ts`)

- Pesos/medidas saem so com numero (remove kg/g/cm).
- **Regras do cliente (2026-06-14)**: coluna **`Unidade` sempre `UN`** (fixo, ignora a planilha); **`Categoria do produto` sempre vazia** (antes puxava a categoria do anuncio do ML). A linha-modelo da grade (`emptyCanonicalRow`) tambem ja vem com Unidade `UN`.
- **Tag/grupo (2026-06-22)**: coluna **`Grupo de Tags/Tags`** = `Grupo: <tag>` (tag do projeto `Project.blingTag`, padrao "Truth Commerce"); `blingTagCell` em `lib/bling-export.ts`. Variacao herda do pai (vazio).
- Variacao: `Descricao` = atributos puros se o nome ja for "Chave:Valor", senao `Modelo:<diferenca vs nome do pai>` (ex. pai "...- Branca", filha "...- Vermelha" -> "Modelo:Vermelha"); `Codigo Pai` preenchido; preco herda do pai quando vazio; "Clonar dados do pai" = Nao.
- Export grava ExportRecord + copia do CSV em /data/exports.

**Modelagem correta de variacoes** (orientado ao usuario): o pai deve ser ABSTRATO (sem cor no nome, estoque vazio) e TODAS as opcoes serem variacoes. Cliente costuma mandar a 1a cor como pai - funciona, mas a 1a cor vira o anuncio e nao opcao selecionavel.

## Prisma - migracoes

**Provider Postgres (Supabase)** desde 2026-06-13. As migracoes SQLite antigas foram descartadas (dialeto incompativel) e refeitas como um init unico Postgres: `20260613120000_init`. Depois vieram `..._bling_credentials`, `..._product_images` (tabela `ProductImage`: imagens geradas, `@@unique([productReviewId, slot])`; status `generating|pending_review|approved|rejected`; campos `tokensTotal/Input/Output`) e `..._codex_usage` (tabela `CodexUsage`: snapshot de limites por usuario - `id = userId`). `migration_lock.toml` -> `postgresql`. Datasource tem `directUrl` (DIRECT_URL) usado pelas migracoes; `url` (DATABASE_URL) usado em runtime via pooler. Schema sem `Json`/`@db.`/enums, portou direto. Tabelas: `User`, `Project`, `ImportBatch`, `ExportRecord`, `ProductReview` (com `prohibitedMarketplaces/prohibitedReason/projectId`), `MercadoLivreCandidate`, `WebhookLog` (com `userId/projectId`), `PricingRun` (com `userId`), etc.

Para evoluir o schema: `npx prisma migrate dev --name x` (precisa DATABASE_URL/DIRECT_URL do Supabase no `.env`).

**Ultimas 2 migrations (2026-07-24/25, ambas aditivas/nullable, ainda NAO implantadas em prod - ver DEPLOY PENDENTE)**: `20260724120000_add_product_review_cost` (`ProductReview.cost Float?`) e `20260724180000_pricing_run_project_link` (`PricingRun.projectId String?` + `PricingProductResult.productReviewId String?`, ambas com `onDelete: SetNull`).

## Pendencias

1. **IA geradora de imagens (Codex) - IMPLEMENTADO, validado e multi-usuario.** Ver secao dedicada + `ROBO-IMAGENS.md`. Tem galeria de revisao, uso/custo (`/usage`), trava anti-duplicacao e snapshot de limites por usuario. Resta operacionalizar: rodar o robo em `--watch` de forma estavel (Mac mini). **(2026-06-21: Filipe deixou o `--watch` estavel para MUITO depois - baixa prioridade agora.)** (Ideias futuras: botao "regerar" por slot na UI; rotacionar 2 contas Codex via CODEX_HOME p/ dobrar a vazao.)
2. **Canal de imagem no ERP - RESOLVIDO via Bling API (2026-06-21, reportado pelo Filipe):** o vinculo/envio de imagem pro Bling via API ja funciona. As imagens tem URL publica no Supabase. (Tiny p/ arquivo deixou de ser necessario.)
3. ~~**Trocar a senha do banco Supabase E as chaves que passaram pelo chat**~~ **FEITO (2026-06-21, reportado pelo Filipe).** Rotacionados/atualizados no EasyPanel (`AI_API_KEY`, `ML_CLIENT_SECRET`, `BLING_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`).
4. Apagar o produto "TESTE AUTOMATRUTH - APAGAR" no Bling (criado no teste de API).
5. ~~**Fase 4 dos Projetos**: tela de historico dentro do projeto.~~ **FEITO em 2026-06-16** (ver secao "Projetos por usuario").
6. **Lookup da importacao agora e DIRETO no ML (n8n vira fallback) - 2026-06-16**: `lib/ml-lookup.ts` (`executeMlLookup`) faz o lookup DIRETO via `meliFetch` quando o app tem OAuth do ML conectado (`MlCredential` id=default com refreshToken); se nao tiver, cai no webhook do n8n (`N8N_WEBHOOK_ML_LOOKUP_URL`). As 3 rotas (`curation/products/process`, `.../bulk`, `products/[id]/manual-ml-link`) usam o helper. **OAuth do ML conectado em 2026-06-16** (usuario ML **3417552648** - CONFERIR se e a conta vendedora certa; o HANDOFF antigo citava MEGAAR 3260845918). **Validado ao vivo** contra o banco/token de prod: `domain_discovery` 200, `products/search` 200 (10 resultados), `products/{id}` 200, `executeMlLookup` retornou candidatos pelo `meliFetch` (score 70, media). `items/{id}` / `items/{id}/description` nao testados isoladamente (sem item de teste a mao), mas sao da mesma camada de auth - exercidos no 1o import com link de anuncio. **NAO usamos `/sites/MLB/search` (403).** O n8n agora so e acionado se o ML desconectar - da pra decomissionar o webhook quando quiser (o fallback degrada gracioso). **DEPLOYADO E VALIDADO EM PROD (2026-06-17)**: import de teste gerou 2 `ml_lookup` com `direction: internal` (= meliFetch, nao n8n), 6 chamadas `products/search`/`domain_discovery` sem erro, 2 produtos confianca "alta" com 7-8 candidatos. **Pendente so**: validar ao vivo o caminho de LINK (`items/{id}` + `items/{id}/description`) - ainda nao exercido porque as linhas de teste nao tinham `LinkAnuncio`; basta importar 1 linha com link de anuncio do ML.
7. Pedido de permissao ao ML para `/sites/MLB/search` (403 para apps novos).
8. **Tornar o repo GitHub privado** (2026-06-21: ainda NAO feito - confirmado pendente pelo Filipe).
9. Historico de precos sem UI (`PriceSnapshot` grava a cada run).
10. **Construtor de variacoes multi-atributo** (2026-06-21: Filipe acha que JA foi corrigido - confirmar antes de mexer): o cliente quer o `VariationBuilder` igual ao Bling - adicionar atributo 1 (Cor) com valores, atributo 2 (Tamanho) com valores, e gerar a grade combinada (P Azul, PP Azul...). O codigo (`components/VariationBuilder.tsx`) JA suporta N atributos (attrKeys[], produto cartesiano), entao investigar se e bug de UX ou se o `Button` (sem `type="button"`) esta dando submit num `<form>` e resetando o modal. Era o proximo passo quando paramos.
11. Replicar o filtro de status (Notion) tambem na aba `/products` (`ProductReviewTable`); hoje so no dashboard.
12. Ideias conversadas (nao feitas): card de candidato mostrar por quais caminhos foi achado (link/GTIN/nome); app detectar planilha com pai-cor-errado e sugerir correcao; preco por marketplace (colunas Mercado Livre/Magalu/Shopee/Amazon ja ficam guardadas no rawSpreadsheetData mas nao usadas).
13. Antigas: estrategias de preco por media de concorrentes; frete gratis por tarifa real do ML. (Modo noturno foi testado e revertido - cliente nao gostou.)
14. **Precificacao consciente do mercado (competitor-aware) - PENDENTE, analisado em 2026-06-17**. **Achado**: o engine (`lib/pricing-engine.ts`) JA roda na API direta (`executeMlLookup` checa `getMlConnectionStatus`; n8n e so fallback) e JA puxa concorrentes do catalogo via `/products/{id}/items` (`fetchCompetitors`, top 3 produtos, ate 30 concorrentes) - logo, pra produto casado com catalogo a precificacao NAO depende da extensao. A extensao so cobre produto SEM catalogo / busca ampla (limite do 403 em `/sites/MLB/search`, que a API nao deixa fazer - nao da pra substituir). **O gap real**: o **preco sugerido ignora os concorrentes** - e puro custo+margem+taxas (`(custo+taxas+frete)/(1-%taxas)`); os concorrentes so geram o rotulo de competitividade depois. **FEITO em 2026-06-17** no card (`MarketInsight` em `components/PricingResultCard.tsx`, client-side, sem mexer no engine): se o preco sugerido (custo+margem) fica acima da mediana, avisa (ambar) e mostra a margem que sobraria vendendo na mediana (ou alerta de PREJUIZO se negativa); se esta competitivo, mostra que da pra ir ate a mediana e ate o menor preco (margem em cada) pra ganhar a buy box. Usa `marginPctAt(price)` = (price - custo - comissao% - custo fixo - envio)/price. O preco sugerido do engine continua custo+margem (nao foi alterado) - o card so adiciona a leitura de mercado. **ATUALIZADO 2026-07-24/25**: a CONFIABILIDADE de achar os concorrentes certos (nao a formula) melhorou bastante no fluxo por projeto - ver secao de sessao dedicada. O preco sugerido CONTINUA ignorando concorrentes na formula (decisao deliberada do Filipe, mantida).
15. **[NOVO 2026-07-25] Deploy + reimport pendente.** Ver "DEPLOY PENDENTE" no topo do arquivo: implantar `f288ba0` no EasyPanel (2 migrations aditivas), conferir se o EasyPanel ja aponta pro Supabase novo (`hdscprcplumxjfhbdnap`), e orientar clientes que ja importaram do Bling ANTES desse deploy a clicar em "Importar do Bling" de novo (idempotente) pra trazer custo/peso/dimensoes corrigidos.
16. **[NOVO 2026-07-25] Ideia: extensao pra escolher concorrentes manualmente.** O Filipe quer, no futuro, uma extensao que abre os anuncios do ML direto e deixa escolher manualmente quais sao os concorrentes (em vez de so confiar no match automatico). Resolveria o caso de vinculo fraco de curadoria sem `catalog_product_id` (item 2 da escada de prioridade, ver secao de sessao). Ainda so ideia, nao especificada.

> Producao ja esta no Supabase e o login validado (admin criado). As envs DATABASE_URL/DIRECT_URL e de login estao no EasyPanel.

## Comandos Uteis

```bash
PORT=3001 npm run dev                       # local (precisa AUTH_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD no ambiente)
npx tsc --noEmit                            # validar TypeScript
npx prisma migrate dev --name x
npx tsx scripts/create-user.ts email senha  # criar usuario
# APIs em producao exigem login (401 sem cookie) - exceto /api/ml/oauth/callback
```

## Fluxo operacional (curadoria)

1. Login -> Projetos -> criar/abrir um projeto.
2. Importar planilha (colar/CSV/arrastar ou Montador de variacoes) - proibidos barrados e destacados.
3. Revisar: confirmar candidato em 1 clique (pega titulo+ficha+descricao via API) OU extensao hibrida OU colar texto manual.
4. Na pagina do produto: "Gerar descricao" -> revisar no modal -> "Aprovar texto". (Ou lote: "Gerar descricoes (N)".)
5. **Imagens (opcional, em paralelo):** com o robo em `--watch` rodando no PC, confirmar o anuncio (passo 3) ja enfileira; as 4 imagens aparecem na galeria do produto "aguardando revisao" -> Aprovar/Rejeitar.
6. "Baixar Bling" (pesos/medidas sem unidade; variacoes no formato Bling; copia salva em /data/exports).

### Robo de imagens - como ligar o vigia (no PC do cliente)

**Botao no dashboard (2026-06-18)**: `components/RobotImagesPanel.tsx` ("Robo de imagens" no dashboard do projeto) tem o botao "Gerar comando do robo" que chama `GET /api/images/robot-token` e monta o COMANDO PRONTO (com `--base-url` + `--token` + `--watch`) pra copiar e colar no PC - mais um comando de teste (`--limit 1 --dry`). Nao precisa mais buscar token na mao.

**Guia completo (onboarding de uma pessoa/time): `ROBO-IMAGENS.md`.** Resumo:

```bash
git pull
# Token: logado no app (com um projeto aberto), abra {BASE_URL}/api/images/robot-token e copie "token".
node scripts/codex-image-robot.mjs --base-url https://automatruth-automatruth.wflubn.easypanel.host --token <TOKEN> --watch
# Teste pontual sem gerar: troque --watch por --dry. Uma rodada so: --limit 1 (sem --watch).
```


## 2026-10-09 — Fotografia administrativa de recursos para investigar Produtos

- Adicionado `GET /api/admin/runtime-diagnostics`: sessao obrigatoria, somente admin, `Cache-Control: private, no-store`, `force-dynamic`, runtime Node.js. Recusas 401/403 acontecem antes da coleta; falhas retornam 500 generico sem expor excecao. Sem excecao publica no middleware.
- `lib/runtime-diagnostics.ts` coleta CPU, memoria e atividade/ociosidade cumulativa do event loop do processo, alem de quatro arquivos fixos do cgroup v2 lidos em paralelo. Numeros de cgroup sao inteiros seguros nao negativos; arquivos ausentes, valores invalidos e limites `max` tornam-se `null`. Chaves desconhecidas nunca entram na resposta. `processStartedAtMs` fica estavel no modulo para rejeitar comparacoes entre processos diferentes.
- Observacao somente: nao modifica Produtos nem configura recursos. Deltas incluem trabalho concorrente do processo/container, nao sao atribuicao exclusiva por requisicao. Ausencia de throttling nao descarta contencao do host; cgroup v1 ou caminhos diferentes nao sao cobertos. Nao foi acessada producao nem banco real nesta implementacao.
- TDD: RED comprovado por ausencia dos dois modulos; GREEN 2 arquivos/20 testes. Validacao ampla unica: `npm test` 263 arquivos/2771 testes aprovados; `npx tsc --noEmit` aprovado depois de corrigir duas anotacoes de nulabilidade nos testes; `npm run build` aprovado, 38 paginas estaticas e rota administrativa dinamica. Build executado com URLs de banco substituidas por localhost:1 para impedir acesso a banco real.
- Logs existentes da suite: aviso CJS do Vite, aviso PDF sobre build legacy, erros de fixture Bling lendo `ok`, HTTP 401 de approvals em testes UI e falhas simuladas ML/espelhamento/ECONNRESET/validacao IA/db down/P2028. Nenhum erro dos novos testes; build sem warnings/errors.
- Auto-revisao: allowlist de leituras fixa, autenticacao antes da coleta, sem parametros controlados pela requisicao, sem PID/ambiente/credenciais/logs/dados de cliente, sem novos timers/dependencias e sem alteracoes de UI/schema/configuracao. Revisao externa, deploy e medicoes pareadas ficam com o controlador.

### 2026-10-09 — Ajuste final de no-store na recusa do middleware

- Revisao identificou que cookie ausente/invalido e recusado antes de executar a rota. O middleware agora aplica `Cache-Control: private, no-store` exclusivamente na resposta 401 do pathname exato `/api/admin/runtime-diagnostics`; status/corpo e recusas de outras APIs permanecem iguais.
- TDD: dois testes RED comprovaram header ausente; GREEN cobre cookies ausente/invalido, API nao relacionada e subpath nao abrangido. Testes de cobertura 4 arquivos/38 testes; suite completa atualizada 263 arquivos/2775 testes aprovados, `npx tsc --noEmit` e build aprovados. Build unica desta onda, com banco localhost:1; sem acesso a banco real ou producao. Logs existentes da suite permanecem documentados acima, sem falha nos novos testes ou warnings/errors no build.
