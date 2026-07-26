# Margem líquida garantida na precificação ML

## Objetivo

Todo preço recomendado, salvo e exportado deve entregar pelo menos a margem
escolhida pelo usuário. A margem é definida como:

`lucro líquido / preço de venda * 100`

O lucro líquido desconta custo do produto, comissão do Mercado Livre, custo dos
Envios ML, imposto e taxas extras fixas ou percentuais.

## Problema atual

Há dois caminhos de cálculo. O motor legado calcula o preço a partir de taxas
parciais; os cenários usam uma cotação mais completa, incluindo o custo de
Envios. Assim, um preço salvo pode parecer atender à meta e, ao ser simulado,
exibir prejuízo. Rodadas já gravadas também podem preservar esse preço antigo.

## Decisão

Criar uma regra única de preço mínimo orientada pela cotação efetiva:

1. Cotar comissão e Envios ML para o preço candidato e tipo de anúncio.
2. Calcular lucro e margem líquida com todos os custos.
3. Se a margem ficar abaixo da meta, elevar o preço e cotar novamente.
4. Persistir e exibir apenas o preço que atingir ou ultrapassar a meta.
5. Se a cotação necessária estiver incompleta ou a convergência não for
   possível, não sugerir preço e registrar o contexto ausente; nunca gravar
   uma recomendação abaixo da margem.

O cálculo de resultado, a rodada por projeto, a simulação e os dados usados no
export devem usar a mesma função de apuração de lucro/margem. O simulador pode
continuar a avaliar um preço digitado manualmente e mostrar prejuízo, mas não
deve apresentá-lo como preço recomendado.

## Dados e fluxo

```text
meta de margem + custos + preço candidato
  -> cotação ML (comissão + Envios)
  -> apuração de lucro líquido e margem
  -> preço suficiente? -- sim --> salvar/exibir/exportar
                       -- não --> aumentar preço e recotar
```

Resultados históricos não serão reescritos automaticamente nesta alteração.
Uma nova rodada recalculará cada produto pela regra garantida. A interface deve
deixar claro quando um preço visualizado é uma simulação manual, em vez de uma
recomendação.

## Testes de aceitação

- O cenário de custo R$ 6,96, envio R$ 5,95 e comissão de 12% não pode sugerir
  R$ 14,51 quando a margem escolhida for positiva; o preço final precisa
  alcançar a meta depois de todos os descontos.
- Para comissão, frete, impostos e taxas extras, cada preço sugerido deve ter
  `netMarginPercent >= desiredMarginPercent` considerando o arredondamento
  monetário.
- Sem cotação completa de comissão ou envio, o resultado não tem preço
  sugerido e informa o motivo.
- A rodada por projeto persiste o mesmo preço e métricas que o cenário usado
  para validá-lo.
- A simulação manual continua a revelar margem negativa quando o usuário reduz
  o preço abaixo do piso, sem alterar a recomendação salva.
