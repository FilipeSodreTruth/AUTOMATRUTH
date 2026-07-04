# Redesign visual "Mission Control" — Design

- **Data:** 2026-07-03
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** redesign visual COMPLETO do AUTOMATRUTH (app interno Next.js de revisão/enriquecimento de produtos para o Bling). Nova linguagem visual "Mission Control" (HUD sci-fi), **dual-mode** (escuro cinematográfico + claro blueprint), **chocante nas vitrines / calmo nas bancadas de trabalho**. **100% das funcionalidades, rotas, dados e APIs permanecem idênticos** — é uma camada visual apenas.

## 1. Contexto e problema

O visual atual é um SaaS admin convencional ("template"): sidebar escura fixa (`#161616`), verde neon `#31DF48`, cards brancos com borda slate, DM Sans, cantos 14px. Competente, mas sem personalidade. O objetivo é um visual **novo, moderno, elegante e marcante**, sem sacrificar a produtividade de quem opera o app horas por dia (importar planilha → revisar match do Mercado Livre → gerar copy/imagem por IA → precificar → exportar Bling).

**Tensão central resolvida no brainstorming:** "chocante" numa tela de trabalho densa vira fricção. Portanto o design separa **vitrines** (telas de entrada/panorama, onde o HUD brilha) de **bancadas** (telas de trabalho denso, onde a mesma linguagem aparece sóbria e veloz).

**Restrição dura:** nenhuma mudança de lógica de negócio, rota, modelo de dados, API ou biblioteca de UI. Só a camada de apresentação (design system, shell, componentes visuais, classes/estilos das páginas).

## 2. Decisões (do brainstorming)

- **Direção estética: "Mission Control" (HUD sci-fi).** Fundo escuro profundo, verde da marca virando LUZ (glow/pulso), grid, scanlines, leituras em monospace — operar o app parece pilotar um console. Casa com o foguete já presente na marca.
- **Dual-mode do zero:** tema **escuro** (padrão) + tema **claro** ("console à luz do dia / blueprint"). Trocável em runtime pelo usuário; persiste. Padrão de abertura = **escuro**. (Opção "seguir o SO" NÃO entra no v1 — padrão fixo escuro + toggle manual.)
- **Sidebar sempre escura** nos dois temas — âncora/assinatura visual constante.
- **Doutrina Vitrine vs Bancada:** vitrines usam o HUD no auge (glow, grid, motion vivo); bancadas usam a mesma linguagem porém contida (grid chapado, sem glow forte, motion mínimo, densidade alta).
- **Motion "vivo mas elegante":** nas vitrines — contadores que sobem, barras que preenchem, glow pulsando devagar, entradas com fade/slide. Nas bancadas — apenas hover/estado. **Tudo respeita `prefers-reduced-motion: reduce`** (desliga animações).
- **Tipografia:** mantém **DM Sans** para UI/textos; adiciona uma **monospace** (JetBrains Mono, com fallback à mono do sistema) para dados do HUD (números, SKU, taxas, kickers).
- **Sem novas dependências de UI** além da fonte mono (via `next/font`, self-hosted — sem CDN externo).

## 3. Sistema de cores (tokens)

Todos os tokens em CSS custom properties, comutados por `:root[data-theme="dark"]` / `:root[data-theme="light"]`. Os tokens legados de `app/globals.css` são substituídos por este conjunto; `tailwind.config.ts` referencia os tokens novos.

| Token | Papel | Escuro | Claro |
|---|---|---|---|
| `--bg` | fundo da página | `#050607` | `#F5F7F4` |
| `--panel` | cartões/painéis | `#0b0f0d` | `#FFFFFF` |
| `--line` | bordas/grid | `rgba(49,223,72,.16)` | `rgba(22,163,74,.22)` (+ `#DDE7DD` neutra) |
| `--neon` | fill/CTA/barras | `#31DF48` | `#31DF48` |
| `--green-text` | verde de TEXTO | `#31DF48` | `#16A34A` (contraste AA no branco) |
| `--ink` | texto primário | `#e7ffe9` | `#0f1a12` |
| `--muted` | texto secundário | `#7c8a80` | `#5b6b60` |
| `--sidebar-bg` | sidebar (fixa) | `#0b0f0d` | `#0b0f0d` (igual) |
| `--glow` | sombra de brilho | `0 0 16px rgba(49,223,72,.5)` | `none` |

Semânticas (score/status), válidas nos dois temas com ajuste de luminância:
- Alto/OK = verde (`--green-text`), Médio = âmbar (`#eab308` dark / `#b45309` light), Baixo = vermelho (`#f87171` dark / `#dc2626` light), Gerando = ciano (`#22d3ee` dark / `#0891b2` light).

**Regra de contraste:** verde neon NUNCA é usado como cor de texto sobre fundo claro (baixo contraste) — no claro, texto verde usa `--green-text` (`#16A34A`); o neon fica só em preenchimentos, barras e CTAs (com texto escuro por cima).

## 4. Tipografia

- **DM Sans** (já configurada via `--font-dm-sans`) — UI, títulos, corpo.
- **JetBrains Mono** — nova, via `next/font/google` (self-hosted no build, sem requisição externa em runtime), exposta como `--font-mono`. Usada em: números de StatTile, SKU/GTIN, taxas (`25/min`), kickers (`◢ SISTEMA OPERANDO`), percentuais das lanes.
- Títulos de vitrine: grandes, peso 800, `letter-spacing: -0.02em`. Kickers: 10px, `letter-spacing: .2em`, verde.

## 5. Primitivas HUD (componentes reutilizáveis)

Novos componentes em `components/hud/` (um arquivo por primitiva, ou agrupados em `components/hud/index.tsx`), consumidos pelas páginas. Cada um funciona nos dois temas via tokens.

- **`Kicker`** — rótulo `◢ TEXTO` em mono verde. Props: `children`.
- **`StatTile`** — número gigante (mono, com glow no dark) + label + `sparkline` opcional + variante `accent` (verde). Props: `label`, `value`, `accent?`, `spark?: number[]`.
- **`Sparkline`** — mini-barras/linha a partir de `number[]`. SVG puro, sem dependência.
- **`LaneBar`** — barra de progresso que brilha (fila por time). Props: `label`, `pct`.
- **`Chip`** — status pill. Props: `tone: "ok"|"warn"|"info"|"danger"|"muted"`, `children`.
- **`Score`** — número mono colorido por faixa. Props: `value`, thresholds default (alto ≥85, médio ≥65, senão baixo — alinhados a `Setting.highScoreMin`/`mediumScoreMin`).
- **`GridBackdrop`** — fundo grid blueprint (absoluto, sutil), só em vitrines.
- **`Panel`** — cartão base HUD (substitui/estende o `Card` atual): borda `--line`, fundo `--panel`, raio 14px; variante `showcase` (com faixa/gradiente) e `flat` (bancada).

Os componentes base existentes em `components/ui.tsx` (`Button`, `Input`, `Textarea`, `Select`, `Card`, `LinkButton`) são **reestilizados** para os tokens novos (mantendo as mesmas APIs/props, para não quebrar as ~14 páginas que os consomem).

## 6. Motion

- **Utilidades CSS** em `globals.css`: `.hud-rise` (contador/entrada), `.hud-fill` (barra), `.hud-pulse` (glow lento), `.hud-scan` (scanline — só vitrine).
- **Vitrines** aplicam essas classes; **bancadas** só usam transições de hover/estado já existentes.
- **Global obrigatório:**
  ```css
  @media (prefers-reduced-motion: reduce) {
    .hud-rise,.hud-fill,.hud-pulse,.hud-scan { animation: none !important; transition: none !important; }
  }
  ```
- Contadores animados: componente `CountUp` (client, cancela quando reduced-motion). Sem libs — `requestAnimationFrame` simples.

## 7. Shell (`components/AppShell.tsx`)

- **Sidebar escura fixa** (desktop, `w-56`), mesma navegação de hoje: Dashboard, Projetos, Importar, Produtos, Análise de produtos, Ranking, Precificação, Uso (Codex); rodapé com Configurações + usuário + logout.
- **Toggle de tema** adicionado no rodapé da sidebar (sol/lua), comutando `data-theme` e persistindo (localStorage + cookie para evitar flash no SSR).
- **Item ativo** no novo estilo (fundo `--sidebar-item-active`, ícone verde, marcador `▸`).
- **Topbar mobile** reaproveitada, reestilizada nos tokens novos.
- **Anti-flash de tema:** script inline no `<head>` (em `app/layout.tsx`) que aplica `data-theme` a partir do cookie/localStorage antes da hidratação.

### ThemeProvider
- `components/ThemeProvider.tsx` (client): lê preferência (cookie→localStorage→default "dark"), aplica `data-theme` no `<html>`, expõe `useTheme()`/`toggle()`. Persiste em ambos.

## 8. Mapeamento por página (todas mantêm 100% das funções)

**Vitrines (HUD no auge):**
- `login` — tela cheia escura, grid + glow, foguete/marca, formulário central.
- `dashboard` — Central de Operações: StatTiles (produtos na fila, geração/min, exportados), LaneBars por time, kicker de status.
- `projects` — grid de cards de projeto no estilo HUD (mantém criar/editar/arquivar/excluir/lixeira).
- `ranking` — pódio/tabela com destaque HUD.
- `usage` — medidores Codex (janelas 5h/semana) como "gauges" de console.
- `sourcing` — abertura HUD; a tabela de itens é bancada (ver abaixo).

**Bancadas (HUD sóbrio/veloz):**
- `products` — toolbar (busca/filtros/importar) + tabela densa (produto, SKU mono, Score colorido, Chip de status, ações `⋯`). Preserva seleção, filtros, paginação, ações em massa existentes.
- `products/[id]` — tela de revisão item a item (a mais crítica): candidatos ML, decisão, geração de copy/imagem, export. Layout denso e calmo; toda a funcionalidade atual intacta.
- `import` — wizard/área de colar/upload, no estilo bancada.
- `precificacao` (+`historico`) — tabelas de precificação; números em mono; calmo.
- `settings` — painéis (Integrações, Bling, **Times e chaves OpenAI**, Usuários, Auditoria, Configurações) reestilizados; funções idênticas, incl. o painel de Times recém-criado e o botão Excluir.
- `projects/[id]/history` — timeline/tabela sóbria.

## 9. Acessibilidade

- Contraste **AA** garantido: verde de texto = `#16A34A` no claro; ink/mut calibrados nos dois temas.
- **Foco visível:** anel verde (`--neon`) em todos os controles (mantém `.focus-ring`).
- **Reduced-motion:** desliga todo o motion (seção 6).
- **Status por texto + cor** (Chips têm rótulo, não só cor) — não depende de daltonismo.
- Alvos de toque ≥ 32px nas ações de tabela.

## 10. Arquitetura de implementação

- **Tokens/tema:** `app/globals.css` (reescrito com os tokens dual-mode + utilidades de motion), `tailwind.config.ts` (aponta para os tokens novos), `app/layout.tsx` (fonte mono + script anti-flash + `ThemeProvider`).
- **Primitivas:** `components/hud/*` (novos) + `components/ui.tsx` (reestilizado, APIs mantidas).
- **Shell:** `components/AppShell.tsx` + `components/ThemeProvider.tsx`.
- **Páginas:** cada página aplica as primitivas/tokens; a estrutura de dados e handlers permanece.
- **Sem** mudança em `app/api/**`, `lib/**` de negócio, Prisma, ou libs.

## 11. Escopo & fases (para o plano)

1. **Fundação** — tokens dual-mode, fonte mono, `ThemeProvider` + toggle + anti-flash, utilidades de motion, reestilização das primitivas base (`ui.tsx`) e novas `components/hud/*`. App continua funcionando (páginas ainda antigas, mas já no tema novo herdado). Entregável testável.
2. **Shell** — `AppShell`/sidebar/topbar no novo estilo + toggle integrado.
3. **Vitrines** — dashboard, projects, login, ranking, usage, abertura do sourcing.
4. **Bancadas** — products (+[id]), import, precificação (+histórico), settings, histories, tabela do sourcing.
5. **Polimento** — motion refinado, `prefers-reduced-motion`, QA de contraste (AA) nos dois temas, responsivo/mobile.

Cada fase deixa o app **funcionando e mergeável** (incremental, sem big-bang).

## 12. Testes e verificação

- **Visual/manual:** `npm run dev`, percorrer cada página nos dois temas + toggle; checar que nenhuma função quebrou (importar, revisar, gerar, precificar, exportar, gerir times).
- **Build/tipo:** `npx tsc --noEmit` e `npx next build` verdes a cada fase.
- **Regressão de comportamento:** a suíte Vitest atual (102 testes) deve seguir verde — o redesign não toca lógica; se algum teste referenciar texto/estrutura de UI, ajustar o teste junto.
- **Reduced-motion:** verificar com a preferência ativada que as animações somem.
- **Contraste:** conferir AA (texto vs fundo) nos dois temas nas telas-chave (dashboard, products, products/[id], settings).

## 13. Não-objetivos (YAGNI)

- **Nada** de lógica de negócio, rotas, modelos, APIs, webhooks.
- Sem trocar libs de UI, sem framework de componentes novo.
- Sem redesenhar os **cards de imagem gerados** pela IA (projeto separado — [[automatruth-cards-texto-deterministico]]).
- Sem "seguir o SO" para tema no v1 (padrão escuro fixo + toggle).
- Sem internacionalização/refactor de conteúdo — só a camada visual.
- Sem reescrever a estrutura de dados das páginas (só apresentação).
