# Deploy da imagem web pelo GitHub

O workflow CI valida tipos e testes; depois compila uma imagem Linux amd64, inicia o container e executa `scripts/smoke-web-image.mjs`. PRs não publicam. Em main, publica a imagem exata aprovada no GHCR privado:

- `ghcr.io/filipesodretruth/automatruth:sha-<SHA completo>`: versão para implantação e rollback.
- `ghcr.io/filipesodretruth/automatruth:main`: versão mais recente aprovada, para deploy automático.

O resumo do job `imagem-web` contém a referência e o digest. O smoke imprime o BUILD_ID do Next para comparar com a versão servida em produção.

## Primeira implantação

1. Desativar **Implantação Automática** da fonte GitHub do serviço `automatruth/automatruth` antes de mergear o PR. Isso impede outro build no VPS durante a transição.
2. Aguardar o job `imagem-web` publicar a imagem após o merge.
3. No serviço web, abrir **Fonte → Imagem Docker**. Usar a referência SHA publicada no resumo do job.
4. Para GHCR privado, preencher usuário GitHub `FilipeSodreTruth` e, como senha, um PAT classic com **read:packages** e acesso ao pacote. O token existente com apenas `repo` não basta. Não colocar o PAT no repositório ou em logs; mantê-lo no campo de credencial do painel.
5. Preservar as variáveis de ambiente existentes, domínio, porta interna 3000 e volumes. Não ativar criação de `.env`: a fonte de imagem recebe o ambiente em runtime.
6. Salvar a fonte e clicar **Implantar**. A ação deve baixar a imagem; não deve executar `npm ci` nem `next build`.
7. Confirmar `/api/health`, login, BUILD_ID e navegação autenticada. A mudança inclui a paginação e miniaturas do PR #107.

A primeira publicação de um pacote GHCR é privada. Preservar essa visibilidade. O build usa URLs fictícias; banco, auth, Supabase e chaves de IA continuam sendo configurados apenas no runtime do EasyPanel. O worker usa `Dockerfile.worker` e não é alterado. Jobs administrativos que usam Prisma CLI/tsx continuam na imagem de worker ou em ambiente de administração: a imagem web standalone contém apenas as dependências de runtime do site.

## Deploy automático das próximas versões

Depois de validar a primeira imagem:

1. Mudar a referência da fonte para `ghcr.io/filipesodretruth/automatruth:main`, preservando as credenciais do registro.
2. Em **Implantações**, obter o **Deployment Trigger URL** desse serviço web.
3. Guardar a URL em um GitHub Actions secret chamado `EASYPANEL_DEPLOY_URL`.
4. Definir a GitHub Actions variable `EASYPANEL_IMAGE_DEPLOY_ENABLED` como `true`.

O último passo da CI aciona o painel somente depois de publicar a imagem aprovada. A integração fica desativada enquanto a variável não for `true`, para não disparar a antiga fonte GitHub. A URL contém um token e não deve aparecer em logs. Reexecução manual usa **Actions → CI → Run workflow**, selecionando main. A concorrência serializa o job de imagem por ref, com `queue: max`, para evitar publicações simultâneas da tag main e preservar jobs pendentes que terminem a validação fora de ordem. Antes de publicar, o job confirma que seu SHA ainda é o atual de main.

## Configuração do serviço web

- Não preencher `Command` nem `Arguments`.
- Health check HTTP: porta `3000`, caminho `/api/health`, status `200`.
- `DATABASE_URL` no pooler de transações, com `connection_limit=5` e `pool_timeout=30`. `DIRECT_URL` só para migrations.
- Serviços separados do site: `automatruth-worker` (imagens pagas, `Dockerfile.worker`) e `olist-cron` (renova o token do Olist; parado, a conexão cai em cerca de 1 dia).

## Rollback

Desativar `EASYPANEL_IMAGE_DEPLOY_ENABLED`, escolher uma tag `sha-...` publicada anteriormente na fonte Docker Image e implantar. Não executar migrations para trocar a imagem. Voltar ao fluxo GitHub exige reconfigurar a fonte e reativar Auto Deploy; esse caminho volta a compilar no VPS.

## Referências

- [Publicação de imagens no GitHub](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images)
- [Fonte Docker Image no EasyPanel](https://easypanel.io/docs/services/app)
- [Standalone do Next](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)
