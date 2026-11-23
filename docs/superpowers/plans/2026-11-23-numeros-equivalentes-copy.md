# Equivalência numérica na checagem de descrições

Problema reproduzido no M201: fonte informa 57,0 kg, texto gerado informa 57 kg, e a validação acusa número sem fonte. O modelo não inventou esse peso.

Escopo aprovado: reconhecer a mesma quantidade com vírgula/ponto e zeros decimais finais. Preservar alertas para valores diferentes e para números contidos em outros números. Não mudar modelo, prompt ou texto gerado; não converter unidades nem arredondar.

1. Adicionar regressões para o caso real, equivalência nos dois sentidos e decimais não equivalentes; observar falha.
2. Canonizar tokens numéricos com strings, sem float ou arredondamento. Não aceitar fragmentos de números maiores/compostos.
3. Executar testes, tipos e build, revisão independente, integrar e publicar.
4. Revalidar a geração salva do M201 e atualizar apenas specWarning com proteção contra edição concorrente, preservando a descrição e o histórico.
