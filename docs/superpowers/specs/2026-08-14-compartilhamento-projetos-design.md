# Compartilhamento de projetos entre operadores

## Objetivo

Hoje `Project` (`prisma/schema.prisma`) tem `ownerId` único, sem tabela de
colaboradores. Controle de acesso centralizado em `lib/project-context.ts`
(`ensureProjectAccess`): admin vê tudo; dono vê o seu; usuários com
`role === "cliente"` que compartilham o mesmo `clientAccountId` (conta do
cliente) já veem os mesmos projetos entre si — mas isso só existe pro lado
cliente. Pra dois operadores internos (`role !== "cliente"` e não-admin)
colaborarem no mesmo projeto, hoje só se um deles for admin (que já vê tudo)
ou logando na mesma conta.

Essa é uma revisão explícita da decisão registrada em 2026-06-12 ("Projetos
por usuário"): "projeto tem dono único (sem compartilhamento)". O Filipe
pediu pra reabrir essa decisão e permitir compartilhar projeto entre
operadores.

## Escopo confirmado com o usuário

- **Quem compartilha**: outro operador da Truth Commerce (não é sobre o
  cliente convidar alguém de fora — isso fica fora do escopo desta leva).
- **Nível de acesso do colaborador**: igual ao dono — edita produtos,
  precifica, exporta pro ERP, configura Bling/Olist. Sem nível restrito
  (view-only) nesta leva.
- **Mecanismo**: convite pontual por usuário — o dono (ou admin) escolhe
  pessoas específicas por projeto. Não é por Team (o `Team` existente hoje é
  usado pra chave de imagem, não pra esse fim).
- **Quem gerencia** (adiciona/remove colaborador): dono do projeto + admin.
  Um colaborador comum não pode adicionar/remover outros colaboradores.
- **Aceite**: acesso vale na hora que é adicionado — sem fluxo de
  convite/aceite pendente (equipe interna pequena, confiança já
  estabelecida).
- **Onde fica a UI**: na própria tela de Projetos (`/projects`), não em
  `/settings`.

## Abordagem técnica

### 1. Schema — `ProjectCollaborator`

Tabela de associação simples (estado vivo, não histórico/ledger — diferente
de `CreditConsumption`/`PaidImageLog`/`AuditLog`, que são append-only e sem
FK por design; aqui FK com cascade é o comportamento certo: colaboração some
se o projeto ou o usuário forem apagados).

```prisma
model ProjectCollaborator {
  id            String   @id @default(cuid())
  projectId     String
  userId        String
  addedByUserId String
  addedAt       DateTime @default(now())
  project       Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)
  user          User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([projectId, userId])
  @@index([userId])
}
```

`addedByUserId` é só um `String` (sem relação FK pro autor) — suficiente pra
exibir "adicionado por" sem precisar de mais uma relação; não precisa
sobreviver à exclusão do usuário que adicionou do mesmo jeito que os campos
`assigned*` do pool de código de barra (não é um ledger de auditoria, é
detalhe de exibição).

`Project` ganha a relação inversa `collaborators ProjectCollaborator[]`.
`User` ganha `projectCollaborations ProjectCollaborator[]`.

### 2. Acesso — `ensureProjectAccess` (`lib/project-context.ts`)

Esse é o gate central já consultado por praticamente todas as rotas de API
de produto/precificação/export (~130 rotas). Ganha mais uma condição:

```ts
export async function ensureProjectAccess(
  user: SessionUser,
  project: Pick<Project, "id" | "ownerId">
): Promise<boolean> {
  if (isAdmin(user) || project.ownerId === user.id) return true;
  if (user.role === "cliente" && user.clientAccountId) {
    const owner = await prisma.user.findUnique({
      where: { id: project.ownerId },
      select: { clientAccountId: true }
    });
    return owner?.clientAccountId === user.clientAccountId;
  }
  const collaboration = await prisma.projectCollaborator.findUnique({
    where: { projectId_userId: { projectId: project.id, userId: user.id } }
  });
  return Boolean(collaboration);
}
```

A assinatura ganha `id` no tipo `Pick<Project, ...>` (precisa do id do
projeto pra consultar `ProjectCollaborator`, que hoje só recebia
`ownerId`) — checar todos os call sites que já passam um objeto parcial de
`Project` pra garantir que todos incluem `id` (a maioria já busca o projeto
inteiro via `findUnique`, então deve ser transparente).

Colaborador ganha acesso completo automaticamente em qualquer rota que já
passa pelo `ensureProjectAccess` — sem tocar rota por rota.

### 3. Listagens que não passam por `ensureProjectAccess`

Três lugares filtram projeto direto por `ownerId: user.id` na query, sem
passar pelo gate central — precisam incluir também os projetos onde o
usuário é colaborador:

- `app/projects/page.tsx:20` — lista principal de `/projects`.
- `app/api/projects/route.ts:13` — mesma lista, via API.
- `app/usage/page.tsx:76` — filtro de imagens visíveis por dono do projeto.

Padrão de troca (Prisma `OR`):

```ts
const scope = isAdmin(user)
  ? {}
  : { OR: [{ ownerId: user.id }, { collaborators: { some: { userId: user.id } } }] };
```

### 4. Rotas novas de gerenciamento de colaboradores

Checagem de permissão própria (diferente do `ensureProjectAccess` — aqui só
dono/admin, colaborador não gerencia outros colaboradores):

```ts
function canManageCollaborators(user: SessionUser, project: Pick<Project, "ownerId">) {
  return isAdmin(user) || project.ownerId === user.id;
}
```

- **`GET /api/projects/[id]/collaborators`** — retorna `{ collaborators: [{
  userId, name, email, addedAt }], addable: [{ userId, name, email }] }`.
  `addable` é a lista de usuários elegíveis pra adicionar: `role !==
  "cliente"`, exclui admins (já têm acesso total), exclui o próprio dono,
  exclui quem já é colaborador.
- **`POST /api/projects/[id]/collaborators`** — body `{ userId: string }`.
  Valida que `userId` existe, não é cliente, não é admin, não é o dono, não
  já é colaborador (`@@unique` também protege no banco). Cria o registro com
  `addedByUserId: user.id`.
- **`DELETE /api/projects/[id]/collaborators/[userId]`** — remove o
  registro (idempotente: sucesso mesmo se já não existir).

Todas as três: 401 sem sessão, 403 se `!canManageCollaborators`, 404 se
projeto não existe.

### 5. UI — `/projects`

`components/ProjectsBoard.tsx`: ícone/botão "Compartilhar" no card do
projeto (mesma área dos outros controles do card), visível só quando
`isOwner || isAdmin` (novo campo no `ProjectCard` calculado no server,
`app/projects/page.tsx`, junto de `ownerLabel`).

Clique abre um modal novo (`components/ShareProjectModal.tsx`, reaproveitando
o padrão de acessibilidade de `ConfirmDialog.tsx`/`useDialogA11y.ts`):
- Lista de colaboradores atuais (nome/email + botão remover, com
  `ConfirmDialog` antes de remover — reduz acesso de alguém, vale
  confirmação).
- Campo de busca/seleção (`Select` ou campo com autocomplete simples) sobre
  a lista `addable` retornada pelo `GET`, com botão "Adicionar".
- Erros exibidos inline, mesmo padrão do resto do app.

Card de um projeto que o usuário **não** é dono mas acessa via colaboração:
mostra "Compartilhado por: {dono}" — reaproveita `showOwner`/`ownerLabel`
já existente (hoje só admin vê; passa a valer também pra colaborador vendo
projeto de outro dono). `app/projects/page.tsx` precisa marcar cada card com
`isOwner: project.ownerId === user.id` pra o board decidir o rótulo certo
("Dono: você" vs "Compartilhado por: {nome}").

## Testes

- `lib/project-context.ts` (`ensureProjectAccess`): colaborador tem acesso;
  não-colaborador sem ser dono/admin não tem; remover colaboração revoga
  (chamada subsequente retorna `false`).
- Rotas de listagem (`app/api/projects/route.ts`): projeto onde o usuário é
  só colaborador aparece na lista, sem duplicar se ele também for dono de
  outros.
- `POST /api/projects/[id]/collaborators`: 401/403/404; sucesso cria
  registro; usuário cliente ou admin não pode ser adicionado como
  colaborador (400); duplicata não quebra (idempotente ou 400 claro).
- `DELETE /api/projects/[id]/collaborators/[userId]`: 401/403; sucesso
  remove; remover quem não é colaborador não dá erro.
- `GET /api/projects/[id]/collaborators`: retorna listas corretas,
  `addable` exclui cliente/admin/dono/já-colaborador.
- Sem teste de componente `.tsx` dedicado pro `ShareProjectModal` (mesma
  decisão de specs anteriores deste repo) — cobertura via `tsc --noEmit` e
  checagem manual no navegador.

## Fora do escopo desta leva

- Cliente convidar alguém de fora pra ver o próprio projeto.
- Nível de acesso restrito (view-only) — todo colaborador tem acesso igual
  ao dono.
- Compartilhamento por Team (todo mundo do mesmo time ganha acesso
  automático).
- Fluxo de convite/aceite pendente — acesso vale na hora.
- Colaborador remover a si mesmo do projeto ("sair do projeto") — remoção
  fica só com dono/admin nesta leva.
- Atualizar a memória de sessões passadas registrando a mudança de decisão
  (feito manualmente depois que a feature for implementada, fora do
  processo de spec/plano).
