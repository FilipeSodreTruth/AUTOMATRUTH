# Banco de código de barras interno + log de uso por projeto

## Objetivo

Pra exportar pro Bling, o produto precisa de código de barras (GTIN/EAN). Hoje
`ProductReview.gtin` só é preenchido quando vem do fornecedor/planilha/candidato
do Mercado Livre — quando falta, a exportação sai malformada e o operador só
descobre depois que o Bling responde com erro (não existe validação preventiva
na tela hoje). A empresa já compra códigos de barra próprios e os mantém numa
planilha do Google Sheets, mas isso não é usado no fluxo do app. O pedido: trazer
esses códigos comprados pro AutomaTruth, num lugar que dê pra vincular direto por
projeto, com um botão manual pra atribuir um código a um produto sem GTIN, e um
log de quem usou quantos códigos, para cada projeto.

## Escopo confirmado com o usuário

- **Pool único compartilhado** — não é um lote reservado por cliente/projeto;
  qualquer projeto pode puxar código do mesmo pool da empresa.
- **Atribuição manual**, via botão explícito — não é automática no momento da
  exportação. Qualquer operador com acesso ao projeto pode clicar, não é
  admin-only.
- **Permanente, nunca reaproveita** — uma vez atribuído a um produto, o código
  nunca volta pro pool, mesmo que o produto seja excluído ou o GTIN seja trocado
  depois por um valor real do fornecedor.
- Se o GTIN real do fornecedor aparecer depois, o operador pode sobrescrever o
  campo manualmente (edição normal do campo GTIN) — isso **não** libera o código
  interno de volta pro pool.
- Importação de novos lotes de código: **tela de admin** com upload/colar lista
  (não script de importação único) — cobre a carga inicial e compras futuras.
- Alerta de estoque baixo: contador visual simples pro admin, sem notificação
  ativa (e-mail, etc).
- Fora de escopo desta leva: atribuição em lote (bulk) na worklist, validação de
  checksum EAN de verdade (só formato: dígitos, 8–14 caracteres), alerta ativo
  por e-mail/notificação.

## Modelo de dados

Uma única tabela cobre pool (estado atual) e log (histórico) — como cada código
é permanente e nunca reaproveitado, separar as duas coisas seria duplicação sem
propósito (diferente do padrão `CreditConsumption`/`PaidImageLog`, que são
append-only porque cada evento é uma nova linha; aqui cada código só muda de
estado uma vez, de `available` pra `assigned`, então uma linha por código já
serve como o próprio registro do evento).

```prisma
model BarcodePoolCode {
  id            String   @id @default(cuid())
  code          String   @unique
  status        String   @default("available") // "available" | "assigned"
  importedAt    DateTime @default(now())
  importedBy    String   // email de quem importou o lote

  assignedAt               DateTime?
  assignedProductReviewId  String?  // sem FK, mesmo padrão das tabelas ledger —
                                     // sobrevive a produto apagado
  assignedProductSku       String?  // snapshot, log legível mesmo se o produto sumir
  assignedProjectId        String?
  assignedProjectName      String?  // snapshot, mesmo padrão de PaidImageLog.projectName
  assignedByUserId         String?
  assignedByUserEmail      String?

  @@index([status])
  @@index([assignedProjectId, assignedAt])
}
```

Sem FK nos campos `assigned*` por decisão deliberada, seguindo o padrão já
estabelecido em `PaidImageLog`/`CreditConsumption` (`prisma/schema.prisma`): o
log de atribuição precisa sobreviver mesmo se o produto/projeto for apagado
depois.

## Abordagem técnica

### 1. Atribuição de código

Rota nova `app/api/products/[id]/barcode/assign/route.ts` (POST, sessão
obrigatória, mesmo `ensureProjectAccess` já usado em
`app/products/[id]/page.tsx:48-50`):

- Dentro de `prisma.$transaction`: busca 1 linha `status = "available"`
  (`orderBy: { importedAt: "asc" }`, `take: 1`), se não houver retorna
  `{ ok: false, error: "sem códigos disponíveis" }` com `409`. Se houver,
  atualiza essa linha pra `status = "assigned"` preenchendo os campos
  `assigned*` (snapshot de `productReview.sku`, `project.id`/`project.name`,
  `user.id`/`user.email`), e atualiza `ProductReview.gtin` com o `code`.
- A transação evita corrida de dois operadores clicando ao mesmo tempo e
  recebendo o mesmo código.

`components/ProductSheetDataPanel.tsx` (onde o campo "GTIN/EAN" já é editado,
linha ~110) ganha um botão **"Atribuir código interno"** ao lado do campo,
visível quando `form.gtin` está vazio. Ao clicar, chama a rota acima e
atualiza o campo com o código retornado (sem precisar recarregar a página).

### 2. Importação de lote

Rota nova `app/api/admin/barcodes/import/route.ts` (POST, `isAdmin(user)`
obrigatório): recebe uma lista de strings (uma por linha, textarea ou arquivo
`.txt`/`.csv` de uma coluna). Cada linha é normalizada antes de validar
(`trim()`, remove espaços/hífens internos, descarta linhas vazias), depois
valida formato (`/^\d{8,14}$/`), descarta linhas que já existem em
`BarcodePoolCode.code` (dedup), insere o resto com `status = "available"`,
`importedBy = user.email`. Retorna `{ ok: true, imported: N, skipped: M,
invalid: K }` pra tela mostrar o resultado.

### 3. Painel de admin

Componente novo `components/BarcodePoolPanel.tsx`, renderizado em
`app/settings/page.tsx` dentro de `isAdmin(user) && (...)`, mesmo padrão dos
outros painéis admin-only já existentes ali (`TeamsPanel`, etc — linhas
54-101). Duas partes:

1. **Importar**: textarea + botão "Importar", chama a rota de import acima,
   mostra o resultado (`N importados, M duplicados, K inválidos`).
2. **Consumo**: busca (`app/settings/page.tsx`, `getSessionUser` já é
   server-side) contagem `available` vs `assigned` — destaque visual (cor
   `--warn`) quando `available < 50`. Tabela por projeto (`GROUP BY
   assignedProjectId`), com nome do projeto e contagem; cada linha expansível
   mostra `assignedProductSku`, `assignedByUserEmail`, `assignedAt` de cada
   código daquele projeto.

## Testes

- Rota de atribuição: atribui o código mais antigo disponível; falha com `409`
  quando o pool está vazio; grava snapshot correto (sku/projeto/usuário);
  atualiza `ProductReview.gtin`; duas atribuições concorrentes pro mesmo pool
  nunca saem com o mesmo código (teste de transação).
- Rota de importação: aceita lista válida; rejeita linhas fora do formato
  (não numéricas, tamanho errado); deduplica contra códigos já existentes;
  exige `isAdmin`.
- Sem teste de componente `.tsx` dedicado para `BarcodePoolPanel`/botão em
  `ProductSheetDataPanel` (mesma decisão já tomada em specs anteriores deste
  repo — sem infraestrutura de teste de componente React) — cobertura via
  `tsc --noEmit` e checagem manual.

## Fora do escopo desta leva

- Atribuição automática no momento da exportação pro Bling/Olist.
- Atribuição em lote (bulk) a partir da worklist de produtos.
- Validação de checksum EAN real nos códigos importados (confia que já vêm
  válidos do fornecedor que vendeu os códigos).
- Notificação ativa (e-mail/push) de estoque baixo — só o contador visual.
- Reserva de lote por cliente/projeto — pool é sempre único e compartilhado.
- Liberar código de volta ao pool em qualquer cenário (produto excluído, GTIN
  trocado) — é sempre permanente.
