# AUTOMATRUTH — 5 ajustes (prompts + UI/tema + guia de apps)

Data: 2026-07-14
Status: aprovado (design), pendente de plano de implementação

## Contexto

Cinco correções pontuais e independentes, pedidas pelo dono a partir do uso real
com colaboradores. Duas são de **prompt** (qualidade da geração por IA) e três são
**técnicas/UX**. Cada uma é isolada e testável por conta própria.

Ordem sugerida (do mais isolado ao mais transversal):
**#4 → #1 → #2 → #5 → #3**.

---

## 1. SKU não pode aparecer no título nem na descrição

### Problema
Às vezes o SKU/código interno do produto aparece no `titulo_seo` ou na
`descricao_html` gerados pela IA. Não pode acontecer.

### Causa raiz
- `lib/ai-copy.ts:48-54` — ao montar `sheetForPrompt` (o dump da planilha enviado
  ao modelo), só são removidas as chaves de **link** (`LINK_KEYS`) e **custo**
  (`COST_KEYS`) e valores que sejam URL. **Nenhuma chave de código é filtrada.**
- `lib/ai-copy.ts:150-151` — esse dump entra literalmente no prompt em
  `Dados da planilha: ${JSON.stringify(sheetForPrompt, null, 2)}`.
- `lib/curation-engine.ts` injeta o SKU em vários campos que sobrevivem ao filtro:
  `Codigo` (`:17`), `RowId` (`:12,15`, no formato `row_<linha>_<sku>`),
  `CodigoPai`/`ParentSku` (`:49,52`).
- Nas "Regras obrigatorias" (`lib/ai-copy.ts:95-114`) há regra para **não tratar o
  SKU como marca** (`:101`) e para **nunca escrever o NCM** (`:100`), mas **nenhuma
  regra proíbe o SKU/código de aparecer no título/descrição**.

Ambos os fluxos (lote em `app/api/products/generate-all/route.ts` e o de variações)
passam por `buildProductCopyPrompt`, então a correção no builder cobre os dois.

### Mudança (cinturão + suspensório)
1. **Filtrar na fonte:** definir `CODE_KEYS` (case-insensitive) cobrindo pelo menos
   `Codigo`, `Código`, `SKU`, `Código SKU`, `Cod`, `Ref`, `Referencia`,
   `Referência`, `RowId`, `CodigoPai`, `Código Pai`, `ParentSku`. Removê-las de
   `sheetForPrompt` junto com `LINK_KEYS`/`COST_KEYS`. O SKU não é necessário para
   escrever título/descrição de venda.
2. **Regra explícita no prompt:** acrescentar uma linha nas Regras obrigatorias:
   *"NUNCA inclua SKU, código interno, referência ou código de linha (ex.: Codigo,
   RowId, ParentSku) no título nem na descrição — são de uso interno e não devem
   aparecer no texto do anúncio."*

### Arquivos
- `lib/ai-copy.ts` (filtro `CODE_KEYS` + nova regra no texto do prompt).

### Aceitação
- Teste unitário: dado um `rawSpreadsheetData` contendo `Codigo`/`SKU`/`RowId`, o
  prompt gerado por `buildProductCopyPrompt` **não** contém esses valores no bloco
  "Dados da planilha".
- Teste unitário: o prompt contém a nova regra explícita sobre não incluir SKU.
- Regressão: geração de título/descrição continua funcionando para um produto de
  exemplo (sem quebrar o parsing do JSON de saída).

---

## 2. Fotos pagas (2 e 3) não podem inventar logo/embalagem

### Problema
As imagens pagas 2 (`2-especificacoes`) e 3 (`3-avaliacoes`), geradas via OpenAI
`gpt-image-*`, frequentemente criam **logos e embalagens diferentes, que não
existem**. Devem usar **estritamente** a embalagem da imagem de referência, nunca
criar uma nova.

### Causa raiz
- Geração é **image edit** com **exatamente 1 referência** anexada
  (`lib/openai-image.ts:49`), baixada por `fetchReference`.
- O prompt é montado em `scripts/image-prompt.mjs` (`buildPrompt`, `:249-369`).
- Já existe o bloco `FIDELITY` (`scripts/image-prompt.mjs:42-47`), **sempre**
  incluído nas imagens 2/3 (`:302`, `:357`), e o cabeçalho
  (`:288`, `:331`) diz *"Use o proprio logo/marca do produto da embalagem; nao
  inventar marcas de terceiros"* — mas **essa frase convida o modelo a desenhar um
  logo**, e não há proibição dura de **recriar/estilizar** logo e embalagem.
- No modo `sceneOnly`/composite (`TEXT_CARD_MODE=composite`), várias salvaguardas
  são omitidas (`:299,301,353,356`), restando só o `FIDELITY`.

### Mudança (somente prompt — decisão do dono)
1. **Endurecer o `FIDELITY`** para uma trava dura sobre logo/marca/rótulo/embalagem:
   *"Reproduza o logotipo, a marca, o rótulo e a embalagem EXATAMENTE como aparecem
   na foto de referência anexada — mesmas letras, cores, símbolos e formas. É
   PROIBIDO criar, redesenhar, estilizar, completar, traduzir ou inventar qualquer
   logotipo, marca, rótulo ou embalagem. Se algum texto/logo não estiver legível na
   referência, mantenha-o neutro ou levemente desfocado; NUNCA invente um novo."*
2. **Trocar a frase do cabeçalho** (`:288`, `:331`) de *"Use o proprio logo/marca da
   embalagem…"* por algo que **não convide a desenhar**, ex.: *"Preserve o
   logo/marca exatamente como na referência; não crie logotipos."*
3. **Reforçar o rodapé da referência** (`:312`): manter *"referência visual ABSOLUTA
   do produto (cor, formato, rotulo, quantidade)"* e acrescentar *"— incluindo o
   logotipo/marca, que devem ser copiados fielmente, nunca inventados."*
4. **Garantir a trava também no modo `sceneOnly`**: o `FIDELITY` já aparece lá;
   confirmar que a nova redação sobre logo/embalagem esteja no `FIDELITY` (não só nos
   blocos omitidos no composite).

### Arquivos
- `scripts/image-prompt.mjs` (blocos `FIDELITY`, cabeçalho, rodapé de referência).

### Aceitação
- Teste unitário/string: `buildPrompt` para os slots `2-especificacoes` e
  `3-avaliacoes`, em ambos os modos (`ai` e `composite`), contém a nova redação de
  proibição de inventar logo/embalagem.
- O texto antigo *"Use o proprio logo/marca do produto da embalagem"* não aparece
  mais (foi substituído).
- **Ressalva:** `gpt-image` é não-determinístico; a redação reduz muito a alucinação,
  mas a validação definitiva é gerar 2-3 produtos reais (custo pago) depois do merge.
  Isso fica registrado como passo de verificação manual, fora do escopo de teste
  automático.

---

## 3. Tema claro/escuro deve persistir por conta (servidor)

### Problema
O modo de cor escolhido pelo colaborador "às vezes" volta ao escuro. Deve persistir
para o usuário e não ser modificado.

### Causa raiz
- O mecanismo local está **correto**: cookie `tc_theme` + `localStorage`
  (`components/ThemeProvider.tsx`, `lib/theme.ts`), prioridade cookie → localStorage
  → `"dark"`, script anti-flash em `app/layout.tsx:14-20`, **sem
  `prefers-color-scheme`** e sem nenhum código que force `dark` automaticamente.
- Middleware (`middleware.ts`) **não** toca em `tc_theme`.
- Logo, o reset "às vezes" vem de **storage local limpo** ou **dispositivo/navegador
  diferente** — a preferência hoje é por-navegador, não por-conta. A fonte de verdade
  precisa passar a ser a **conta** (banco).

### Mudança (preferência atrelada à conta)
1. **Prisma:** adicionar `theme String?` ao model `User` (`prisma/schema.prisma:11`).
   Valores `"dark" | "light" | null`. Gera migração nova.
2. **API `PUT /api/me/theme`:** rota autenticada que valida o valor
   (`dark`/`light`), grava em `user.theme` via Prisma e **re-emite o cookie**
   `tc_theme` na resposta (mantém sincronia). Retorna `{ ok: true }`.
3. **Login (`app/api/auth/login/route.ts`):** após autenticar, se `user.theme`
   existir, adicionar `response.cookies.set(THEME_COOKIE, user.theme, { path: "/",
   maxAge: 1 ano, sameSite: "lax", secure em prod })` — **NÃO httpOnly** (o script
   anti-flash e o client precisam ler). Assim um dispositivo/navegador novo já entra
   com o tema da conta.
4. **`getSessionUser` (`lib/session.ts`):** incluir `theme` no `select` e no tipo
   `SessionUser` (para quem precisar server-side).
5. **Layout (`app/layout.tsx`):** ler o cookie `tc_theme` no server (via
   `cookies()`) e aplicar `data-theme` diretamente no `<html>` (SSR autoritativo,
   **sem query extra**). Manter o script anti-flash para refletir a troca imediata no
   client antes de um reload.
6. **`ThemeProvider` (`components/ThemeProvider.tsx`):** ao alternar/definir o tema,
   além de gravar cookie+localStorage (como hoje), disparar
   `fetch("/api/me/theme", { method: "PUT", body: JSON.stringify({ theme }) })`
   em fire-and-forget (ignora falha — o local já cobre a sessão atual).

### Cobertura
- **Outro PC/navegador:** login semeia o cookie a partir da conta → tema correto.
- **Storage limpo "às vezes":** enquanto logado, cookie de 1 ano persiste; se limpo,
  o próximo login resemeia a partir da conta.
- **Janela residual (aceita):** cookie apagado no meio da sessão sem relogar → escuro
  até a próxima navegação/login. Raro; documentado, não corrigido nesta entrega.

### Arquivos
- `prisma/schema.prisma` (+ migração).
- `app/api/me/theme/route.ts` (novo).
- `app/api/auth/login/route.ts`.
- `lib/session.ts`.
- `app/layout.tsx`.
- `components/ThemeProvider.tsx`.
- Possível uso de `lib/theme.ts` (`THEME_COOKIE`) nos novos pontos.

### Aceitação
- Migração Prisma aplica `theme` em `User` sem quebrar dados existentes (nullable).
- `PUT /api/me/theme` com `{theme:"light"}` autenticado grava no banco e retorna
  `ok:true`; sem sessão retorna 401; valor inválido retorna 400.
- Login de um usuário com `theme="light"` responde com `Set-Cookie tc_theme=light`.
- Verificação manual: escolher claro, apagar cookie/localStorage, relogar → volta em
  claro; logar de outro navegador → entra em claro.

---

## 4. "Detalhes técnicos" deve vir sempre aberto

### Problema
A seção "Detalhes técnicos" (dropdown) vem fechada para colaboradores; precisam
clicar para abrir. Deve vir aberta.

### Causa raiz
- `app/products/[id]/page.tsx:443` — `<CollapsibleSection title="Detalhes técnicos"
  defaultOpen={admin}>`. `admin` vem de `isAdmin(user)` (`:48`): abre por padrão só
  para **admin**; operador (colaborador) vê **fechado**.
- `CollapsibleSection` usa `defaultOpen` só no estado inicial (`useState(defaultOpen)`,
  `components/CollapsibleSection.tsx:31`). É o **único** uso com esse rótulo.

### Mudança
Trocar `defaultOpen={admin}` por `defaultOpen` (sempre aberto) na linha 443.

### Arquivos
- `app/products/[id]/page.tsx`.

### Aceitação
- Verificação manual: como operador não-admin, abrir um produto → "Detalhes
  técnicos" já aparece expandido.
- (Se houver teste de componente de página, ajustar; caso contrário, verificação
  visual basta — é mudança de 1 linha.)

---

## 5. Nova aba: "Como criar os apps (Bling e Olist)"

### Problema
Colaboradores não sabem **criar** os aplicativos OAuth do cliente no Bling e no
Olist. A ajuda atual só cobre **conectar** (`/ajuda`, seções `bling`/`olist`), não a
**criação do app** no portal do desenvolvedor. Precisa de um passo a passo detalhado.

### Causa raiz / estado atual
- A sidebar global (`components/AppShell.tsx:36-40`) tem no rodapé (`footerNav`) os
  itens `"Como funciona"` (→ `/ajuda`) e `"Configurações"` (→ `/settings`).
- A rota `/ajuda` renderiza seções colapsáveis a partir de `HELP_SECTIONS`
  (`lib/help-content.ts`).

### Dados técnicos reais (para o conteúdo ser preciso, não genérico)
**Bling** (`lib/bling-client.ts`):
- Portal do desenvolvedor: `developer.bling.com.br`.
- Tipo de aplicativo: **Web**.
- URL de autorização: `https://www.bling.com.br/Api/v3/oauth/authorize`.
- **Redirect URI**: `blingRedirectUri()` = `BLING_REDIRECT_URI` ou
  `${APP_BASE_URL}/api/bling/oauth/callback`. A página deve **exibir o valor real**
  (é Server Component; chama `blingRedirectUri()`).
- Escopos: marcados **no portal** ao criar o app (o authorize do Bling não manda
  `scope`). Necessário incluir **Produtos** (leitura/gravação) para o envio funcionar.
- Modelo por-cliente: cria app na conta do cliente, cola Client ID/Secret nos campos
  do app na tela **Bling** do projeto (há também o app único da empresa via env, mas
  o guia é para criar o app do cliente).

**Olist ERP / Tiny** (`lib/olist-client.ts`):
- Portal: conta **Tiny do cliente** → **Configurações > Aplicativos** (OAuth via
  Keycloak, `accounts.tiny.com.br`).
- URL de autorização:
  `https://accounts.tiny.com.br/realms/tiny/protocol/openid-connect/auth`.
- **Redirect URI**: `olistRedirectUri()` = `OLIST_REDIRECT_URI` ou
  `${APP_BASE_URL}/api/olist/oauth/callback`. A página deve **exibir o valor real**.
- Escopo: `openid`.
- Sem app único da empresa: **sempre** por projeto. Client ID/Secret criados na conta
  Tiny do cliente, colados nos campos (só **admin** vê) da tela **Olist** do projeto.
- Token: access ~4h; refresh **rotaciona** e expira ~24h sem uso → reconectar.

### Mudança
1. **Sidebar:** inserir um `NavItem` novo no `footerNav` **acima** de "Como
   funciona": `{ href: "/criar-apps", label: "Criar apps (Bling/Olist)", icon: <ícone
   lucide, ex. KeyRound ou Plug> }`. Importar o ícone em `AppShell.tsx`.
2. **Nova rota `app/criar-apps/page.tsx`:** Server Component autenticado (padrão da
   `/ajuda`: `getSessionUser()` → `redirect("/login")`), dentro de `<AppShell>`,
   reaproveitando `CollapsibleSection` e o mesmo visual (Kicker/título). Duas seções
   principais — **Bling** e **Olist** — cada uma com passo a passo numerado
   detalhado e à prova de leigo, `defaultOpen` na primeira, com **callouts de
   atenção** nos pontos que mais quebram (redirect URI exata, escopos, onde colar).
   A página exibe a **redirect URI real** puxada de `blingRedirectUri()` /
   `olistRedirectUri()` para o colaborador copiar.
3. **Conteúdo:** manter o texto em um módulo de dados (ex.: `lib/app-setup-guide.ts`)
   no mesmo estilo de `help-content.ts`, OU inline na página — decisão do plano. O
   passo a passo cobre: acessar o portal, criar o app (tipo/nome), colar a redirect
   URI, marcar escopos, copiar Client ID/Secret, colar no AUTOMATRUTH, e conectar.

### Arquivos
- `components/AppShell.tsx` (novo item de menu + import de ícone).
- `app/criar-apps/page.tsx` (nova).
- Opcional: `lib/app-setup-guide.ts` (conteúdo estruturado).

### Aceitação
- Item "Criar apps (Bling/Olist)" aparece na sidebar **acima** de "Como funciona" e
  navega para `/criar-apps`.
- A página exige login e mostra as duas seções com o passo a passo e a **redirect URI
  real** de cada ERP.
- Verificação manual: um colaborador consegue seguir o guia e criar o app sem ajuda.

---

## Riscos e observações
- **#2 (imagens):** melhoria de qualidade não garantível por teste automático; exige
  validação paga com produtos reais após o merge.
- **#3 (tema):** requer `prisma migrate` no banco de produção (Neon) e não altera o
  comportamento de quem já tem o tema salvo localmente. A janela residual (cookie
  apagado no meio da sessão) é conhecida e aceita.
- Deploy: worker (imagens) e app (demais) são serviços distintos no EasyPanel; #2
  exige **redeploy do worker**, os outros exigem redeploy do **app**. #3 exige a
  **migração** aplicada no banco antes do deploy do app.
- Todas as 5 mudanças são independentes; podem ser implementadas/entregues em
  qualquer ordem, mas a sugerida minimiza risco.
