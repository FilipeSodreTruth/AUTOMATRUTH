# Preparação de produtos com IA

Fluxo aprovado na conversa: enviar CSV ou colar textos, organizar com GPT-6 Luna via OpenRouter, conferir na grade editável e importar pelo fluxo existente. O benchmark orienta ler CSV/TSV em código antes de enviá-lo ao modelo. Após testar no localhost, o usuário autorizou abrir o PR.

## Escopo

- Ação Organizar com IA na importação. Entrada por arquivo CSV/TXT (UTF-8 ou Windows-1252) ou texto colado. Até 200 registros tabulares e 150.000 caracteres, processados em lotes de 25; texto livre limitado a 50 produtos por preparação.
- Endpoint autenticado, projeto atual obrigatório e validado, chave somente no servidor. Modelo próprio AI_SPREADSHEET_MODEL, padrão openai/gpt-6-luna, usando a conexão OpenRouter existente sem alterar a IA de anúncios.
- Saída estruturada nas 18 colunas, incluindo Custo e SKU do pai. Dados ausentes permanecem vazios. Não criar códigos, custos, informação fiscal ou medidas. Validar estrutura, ordem/quantidade das linhas tabulares e códigos reconhecidos na origem.
- Avisos de ambiguidades e dados faltantes. SKU ausente/duplicado, tipo inválido, pai ausente/inválido e número inválido impedem importar até correção na grade. Custo ausente gera aviso.
- A IA não persiste produtos. A ação explícita preenche/substitui a grade, mantém a entrada para nova tentativa e preserva a grade em caso de falha. Importar é ação separada.
- SKU e vínculo exatos sobrevivem à importação da prévia de IA, inclusive hífens e zeros. SKU do pai visível junto do SKU na grade; colagem segue a ordem visível. Compatibilidade com importação manual preservada.
- Preservar as alterações anteriores do checkout local. Publicar as mudanças desta funcionalidade em PR contra main; sem migração, deploy ou merge.
- Aceitar aspas literais em polegadas, descrições multilinha e colunas sem título quando totalmente vazias. Aspas realmente sem fechamento e dados em colunas sem título recebem erro. O modo texto da grade deve preservar aspas e SKU do pai.

## Verificação

Testes de parser/validação/chamada ao provedor; rota com sessão/projeto/erros; componentes reais com prévia, erro sem perda de grade e edição. Exercitar upload e texto pela página localhost sem cadastrar produtos no teste. Comparar TypeScript com o estado anterior do checkout.
