# Login antes da coleta de oportunidades

O comando da rodada usa sempre o perfil persistente `~/.automatruth-chrome`, ou o perfil informado por `--perfil`. Antes de reivindicar qualquer produto, abre o Mercado Livre, oferece o login quando necessário e espera o operador concluir login/verificações e pressionar Enter, sem limite de tempo para essa confirmação. Não solicita credenciais no terminal.

Uma sessão já aberta também exige confirmação para o operador conferir a conta. Não começa se a página ainda mostrar login ou verificação. Se a sessão expirar durante uma busca, pausa na mesma janela e retoma o mesmo produto somente após intervenção humana. HTTP 403/429 interrompe a rodada, sem insistir em outras buscas. Não usa técnicas para ocultar automação ou resolver desafios automaticamente.

Ritmo: mínimo e padrão de 20 segundos entre buscas, incluindo falhas; pausa de dois minutos a cada dez buscas. `--intervalo` permite aumentar o intervalo. Essas pausas limitam o volume, sem garantir que a plataforma deixe de pedir verificação.

A interface oferece um único comando por rodada, explica a confirmação inicial e elimina a estimativa antiga de sete minutos e a instrução contraditória de execução sem janela. Claims abandonados passam a ser recuperados após os cinco minutos já definidos no servidor, inclusive quando estavam em `running`; fila ocupada não é apresentada como concluída.

O servidor devolve a geração do claim e o robô a envia na captura. Um update condicional trava a linha e verifica a geração antes de qualquer escrita; cards e status são gravados na mesma transação. Captura de uma sessão antiga recebe 409 e não sobrescreve outra sessão. Scripts antigos sem identificação de geração recebem instrução para atualizar. Sem migração: os campos de lease já existem.

Testar fluxo com navegador e HTTP simulados, ordem de login antes da fila, sessão persistente, limites de ritmo, interrupções e instruções da tela. Sem usar contas reais ou fazer consultas de teste ao Mercado Livre.
