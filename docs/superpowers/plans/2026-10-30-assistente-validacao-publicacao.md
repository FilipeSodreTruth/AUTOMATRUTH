# Validação essencial antes do EasyPanel

O usuário confirmou que não existe homologação separada e pediu evitar infraestrutura desnecessária. Manter o EasyPanel atual. Não criar serviço/conta ou contratar hospedagem. Não publicar automaticamente para toda a equipe nesta validação.

1. [x] Testar cinco operadores locais temporários simultâneos na Mega10, respeitando três execuções por projeto, repetição/idempotência e isolamento. Usar apenas GET comercial no Bling e calls Luna contabilizadas. Remover fixtures do banco local.
2. [x] Cobrir timeout, 401/403/429/5xx, ausência de crédito, refresh concorrente e revogação com transportes controlados onde provocar falha real exigiria mexer na conta. Não desconectar/reconfigurar a Mega10 para testar erros.
3. [x] Adicionar alertas derivados do ledger existente no painel admin: orçamento perto do teto/atingido, contabilidade indeterminada, excesso/pausa e falhas recentes. Sem e-mail/webhook/serviço externo nem nova tabela para esta etapa. Não confundir reservas com faturamento. Testar regra e proteção de acesso.
4. [x] Build isolado, iniciar `next start` local com banco/cookies/segredos locais explícitos, validar HTTP/UI e custo nesse modo. Ensaiar backup/restauração em banco local separado, sem restaurar em produção. Atualizar instruções curtas para deploy normal/migrations/rollback no EasyPanel.
5. [x] Rodar suíte do assistente, TypeScript, revisão e registrar o que foi ou não confirmado. Não alegar teste em outra conta real se somente Mega10 está conectada; não afirmar que proxy externo/HTTPS foi validado localmente.
