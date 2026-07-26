# Instalação da Extensão na Precificação

## Objetivo

Dar ao operador um acesso explícito ao pacote da extensão Chrome no mesmo fluxo em que ele vincula concorrentes do Mercado Livre.

## Experiência

Com um projeto aberto, a seção `Concorrentes Mercado Livre` exibirá uma faixa compacta antes da fila. Ela terá ícone do Chrome, texto curto de instalação e um link `Baixar extensão (.zip)` para `/api/extension/download`. O controle não aparece sem projeto selecionado.

## Limites

O download, o formato ZIP e a instalação via `chrome://extensions` permanecem os atuais. Não haverá instalação automática, nova API ou mudança no fluxo de seleção de concorrentes.

## Verificação

Um teste de página confirmará que a seção de Precificação importa/renderiza o acesso apenas no contexto de projeto, e TypeScript validará o componente.
