# Instruções para o Claude neste repositório

## Novidades pro usuário (`lib/patch-notes.ts`)

Sempre que uma feature nova e **visível ao usuário final** for implantada
(algo que ele nota usando o app - um botão novo, uma tela nova, uma mudança
de comportamento perceptível), adicione uma entrada no TOPO do array
`PATCH_NOTES` em `lib/patch-notes.ts`, no mesmo commit da feature. O painel
"Novidades" em `/projects` (só visível pra usuários internos, `role !==
"cliente"`) mostra as 5 entradas mais recentes desse arquivo.

**Não conta como "novidade pro usuário"**: bugfix interno, refactor, mudança
de infraestrutura, ajuste que só um desenvolvedor notaria. Esse tipo de
mudança continua só no `HANDOFF.md` (changelog técnico de sessão, não é
lido por usuário final).

Formato de cada entrada:

```ts
{
  date: "YYYY-MM-DD",   // data em que a feature foi implantada
  title: "...",          // curto, orientado ao usuário (não ao código)
  description: "..."     // 1-2 frases explicando o que mudou e por que importa pra ele
}
```
