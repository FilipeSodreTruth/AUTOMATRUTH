# Reskin editorial — identidade Zeneagrama com destaque verde

## Objetivo
O AutomaTruth troca o design system "Mission Control" (fundo quase-preto, neon #31DF48,
DM Sans/JetBrains Mono, glow/scanlines) pela identidade editorial do zeneagrama.com.br
(fundos papel, Instrument Serif + Inter, cards brancos de canto largo, botões pill com
gradiente, sombras suaves) — com o accent em **verde** no lugar do laranja. Dual-mode
claro/escuro preservado.

## Autoridade da decisão
A spec `docs/superpowers/specs/2026-07-08-redesign-ui-leigos-design.md` registrou
"Identidade visual Mission Control mantida" como decisão daquele redesign. **Este plano a
supersede por pedido explícito do dono (Matheus) em 2026-07-22**: alinhar o AutomaTruth à
identidade editorial do zeneagrama.com.br com accent verde, em todo o projeto. O Conclude
registra a troca no `ESTADO.md` do Cerebro.

## Contexto do repo
- Toda a estilização é Tailwind + CSS vars em `app/globals.css` + `style={{...}}` inline
  com `var(--…)`. Não há CSS module, styled-components nem outro `.css`.
- Pontos de alavancagem: `components/ui.tsx` (~49 consumidores), `components/hud/index.tsx`
  (58 consumidores), `components/AppShell.tsx` (17 das 19 páginas). `app/login/page.tsx` é
  tela isolada.
- Tokens `var(--…)` aparecem ~841 vezes em 80 `.tsx` → **os nomes dos tokens não mudam**;
  mudam os valores. Fora do sistema: ~99 cores em classe tailwind direta/white-black fixo,
  literais de style (`color: "#000"` em `components/BlingProjectPanel.tsx:138`, fallback
  `var(--warn, #b45309)` em `components/products/ProductsWorklist.tsx:354`, overlay
  `rgba(0,0,0,.6)` em `components/products/TextEditModal.tsx:156`), ~165 raios pequenos
  (`rounded-md/lg/[10px]`) em 53 arquivos, e mono em texto não-técnico (ex.:
  `components/ProjectsBoard.tsx:199`).
- Os títulos das 17 páginas AppShell têm `<h1>` no próprio `page.tsx` (verificado em
  rodada de ataque; `app/products/page.tsx` tem dois ramos, linhas 34 e 65).
- Tema: `data-theme` no `<html>`, cookie `tc_theme` + localStorage + `User.theme`. Mecanismo
  idêntico ao do zeneagrama — não muda.
- Referência (código em `C:\Users\makfo\Projetos\zeneagrama` + site em produção): paleta
  papel, accent com gradiente, `app-surface` 18px, botões pill, kickers uppercase tracking
  largo, serif de display Instrument Serif.

## Não-objetivos
- **Compositor de cards Satori** (`lib/card-compositor.ts`, `lib/card-model.ts`,
  `lib/card-icons.ts`, `assets/`) — arte para marketplace, não identidade do app. Intocável.
- Rotas de API (96 arquivos), schema Prisma, `lib/` de negócio.
- Push, deploy, migration — autoridade do dono.
- Re-layout: a estrutura (sidebar + páginas, worklists, painéis) fica; muda a pele.
- Renomear tokens ou APIs das primitivas (58/49 consumidores — churn sem valor).
- Mono em conteúdo técnico real: `WebhookLogPanel.tsx`, `AuditLogPanel.tsx`,
  `SpreadsheetGrid.tsx` mantêm `font-mono` (logs/JSON/grade), e linhas com `<code>`/
  `<pre>` em qualquer arquivo (tokens, client IDs). Todo o resto perde.

## Padrões que valem aqui
1. Cor SÓ via token: nenhuma classe tailwind de cor direta, nenhum literal hex/rgb(a) em
   `.tsx` (nem em fallback de `var()`) — visto em `tailwind.config.ts` e na armadilha de
   contraste do `Cerebro/automatruth/ESTADO.md`. Overlay de modal usa `var(--overlay)`.
2. Nunca `text-white`/`text-black`/`color:"#000"` fixo sobre token variável — idem.
3. Primitivas visuais em `components/hud/` e `components/ui.tsx`; helpers puros em
   `lib/hud.ts` — convenção do ESTADO.md.
4. Exports e props das primitivas não mudam (exceção única e declarada: remoção do
   `GridBackdrop` no ROCK-3, todos os usos zerados na mesma passada) — validado por
   `npx tsc --noEmit`.
5. UI e comentários em pt-BR; commits Conventional **sem acento** — ESTADO.md.
6. `prefers-reduced-motion` respeitado — visto em `app/globals.css` e `CountUp`.
7. Foco visível nos controles: `.focus-ring` mantida, cor passa a `var(--accent)`.
8. Chip/status: cor derivada de token via `color-mix`, texto junto da cor, corpo mínimo
   11px — visto em `components/hud/index.tsx:123` (hoje 9px, sobe no ROCK-2).
9. Raios editoriais — conversão semântica, não sintática. Proibidos em `app/` e
   `components/`: `rounded-md`, `rounded-lg`, `rounded-[8px]`, `rounded-[10px]`,
   `rounded-[12px]`, `rounded-[14px]`. Válidos: `rounded`/`rounded-sm`
   (micro-elementos), `rounded-xl`/`rounded-2xl` (gramática da referência),
   `rounded-card` (superfícies), `rounded-control` (controles retangulares),
   `rounded-full` (botões, CTAs, abas, tags). Alvos positivos cobrados pelos harnesses:
   superfícies de card → `rounded-card` (`components/products/ProductsWorklist.tsx:252`,
   `components/products/TextEditModal.tsx:157`); abas/CTAs → `rounded-full`
   (`components/ProductReviewTabs.tsx:59`, `components/ProjectHistory.tsx:92`,
   `app/dashboard/page.tsx:44`).
10. Mono é dado, não rótulo: `font-mono` só na allowlist técnica e em linhas com
   `<code>`/`<pre>`. Números tabulares (preços, métricas, colunas) trocam `font-mono`
   por `tabular-nums`; identificadores (SKU, GTIN, env var) viram `<code>` com mono;
   rótulos e títulos ficam em sans/serif.

## Especificação dos tokens (globals.css)

Nomes preservados; valores novos. Novos tokens: `--panel-inset`, `--accent`,
`--accent-strong`, `--accent-ink`, `--accent-rgb`, `--accent-grad`, `--overlay`,
`--shadow-soft`, `--shadow-lift`. Aliases de compatibilidade: `--neon: var(--accent)`,
`--glow: none` (toda definição de `--glow` vale `none`). `--green-text` fica **separado**
do accent no claro (texto verde pequeno precisa de mais contraste que botão).
`--font-family` do body passa a `var(--font-sans)` (Inter) — trocar só o import não
troca o corpo.

| Token | Claro | Escuro |
|---|---|---|
| `--bg` | `#faf8f4` | `#161310` |
| `--panel` | `#ffffff` | `#1f1b16` |
| `--panel-inset` | `#f1ede4` | `#2a241d` |
| `--line` | `#e7e1d2` | `#383128` |
| `--line-neutral` (linha forte) | `#d9d2c2` | `#4a4234` |
| `--ink` | `#14120f` | `#f5f1e8` |
| `--muted` | `#6f6a5e` | `#97907f` |
| `--accent` | `#15803d` | `#59cf8a` |
| `--accent-strong` (hover) | `#116734` | `#79dba0` |
| `--accent-ink` | `#ffffff` | `#0b2415` |
| `--accent-rgb` | `21 128 61` | `89 207 138` |
| `--accent-grad` | `linear-gradient(90deg,#166534,#15803d)` | `linear-gradient(90deg,#59cf8a,#83dfa8)` |
| `--green-text` | `#0e6b33` | `#59cf8a` |
| `--ok` | `#2f7d3f` | `#8fd19a` |
| `--warn` | `#9a5a1e` | `#e3b577` |
| `--info` | `#17637b` | `#7cc7de` |
| `--danger` | `#c23636` | `#ef8f8a` |
| `--danger-solid` (fundo de botão danger) | `#c23636` | `#a33a33` |
| `--danger-ink` (texto sobre danger-solid) | `#ffffff` | `#ffffff` |
| `--overlay` | `rgba(20,18,15,.55)` | `rgba(0,0,0,.6)` |
| `--shadow-soft` | `0 2px 10px rgba(60,50,35,.07)` | `0 2px 10px rgba(0,0,0,.3)` |
| `--shadow-lift` | `0 8px 24px rgba(60,50,35,.1)` | `0 8px 24px rgba(0,0,0,.38)` |
| `--sidebar-bg` (sempre escura) | `#14110d` | `#14110d` |
| `--sidebar-text` | `#d8d1c2` | `#d8d1c2` |
| `--sidebar-muted` | `#97907f` | `#97907f` |
| `--sidebar-item-active` | `rgb(89 207 138 / .12)` | idem |
| `--sidebar-accent` (texto/ícone ativo da sidebar) | `#59cf8a` | idem |

Contraste verificado nas rodadas de ataque: branco sobre `#15803d` ≈ 5,0:1 e sobre
`#166534` ≈ 6,7:1; `--green-text #0e6b33` ≥ 5,8:1 sobre panel/inset; `--muted #6f6a5e`
≥ 4,6:1; sidebar 12,4:1 / 5,9:1. A sidebar é sempre-escura e o `--accent` troca por
tema — por isso o texto/ícone ativo dela usa `--sidebar-accent` **constante** `#59cf8a`
(≈ 9,3:1 sobre `#14110d`), nunca `--accent`/`--neon` (no claro daria 3,06:1 sobre o
item ativo). Inputs: borda 1,5px `--line-neutral` + foco com borda `--accent` e ring
`rgb(var(--accent-rgb) / .18)` — paridade com a referência (borda suave não atinge 3:1
não-textual; desvio aceito e registrado, igual ao site de referência).

Fontes: `Inter` → `--font-sans` (corpo, via `--font-family`), `Instrument_Serif`
(400, normal+italic) → `--font-serif` (display/KPI/h1). Saem `DM_Sans` e
`JetBrains_Mono`; `font-mono` do Tailwind vira stack de sistema para os 3 arquivos
técnicos da allowlist.

Raios (tailwind): `card: 18px`, `control: 14px`. Sombras do tailwind viram
`var(--shadow-soft)`/`var(--shadow-lift)` (hoje são literais em
`tailwind.config.ts:35-36`). Botões e tags pill (`rounded-full`).
Motion: morrem `hudPulse`/`hudScan` — keyframes **e** classes `.hud-pulse`/`.hud-scan`
(zero consumidores TSX, verificado) — no ROCK-1; `hudRise`/`hudFill` ficam.

## Verificação de delta e escopo
Os harnesses de `docs/rocks/proofs/` são verificadores **estruturais** (padrão antigo → 0,
símbolo novo presente, com comentários removidos antes do grep). A verificação de delta e
escopo é o gate L10 do Visionary: `git diff $ROCK_BASE_SHA` não-vazio e coerente,
interseção com protegidos ⊆ declarado, reversão do fora-de-escopo. Nenhum harness lê git —
por design.

## Metadados
- CLI: codex-cli 0.144.5
- BASELINE_SHA: df41098211a0dda054b8df23d4f066bcfee7289e (re-capturar no commit do plano)
- Branch: feat/reskin-editorial, parte de df41098 (main)
- DIRT_ALLOWLIST: ` M .gitignore` · `?? .claude/`
- Protegidos globais (nenhum Rock declara tocar): `.gitignore`, `package.json`,
  `package-lock.json`, `.github/workflows/**`, `vitest.config.*`, `docs/rocks/**`
  (provas e atas são do Visionary)
- Contadores: rodadas Same Page 1/5 · execuções 1/20 · Rocks 6/10 · correções 0

## Rocks

### ROCK-1 — Fundação: tokens, fontes e motion
- Dono: Codex
- Pronto quando: `globals.css` define a paleta editorial dual-mode da tabela (com
  `--overlay`, aliases `--neon`, `--glow: none` em toda definição, e
  `--font-family: var(--font-sans)`), sem keyframes nem classes `hudPulse/hudScan`;
  `layout.tsx` carrega Inter (`--font-sans`) + Instrument Serif (`--font-serif`) sem
  DM Sans/JetBrains; `tailwind.config.ts` mapeia `serif`, raios 18/14 e sombras via
  `var(--shadow-*)` — e a prova passa.
- Escopo: `app/globals.css`, `app/layout.tsx`, `tailwind.config.ts`
- Deleta/renomeia: keyframes `hudPulse`/`hudScan` e classes `.hud-pulse`/`.hud-scan`
  (zero consumidores, verificado na rodada 1)
- Protegidos: nenhum
- Sandbox: workspace-write
- Classe de prova: não-regressão (estrutural)
- Prova: `npx tsx docs/rocks/proofs/rock1.mts && npx tsc --noEmit`
- Gate extra no L10 (fora do comando de prova, rodado pelo Visionary): `npm run build`
- Estado pré-build: `ROCK-1 NOT DONE — 86 falha(s): app/globals.css[light]: FALTA fundo papel claro #faf8f4` · exit 1
- GWC:
  - Get: tabela de tokens completa; os 3 arquivos; regra do `--font-family`.
  - Want: substituição mecânica de valores; harness verifica por bloco de tema.
  - Capacity: 3 arquivos, prova <2min.
- ROCK_BASE_SHA: 43dd8095cba419b0f4c3cbc654734b8650ac784e

### ROCK-2 — Primitivas: ui.tsx, hud/index.tsx, Badges, ThemeToggle
- Dono: Codex
- Pronto quando: Button primary é pill `--accent-grad`/`--accent-ink`; secondary pill
  outline `--ink`; Card com raio 18 e `var(--shadow-soft)`; Panel raio 18 sem faixa neon;
  Kicker uppercase tracking largo sem "◢" e sem mono; StatTile valor em `font-serif` sem
  `textShadow`; LaneBar/Sparkline em `var(--accent)`; Chip corpo ≥11px mantendo
  `color-mix`; Input, Textarea **e** Select com borda 1,5px `var(--line-neutral)` e
  foco accent (via `.focus-ring`/variante focus) — cada controle referencia os tokens
  diretamente, sem const compartilhada opaca (os harnesses verificam por fatia);
  variante danger do Button usa `var(--danger-solid)` + `var(--danger-ink)` (sem
  `color-mix` com `black`); zero `var(--neon)`/`var(--glow)`/`font-mono` nos 4
  arquivos; Badges sem cor tailwind direta; GridBackdrop **não muda neste Rock** —
  e a prova passa.
- Escopo: `components/ui.tsx`, `components/hud/index.tsx`, `components/Badges.tsx`,
  `components/ThemeToggle.tsx`
- Deleta/renomeia: nada (exports idênticos)
- Protegidos: nenhum
- Sandbox: workspace-write
- Classe de prova: não-regressão
- Prova: `npx tsx docs/rocks/proofs/rock2.mts && npx tsc --noEmit && npm test`
- Estado pré-build: `ROCK-2 NOT DONE — 32 falha(s): components/ui.tsx: FALTA var(--accent-grad) na variante primary do Button` · exit 1
- GWC:
  - Get: specs por componente no "Pronto quando"; tokens do ROCK-1 no repo.
  - Want: restyle interno com API congelada; harness por fatia de componente + tsc + suíte.
  - Capacity: 4 arquivos, prova <2min.
- ROCK_BASE_SHA: bcf25055c405f6b872838f8fa905c59a1859b9c0

### ROCK-3 — Moldura e login: AppShell + tela de entrada + morte do GridBackdrop
- Dono: Codex
- Pronto quando: AppShell editorial — sidebar sempre-escura com tokens `--sidebar-*`,
  item ativo pill (`rounded-full` junto de `--sidebar-item-active`), texto/ícone ativo
  em `var(--sidebar-accent)` (nunca `--accent`/`--neon`, inclusive na topbar mobile,
  hoje `components/AppShell.tsx:182`), sem `var(--glow)`/`hud-*`/`font-mono`; login vira
  cartão editorial (card `--panel` raio 18+, título `font-serif`, botão pill gradiente)
  **sem halo radial** e sem GridBackdrop; o componente `GridBackdrop` sai de
  `components/hud/index.tsx` junto com seu único uso — e a prova passa.
- Escopo: `components/AppShell.tsx`, `app/login/page.tsx`, `components/hud/index.tsx`
  (somente a remoção do GridBackdrop)
- Deleta/renomeia: export `GridBackdrop` (único consumidor: `app/login/page.tsx:50`,
  removido na mesma passada)
- Protegidos: nenhum
- Sandbox: workspace-write
- Classe de prova: não-regressão
- Prova: `npx tsx docs/rocks/proofs/rock3.mts && npx tsc --noEmit`
- Estado pré-build: `ROCK-3 NOT DONE — 19 falha(s): components/AppShell.tsx: FALTA texto ativo em var(--sidebar-accent)` · exit 1
- GWC:
  - Get: primitivas já editoriais (ROCK-2); specs no "Pronto quando"; localização do halo
    (`app/login/page.tsx:52-56`).
  - Want: dois arquivos de apresentação + uma deleção pontual; grep + tsc verificam.
  - Capacity: 3 arquivos, prova <2min.
- ROCK_BASE_SHA: 5eee52bfc0ab500a913640b8b0c503ebb2ca030c

### ROCK-4 — Cor fora-da-lei: classes diretas e literais de style
- Dono: Codex
- Pronto quando: em `app/**/*.tsx` e `components/**/*.tsx` (comentários fora): zero
  classe tailwind de cor direta, zero `text-white|text-black|bg-white|bg-black|
  border-white|border-black`, zero literal hex/`rgb()`/`rgba()` em style (inclusive
  fallback `var(--x, #hex)` → vira `var(--x)`), overlays de modal via `var(--overlay)`
  — e a prova passa.
- Escopo: varredura mecânica em `app/**` e `components/**` (~20 arquivos com ocorrência;
  o harness lista arquivo:linha de cada resto)
- Deleta/renomeia: nada
- Protegidos: nenhum
- Sandbox: workspace-write
- Classe de prova: não-regressão (contagem → 0)
- Prova: `npx tsx docs/rocks/proofs/rock4.mts && npx tsc --noEmit && npm test`
- Estado pré-build: `ROCK-4 NOT DONE — 105 ocorrencia(s): app\ajuda\page.tsx:34: literal de cor -> style={{ background: "var(--neon)", color: "#000" }}` · exit 1
- GWC:
  - Get: harness aponta cada ocorrência; equivalências: superfícies → tokens, status →
    tons de Chip/`color-mix`, overlay → `--overlay`.
  - Want: mapeamento mecânico cor→token; contagem verificável.
  - Capacity: >5 arquivos, diffs unitários; prova <2min. Exceção declarada.
- ROCK_BASE_SHA: fd0136ae72d37c6a178ac9dd9699463c14ba4868

### ROCK-5 — Varredura editorial dos componentes
- Dono: Codex
- Pronto quando: em `components/**/*.tsx` (comentários fora): zero raio proibido do
  padrão 9 (conversão semântica: card → `rounded-card`, controle → `rounded-control`,
  aba/CTA → pill; alvos positivos: `ProductReviewTabs` e `ProjectHistory` com
  `rounded-full`, `ProductsWorklist` e `TextEditModal` com `rounded-card`), zero
  `var(--glow)` inline, e `font-mono` conforme padrão 10 (allowlist + `<code>/<pre>`;
  dados numéricos → `tabular-nums`, identificadores → `<code>`) — e a prova passa.
- Escopo: varredura mecânica em `components/**` (~40 arquivos, diffs de 1 linha)
- Deleta/renomeia: nada
- Protegidos: nenhum
- Sandbox: workspace-write
- Classe de prova: não-regressão (contagem → 0)
- Prova: `npx tsx docs/rocks/proofs/rock5.mts && npx tsc --noEmit && npm test`
- Estado pré-build: `ROCK-5 NOT DONE — 208 ocorrencia(s): components\AiPreviewPanel.tsx:94: raio HUD` · exit 1
- GWC:
  - Get: harness lista cada resto; regras de conversão no padrão 9 da checklist.
  - Want: substituições mecânicas de classe; contagem verificável.
  - Capacity: >5 arquivos, diffs unitários; prova <2min. Exceção declarada.
- ROCK_BASE_SHA: 7540f84425dfa9e50aa59c52e1b8636e40b46b57

### ROCK-6 — Varredura editorial das páginas + títulos serif
- Dono: Codex
- Pronto quando: em `app/**/*.tsx` (comentários fora): zero raio proibido do padrão 9,
  zero `var(--glow)` inline, `font-mono` conforme padrão 10 (nenhuma página na
  allowlist; linhas `<code>/<pre>` valem); **todo `<h1>`** das 17 páginas AppShell usa
  `font-serif` (inclusive os dois ramos de `app/products/page.tsx`); o CTA do dashboard
  (`app/dashboard/page.tsx:44`) vira pill editorial (alvo positivo no harness); rede de
  segurança: zero `hud-pulse|hud-scan|GridBackdrop|◢` em `app/**` e `components/**` —
  e a prova passa.
- Escopo: as 19 páginas em `app/**/page.tsx` (varredura mecânica, diffs pequenos);
  **escopo corretivo condicional**: componentes denunciados pela rede de segurança do
  harness (se a rede acusar um componente, corrigi-lo aqui não é violação de escopo —
  a correção entra na ata do L10)
- Deleta/renomeia: nada
- Protegidos: nenhum
- Sandbox: workspace-write
- Classe de prova: não-regressão
- Prova: `npx tsx docs/rocks/proofs/rock6.mts && npx tsc --noEmit && npm test`
- Gate extra no L10 (fora do comando de prova, rodado pelo Visionary): `npm run build`
- Estado pré-build: `ROCK-6 NOT DONE — 38 falha(s): app\criar-apps\page.tsx:43: raio HUD` · exit 1
- GWC:
  - Get: harness lista cada resto e cada `<h1>` sem serif; linhas dos 18 h1 confirmadas
    na rodada 1 do Same Page.
  - Want: substituições mecânicas; contagem verificável.
  - Capacity: >5 arquivos, diffs unitários; prova <2min. Exceção declarada.
- ROCK_BASE_SHA: 64ae704f4c8eda09d91c24889e5361ec6dd709aa

## QA visual (Visionary, no Conclude)
`npm run dev` + screenshots (Chrome DevTools) de: dashboard, products, products/[id],
precificacao, import, sourcing, ranking, bling, olist, usage, settings, ajuda, login —
nos dois temas — comparadas ao zeneagrama.com.br. Passe de integração do Conclude:
`npm test` + `npx tsc --noEmit` + `npm run build` (convenção do repo). Não substitui o
QA manual do dono (listado no Conclude).
