# Atualização de SKUs e vínculos pela planilha

Desenho aprovado pelo usuário em 2026-10-21.

O fluxo continua em Produtos → Exportar CSV → Atualizar pela planilha. O CSV passa a levar ID imutável por produto e ID Bling como colunas opcionais no fim, e SKU do pai ao lado de Código SKU. Código SKU altera o código do próprio registro; SKU do pai preenchido permite reassociar uma variação a outro Produto Principal do mesmo projeto. IDs, imagens, descrições e decisões existentes permanecem no mesmo registro.

ID identifica o registro mesmo quando o SKU muda. Sem ID, mantém-se o casamento por ID Bling ou SKU, com criação pelo fluxo existente para linhas novas sem identidade conhecida. ID desconhecido ou identificadores conflitantes recebem erro antes de alterar dados; não devem criar um duplicado. O usuário não edita a coluna ID.

A renomeação do principal acompanha suas variações, inclusive fora do arquivo. A importação calcula os códigos e vínculos finais por identidade antes de gravar; a ordem das linhas não muda o resultado. SKU do pai ausente, vazio ou igual ao vínculo anterior preserva esse vínculo e acompanha a renomeação. Um valor diferente indica mudança explícita de pai e prevalece sobre a cascata. Referências ao código antigo de um principal renomeado na mesma planilha são resolvidas para seu código novo quando não houver outro destino final correspondente. Trocas simultâneas de códigos não podem encadear cascatas entre famílias.

Validar SKUs vazios em renomeações, duplicidade de linhas/identidades, colisões de SKUs envolvendo registros alterados e pai inexistente, ambíguo, da própria variação ou sem tipo Produto Principal. Duplicidades e órfãos legados não relacionados à alteração não impedem a atualização. O campo SKU do pai não converte o tipo do produto; ele edita vínculos de variações existentes. A criação de linhas novas mantém o fluxo de importação atual; novos pais devem existir antes de serem usados como destino numa atualização de vínculo.

Alterações dos registros existentes e das variações afetadas são atômicas, em transação serializável. Uma validação falha não grava parte das renomeações. Concorrência deve devolver conflito recuperável. O espelho da planilha é atualizado junto dos campos reais, preservando o restante dos dados. Custo em branco mantém o valor anterior; mudança efetiva continua invalidando aprovação de preço como hoje. Nenhum teste escreve em produção ou consulta Mercado Livre/ERP.

CSV antigo sem as novas colunas continua compatível. O parser reconhece SKU do pai, CodigoPai, Código Pai e ParentSku. A instrução visível explica preservar ID, editar Código SKU/SKU do pai e reenviar o arquivo. O resultado deve informar erros de linha com clareza.

Detalhes da compatibilidade: o casamento sem ID tenta também o SKU normalizado pelo importador legado. Quando o CSV identifica o registro, o novo SKU mantém a grafia digitada, incluindo hífens. Linhas novas na sincronização recebem IDs novos e usam a mesma grafia validada para SKU/SKU do pai; assim, o antigo ID derivado de linha+SKU nunca sobrescreve um registro renomeado. Outros chamadores da importação conservam sua normalização padrão. Variações novas só podem apontar para principais existentes (incluindo aqueles renomeados na mesma atualização).

Verificação: testes do round trip CSV/parser, planejador puro e rota com banco simulado; regressões de ambos os SKUs no mesmo arquivo, variação antes do pai, mudança explícita de família, filhos fora do arquivo, troca simultânea de códigos e rejeições sem escrita. Suíte completa, TypeScript, build e revisão independente antes de concluir.
