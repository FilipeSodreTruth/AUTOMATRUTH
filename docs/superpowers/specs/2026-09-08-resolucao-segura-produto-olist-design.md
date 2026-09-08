# Resolução segura de produto no Olist

## Objetivo

Impedir que a exportação atualize uma variação ou escolha silenciosamente o produto errado quando a conta Olist/Tiny possui vários registros com o mesmo SKU.

## Contexto do incidente

`GET /produtos?codigo={sku}` pode devolver vários itens para o mesmo SKU. Na conta New Store há respostas contendo variações (`tipoVariacao: "V"`), produtos normais (`"N"`), registros ativos (`situacao: "A"`) e excluídos (`"E"`).

O código atual escolhe o primeiro item com SKU igual. Quando esse item é uma variação, o sistema envia seu ID para `PUT /produtos/{id}` como se fosse um produto principal e o Olist responde `404 — Produto não encontrado`.

## Comportamento aprovado

### Seleção de candidatos

1. Considerar somente itens cujo `sku` seja exatamente igual ao SKU solicitado.
2. Nunca usar um item com `tipoVariacao: "V"` como produto principal.
3. Aceitar como candidato principal produtos normais (`"N"`) e produtos-pai (`"P"`).
4. Entre candidatos compatíveis, priorizar registros ativos (`situacao: "A"`) sobre registros excluídos (`"E"`).
5. Se houver exatamente um candidato na prioridade escolhida, usar seu ID.
6. Se houver mais de um candidato na prioridade escolhida, bloquear o envio. O sistema não escolherá pelo primeiro resultado, data ou maior ID.
7. Se não houver candidato principal compatível, considerar que não existe produto atualizável com segurança. A exportação não reutilizará um ID de variação.

### Compatibilidade com o tipo exportado

- Produto do AutomaTruth com variações: preferir candidato Olist do tipo pai (`"P"`).
- Produto do AutomaTruth sem variações: preferir candidato Olist normal (`"N"`).
- Um tipo diferente do esperado não será escolhido silenciosamente quando isso puder alterar outro cadastro.

### ID persistido

Quando existir `olistProductId` salvo no `ProductReview`, ele somente poderá ser reutilizado depois de validação por leitura no Olist:

- o recurso existe;
- o SKU confere;
- o registro não é uma variação;
- o tipo é compatível com o produto exportado.

Se a validação falhar, o sistema volta para a resolução segura por SKU. Um ID inválido ou antigo nunca será enviado diretamente para atualização.

## Tratamento de erros

Quando houver múltiplos candidatos válidos na mesma prioridade, a exportação daquele produto será interrompida com a mensagem:

> SKU duplicado no Olist: existem múltiplos produtos ativos compatíveis. Corrija o cadastro no Olist e tente novamente.

A resposta deve manter `ok: false`, identificar o produto do AutomaTruth e ser registrada no log de erro já existente. Os demais produtos do lote continuam sendo processados individualmente.

Quando houver apenas variações com o SKU, a mensagem deve explicar que nenhuma delas pode ser atualizada como produto principal, sem tentar criar ou alterar registros automaticamente.

## Alterações de código

- Ampliar o tipo do item retornado pela listagem em `lib/olist-products.ts` para incluir `tipoVariacao` e `situacao`.
- Separar a escolha do candidato em uma função pura, para testar as regras sem chamadas externas.
- Fazer a resolução retornar sucesso, ausência segura ou ambiguidade, em vez de somente `number | null`.
- Propagar a mensagem de ambiguidade pelo `upsertOlistProduct` e pela rota já existente.
- Passar à resolução se o payload contém variações, permitindo distinguir produto normal de produto-pai.
- Incorporar a validação do `olistProductId` persistido sem adicionar escrita externa ao processo de decisão.

## Testes

Os testes automatizados devem comprovar:

1. uma variação antes de um produto normal não é escolhida;
2. um produto ativo é preferido a um excluído;
3. dois produtos normais ativos com o mesmo SKU bloqueiam o envio;
4. dois produtos-pai ativos com o mesmo SKU bloqueiam o envio;
5. um produto com variações prefere o candidato-pai;
6. um produto sem variações prefere o candidato normal;
7. somente variações resulta em erro seguro, sem `PUT` e sem `POST`;
8. um único candidato válido mantém o fluxo atual de atualização;
9. nenhum candidato permite o fluxo atual de criação somente quando a busca realmente não retornou o SKU;
10. um `olistProductId` persistido inválido não é usado para escrita.

Os testes devem observar que nenhuma chamada de escrita ocorre nos cenários bloqueados.

## Implantação segura

1. Executar os testes específicos da integração Olist.
2. Executar a suíte completa e o typecheck.
3. Fazer uma consulta somente leitura que mostre `SKU → candidatos → decisão`, sem chamar `PUT` ou `POST`.
4. Após revisão humana da decisão, atualizar um único produto da New Store.
5. Conferir o produto no Tiny antes de liberar um lote pequeno.

Nenhum teste real de escrita no Olist faz parte da implementação automática. Essa validação exige autorização explícita no momento do teste controlado.

## Fora de escopo

- Corrigir o envio de estoque que atualmente pode exigir `precoUnitario`.
- Corrigir o campo usado na criação de marcas.
- Limpar ou mesclar produtos duplicados dentro da conta Olist.
- Reenviar automaticamente o lote que falhou.
