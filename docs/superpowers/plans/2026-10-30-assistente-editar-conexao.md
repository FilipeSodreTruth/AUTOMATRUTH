# Edição da conexão de consulta

**Pedido:** permitir reconfigurar o aplicativo e autorizar menos áreas quando conta/usuário não tiver uma permissão. Corrigir as instruções para o domínio oficial e abrir PR.

**Desenho:** ação “Editar aplicativo” abre as credenciais sem desconectar automaticamente; cancelar mantém a conexão. Salvar substitui a autorização local e exige conectar novamente, como o backend já faz. “Atualizar permissões” reinicia OAuth com o mesmo app, sem exigir colar credenciais. Qualquer subconjunto não vazio dos escopos de consulta aceitos continua permitido; escrita/exclusão continuam proibidas.

**Domínio:** o status fornece o callback público baseado em APP_BASE_URL. O guia exibe e copia esse valor; em domínio alternativo, a tela orienta abrir o domínio oficial antes de configurar/autorizar. Não alterar APP_BASE_URL nem ampliar origens aceitas.

**Validação:** testes de edição/cancelamento, falha sem perder conexão, substituição com limpeza do segredo, nova autorização, callback canônico no guia, bloqueio no alias e autorização com subconjunto de escopos. TypeScript, suíte, build e revisão independente. Nenhuma migration ou alteração em credenciais de produção durante testes.

## Resultado

- 62 testes focados de interface, OAuth e origem aprovados. TypeScript e build de produção aprovados.
- Suíte completa: 3.559 testes aprovados e 26 opcionais não executados.
- Teste de reautorização remove Notas de Entrada e preserva os demais escopos; a allowlist não foi ampliada.
- Chrome local em desktop e celular: edição abre sem segredo preenchido, cancelamento preserva conexão, guia exibe callback do servidor, nenhum erro JavaScript.
- Revisão independente sem problemas impeditivos.
- Sem alteração de contas, escopos ou credenciais em produção durante validação. As permissões continuam sendo editadas no cadastro do aplicativo no Bling, seguido de nova autorização.
