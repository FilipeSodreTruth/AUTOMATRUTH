# Prontidão para liberação do assistente — 30/10/2026

Estado: ainda não liberar amplamente aos colaboradores. Código em `feat/assistente-projeto-consulta`; sem deploy, migração de produção ou alteração comercial no Bling nesta auditoria.

## Evidência obtida

- 404 testes automatizados do assistente aprovados na revisão anterior, 7 testes pagos opcionais não executados. Esses testes não equivalem a homologação do ambiente publicado.
- Build otimizado de produção executado com Next.js 15.5.18 em cópia isolada dos arquivos rastreados, usando somente PostgreSQL local. Compilação, tipos e geração de páginas concluídos com exit 0. Avisos sobre `runtime` reexportado nos dois endpoints `/start`; o padrão Node.js foi usado. Não é um teste de container.
- 17 checks HTTP reais com autenticação, autorização e PostgreSQL locais, sem mocks dessas camadas. Dois operadores, dois projetos e um usuário cliente temporários, removidos ao terminar. Validado: proprietário acessa sua conversa; outro operador do mesmo projeto não acessa histórico, relatório, exportação, exclusão ou envio; listagem não inclui conversa alheia; projeto solicitado diferente do ativo e cookie de projeto sem acesso recusados; sessão anônima/cliente recusada; origem externa recusada; remoção de colaborador, arquivamento e exclusão lógica revogam acesso na requisição seguinte.
- Revisão independente não encontrou quebra confirmada do isolamento de histórico/projeto ou meio de executar escrita comercial no assistente. Transporte nativo só GET, rotas fixas, escopos verificados, credenciais criptografadas e estado OAuth vinculado ao usuário/projeto.
- Risco de empacotamento identificado e corrigido: `.dockerignore` não excluía artefatos locais ignorados pelo Git. Adicionados `.superpowers`, `.worktrees`, variantes privadas de `.env`, sessão Playwright e arquivos locais de token/diagnóstico. Isso impede sua inclusão por `COPY . .` quando construído da máquina de desenvolvimento. O daemon Docker não está disponível nesta máquina: a imagem e o conteúdo efetivo do contexto ainda precisam ser verificados no ambiente de build.

## Decisões de permissão confirmadas pelo usuário

O usuário confirmou nesta auditoria que qualquer operador autorizado no projeto pode conectar, substituir e desconectar a conta Bling compartilhada. Manter a política atual no servidor.

O usuário também confirmou que os colaboradores podem consultar contas a pagar/receber e cadastros de clientes/fornecedores, além das demais áreas já concedidas. Não foi solicitado controle individual por área; manter o acesso apenas aos projetos autorizados e exclusivamente para leitura comercial. Essa decisão não permite consultar projetos alheios ou executar pagamentos/alterações.

## Portões antes da liberação ampla

1. **Permissões:** políticas acima confirmadas e servidor mantido. Repetir testes de revogação durante uma investigação em andamento e troca de projeto durante a resposta; a rodada HTTP atual validou requisições posteriores, não uma chamada de IA longa em curso.
2. **Homologação da publicação:** banco separado para homologação; migrations revisadas e backup restaurável; `ASSISTANT_AI_MODEL=openai/gpt-6-luna`, chave de IA do servidor, `APP_BASE_URL` HTTPS correto e chave de criptografia estável em segredo do ambiente. Validar callback, consentimento real exclusivamente de leitura, renovação, revogação e reinício do processo. Não copiar sessão/banco/tokens locais para produção nem criar cópias concorrentes do mesmo refresh token.
3. **Infraestrutura:** executar build da imagem com contexto sanitizado, confirmar que os artefatos privados não estão na imagem, iniciar com `next start`, conferir tempo do proxy compatível com a rota de 180 segundos, memória e pool de conexões. Healthcheck atual verifica processo; não comprova acesso ao banco/Bling/modelo. Plano de rollback e restauração precisam de ensaio.
4. **Carga e custo:** simular pelo menos cinco colaboradores simultâneos, repetição de envio e refresh concorrente; validar 429 do Bling/OpenRouter, 401/403, ausência de crédito e timeout. Há limites por turno e lease por usuário/projeto, mas não uma fila/cota global por conta Bling nem teto de gasto diário do assistente por usuário/projeto.
5. **Qualidade do Luna:** repetir perguntas críticas com referência independente e dados de mais de uma conta: recortes/status/variações, SKU local versus Bling, preços zero/nulos, estoque, pedidos versus notas e planilhas. Os testes de modelos anteriores demonstram melhora, não uma taxa definitiva de acerto. Incluir entrada adversarial em texto de produtos e arquivos; dados consultados não podem funcionar como instruções nem expandir a conta/projeto.
6. **Operação:** evidências e parte dos tokens/custo já são salvos, mas falta uma visão operacional consolidada com modelo/versão, usuário/projeto, execução, duração, motivo da falha e custo — inclusive falhas antes de salvar a resposta —, alertas e procedimento de investigação. Definir retenção de conversas/planilhas e tratamento dos dados enviados ao provedor. Não registrar segredos.

## Liberação recomendada

Com as permissões confirmadas, homologar a publicação e estabelecer limites/diagnóstico antes de um piloto pequeno com dois colaboradores. Acompanhar consultas com resposta conhecida e falhas reais; liberar o restante depois dos critérios aprovados. Nenhuma checagem permite prometer que um modelo nunca produzirá uma resposta errada.

Scripts/resultados reproduzíveis locais: `.superpowers/local-preview/release-isolation.cjs`, `release-isolation-results.json`, `release-build.cjs`, `release-build-result.json`. Os arquivos de execução são ignorados e não devem ser publicados.
