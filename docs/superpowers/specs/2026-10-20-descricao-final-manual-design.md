# Descrição manual como conteúdo final

O painel de texto manual oferece duas ações no mesmo campo: salvar a fonte e gerar título/descrição, ou usar o conteúdo informado como descrição final e gerar somente o título.

A segunda ação envia texto normal para uma rota própria, sem trocar a decisão ou fonte de referência do produto. O servidor gera apenas o título (máximo de 60 caracteres, com as proteções existentes), converte o texto informado para HTML escapado com quebras de linha e salva ambos como uma geração concluída. Não reescreve nem normaliza o conteúdo comercial da descrição. A gravação da geração e do status é atômica e só ocorre após sucesso da IA. Em falha, o texto anterior permanece e o campo continua disponível para tentar novamente.

O título usa o nome, dados públicos da planilha e a descrição informada, respeitando fatos confirmados e os exemplos do projeto. Não consulta fotos nem candidatos não confirmados. A tela atualiza o editor com o resultado salvo. As duas ações bloqueiam cliques repetidos e apresentam falhas de rede ou da API.

A geração recebe um marcador em `promptUsed` para preservar o conteúdo na exportação Bling CSV/API e Olist, evitando a normalização aplicada às descrições escritas pela IA. Descrição final explícita de uma variação prevalece sobre a herança do pai e não exige regeneração no lote. Ajustes posteriores apenas de título preservam o marcador. Os editores usam a mesma conversão literal de HTML para texto; se outro painel salvar uma versão enquanto houver rascunho aberto, este é mantido e não pode sobrescrever a versão nova ao aprovar.

Escopo: texto normal, seguindo o editor existente. HTML digitado é tratado como texto, sem executar tags. A validação existente de pelo menos 40 caracteres permanece. Sem migração, deploy ou alteração de dados reais durante os testes.

Alternativas consideradas: reutilizar o ajuste de título existente ainda geraria uma descrição descartada; um seletor de modo exigiria uma etapa extra. Dois botões explícitos e geração restrita ao título atendem diretamente ao pedido.

Verificação: testes da rota com banco/provedor simulados, interação real dos componentes, suíte completa e TypeScript. Preservar alterações anteriores do checkout.
