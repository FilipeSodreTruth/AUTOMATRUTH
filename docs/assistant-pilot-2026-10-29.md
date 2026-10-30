# Piloto local do assistente — Mega10

Data: 2026-10-29. Branch: `feat/assistente-projeto-consulta`.

## Ambiente

- Interface: `http://localhost:3002/assistente`.
- Banco PostgreSQL local em `127.0.0.1:54324`, database `automatruth_assistant`.
- Esquema criado somente no banco local descartável, após execução do db-guard.
- Fonte consultada por transação `READ ONLY`: projeto Mega10, 45 produtos e cinco
  registros de erro vinculados a seus produtos. Nenhuma tabela de produção foi
  migrada, atualizada ou recriada.
- Modelo: `deepseek/deepseek-v4.1-flash-1017`, confirmado no catálogo do OpenRouter,
  com a mesma chave de IA já configurada no projeto. A configuração foi aplicada
  apenas ao assistente, preservando o modelo das outras funcionalidades.
- Conta local da equipe criada no banco de teste, usando as credenciais de
  administrador já configuradas. Login e seleção do projeto feitos no navegador.

## Conexão de leitura ao Bling

O piloto usa o access token atual da Mega10. O refresh token e os segredos do app
Bling de produção não foram copiados; a aplicação local não consegue renovar essa
credencial. Isso evita rotação independente que invalidaria a renovação da conta
em produção. O token copiado vence em `2026-10-29T19:33:08.588Z` (16h33 de Brasília).
Depois desse prazo, é necessário atualizar a cópia local a partir da conexão
válida ou autorizar uma conexão de teste separada.

Os dados locais são um snapshot. As consultas com origem Bling leem o catálogo
real da conta, enquanto as de origem local leem a cópia do projeto.

## Verificações no navegador

1. Abrir a página autenticada, criar conversa e perguntar qual projeto está aberto
   e quantos produtos existem localmente. Resultado: Mega10, 45 produtos, com
   evidência da ferramenta `project_summary` e horário da consulta.
2. Solicitar busca exata do SKU `259` no Bling. Resultado: produto encontrado,
   consulta completa e evidência com nome, SKU, identificador e horário.
3. Enviar CSV com três linhas: SKU existente, código exclusivo de teste ausente e
   repetição do SKU existente. Mapear as colunas na interface e iniciar os lotes.
   Resultado: duas linhas encontradas, uma ausente e repetição identificada como
   duplicada. O produto duplicado aproveitou a mesma evidência de consulta.
4. Baixar o relatório CSV. Resultado: HTTP 200, três linhas preservadas e colunas
   de origem, identificadores encontrados, motivo e horário.
5. Conferir o banco local após as operações. Resultado: os mesmos 45 produtos,
   uma conversa, quatro mensagens e uma conferência concluída. Foram gravados
   apenas histórico, evidências e estado técnico do teste.

Todas as operações enviadas ao catálogo Bling pelo assistente foram consultas
GET. Nenhum cadastro, edição, exclusão ou alteração de preço/estoque foi executado.

## Arquivos locais de execução

Configuração com segredos, scripts temporários, sessão do navegador, CSV do teste
e cluster PostgreSQL estão em `.superpowers/local-preview/`, ignorado pelo Git.
Não versionar esses arquivos. O servidor foi iniciado nessa worktree pelo script
local `start.cjs`. Para reabrir em outra sessão, verificar primeiro se PostgreSQL
e aplicação continuam ativos; a credencial temporária do Bling tem o prazo acima.

O piloto local não equivale a deploy. A migração de produção continua sujeita ao
fluxo normal de integração e implantação do projeto.

## Regressões de perguntas básicas corrigidas

Após o uso da equipe, foram reproduzidas duas falhas: tentar responder uma
contagem com uma listagem truncada no contexto da IA e interpretar credenciais
de renovação local ausentes como falta de conexão da conta.

- Adicionada operação própria de contagem por conta/origem, com filtros de
  situação e tipo, resultado agregado e páginas de limite verificadas.
- Retirado `configured` do contexto da IA. A validade da conexão considera token
  utilizável ou renovação disponível; nome da empresa ausente não significa conta
  desconectada. Produtos locais e total da conta são informações separadas.
- Repetida a pergunta “quantos produtos temos no bling?” no navegador: resposta
  **265 cadastros**, com fonte Bling e horário de consulta.
- Verificação independente por leitura sequencial: páginas com 100, 100, 65 e
  zero itens, correspondendo a 265 identificadores únicos.
- Repetida a pergunta sobre o projeto/conexão: resposta **Mega10, 45 produtos
  locais, conta Bling conectada para consultas**, sem falsa falta de configuração.
- A contagem interrompe a espera mesmo quando a autenticação do serviço externo
  não responde; nenhum resultado incerto é apresentado como total confirmado.

### Correção de escopo conforme a tela do Bling

O uso seguinte mostrou que o operador esperava a quantidade exibida na tela
**Produtos**, com filtros **Últimos incluídos / Tipo: Produtos**. As contagens
anteriores usavam todos os estados/tipos, e o resultado 50 sem variações incluía
seis produtos excluídos. A contagem completa do escopo amplo não correspondia ao
que o operador queria conferir.

Verificação real somente leitura, com limite 100 e primeira página suficiente
para cada recorte:

| Filtro de situação | Tipo | Quantidade |
| --- | --- | ---: |
| Últimos incluídos | Produtos | 44 |
| Ativos | Produtos | 44 |
| Inativos | Produtos | 0 |
| Excluídos | Produtos | 6 |
| Todos os estados | Produtos | 50 |
| Últimos incluídos | Simples | 17 |
| Últimos incluídos | Pais com variações | 27 |

O padrão agora é **44**, compatível com o print enviado. A ferramenta continua
permitindo outros recortes explícitos, mas não inclui excluídos ou variações
individuais por padrão. Regressões reproduziram primeiro o retorno incorreto
de 265 para esse caso e depois passaram com 44. A mesma conversa que continha
a resposta de 50 foi reaberta no navegador e respondeu 44 com os filtros corretos.
