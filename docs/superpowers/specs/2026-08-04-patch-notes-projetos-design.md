# Seção "Novidades" na tela de Projetos

## Objetivo

O usuário não tem hoje nenhuma forma de descobrir, dentro do produto, que uma
feature nova saiu (ex.: "Aprovar todas" nas fotos, padrão de título entre
produtos parecidos). O `HANDOFF.md` é um changelog técnico interno (histórico
de sessão de desenvolvimento) — não é feito pra ser lido por usuário final.
Este spec cobre um painel de "Novidades" simples na tela `/projects` (a
"home" de pastas de trabalho), e a convenção pra mantê-lo atualizado a cada
feature nova.

## Escopo confirmado com o usuário

- **Público**: só usuários internos (`role !== "cliente"` — cobre `admin` e
  `operador`, ou seja, todo o time). Contas cliente (`role === "cliente"`)
  não veem esse painel por enquanto.
- **Fonte de verdade**: arquivo estático versionado no repo, não tabela no
  banco. Sem migration.
- **Sem rastreio de leitura**: mostra sempre as N entradas mais recentes,
  sem "badge de não lido" nem estado por usuário (sem schema novo).
- **Visual**: painel simples, sempre visível, no topo da tela `/projects`,
  no mesmo estilo dos outros painéis já existentes na tela (`Panel`/`Kicker`
  de `components/hud`).

## Arquitetura

### `lib/patch-notes.ts` (novo)

```ts
export type PatchNote = {
  date: string; // "YYYY-MM-DD"
  title: string;
  description: string;
};

export const PATCH_NOTES: PatchNote[] = [
  {
    date: "2026-08-04",
    title: "Título padronizado entre produtos parecidos",
    description:
      "Ao gerar o título de um produto, o sistema agora olha outros produtos parecidos já gerados no mesmo projeto e reaproveita o mesmo padrão de estrutura (ex.: mesma linha de produto com medidas diferentes saem com o título no mesmo formato)."
  },
  {
    date: "2026-08-03",
    title: "Aprovar todas as fotos de uma vez",
    description:
      "Na galeria de imagens geradas por IA, um botão novo aprova de uma vez todas as fotos prontas, sem precisar clicar produto a produto."
  }
];
```

Lista mais recente primeiro (ordem de inserção = ordem de exibição, sem
precisar ordenar por data em runtime). Cada entrada nova entra no TOPO.

### `components/PatchNotesPanel.tsx` (novo)

Componente de servidor simples (sem estado, sem fetch) que recebe `notes:
PatchNote[]` (já fatiado pelo chamador, ex. `PATCH_NOTES.slice(0, 5)`) e
renderiza um `Panel variant="flat"` com `Kicker` "NOVIDADES" + lista das
entradas (data formatada, título em negrito, descrição em texto menor) —
mesmo padrão visual dos outros painéis da tela (`app/dashboard/page.tsx` já
usa esse vocabulário: `Panel`, `Kicker`, `Chip`).

### Integração em `app/projects/page.tsx`

Depois do cabeçalho "Projetos" e antes do `ProjectsBoard`, renderiza
`{!isCliente(user) && <PatchNotesPanel notes={PATCH_NOTES.slice(0, 5)} />}`.
`isCliente` já existe em `lib/session.ts`, `user` já é resolvido no topo da
página — nenhuma query nova ao banco.

## Convenção pra manter atualizado

Cria `CLAUDE.md` na raiz do repo (não existe hoje) com uma instrução curta:
sempre que uma feature nova e VISÍVEL AO USUÁRIO for implantada, adicionar
uma entrada no topo de `PATCH_NOTES` (`lib/patch-notes.ts`) no mesmo commit
— não é pra bugfix interno, refactor, ou coisa que só um dev notaria (isso
continua só no `HANDOFF.md`).

## Testes

Nenhum teste automatizado dedicado — é um componente de apresentação estático
sem lógica (sem cálculo, sem condicional além do slice/map), na linha do
resto de painéis simples já existentes na tela que também não têm teste
próprio. `tsc --noEmit` cobre erros de tipo.

## Fora do escopo

- Rastreio de "lido"/"não lido" por usuário.
- Mostrar pra contas cliente (decisão explícita: só interno por enquanto —
  pode virar um spec novo depois se o Filipe quiser abrir pra cliente).
- Tela de admin pra criar entrada sem deploy (fonte é o arquivo no repo).
