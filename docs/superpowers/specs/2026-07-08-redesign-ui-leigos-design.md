# Redesign da UI para usuários leigos — clean, objetivo e por abas

**Data:** 2026-07-08
**Status:** Aprovado pelo usuário (brainstorming completo)
**Abordagem escolhida:** C — "Híbrido cirúrgico" (reescrever só onde o leigo passa o tempo; mover/limpar o resto)
**Nota de implementação:** o usuário pediu que a implementação seja executada com **Opus 4.8** (subagentes/execução do plano).

---

## 1. Problema

O dashboard (Central de Operações) empilha 7 blocos de peso igual — alerta de proibidos, 7 stat tiles, "Fluxo de trabalho", "Robô de imagens" com passo-a-passo inline, painel Bling, ações em lote + tag do Bling, e um grid de produtos de 8 colunas com 5+ chips por linha. A ajuda está pulverizada em dezenas de microtextos inline, `title=` nativos e `window.confirm/prompt`. Não existe página de "como funciona".

Os usuários do dia a dia são **leigos** (equipe do cliente, role `operador`) que rodam o fluxo completo: importar → revisar → gerar textos → gerar fotos → exportar. O excesso de informação técnica na tela confunde e trava o uso.

## 2. Objetivo e critérios de sucesso

- Cada tela tem **um propósito único** e o mínimo de texto.
- O operador sabe sempre **em que etapa está** e qual é o **próximo passo** (botão "Continuar").
- **Nenhuma funcionalidade é perdida**: o que é técnico fica atrás de `role === "admin"` ou em seções recolhidas — não é deletado.
- Todo texto instrucional sai das telas e vai para a página central **"Como funciona"** (`/ajuda`), acessível também por um "?" contextual em cada tela.
- Identidade visual **"Mission Control" mantida** (tokens, dual-theme escuro/claro, fontes, verde neon). Muda layout, hierarquia e copy — não a estética.
- Nenhuma API muda. É camada de apresentação; os testes existentes continuam valendo.

## 3. Decisões de brainstorming (registradas)

| Tema | Decisão |
|---|---|
| Uso típico | Operador roda o fluxo completo, dividido em telas — não tudo numa tela |
| Divisão | Abas dedicadas: Robô de fotos, Bling, Produtos (tudo de produto num lugar) |
| Dashboard | Vira visão geral enxuta (etapa + 3 números + "Continuar") |
| Ajuda | Aba "Como funciona" na sidebar + botão "?" contextual por tela |
| Escopo | Inclui a tela de revisão de produto (`products/[id]`) agora |
| Sidebar | Grupos com títulos, na ordem do fluxo |
| Estética | Manter Mission Control |
| Opções técnicas | Escondidas por papel (`admin` vê; `operador` não) — campo `role` já existe no schema (`prisma/schema.prisma:16`) |

## 4. Design

### 4.1 Sidebar (`components/AppShell.tsx`)

Grupos com título pequeno em cinza (mono, minúsculo), itens mantêm estilo atual:

```
FLUXO
  Projetos
  Importar
  Produtos
  Dashboard (progresso)

CONEXÕES
  Robô de fotos   → nova rota /robo
  Bling           → nova rota /bling

ANÁLISES
  Análise de produtos
  Ranking
  Precificação

────────────────
  ? Como funciona → nova rota /ajuda
  ⚙ Configurações
```

- **"Uso (Codex)" sai da sidebar** → vira aba dentro de Configurações, visível só para admin.
- Grupo ANÁLISES visível para todos, sem destaque.
- Acentuação correta em todos os labels ("Configurações", "Precificação", "Análise").
- Mobile: topbar mantém pills em scroll horizontal, na mesma ordem dos grupos.

### 4.2 Dashboard novo (`app/dashboard/page.tsx` — reescrito)

Tela única, sem rolagem em desktop:

1. **Trilha de etapas**: `① Importar ✓ → ② Revisar produtos ● → ③ Gerar textos ○ → ④ Gerar fotos ○ → ⑤ Exportar ○`. Etapa atual derivada dos contadores existentes (ex.: pendentes > 0 → etapa Revisar).
2. **Frase de status humana**: "Você está revisando produtos: 37 de 100 feitos."
3. **Botão grande "Continuar"** → leva à próxima ação concreta (próximo produto pendente, ou aba Produtos filtrada em prontos).
4. **3 números**: A revisar · Gerando/A aprovar · Prontos para exportar. "Baixa confiança" vira aviso âmbar discreto, só quando > 0. Os 7 stat tiles atuais somem.
5. **Alerta de produtos proibidos** permanece, compacto (uma linha por produto).

Sai do dashboard: robô (→ `/robo`), Bling (→ `/bling`), ações em lote + tag Bling (→ Produtos), grid (→ Produtos), "Resetar produtos" (→ Configurações, admin).

A lógica "qual é a etapa atual + qual o próximo passo" vive em helper puro testável (ex.: `lib/workflow-stage.ts`).

### 4.3 Aba Produtos (`app/products` — grid reescrito p/ operador, lógica reaproveitada)

- **Cabeçalho mínimo**: barra de progresso + "37 de 100 revisados" + **um botão contextual "Continuar"** + menu "⋯" com as demais ações de etapa (Revisar fotos N, Gerar descrições N).
- **Grid de 4 colunas**: Produto (foto + nome + SKU) · **Status único humano** · Confiança (só exibida quando baixa, como aviso) · Ação ("Revisar"/"Ver").
- Os 5+ chips por linha são consolidados por uma função pura **`statusHumano(produto)`** → "Falta revisar", "Gerando fotos 2/4", "Pronto para exportar", "Exportado ✓" etc. Detalhe técnico continua na tela do produto.
- **Seleção em massa e exportação preservadas**: checkboxes, "Baixar planilha (N)", "Enviar pro Bling (N)", excluir, log de exportação ao vivo — essa lógica é **extraída do `DashboardProductGrid.tsx` (843 linhas) para hooks/componentes reutilizáveis**, não reescrita.
- **Filtro único**: "Mostrar: Todos / Falta revisar / Prontos / Exportados". Filtros técnicos (status detalhado, imagens 6 opções, ordenação tri-state) só para admin.
- Tag do Bling + "Preencher dados faltantes (lote)" + "Re-rodar busca do ML" ficam em painel **"Opções de exportação" recolhido** (admin; operador vê a tag já preenchida, somente leitura).
- Modal de edição de texto mantido, com os mesmos campos.

### 4.4 Revisão de produto (`app/products/[id]`)

- Mantém `ProductReviewTabs` (**Anúncio → Descrição → Imagens**, com checkmarks), mas cada aba mostra **um painel só com uma pergunta clara no topo**: "Este é o anúncio certo do Mercado Livre?" / "O texto está bom?" / "Aprove as 4 fotos".
- **Botões grandes**: Confirmar / Trocar / Gerar novamente. Navegação prev/próximo + progresso sempre visível no rodapé.
- Painéis técnicos (planilha sticky completa, histórico, fotos de referência, SEO manual, link manual ML) ficam em **"Detalhes técnicos" recolhido** — aberto por padrão só para admin (reusar `CollapsibleSection.tsx`).
- Textos instrucionais longos removidos; cada aba ganha "?" → `/ajuda#secao`.

### 4.5 Robô de fotos (`/robo`, novo) e Bling (`/bling`, novo)

- **/robo**: cartão central com status ("Robô nunca instalado" / "Última foto recebida há X min" — derivado dos dados de claim/upload já existentes), botão "Baixar robô (este projeto)" e **3 passos ilustrados curtos** (única instrução que permanece em tela, por ser o momento de instalação). "Modo avançado" (linha de comando, token cru) só para admin. Base: mover `RobotImagesPanel.tsx`, alinhando cores hardcoded (`bg-slate-*`) aos tokens `var(--*)`.
- **/bling**: chip de status grande (Conectado ✓ / Falta conectar / Não configurado) + botão "Conectar Bling" (modo empresa). Formulário de app próprio (Client ID/Secret, URL de redirect) só para admin. Base: mover `BlingProjectPanel.tsx` como está, removendo o passo-a-passo inline (→ Ajuda).

### 4.6 "Como funciona" (`/ajuda`) + HelpLink

- Página com o fluxo em **5 etapas ilustradas** (mesmos ícones/números da trilha do dashboard); cada etapa expande em accordion com o passo-a-passo detalhado, em linguagem de leigo.
- Recebe todo o texto instrucional removido das telas (robô: instalação Node/Codex/token 90 dias; Bling: app próprio; exportação: planilha vs API, tag; revisão: o que é confiança etc.).
- **`HelpLink` ("?")** — componente novo, presente em cada tela → `/ajuda#<secao>` com scroll e destaque.
- Conteúdo centralizado em **`lib/help-content.ts`** (estrutura tipada: seções, passos, âncoras) — fim do texto hardcoded espalhado.

### 4.7 Roles e padronizações

- Helper único **`isAdmin(session)`** na UI controla: modo avançado do robô, app próprio Bling, resetar produtos, filtros técnicos do grid, aba "Uso (Codex)" em Configurações, painéis técnicos abertos na revisão.
- `window.confirm/prompt/alert` → **modal de confirmação padrão** do design system (inclusive o reset com digitação do nome do projeto).
- Acentuação corrigida em toda a copy visível.
- Empty states amigáveis em cada tela nova.

## 5. Fora de escopo

- Mudanças em APIs, schema (além de nenhum), worker, robô local, pipeline de imagens.
- i18n formal (copy continua pt-BR hardcoded, porém centralizada onde indicado).
- Redesign das páginas Análise de produtos, Ranking e Precificação (apenas entram nos grupos da sidebar; densidade interna delas é dívida futura).
- Onboarding interativo/tour guiado (a página Ajuda cobre a necessidade).

## 6. Testes

- Unit: `statusHumano()` (todas as combinações de status/imagens/exportação), lógica de etapa do dashboard (`workflow-stage`), gating por `isAdmin`.
- Componentes: grid simplificado (filtro único, seleção em massa preservada), HelpLink, modal de confirmação.
- Os testes existentes (83+) devem continuar verdes — nenhuma API/contrato muda.
- QA visual manual nos dois temas (escuro/claro) e mobile ao final.

## 7. Riscos e mitigação

- **Maior risco:** extração da lógica do `DashboardProductGrid.tsx` (exportação com log ao vivo, seleção, filtros). Mitigar extraindo em hooks (`useProductSelection`, `useBlingExport`) com testes antes de montar o grid novo.
- Status humano errado confunde mais que ajuda → `statusHumano()` puro + tabela de casos testada.
- Operadores que dependiam de algo escondido → nada é deletado; admin enxerga tudo; ajustes de visibilidade são triviais (um helper).
