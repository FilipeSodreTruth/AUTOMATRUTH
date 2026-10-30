# Validação essencial do assistente — 30/10/2026

**Resultado:** validação local concluída, inclusive execução em modo de produção. Publicação no EasyPanel ainda não executada. Não foi criado ambiente/serviço externo nem alterado cadastro comercial no Bling.

O usuário pediu manter o EasyPanel existente, sem homologação separada. O procedimento de publicação está em `docs/assistant-easypanel-release.md`.

## Evidências desta rodada

- **3.082 testes aprovados**, 7 testes pagos opcionais desativados; TypeScript, `git diff --check` e build otimizado de produção aprovados. Inclui testes de PostgreSQL real, além da suíte unitária completa do app.
- Os dois testes antigos do robô de imagens ainda esperavam modelos antigos e substituição por `CODEX_MODEL`. Corrigidas somente as expectativas para a política que o código já aplica (`gpt-6-luna` fixo); nenhuma mudança no comportamento do robô.
- **Cinco operadores com sessões HTTP reais na Mega10:** três consultas simultâneas aceitas, duas recusadas com 429 pelo limite e concluídas após nova tentativa. Todos receberam o SKU QBL correto, nome e R$ 30,99. Tempos das respostas concluídas: aproximadamente 6,7–9,5 segundos. Quinze chamadas de geração/revisão contabilizadas, custo total informado US$ 0,001932570, sem reserva pendente. É um ensaio específico, não uma estimativa universal de custo/latência.
- Repetição idempotente devolveu a mesma resposta sem nova execução ou chamada ao modelo. Usuários/sessões de teste removidos; o ledger das consultas realmente pagas foi preservado.
- **Renovação concorrente corrigida:** reproduzida falha do segundo leitor enquanto outro renovava OAuth. Agora cinco leitores compartilham uma troca, com espera limitada/cancelável. Desconexão, reconfiguração e substituição da conta invalidam a espera. A espera exige token efetivamente renovado; iniciar uma nova autorização não é confundido com refresh concluído. **25 testes de autenticação aprovados**, com 400/401/403, timeout e concorrência simulados sem afetar a conta real.
- **Falhas controladas:** 429/5xx nas leituras; 402 (sem crédito), 429 e timeout no provedor; custo ausente, falha ao salvar cobrança e excesso acima da reserva. Custos indeterminados mantêm reservas; excessos pausam o projeto. Não foram provocadas revogações ou falhas reais na Mega10.
- **Modo de produção local (`next start`):** healthcheck, sessão, assistente, consulta real Luna com 45 produtos locais, painel/cotas/alertas e cookies Secure/HttpOnly verificados. Desktop/celular sem erro JavaScript ou overflow horizontal da página. O PostgreSQL local sem TLS recebeu configuração de teste explícita; nenhuma regra TLS de produção foi afrouxada.
- **Alertas no painel admin:** 80% do orçamento, teto comprometido, custo indeterminado, excesso, pausa e falhas/execuções sem término. Reservas não são apresentadas como faturamento. Contagens usam agregações completas, não a amostra de 100 chamadas. Um alerta de projeto pausado foi acionado pela política de um projeto temporário e conferido no navegador em modo de produção. Os avisos são calculados ao abrir/atualizar o painel; não há envio externo.
- **Backup/restauração local:** dump privado restaurado em banco temporário separado; 45 produtos e tabelas de OAuth/ledger conferidos. Banco temporário removido, origem intacta. Isso não substitui o backup de produção.
- Revisão independente corrigiu o caso de refresh forçado concorrendo com início de autorização; revisão seguinte sem achados pendentes.

## Proteções já verificadas anteriormente

- 17 checks HTTP reais para isolamento de usuários/projetos, histórico/relatórios/CSV, sessão anônima/cliente, origem externa, remoção de colaborador e projetos arquivados/excluídos. Política de acesso permanece por projeto ativo; conversas são privadas por autor.
- Transporte comercial exclusivo GET, rotas fixas, sem ferramentas genéricas de HTTP/SQL/código, escopos de visualização validados e credenciais criptografadas. MCP oficial de autorização ampla permanece desativado.
- Ledger e bloqueios no servidor: inicialmente 100 execuções por pessoa/dia, US$ 5 por projeto/dia, US$ 0,25 por execução, 5 segundos entre envios e 3 simultâneas por projeto. Apenas administrador ajusta cotas. Nova conversa/exclusão não reinicia os contadores.
- O Luna recusou assunto alheio ao projeto sem ferramentas de negócio. Não há alegação de que um prompt garante perfeição ou substitui as permissões aplicadas no servidor.
- `.dockerignore` exclui artefatos locais com sessões, tokens, configurações, backups e worktrees. Não foi criada imagem Docker nesta máquina; o deploy continua usando a infraestrutura atual.

## Decisões confirmadas

Qualquer operador autorizado no projeto pode conectar, substituir e desconectar sua conta Bling compartilhada. Colaboradores podem consultar todas as áreas concedidas, incluindo financeiro e contatos. Isso não permite consultar projetos alheios, executar pagamentos ou alterar dados comerciais.

## O que depende do deploy atual

- Migrações commitadas e variáveis no serviço atual, backup de produção e identificação da versão anterior para rollback.
- Callback HTTPS e consentimento do aplicativo próprio no domínio publicado. Não copiar banco, cookies ou refresh tokens locais para outra instância independente.
- Conferir tempo do proxy e uma consulta conhecida no domínio publicado. O teste local não comprova TLS/proxy/configuração do EasyPanel.
- Somente Mega10 está conectada neste banco local; nenhuma outra conta real foi apresentada como testada. A validação entre usuários/projetos usou fixtures isoladas.
- Uso acompanhado por colaboradores reais continua distinto das sessões automatizadas deste ensaio. Não foram enviadas mensagens ou convites à equipe.

Artefatos privados reproduzíveis ficam em `.superpowers/local-preview/`, ignorados pelo Git: resultados de cinco usuários, produção local, backup/restauração, custo, isolamento e logs de teste/build. Não publicar esses arquivos.
