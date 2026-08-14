# Retirada de código de barra para uso externo (fora do AutomaTruth)

## Objetivo

Hoje o pool de código de barra interno (`BarcodePoolCode`) só é usado dentro do
AutomaTruth, pra preencher o GTIN de um `ProductReview` sem código do
fornecedor (atribuição individual em `components/ProductSheetDataPanel.tsx` e
em massa por projeto em `components/products/ProductsWorklist.tsx`, ambas via
`lib/barcode-assignment.ts`/`assignBarcodeToProduct`).

O Filipe quer usar o mesmo pool pra liberar códigos pra uso **fora** do app —
por exemplo pra um projeto que nem passa pelo AutomaTruth. Precisa de uma tela
nova onde o operador diz **quantos códigos quer e pra qual "projeto"** (nome
livre, não um `Project` do banco), confirma, recebe os códigos numa lista
fácil de copiar (tipo Sheets) e cola em outro lugar. Segue a mesma lógica de
auditoria do resto do pool: precisa aparecer no log quem pegou, quantos,
quando e pra qual projeto.

## Escopo confirmado com o usuário

- **Aba nova na navegação**, grupo "Fluxo" (`components/AppShell.tsx`, ao lado
  de Projetos/Importar/Produtos): rota `/codigo-barras`, label "Código de
  barra", ícone `ScanBarcode` (já usado no painel admin).
- **Acesso**: qualquer conta interna (não-cliente) pode usar — mesma regra da
  atribuição por produto hoje, não a regra admin-only do import de lote.
  Cliente bloqueado (redirect na página + 403 na API).
- **Pool insuficiente**: libera o quanto tiver disponível e avisa quantos
  ficaram de fora (mesma lógica do `assign-bulk` existente) — nunca bloqueia
  tudo por causa do resto.
- **Confirmação obrigatória** antes de gastar os códigos (ação irreversível,
  mesmo padrão do resto do pool): `ConfirmDialog` reaproveitado, mostrando
  nome do projeto e quantidade.
- **Formato de cópia**: lista simples (um código por linha, mesma caixa
  `Textarea` do import em `/settings`) com botão "Copiar tudo"
  (`navigator.clipboard`) — não é uma tabela/grade.
- **Log em `/settings`** (`BarcodePoolPanel.tsx`): continua a mesma tabela
  agrupada por projeto, sem seção separada — só ajusta a chave de agrupamento
  pra cada nome de projeto externo virar seu próprio grupo (ver seção 3).

## Abordagem técnica

### 1. Backend: `withdrawBarcodesForExternalUse`

Nova função em `lib/barcode-assignment.ts`, irmã de `assignBarcodeToProduct`:

```ts
export type BarcodeWithdrawalResult = { codes: string[]; requested: number };

export async function withdrawBarcodesForExternalUse(
  quantity: number,
  projectName: string,
  user: { id: string; email: string }
): Promise<BarcodeWithdrawalResult>
```

- Mesmo compare-and-swap por código do `assignBarcodeToProduct` (loop
  `findFirst` + `updateMany` condicional em `status: "available" -> "assigned"`
  dentro de `prisma.$transaction`), repetido `quantity` vezes ou até o pool
  esgotar (`findFirst` não acha mais nada disponível) — o que vier primeiro.
- Grava `assignedAt`, `assignedProjectName: projectName`, `assignedByUserId`,
  `assignedByUserEmail`. **Não** grava `assignedProjectId`,
  `assignedProductReviewId` nem `assignedProductSku` — ficam `null`, é assim
  que o resto do sistema (log em `/settings`) distingue uma retirada externa
  de uma atribuição a produto.
- Sem produto envolvido, não existe a segunda corrida (gravação de GTIN) que
  `assignBarcodeToProduct` trata — só o compare-and-swap do código mesmo.
- Retorna a lista de códigos efetivamente retirados (`codes`) e a quantidade
  pedida originalmente (`requested`), pra rota calcular se sobrou pedido sem
  atender.

### 2. Rota `POST /api/products/barcode/withdraw`

Mesmo padrão de auth do `assign-bulk` (`getSessionUser` + `isCliente` bloqueia
cliente, 401/403). Body: `{ projectName: string, quantity: number }`.

- Valida `projectName` não vazio (trim) e `quantity` inteiro >= 1 — 400 se
  inválido.
- Chama `withdrawBarcodesForExternalUse`.
- Resposta: `{ ok: true, codes: string[], requested: number, poolExhausted: boolean }`
  (`poolExhausted` = `codes.length < requested`).

### 3. Ajuste no agrupamento do log (`components/BarcodePoolPanel.tsx`)

`groupByProject` hoje agrupa por `row.projectId ?? "sem-projeto"` — toda
retirada externa (sempre `projectId: null`) cairia no mesmo grupo genérico
"(sem projeto)", escondendo qual projeto externo foi cada uma.

Troca a chave pra `row.projectId ?? row.projectName ?? "sem-projeto"` (o
`"sem-projeto"` final continua existindo só pro caso raro de nem `projectId`
nem `projectName` gravados). Com isso, cada nome de projeto externo digitado
no formulário novo forma seu próprio grupo na tabela, do mesmo jeito que um
projeto interno hoje. A linha de detalhe (`SKU {row.productSku || "-"}`) já
mostra `SKU -` pra esses casos, o que combinado com o nome do grupo já deixa
claro que é uma retirada sem produto.

### 4. Tela `/codigo-barras`

`app/codigo-barras/page.tsx` (Server Component): `getSessionUser` +
`isCliente` redireciona cliente pra `/dashboard` (mesmo padrão de
`/novidades`), busca `availableCount` (`prisma.barcodePoolCode.count({ where:
{ status: "available" } })`) e renderiza `AppShell` + componente novo
`components/BarcodeWithdrawalPanel.tsx` (client).

`BarcodeWithdrawalPanel`:
- Mostra `availableCount` disponível no topo (mesmo aviso de estoque baixo
  <50 já usado em `BarcodePoolPanel`).
- Form: input texto "Nome do projeto" (obrigatório) + input número
  "Quantidade" (obrigatório, min 1).
- Botão "Retirar códigos" abre `ConfirmDialog` (reaproveitado de
  `ConfirmDialog.tsx`) com texto tipo "Retirar {quantidade} código(s) de
  barra para **{nome do projeto}**? Essa ação não pode ser desfeita.".
- Ao confirmar: `POST /api/products/barcode/withdraw`. Erro exibido inline
  (mesmo padrão de erro do `BarcodePoolPanel`).
- Resultado: se `poolExhausted`, banner de aviso ("N de M códigos liberados —
  pool esgotou"). Lista de códigos liberados numa `Textarea` readonly (um por
  linha) + botão "Copiar tudo" (`navigator.clipboard.writeText`, feedback
  "Copiado!" temporário no botão). Formulário reseta (campos limpos) depois do
  resultado aparecer, pronto pra nova retirada.
- `router.refresh()` após sucesso, pra `availableCount` do server component
  atualizar.

### 5. Nav

`components/AppShell.tsx`: adiciona `{ href: "/codigo-barras", label:
"Código de barra", icon: ScanBarcode }` no grupo "Fluxo", e em
`navGroupsForRole` bloqueia pra `role === "cliente"` (mesmo padrão de
`/robo`/`/robo-layout`).

## Testes

- `lib/barcode-assignment.ts`: `withdrawBarcodesForExternalUse` retira a
  quantidade pedida quando o pool tem estoque suficiente; retira só o
  disponível e para quando o pool esgota no meio (não erro, retorno parcial);
  não grava `assignedProjectId`/`assignedProductReviewId`/`assignedProductSku`;
  concorrência (duas chamadas simultâneas nunca saem com o mesmo código —
  mesmo teste de corrida já existente pra `assignBarcodeToProduct`, adaptado).
- Rota `POST /api/products/barcode/withdraw`: 401 sem sessão, 403 pra
  cliente, 400 com `projectName` vazio ou `quantity` inválida, 200 com
  `poolExhausted: true` quando pede mais que o disponível.
- `BarcodePoolPanel.tsx` (`groupByProject`): retiradas externas com mesmo
  `projectName` e `projectId: null` agrupam juntas; nomes diferentes formam
  grupos diferentes; caso sem `projectId` nem `projectName` cai em
  "sem-projeto".
- Sem teste de componente `.tsx` dedicado pro `BarcodeWithdrawalPanel` (mesma
  decisão de specs anteriores deste repo — sem infra de teste de componente
  React): cobertura via `tsc --noEmit` e checagem manual no navegador.

## Fora do escopo desta leva

- Vincular a retirada externa a um `Project` real do banco (é sempre texto
  livre, nunca um projeto interno).
- Limite máximo de quantidade por retirada ou por operador/dia.
- Desfazer/estornar uma retirada (mesma regra do resto do pool: permanente,
  nunca reaproveitado).
- Exportar a lista de códigos em outro formato além de copiar (CSV, etc.).
- Seção separada no painel `/settings` distinguindo retiradas externas de
  atribuições por produto — fica na mesma tabela, só com agrupamento ajustado.
