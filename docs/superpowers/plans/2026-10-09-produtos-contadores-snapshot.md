# Produtos: contadores pela mesma leitura

**Objetivo:** eliminar a releitura dos estados da fila para os contadores da pagina Produtos.

**Desenho:** um helper do servidor carrega a fila completa e usa os mesmos estados para contar. O algoritmo existente e compartilhado com o dashboard, que conserva sua consulta enxuta. Nenhum metadado adicional e enviado ao navegador. Fila, ordenacao, regras de fotos e exportacao preservadas.

- [x] Reproduzir a espera na producao: Comel998, 11,0s ate lista pronta com fotos.
- [x] Testar regras de fotos4/6/baseOnly, estados recentes, exportados/proibidos e pais/variacoes antes de implementar.
- [x] Extrair carregamento e calculo; usar `getProductWorklistData` na pagina, mantendo `getQueueCounts` no dashboard.
- [x] Comparar fila e todos os contadores contra a revisao anterior no banco real: quatro projetos, incluindo variacoes, iguais; quatro ou cinco SELECTs eliminados.
- [x] Suite completa, tipos, build e revisao independente.
- [ ] Publicar pelo fluxo existente e confirmar BUILD_ID.
- [ ] Repetir medicoes HTTP/navegador em producao, conferir filas, selecao e editor sem salvar; registrar os limites encontrados.
