# Liberação de fotos para exportação nos projetos

O usuário pediu um controle no próprio card de projeto, no padrão das ações existentes. Admin, Sofré, BEJOTA, Master, Danuza, Vitor, Kirsch e BEJOTAII são todas as contas com perfil `admin` na consulta realizada em 2026-10-07. A permissão será o perfil administrativo já existente, conferido na sessão do servidor.

## Comportamento

Nos cards de projetos com imagens, administradores veem o botão `Liberar fotos atuais` quando `requiresFullImageSet` é verdadeiro. Um clique grava falso apenas no projeto escolhido. O botão passa a mostrar `Fotos atuais liberadas`, em verde. Outro clique restaura a exigência; o título do botão explicará essa ação. Não há modal nem etapa de confirmação. Projetos apenas de cadastro base não precisam desse controle.

As fotos continuam sendo selecionadas pelo exportador existente: próprias, quando preenchidas, ou aprovadas. Fotos, produtos, geração de imagens e outros projetos não são alterados. Mercadão da Ração e Lua de Papel já têm o campo falso e aparecerão liberados automaticamente. O controle funciona nos projetos Bling e Olist.

## Persistência e autorização

A página de projetos fornece `requiresFullImageSet` ao card. O botão usa `PATCH /api/projects/[id]` com somente esse booleano. A rota mantém a verificação de acesso ao projeto, exige `isAdmin(user)` para esse campo, rejeita tipos inválidos e registra a mudança na auditoria com os valores anterior e novo. Operadores e clientes, inclusive donos e colaboradores, recebem 403 sem persistência se tentarem alterar esse campo diretamente.

## Estados e verificação

Enquanto salva, o botão fica desabilitado. Sucesso atualiza o estado e recarrega os dados da página. Falha HTTP ou de rede mantém o estado anterior, mostra a mensagem e permite tentar novamente. Testes cobrem permissão, persistência, validação, auditoria, visibilidade, clique, reativação, erro e o gate de exportação existente.
