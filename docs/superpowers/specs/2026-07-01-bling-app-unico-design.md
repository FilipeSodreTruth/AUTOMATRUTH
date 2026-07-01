# Bling: app único da empresa (OAuth multi-tenant, híbrido) — Design

- **Data:** 2026-07-01
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** trocar a conexão Bling de "um app por cliente" para "um app único da empresa" via OAuth, mantendo o modelo antigo funcionando durante a transição (híbrido).

## 1. Contexto e problema

Hoje cada projeto conecta o **próprio app Bling**: o usuário cria um app em `developer.bling.com.br`, cadastra `clientId`/`clientSecret` no `ProjectBlingApp`, e conecta via OAuth. Isso não escala — cada cliente precisa criar e manter um app.

**Objetivo:** um **único app da empresa** (Truth Commerce) autoriza as contas Bling dos clientes via OAuth. Quem faz a conexão são os **colaboradores internos** (não o cliente final).

**Restrição do Bling:** um app "privado" só autoriza a própria conta. Para autorizar contas de **terceiros**, o app precisa ser **homologado/público**. A homologação é um passo do lado Bling, feito depois; durante o desenvolvimento testamos com a conta Bling da própria empresa.

## 2. Decisões (do brainstorming)

- **Híbrido (não cutover):** o app da empresa é o **padrão** para conexões novas; projetos que já têm app próprio rodando continuam nele até finalizarem. Sem quebra, sem reconexão forçada.
- **State cru (sem HMAC):** como quem conecta é colaborador interno, o risco de CSRF é baixo; mantemos o `state = projectId` simples.
- **Salvaguarda `accountName`:** após conectar, exibir o nome da empresa/conta Bling vinculada, para o colaborador confirmar que ligou a conta certa ao projeto certo (evita erro operacional em cenário multi-cliente).
- **Homologação depois:** não bloqueia o código; dev/test com a conta própria.

## 3. Arquitetura

### 3.1 Resolução de credencial (núcleo) — `lib/bling-client.ts`

Função nova, ponto único de decisão:

```
getBlingCredentials(projectId) →
  1. ProjectBlingApp do projeto tem clientId E clientSecret preenchidos? → usa os do projeto (legado)
  2. senão → usa process.env.BLING_CLIENT_ID / BLING_CLIENT_SECRET (app da empresa)
  3. nenhum dos dois → erro claro ("app Bling da empresa não configurado")
```

Todas as funções que hoje leem `app.clientId`/`app.clientSecret` direto passam a chamar `getBlingCredentials(projectId)`: `buildBlingAuthorizationUrl`, `exchangeBlingAuthorizationCode`, `getBlingAccessToken`, `refreshAccessToken`. Os **tokens continuam por projeto** no `ProjectBlingApp`; só a **origem** do clientId/secret muda.

### 3.2 Schema — `ProjectBlingApp`

Mudança **aditiva e não-destrutiva** (nenhuma linha existente alterada):

- `clientId` → `String?` (opcional). `clientSecret` → `String?` (opcional). **Preenchidos = app próprio (legado); nulos = app da empresa.**
- Novo campo `accountName String?` — nome da conta Bling vinculada (salvaguarda).
- Tokens (`accessToken`/`refreshToken`/`expiresAt`/`scope`) inalterados.
- Migração Prisma: afrouxa `NOT NULL` de 2 colunas + adiciona 1 coluna. Comentário do modelo atualizado para refletir o duplo papel. Nome do modelo mantido (renomear geraria churn sem ganho).
- Modelo legado `BlingCredential` (id="default", sem uso) fica como está — fora de escopo.

### 3.3 Fluxo OAuth

- **`/api/bling/oauth/start`:** chama `getBlingCredentials(projectId)` para o `clientId` (próprio ou da empresa). Se nenhum existir → erro. Redireciona com esse clientId e `state = projectId`. Projeto **novo** (sem linha `ProjectBlingApp`) já consegue iniciar usando o app da empresa, sem cadastrar nada antes.
- **`/api/bling/oauth/callback`:** troca `code` por token usando o **secret resolvido**. `saveTokens` passa de `update` → **`upsert`** (cria a linha se não existir, com `clientId/secret = null` na conexão via app da empresa; atualiza se existir). Após conectar, faz uma chamada **best-effort** à API do Bling para obter o **nome da empresa/conta** e salva em `accountName`; se falhar, não bloqueia (token válido = conectado). Tela de sucesso mostra "conta vinculada: `<Empresa>`". State cru, callback sem checagem extra de sessão (como hoje).
  - *Nota de implementação:* o endpoint exato de "dados da empresa" do Bling v3 é confirmado na implementação (via docs/Context7). É apenas um rótulo.

### 3.4 UI — `components/BlingProjectPanel.tsx` + `getBlingConnectionStatus`

Dois modos, decididos pelo status:
- **Modo Empresa (padrão):** app da empresa no env e projeto **sem** app próprio → some o formulário/guia; aparece só o botão **"Conectar Bling"** ("Vincula a conta Bling do cliente a este projeto pelo app da empresa"). Um clique → `/oauth/start`.
- **Modo App Próprio (legado):** projetos que **já têm** clientId/secret → mantém a tela atual (guia + formulário). Disponível também como bloco recolhível **"Usar meu próprio app Bling (avançado)"**.
- **Conectado:** badge vira **"Conectado · `<Nome da Empresa>`"** (o `accountName`). Reconectar/Desconectar como hoje.
- **Suporte no back:** `getBlingConnectionStatus` passa a retornar `mode` (`"company"`/`"own"`), `companyAppAvailable` (env presente) e `accountName`.
- Texto do rodapé atualizado ("Conecta pelo app da empresa; o token renova sozinho.").

### 3.5 Configuração / deploy

- `BLING_CLIENT_ID` + `BLING_CLIENT_SECRET` no EasyPanel, **só no serviço web** (o worker não usa Bling). As chaves já existem no `.env.example`.
- App no Bling: redirect `https://.../api/bling/oauth/callback`, escopos **Produtos + Estoques** (os únicos endpoints usados: `/produtos`, `/depositos`, `/estoques`). Homologação para terceiros = passo posterior do lado Bling.

## 4. Testes (Vitest)

Focados na lógica nova (fetch/prisma mockados; a troca code→token e a API do Bling são de integração, validadas no teste manual):

1. **`getBlingCredentials`:** (a) projeto com clientId/secret próprios → retorna os do projeto; (b) sem → retorna os do env; (c) nenhum → erro.
2. **`buildBlingAuthorizationUrl`:** usa o clientId resolvido.
3. **`saveTokens` (upsert):** cria a linha quando não existe; atualiza quando existe.
4. **`getBlingConnectionStatus`:** retorna `mode`/`companyAppAvailable`/`accountName` corretos nos casos empresa, próprio e desconectado.

## 5. Fora de escopo (não-objetivos)

- Migração/reconexão forçada dos clientes que já usam app próprio (continuam no modelo deles).
- Remoção/rename do modelo `BlingCredential` legado ou do `ProjectBlingApp`.
- State assinado (HMAC) / checagem de sessão no callback.
- Homologação do app no Bling (passo externo, do usuário).

## 6. Migração / rollout

- Deploy **sem quebra:** linhas de projetos com app próprio ficam intactas → seguem no modelo legado. Migração aditiva no schema.
- Conexões **novas** usam o app da empresa automaticamente (após `BLING_CLIENT_ID/SECRET` no env do web).
- Nenhuma reconexão forçada. Cada cliente migra para o app da empresa quando reconectar (removendo o app próprio, se quiser).
