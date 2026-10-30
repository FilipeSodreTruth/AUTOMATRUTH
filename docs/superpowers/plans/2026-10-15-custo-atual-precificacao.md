# Custo atual do cadastro na precificação — plano

- [x] Criar branch isolada a partir de `origin/main` e verificar baseline: 263 arquivos, 2775 testes passando.
- [x] Adicionar regressões para página nos três marketplaces, cards aguardando, lucro dos cenários, custo limpo, simulação e exportação XLSX; confirmar falhas contra o comportamento antigo.
- [x] Implementar `lib/pricing-current-cost.ts` com leitura do custo atual e composição imutável dos cálculos; integrar página, planilha, simulação e confirmação de categoria.
- [x] Verificar a nova confirmação com custo atual e mensagem de custo alterado. Executar suíte completa e TypeScript, solicitar revisão e resolver achados.
- [ ] Registrar validação no changelog e abrir PR contra `main`, preservando o workspace principal.
