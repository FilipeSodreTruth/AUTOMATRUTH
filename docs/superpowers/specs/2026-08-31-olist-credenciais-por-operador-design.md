# Credenciais Olist para operadores e donos

## Objetivo

Permitir que administradores, donos do projeto e operadores com acesso ao projeto configurem e controlem a conexão Olist/Tiny. Usuários com perfil `cliente` que não sejam donos continuam podendo consultar o status da integração, mas não podem alterar credenciais nem iniciar ou encerrar a conexão.

## Política de autorização

Uma pessoa pode gerenciar a conexão Olist quando já possui acesso ao projeto e satisfaz pelo menos uma destas condições:

- tem perfil `admin`;
- é dona do projeto, independentemente do perfil;
- tem perfil `operador`.

Um colaborador com perfil `cliente` que não seja dono não pode salvar ou remover credenciais, iniciar o OAuth, reconectar nem desconectar o Olist.

A verificação de acesso existente continua sendo a primeira barreira: ninguém pode consultar ou administrar um projeto ao qual não tenha acesso. A nova política é uma segunda verificação aplicada apenas às operações sensíveis da integração.

## Interface

A página `/olist` calcula a permissão com o usuário da sessão e o projeto atual. Quando autorizado, o `OlistProjectPanel` mostra as instruções, o Client ID, o campo de Client Secret e os controles de conexão. Quando não autorizado, mostra apenas o status e a orientação para procurar um responsável.

O modal de conexão na página `/projects` usa a mesma política, considerando o perfil do visitante e se ele é dono do cartão de projeto aberto. Isso elimina a divergência atual em que `/olist` esconde o formulário de operadores, enquanto o modal usa o valor permissivo padrão do componente.

O Client Secret nunca é devolvido ao navegador. O status pode devolver o Client ID já existente e indicadores booleanos de configuração/conexão, mantendo o comportamento atual.

## API e fluxo OAuth

As seguintes operações exigem permissão de gerenciamento:

- `POST /api/olist/app`, para salvar Client ID e Client Secret;
- `DELETE /api/olist/app`, para desconectar ou remover a configuração;
- `GET /api/olist/oauth/start`, para iniciar conexão ou reconexão.

Cada rota primeiro resolve um projeto acessível e depois aplica a política de gerenciamento. A ausência de acesso continua produzindo a resposta atual de projeto não encontrado ou sem acesso. Um usuário que enxerga o projeto, mas não pode administrar a integração, recebe HTTP `403` com uma mensagem em português.

O callback OAuth permanece público e protegido pelo `state` assinado de curta duração. Como somente uma pessoa autorizada pode emitir esse `state` pelo endpoint de início, o callback não precisa consultar a sessão do navegador.

`GET /api/olist/status` permanece disponível a qualquer usuário que tenha acesso ao projeto, pois não expõe o Client Secret nem tokens.

## Organização do código

A regra será centralizada em um helper de autorização, em vez de ser repetida nas páginas e rotas. O helper recebe os campos mínimos do usuário e do projeto e responde se a conexão ERP pode ser gerenciada. Assim, interface e API usam a mesma definição de admin, dono e operador.

Não haverá alteração no schema, nas credenciais já salvas, no cliente HTTP Olist nem no mecanismo de renovação de tokens.

## Erros e segurança

- Perfil sem permissão recebe `403`, sem indicação de Client Secret ou token.
- Projeto inexistente ou inacessível mantém a resposta genérica existente, evitando revelar sua existência.
- Client Secret e tokens continuam exclusivamente no banco e no servidor.
- Salvar novas credenciais mantém o comportamento atual de substituir as credenciais do projeto.

## Testes e critérios de aceite

Os testes automatizados devem demonstrar que:

- admin pode gerenciar a conexão;
- dono pode gerenciar a conexão, inclusive se seu perfil não for `operador`;
- operador com acesso pode gerenciar a conexão;
- cliente não proprietário não pode gerenciar a conexão;
- a página `/olist` mostra o formulário para um operador autorizado;
- as rotas sensíveis aplicam a política compartilhada;
- o status continua consultável sem expor o Client Secret.

A mudança estará concluída quando esses testes, a suíte completa e o TypeScript passarem sem regressões.
