# Busca e filtro de projetos por pessoa

## Objetivo e decisão aprovada

Na página `/projects`, localizar projetos sem usar a busca do navegador e consultar todos os projetos de uma pessoa. Pessoa corresponde ao dono ou a qualquer colaborador atual do projeto. Branch: `feat/filtros-projetos`.

## Interface e comportamento

- Barra acima dos cartões, junto às abas Bling e Olist, com campos rotulados Buscar projetos e Pessoa.
- Busca instantânea por trecho do nome ou descrição, desconsiderando acentos, maiúsculas e espaços nas extremidades. Descrição nula equivale a texto vazio.
- Seletor com Todas as pessoas e participantes dos projetos acessíveis, ordenados por nome, exibindo nome e e-mail (somente e-mail quando não houver nome). Identificação e deduplicação por ID de usuário.
- Selecionar uma pessoa mantém projetos em que seu ID corresponde ao dono ou a um colaborador. Cada projeto aparece uma única vez.
- Busca, pessoa e aba ERP combinam-se por interseção. Alternar a aba preserva busca e pessoa. As opções de pessoa permanecem estáveis ao pesquisar ou alternar abas.
- Limpar filtros limpa busca e pessoa, mantendo a aba selecionada.
- Contagem de projetos exibidos em relação ao total da aba; mensagem específica quando filtros não encontram resultados, distinta da mensagem de aba sem projetos.
- Projetos arquivados continuam na lista como atualmente e participam dos filtros.
- A lixeira permanece uma seção separada. Busca, pessoa e ERP também filtram seus cartões, com contagem própria e mensagem de nenhum resultado quando aplicável. A contagem principal não inclui a lixeira.
- Controles adaptam-se a telas estreitas e possuem rótulos acessíveis. A atualização da quantidade usa anúncio discreto para leitores de tela.

## Dados e arquitetura

Preservar o escopo de autorização existente de `/projects`: administrador acessa os projetos disponíveis no seu escopo; demais usuários acessam projetos próprios ou compartilhados. Carregar dono e colaboradores somente desses projetos, selecionando ID, nome e e-mail. Não consultar ou enviar o diretório completo de usuários.

Ampliar os dados dos cartões enviados a `ProjectsBoard` com participantes mínimos para o filtro. Derivar opções de pessoas dos cartões acessíveis e da lixeira, deduplicando por ID. Executar filtragem em memória, sem novas chamadas por tecla, sem alterar a ordem existente e sem migração do banco. Centralizar normalização e predicado em utilitário puro para testar os casos combinados.

## Falhas e limites

Manter tratamento atual de falhas no carregamento da página e nas ações dos cartões. A filtragem local não introduz requisições nem estado de carregamento. Atualizações dos projetos pelo fluxo existente devem recalcular resultados com os filtros atuais. Os filtros duram enquanto o componente estiver montado; persistência em URL ou armazenamento local fica fora do escopo.

## Verificação

Testar busca com acentos e caixa, espaços e descrição nula; dono e colaborador; pessoas homônimas com IDs distintos; deduplicação de participantes; combinação dos filtros e separação por ERP; projetos arquivados e lixeira. Verificar a integração dos dados de participantes sem ampliar o escopo de acesso. Conferir controles, limpeza, contagens e estados vazios na interface. Executar testes pertinentes existentes e verificação de tipos, registrando eventuais falhas anteriores alheias à alteração.
