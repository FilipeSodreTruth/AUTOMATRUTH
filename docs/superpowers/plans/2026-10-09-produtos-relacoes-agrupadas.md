# Produtos: agrupar relacoes da fila

**Objetivo:** reduzir as idas ao banco na etapa de leitura da fila, medida em 3,9s na producao.

**Arquitetura:** preservar chaves, ordem e candidatos pelo Prisma; buscar decisoes, candidato vinculado, ultima geracao, fotos e categoria por uma SQL parametrizada. Mapear o resultado pela ordem das chaves. Mesmo calculo de contadores e projecao para navegador. Fotos continuam identificadas pelo slot unico.

- [x] Medir etapas em producao e localizar espera na fila.
- [x] Prototipar somente leitura e preservar candidato escolhido em empates.
- [x] Testes antes de implementar: consulta agrupada, ordem reconstruida, candidatos, parametros hostis, vazios e regras existentes.
- [x] Comparar dados/fotos por slot/contadores em quatro projetos reais; auditar empates de data.
- [x] Suite: 261 arquivos / 2751 testes, tipos, build e revisao independente.
- [ ] Publicar pelo fluxo existente, confirmar BUILD_ID e repetir fases/tempo ate lista pronta, selecao e editor sem salvar.
