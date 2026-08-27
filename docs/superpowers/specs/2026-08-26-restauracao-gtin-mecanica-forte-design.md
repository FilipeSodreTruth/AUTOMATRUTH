# Restauração de GTIN da Mecânica Forte

## Contexto

O projeto `Mecanica Forte` recebeu 300 códigos EAN-13 do pool interno. Uma
sincronização posterior por planilha, cuja coluna de GTIN estava vazia, gravou
`null` em todos os produtos. O histórico permanente do pool ainda contém os 300
códigos, o produto e o SKU aos quais foram atribuídos.

Os códigos são genéricos: não existe requisito comercial de manter um código
específico em um SKU específico. Mesmo assim, quando o vínculo histórico ainda
existe, ele será usado para tornar a restauração determinística e auditável.

## Objetivos

1. Restaurar um dos 300 códigos já reservados em cada um dos 300 produtos do
   projeto, sem retirar códigos adicionais do pool.
2. Espelhar o GTIN restaurado no campo escalar `ProductReview.gtin` e em
   `rawSpreadsheetData.GTIN`.
3. Impedir que uma sincronização por planilha apague um GTIN existente quando a
   célula de GTIN vier vazia.
4. Manter a possibilidade de remover ou trocar GTIN pela edição manual já
   existente.

## Restauração dos dados

A operação localizará os códigos com `assignedProjectId` igual ao projeto
`Mecanica Forte` e status `assigned`. Para cada registro, localizará primeiro o
produto por `assignedProductReviewId`; o SKU histórico poderá ser usado como
fallback, pois os códigos são genéricos.

Antes de gravar, a operação validará que existem 300 códigos únicos e 300
produtos distintos. A atualização ocorrerá em transação e somente em produtos
cujo GTIN esteja vazio. Cada produto receberá o código já reservado e o mesmo
valor será mesclado em `rawSpreadsheetData.GTIN`, preservando todas as outras
chaves. Os registros do pool continuarão com status `assigned`; nenhum código
novo será consumido ou liberado.

Depois da transação, uma consulta de verificação deverá comprovar:

- 300 produtos no projeto;
- 300 produtos com GTIN;
- 300 GTINs únicos;
- 300 correspondências com os códigos reservados do projeto;
- nenhum produto ainda sem GTIN.

## Correção da sincronização

Na rota `POST /api/products/sheet-sync`, GTIN em branco será tratado como
“campo não fornecido para alteração”. Para produto existente:

- GTIN não vazio: atualiza `ProductReview.gtin` e `rawSpreadsheetData.GTIN`;
- GTIN vazio: preserva ambos os valores existentes;
- produto novo: mantém o comportamento atual de importar sem GTIN.

Isso segue a mesma semântica já aplicada ao custo: planilhas incompletas podem
atualizar peso e medidas sem apagar dados que não trouxeram.

## Testes e segurança

Um teste de regressão da rota demonstrará primeiro o comportamento incorreto:
produto existente com GTIN mais linha com GTIN vazio não pode resultar em
`gtin: null` nem em `rawSpreadsheetData.GTIN` vazio. Outro caso confirmará que
GTIN preenchido na planilha continua substituindo o valor existente.

A restauração será executada uma única vez contra o banco configurado, depois
dos testes da correção. A operação terá validações prévias, transação e
verificação posterior. Não haverá alteração em códigos de outros projetos.

## Fora de escopo

- Reatribuir ou liberar códigos do pool.
- Alterar a edição manual de GTIN.
- Modificar dados de outros projetos.
- Refatorar outros campos da sincronização por planilha.
