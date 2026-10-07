# Deploy com imagem pronta

O deploy do PR #107 foi cancelado depois de 12min53s ainda na compilação do Next. O mesmo commit terminou o build da CI em 90s. No painel, o servidor de 2 núcleos estava com CPU em 100%. O usuário aprovou compilar no GitHub, publicar uma imagem privada e fazer o EasyPanel apenas baixá-la e iniciá-la.

## Fluxo

A CI existente continua validando tipos e testes. Um segundo job depende desse sucesso, compila uma imagem Linux amd64, inicia o container com credenciais fictícias e testa health, login, arquivos estáticos, Prisma gerado, binários nativos e arquivos usados pelos downloads de robôs/extensão. PRs validam sem publicar. Pushes em main publicam exatamente a imagem testada no GHCR privado, com tag do SHA completo e uma tag main. Nenhuma credencial de produção é necessária para o build. Actions externas ficam fixadas por SHA.

A imagem web usa output standalone do Next, public e .next/static. assets, scripts e tools/ml-pricing-extension são copiados explicitamente: fontes e ícones são lidos em runtime e os scripts compõem os ZIPs baixados pelos operadores. O Dockerfile.worker permanece independente. O servidor não executa migrations no boot.

## Transição e operação

Antes do merge, desativar o Auto Deploy da fonte GitHub do serviço web para impedir outro build no VPS. Depois da publicação bem-sucedida, mudar apenas a fonte desse serviço para Docker Image, usando a tag SHA testada e autenticação read:packages do GHCR. Preservar ambiente, domínio, porta 3000 e volumes. Confirmar health e build publicado antes de considerar concluído.

O registro permanece privado. Se a autenticação existente não permitir leitura de packages, o proprietário precisará configurar uma credencial com read:packages no painel; não publicar a imagem como alternativa. A automação de novos deploys pode usar o Deployment Trigger URL como secret, depois de a fonte Docker Image estar configurada; até essa ativação, a CI só publica e registra a referência imutável.

## Validação

Testar o standalone em uma pasta isolada sem node_modules do projeto. Rodar o smoke dentro da imagem real na CI. Publicar somente depois do smoke. Comparar tamanho da imagem e inspecionar no EasyPanel que o novo deploy usa pull, sem npm ci ou next build. Retorno operacional: escolher uma tag SHA publicada anteriormente; manter o worker e banco fora desta mudança.
