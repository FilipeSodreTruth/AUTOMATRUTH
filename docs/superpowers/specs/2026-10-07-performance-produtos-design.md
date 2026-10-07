# Navegação de produtos e planilha

Medições no servidor publicado: entrada da lista para a planilha levou 9,5–11,9 s em um projeto de 68 produtos, com miniaturas lentas e erros 500. Bloquear apenas imagens no navegador reduziu uma medição a 3,4 s. A planilha de 998 produtos produz cerca de 7 MB de HTML descomprimido e 43 mil elementos. Os logs do servidor ainda são necessários para determinar a causa exata dos erros do otimizador.

Reduzir a pressão causada pelas miniaturas da lista: solicitar apenas imagens próximas da área visível e permitir duas cargas simultâneas por navegador. Liberar a fila em sucesso, erro ou desmontagem; não tentar carregar o original de vários megabytes automaticamente após uma falha. Os links para revisar fotos permanecem disponíveis.

Buscar na planilha somente os escalares utilizados e o último título SEO. Exibir 50 produtos por página para limitar HTML, hidratação e controles montados. Manter os dados e rascunhos em memória ao trocar páginas. A colagem usa o índice absoluto da linha, podendo atingir produtos de páginas seguintes; as conversões de pai/variação e o salvamento parcial mantêm suas regras.

Validar fila e ciclo de vida das miniaturas, consulta da página, paginação e colagem atravessando páginas. Executar testes completos, TypeScript e build, revisar o diff, criar PR e fazer squash merge apenas com a CI verde, conforme autorizado pelo usuário. Após implantação, repetir as medições no servidor publicado quando a nova versão estiver disponível.
