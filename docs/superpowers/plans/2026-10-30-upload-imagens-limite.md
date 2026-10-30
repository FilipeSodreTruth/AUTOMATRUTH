# Corrigir truncamento de uploads de imagens

**Causa:** seleções múltiplas viram um multipart único; o middleware Next 15.5.18 clona apenas 10 MiB por padrão, truncando o corpo antes das rotas.

**Correção:** enviar arquivos em sequência (uma requisição por imagem), preservando os resultados de cada sucesso. Aceitar arquivos de até 20 MiB, corpo multipart de até 24 MiB e configurar middleware para 25 MiB, com margem de envelope. O servidor mede também o fluxo real, sem depender de Content-Length. Retornar 413 para excesso e 400 para multipart interrompido. Aplicar às referências, fotos próprias e extras, preservando autorização, gate e consumo de crédito existentes. Nenhuma infraestrutura nova ou mudança no banco.

1. Testar envio sequencial, validação prévia e falha parcial; testar multipart acima de 10 MiB, arquivo acima de 20 MiB e stream sem tamanho acima de 24 MiB.
2. Criar limites compartilhados, leitor multipart limitado e helper client; integrar componentes/rotas.
3. Validar corpo completo atravessando a clonagem real do Next com a configuração nova, testes das rotas, TypeScript e build. Revisão independente e PR separado.

## Evidências

- Next instalado: 15.5.18, `getCloneableBody` usa 10 MiB por padrão. Configuração compatível confirmada no pacote instalado: `experimental.middlewareClientMaxBodySize`.
- Teste com 20 MiB preserva o multipart na clonagem real do Next; rotas recebem 11 MiB completos. Arquivo de 21 MiB, corpo acima de 24 MiB com tamanho declarado falso e multipart truncado recusados com respostas controladas.
- UI testada com sucesso parcial: primeira foto preservada e segunda falha identificada, sem repetir a primeira ou tentar a terceira.
- 26 testes focados, TypeScript e build de produção aprovados. Suíte completa: 3.550 aprovados, 26 opcionais não executados. Revisão independente sem problemas impeditivos.
- Nenhum arquivo foi enviado ao Storage de produção e nenhuma alteração foi feita em produtos/Bling durante os testes.
- Documentação: https://nextjs.org/docs/app/api-reference/config/next-config-js/middlewareClientMaxBodySize (atualmente redireciona para o nome do Next 16; este projeto usa o nome verificado no Next 15 instalado).
