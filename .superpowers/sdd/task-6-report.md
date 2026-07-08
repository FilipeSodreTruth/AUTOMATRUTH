# Task 6 Report: Tela de admin — TeamsPanel + seletor de time + aviso de cobertura

## Status: DONE

## Files created/modified

1. **Created** `components/TeamsPanel.tsx` — client component copied verbatim from the brief (Step 1). Renders a table of teams (name, keyEnvVar, "chave no servidor" ✓ presente / ✗ ausente derived from `keyPresent`, members count, activate/deactivate button) plus a create form (name + keyEnvVar) that POSTs to `/api/teams`. Uses `Button, Card, Input` from `@/components/ui` and the `Users2` icon from `lucide-react`. Mirrors `UsersPanel.tsx` structure (`useRouter().refresh()` after mutations, `{ ok }` fetch handling, busy/message state).

2. **Modified** `components/UsersPanel.tsx`:
   - `UserRow` type: added `teamId: string | null`.
   - Component signature: added `teams: { id: string; name: string }[]` prop.
   - Added `assignTeam(userId, teamId)` function (PATCH `/api/users/${userId}` with `{ teamId: teamId || null }`), placed right after `toggleRole`.
   - Added amber warning banner (`⚠️ N usuario(s) sem time — os produtos deles NAO serao gerados ate serem atribuidos a um time.`) as the first child inside `<Card className="p-5">`, shown only when `users.filter(u => !u.teamId).length > 0`.
   - Added a "Time" `<th>` before the "Acoes" `<th>`.
   - Added a `<td>` per row before the Acoes `<td>` containing a `<select>` bound to `row.teamId ?? ""`, disabled while `busyId === row.id`, with a `"— sem time —"` option (value `""`) followed by one `<option>` per team.

3. **Modified** `app/settings/page.tsx`:
   - Added `import { TeamsPanel } from "@/components/TeamsPanel";`.
   - `prisma.user.findMany` select now includes `teamId: true`.
   - Added `teamRows` (admin-only `prisma.team.findMany`, ordered by `createdAt asc`, selecting `id, name, keyEnvVar, active, _count.members`) and mapped to `teams` with `keyPresent: Boolean((process.env[t.keyEnvVar] || "").trim())` computed server-side.
   - Rendered `{isAdmin(user) && <TeamsPanel teams={teams} />}` immediately before the `UsersPanel` block.
   - `UsersPanel` now receives `teamId: row.teamId` in the mapped user rows and a `teams={teams.map((t) => ({ id: t.id, name: t.name }))}` prop.

All three files match the brief's code verbatim (Steps 1–3), only differing where the brief itself just described insertion points (which were followed exactly against the actual file content, not line numbers).

## Verification

- `npx tsc --noEmit` → **no output, no errors** (clean).
- `npx next build` → **Compiled successfully**, all 26 routes generated including `ƒ /settings` (4.31 kB, 124 kB First Load JS) and the `ƒ /api/teams`, `ƒ /api/teams/[id]` routes (already existed from Task 5). No type or build errors anywhere in the app. One unrelated warning about multiple lockfiles (workspace-root inference) — not related to this task's files.

## Security self-check

- `TeamsPanel` renders `keyPresent` strictly as a boolean → `✓ presente` / `✗ ausente` badge. No key value is fetched, stored, or rendered anywhere in the component. The only string shown per team is `keyEnvVar` (the env *name*, e.g. `TEAM_1_KEY`), never `process.env[...]`'s value.
- `keyPresent` is computed exclusively server-side in `app/settings/page.tsx` via `Boolean((process.env[t.keyEnvVar] || "").trim())` and passed down as a plain boolean prop — the actual secret never crosses into client-rendered props or JSON.
- Warning banner in `UsersPanel` correctly counts `users.filter(u => !u.teamId).length` and is only rendered when that count is `> 0`.
- Per-user `<select>` defaults to `row.teamId ?? ""` (so "— sem time —" is selected when `teamId` is null) and always includes the `value=""` "— sem time —" option first.
- Settings page computes `keyPresent` server-side and passes `teams` to both `<TeamsPanel teams={teams} />` and `<UsersPanel ... teams={teams.map(...)} />`.

## Concerns

None. Both gates (tsc, next build) pass cleanly with no workarounds. Behavior and structure match the brief exactly, mirroring the existing `UsersPanel.tsx` conventions (Card/Button/Input, busy/message state, `router.refresh()`).

Unrelated pre-existing working-tree noise (untracked screenshots, `docs/auditoria-completa-2026-07-02.md`, modified `task-5-report.md` from an earlier task) was left untouched — only the three brief-specified files were staged and committed, per the brief's exact `git add` command.

## Commit

`f1f30c4` — `feat: tela de admin de times + seletor de time por usuario + aviso de cobertura`
(3 files changed, 179 insertions(+), 3 deletions(-))

---

## ADDENDUM 2026-07-03 — Task 6 (plano Mission Control): `AppShell` reestilizado + toggle de tema

O conteúdo acima pertence a uma numeração de task anterior (plano diferente, "tela de admin de Teams"). Este addendum documenta a Task 6 do plano atual `docs/superpowers/plans/2026-07-03-redesign-mission-control.md` — **branch `feat/redesign-mission-control`** — que reestiliza `components/AppShell.tsx` com os tokens CSS do design system Mission Control.

### Status: DONE

### Arquivo modificado
- `components/AppShell.tsx`

### Mudanças
1. Import de `ThemeToggle` (`@/components/ThemeToggle`) adicionado.
2. Todas as cores hex hardcoded trocadas pelos tokens CSS:
   - `#31DF48` → `var(--neon)` (logo quadrado, ícone ativo, marcador, avatar "TC", logo mobile).
   - `#262626` (bordas) → `var(--line-neutral)` (footer border-t e header mobile border-b).
   - `var(--sidebar-text-muted)` (token inexistente) → `var(--sidebar-muted)` (correto, definido em `app/globals.css`).
   - `var(--bg-page)` (token inexistente) → `var(--bg)` (correto).
   - Fundo do item ativo na topbar mobile: `#262626` → `var(--sidebar-item-active)`.
3. Logo (desktop e mobile): quadrado `background: var(--neon)`; no desktop também recebeu `boxShadow: "var(--glow)"` — como `--glow` é `none` no tema light e um brilho real no dark, o glow aparece automaticamente só no dark, sem lógica condicional extra.
4. Marcador do item ativo: trocado o antigo `<span>` "bolinha" (`h-1.5 w-1.5 rounded-full`) pelo caractere `▸` em `var(--neon)`, conforme contrato do brief.
5. `ThemeToggle` renderizado no rodapé da sidebar, ao lado do bloco usuário/logout: `<ThemeToggle className="ml-auto" />` entre o e-mail truncado e o botão de logout (o `ml-auto` que antes estava no botão de logout foi movido para o `ThemeToggle`, já que ele agora é o elemento que empurra o resto para a direita).
6. Kickers/labels menores em `font-mono`: "Precificacao ML" (subtítulo do logo) e o e-mail do usuário no rodapé — nome do app "Truth Commerce" mantido em DM Sans (peso bold), conforme o brief.
7. **Preservado 100% sem alteração:** array `nav` (8 itens, mesmos hrefs/labels/ícones lucide), lógica `active` via `usePathname()` (`pathname === item.href || pathname.startsWith(item.href + "/")`), rota `/settings`, handler de logout (`fetch("/api/auth/logout", { method: "POST" })` → `window.location.href = "/login"`), estrutura de `<aside>` desktop + `<header>` mobile + `<main>` com `lg:pl-56`/`p-4 lg:p-8`.

### Verificação
- `npx tsc --noEmit` → sem output, sem erros (limpo).
- `npx next build` → `Compiled successfully`, build completo sem erros (todas as rotas geradas, incluindo `/dashboard`, `/projects`, `/products`, `/precificacao`, `/sourcing`, `/ranking`, `/usage`, `/settings`, `/login` e todas as rotas de API). Nenhum erro de tipo ou de build relacionado ao `AppShell.tsx`.
- Grep de `#161616|#31DF48|#262626|#D4D4D4|#8A8A8A` em `components/AppShell.tsx` → **zero matches** (nenhuma cor hex antiga sobrou).
- Verificação visual manual (`npm run dev` + alternância de tema) **não executada nesta sessão** (ambiente de agente sem navegador interativo) — recomendado QA humano antes do merge final, conforme Step 3 do brief.

### Concerns
- Nenhum bloqueador. Dois bugs pré-existentes no arquivo original foram corrigidos como parte da troca de tokens: `var(--sidebar-text-muted)` e `var(--bg-page)` não existiam em `app/globals.css` (o token real é `--sidebar-muted` e `--bg`) — provavelmente já estavam quebrados/inertes antes desta task (o browser ignora custom property inválida e usa o valor herdado), agora corrigidos para os tokens reais.
- Não foi possível rodar a verificação visual manual (Step 3 do brief) neste ambiente; recomenda-se QA humano.

### Commit desta task
`feat(ui): AppShell Mission Control + toggle de tema na sidebar` (a ser criado — ver mensagem de retorno para o SHA).

---

## ADDENDUM 2026-07-08 — Task 6 (plano redesign-ui-leigos): Sidebar em grupos

Branch `feat/redesign-ui-leigos`. Este addendum é o report da Task 6 do plano ATUAL (redesign UI para leigos). O conteúdo acima é de planos anteriores que reutilizaram o mesmo nome de arquivo.

### Status: DONE

### Arquivo modificado
- `components/AppShell.tsx` (único)

### Mudanças
- Substituído o array `nav` plano por `navGroups` (Fluxo / Conexões / Análises) + `footerNav`, verbatim do brief.
- `/usage` ("Uso (Codex)") removido da sidebar (página NÃO deletada); `/dashboard` relabelado "Progresso"; labels com acentos ("Análises", "Conexões", "Configurações", "Análise de produtos", "Precificação", "Robô de fotos").
- Desktop `<nav>`: loop de grupos com título em `font-mono text-[10px] font-bold uppercase tracking-[.18em]` cor `var(--sidebar-muted)`; `space-y-4 overflow-y-auto`.
- Helper `renderItem(item)` extraído para reutilizar o markup de item EXATO (active `pathname===href || startsWith(href+"/")`, ícone neon, marcador "▸") entre grupos e footer.
- Footer: link único de `/settings` virou loop de `footerNav` (Como funciona `/ajuda` + Configurações `/settings`); avatar/ThemeToggle/logout preservados intactos.
- Mobile topbar: lista achatada `[...navGroups.flatMap(g=>g.items), ...footerNav]`, sem títulos, mesma ordem, mesmo markup de pill.
- Imports: adicionados Bot, HelpCircle, Link2; removido Gauge; Rocket/LogOut/ThemeToggle mantidos.

### Self-review
- 11 links: 4 (Fluxo) + 2 (Conexões) + 3 (Análises) + 2 (footer) = 11. OK.
- Active state para paths aninhados preservado. Ordem mobile == desktop. Cores todas via `var(--*)`; sidebar continua escura nos dois temas; sem regressão.

### Verificação
- `npx tsc --noEmit`: limpo.
- `npx vitest run`: 24 arquivos, 157/157 passando.

### Concerns
- `/robo` e `/bling` ainda 404 (Tasks 7-8) — esperado/aceito pelo plano.

### Commit desta task
`6955379` — `feat(ui): sidebar em grupos (Fluxo/Conexoes/Analises) + rotas novas + acentos`
