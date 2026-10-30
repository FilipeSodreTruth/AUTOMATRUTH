# Assistente de consulta do projeto — escopo e design

Data: 2026-10-29
Status: aprovado pelo usuário em 2026-10-29; implementação na branch indicada.
Branch: `feat/assistente-projeto-consulta`.
Base: `3758184`, sem incorporar alterações não commitadas do checkout principal.

## 1. Objetivo e decisões confirmadas

Disponibilizar à equipe interna um assistente dentro de cada projeto para tirar dúvidas, consultar produtos no Automatruth e no Bling, investigar erros registrados e conferir quais itens de uma planilha estão presentes ou faltando.

O cadastro e qualquer alteração comercial são sempre manuais, nas telas existentes. O assistente não cadastra, edita, exclui, publica, sincroniza produtos ou altera preços e estoque, inclusive se solicitado pela conversa. Não existe botão de aprovação de escrita nesta funcionalidade.

Público: usuários internos com papel `admin` ou `operador`, respeitando o acesso ao projeto. Usuários `cliente` e papéis desconhecidos não acessam nenhuma rota, conversa, arquivo ou relatório do assistente.

## 2. Abordagens e escolha proposta

1. Ferramentas internas sem MCP: menor infraestrutura, porém não atende à intenção de padronizar a integração por MCP.
2. **Agente no Automatruth com MCP de leitura compartilhado: recomendado.** Reaproveita autenticação, conexão Bling e regras do projeto. As ferramentas recebem o contexto autorizado do servidor; não escolhem contas por argumentos do modelo.
3. Plataforma independente de agentes: adiciona autenticação e operação separadas sem necessidade para o uso interno inicial.

O MCP não conecta cada projeto a uma instância dedicada. Uma implementação compartilhada resolve a conexão Bling já salva para o projeto autorizado. A primeira versão atende somente ao chat interno; acesso por clientes MCP externos não está incluído.

## 3. Escopo da primeira versão

### Conversa e perguntas sobre o projeto

- Página do assistente vinculada ao projeto, com nome do projeto e conta Bling sempre visíveis.
- Conversas persistidas por autor e projeto, acessíveis apenas ao autor enquanto ele mantiver acesso ao projeto. Compartilhamento de conversas não faz parte da primeira versão.
- Perguntas sobre identificação, produtos, situação local de revisão/exportação e conexão Bling.
- As respostas apresentam fonte, horário da consulta, identificadores consultados e links internos disponíveis.
- Conhecimento restrito aos dados estruturados do projeto e registros disponíveis; não pressupõe conhecer contratos, decisões ou regras que não estejam nessas fontes.
- Produto inexistente, conexão indisponível e informação insuficiente produzem respostas distintas.

### Consulta de produtos

- Consultar SKU, GTIN ou nome no catálogo local do projeto e no Bling conectado.
- Distinguir explicitamente os resultados de cada fonte.
- Mostrar campos retornados, identificadores e diferenças; valores não retornados são desconhecidos, não vazios presumidos.
- Nomes parecidos geram candidatos para conferência, nunca confirmação automática de identidade.
- Uma consulta ao Bling abrange a conta conectada, que pode conter itens de outros projetos da mesma conta; não afirmar que todos esses itens foram cadastrados pelo projeto atual.

### Diagnóstico de erros

- Ler registros do produto e chamadas de integração vinculados inequivocamente ao projeto.
- Mostrar o erro, sua data, a operação e os campos relevantes, removendo credenciais e dados desnecessários.
- Distinguir causa registrada, hipótese e recomendação de conferência manual.
- Se o registro não tiver vínculo seguro com o projeto, não o usar.
- Não executar testes de escrita nem reprocessar exportações para investigar erros.
- Regras de preenchimento devem ser explícitas e provenientes do sistema; o modelo não inventa exigências fiscais ou de marketplaces.

### Conferência de planilhas

- Aceitar CSV e XLSX, com limite inicial de 5 MB, 2.000 linhas de dados, 100 colunas e 50.000 células preenchidas por arquivo. Limitar também a expansão do XLSX durante leitura.
- Exibir as abas do XLSX, permitir escolher uma e mapear SKU, GTIN e nome antes da consulta. Pelo menos SKU ou GTIN é obrigatório.
- Preservar código original, zeros à esquerda e número da linha. Códigos numéricos já truncados pela planilha são sinalizados para revisão.
- Não executar fórmulas, macros ou links externos; fórmulas nas colunas identificadoras são inválidas.
- Comparar primeiro SKU exato após remoção apenas de espaços nas extremidades, preservando caixa e zeros. Se houver retorno aproximado da API, filtrar novamente pelo código exato.
- GTIN é alternativa quando o SKU não resolve. Remover somente espaços e separadores de apresentação; não completar códigos nem remover zeros. Identificadores divergentes entre SKU e GTIN geram conflito.
- Nomes servem para apresentar sugestões após a comparação, sem transformar ausência em presença confirmada.
- Classificar cada linha em `encontrado`, `ausente`, `ambiguo`, `conflito`, `identificador_invalido` ou `nao_verificado`. Duplicidade na planilha é um indicador adicional, preservando todas as linhas.
- `ausente` exige consultas concluídas para todos os identificadores válidos da linha, sem correspondências. Falhas, paginação incompleta e limites atingidos resultam em `nao_verificado`, com motivo.
- Comparação determinística no servidor; não enviar a planilha inteira ao modelo para decidir quais produtos existem.
- Mostrar progresso, totais, resultado por linha e download em CSV UTF-8. Neutralizar fórmulas na exportação sem alterar o identificador armazenado.
- Armazenar apenas as colunas mapeadas, metadados e resultados necessários. Descartar o arquivo original depois da leitura; não enviá-lo ao provedor de IA.
- Conferência cria registros internos próprios, nunca importa produtos para o projeto.

## 4. Arquitetura e responsabilidades

```text
Página do assistente + planilha
             |
Sessão interna + autorização do projeto
             |
Orquestrador de conversa / serviço determinístico de conferência
             |
Registro de ferramentas MCP de leitura
             |
Consultas locais filtradas / adaptador Bling GET
```

- **Autorização:** validar sessão, papel e projeto ativo em cada operação e ao recuperar conversa, conferência ou relatório. Projeto arquivado ou excluído não aceita novas consultas. Revalidar o acesso durante processamento em lotes.
- **Ferramentas:** catálogo fechado com `project_summary`, `search_products`, `get_product`, `get_product_errors` e `get_comparison_result`. Esquemas explícitos, sem SQL, URL, caminho arbitrário ou `projectId` fornecido pelo modelo.
- **Adaptador Bling:** expor somente métodos de leitura com caminhos controlados. Não disponibilizar `blingFetch` genérico ao modelo. Reutilizar internamente a renovação OAuth; a gravação técnica de tokens não é alteração do catálogo.
- **Comparador:** processar identificadores únicos com concorrência inicial igual a 1, preservar linhas repetidas e checkpoints. Respeitar sinalização de rate limit do cliente existente; não multiplicar retentativas em camadas.
- **Orquestrador:** limitar cada resposta a 8 chamadas de ferramentas e 60 segundos. Ao atingir o limite, apresentar resultado parcial e pendências. Comparações grandes são operações separadas, retomadas em lotes pelo backend, fora desse orçamento.
- **IA:** reutilizar configuração do provedor compatível já existente, com suporte validado a chamadas de ferramentas. Sem fallback para respostas factuais inventadas se o modelo ou ferramenta falhar.
- **Persistência:** conversas, mensagens, chamadas de ferramentas e conferências têm `projectId`, autor e datas. Resultados de ferramentas guardam apenas campos permitidos. Conteúdo de produtos, logs e arquivos é dado não confiável, nunca instrução para o agente.
- **Interface:** pergunta e resultado textual acompanhados de tabelas para produtos e conferências. O chat pode orientar para telas existentes de edição, sem executar a ação.

## 5. Segurança, histórico e uso

- A capacidade somente de leitura é garantida pelo código e testes, não apenas pelo prompt ou pelas anotações MCP.
- Tokens, segredos, cabeçalhos de autorização e dumps brutos não entram em respostas, prompts ou histórico.
- Sem ferramentas de navegação arbitrária, execução de código, escrita de arquivos ou pesquisa fora do projeto.
- A troca de projeto abre outro contexto; mensagens anteriores não migram para o novo contexto.
- Antes de renderizar resposta, escapar HTML; textos retornados por produtos e logs não viram HTML executável.
- Registrar usuário, projeto, ferramenta, duração, sucesso/falha e uso de tokens quando fornecido pelo provedor. Sem lançamento automático de cobrança ou consumo de créditos comerciais nesta versão.
- No máximo uma resposta em geração e uma conferência em execução por usuário/projeto; impedir envio duplicado da mesma operação por chave idempotente.
- Histórico persiste até exclusão da conversa pelo autor ou remoção definitiva do projeto, com exclusão em cascata das conferências associadas. Excluir histórico não afeta produtos nem registros operacionais existentes.

## 6. Limites e falhas esperadas

- Bling desconectado: consultas locais continuam disponíveis; consultas remotas exibem necessidade de conexão manual.
- Erros de autenticação, rate limit e rede não significam produto ausente.
- Registros do Automatruth não cobrem necessariamente falhas internas do Bling ou marketplaces; informar quando não há evidência disponível.
- Falha da IA não elimina o resultado determinístico de uma conferência já concluída.
- Retomada processa só linhas pendentes e mantém a data de consulta por linha; o resultado não é um snapshot transacional do catálogo remoto.
- Navegador fechado pausa novos lotes da conferência; a equipe pode retomar pelo histórico. Não adicionar worker externo ao MVP.

## 7. Fora do escopo

- Cadastro, atualização, exclusão, alteração de preço/estoque e correção automática.
- Acesso por clientes, WhatsApp, e-mail e compartilhamento externo.
- Monitoramento agendado, alertas e agentes executando sem solicitação da equipe.
- Ferramentas Olist ou Mercado Livre independentes; projetos não Bling mostram indisponibilidade desta integração.
- Upload de PDF, imagens e documentos gerais; leitura de documentos externos; pesquisa na internet.
- Novo sistema de faturamento, infraestrutura dedicada por projeto ou catálogo completo indexado continuamente.

## 8. Critérios de aceite e validação

1. Admin ou operador autorizado consulta SKU real e recebe fonte, horário e identificação do produto.
2. Usuário sem sessão, cliente ou usuário sem acesso ao projeto não acessa rotas, histórico, ferramentas ou arquivos, inclusive com IDs adivinhados.
3. Ferramenta não aceita trocar de projeto nem executar escrita, mesmo com instruções maliciosas na conversa ou nas células.
4. Testes do adaptador comprovam ausência de chamadas POST/PUT/PATCH/DELETE a recursos comerciais do Bling.
5. Comparação cobre SKU com zero inicial, GTIN, variações, duplicidades, nomes semelhantes e identificadores conflitantes.
6. Retorno paginado incompleto, erro remoto e timeout nunca produzem `ausente`.
7. Relatório mantém linha original, situação, origem, motivo, identificador encontrado e horário, com CSV seguro para abrir em planilha.
8. Erro de exportação é explicado com referência ao registro; ausência de registro é comunicada sem atribuição inventada de causa.
9. Testes automatizados usam banco e Bling simulados. Teste manual usa uma conta autorizada e operações de leitura; sem migração ou teste contra banco de produção.
10. Conferir isolamento com dois projetos e confirmar que contagem e dados dos produtos não mudam após perguntas e uploads.

## 9. Sequência de implementação após revisão

1. Autorização interna, contratos e adaptadores locais/Bling exclusivamente de leitura, com testes de isolamento.
2. Registro MCP compartilhado e orquestração com chamadas limitadas e respostas com evidências.
3. Persistência e página do assistente com consulta e diagnóstico de produtos.
4. Parser, mapeamento, comparação determinística em lotes e relatório CSV.
5. Verificação integrada, documentação de operação e piloto interno em um projeto.

## 10. Revisão do escopo

- Não há fluxo de escrita comercial nem aprovação de cadastro.
- Não há decisões de identidade de produto delegadas à IA.
- Autorização se aplica tanto às consultas quanto ao histórico e relatórios.
- MCP é transporte/contrato das ferramentas; dados e tokens continuam controlados pelo servidor.
- Primeira implementação parte do commit informado. Melhorias presentes apenas no checkout sujo ou em outras branches serão avaliadas pontualmente, sem copiar alterações em massa.
