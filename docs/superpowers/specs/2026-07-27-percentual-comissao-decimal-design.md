# Percentual decimal da comissão no simulador

## Contexto

Na auditoria com o produto `PF8416`, a cotação oficial retornou comissão de
10,5% e valor de R$ 24,55 para uma venda de R$ 233,80. O valor financeiro está
correto, mas o cartão do simulador reutiliza o formatador de margem sem casas
decimais e apresenta a alíquota como 11%.

## Decisão

Criar uma formatação específica para a alíquota da comissão:

- preservar até duas casas decimais significativas;
- usar vírgula decimal no padrão brasileiro;
- não acrescentar zeros desnecessários;
- manter a formatação atual da margem, sem ampliar o escopo visual.

Exemplos:

- `12` → `12%`;
- `10.5` → `10,5%`;
- `10.55` → `10,55%`.

O cálculo da comissão, o custo de envio, o recebível, o lucro e a margem não
serão alterados.

## Implementação

O `feeLabel` deixará de usar o formatador inteiro de margem para a alíquota da
comissão e passará a usar um formatador dedicado e exportável. A mudança ficará
limitada ao cartão “Simular anúncio”.

## Testes

O teste deve ser escrito antes da implementação e demonstrar inicialmente a
falha para `10.5`. Depois da correção, deve cobrir:

- alíquota decimal com vírgula;
- alíquota inteira sem zero adicional;
- até duas casas decimais;
- preservação do valor monetário e de eventual tarifa fixa no rótulo completo.

Também serão executados os testes focados do componente e a verificação de
tipos/build proporcional à mudança.
