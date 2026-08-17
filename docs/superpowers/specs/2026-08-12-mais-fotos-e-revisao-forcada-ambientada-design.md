# Mais cards de imagem + visualização forçada da foto ambientada

> **Status (2026-08-17): a parte de "+2 cards de imagem" foi substituída por
> `2026-08-17-imagem-por-referencia-design.md`** — nunca chegou a ser
> implementada; a ideia de 2 slots extras universais (`5-extra-1`/`6-extra-2`,
> sempre gerados, conteúdo em aberto) foi descartada em favor de slots
> opcionais orientados por referência visual subida pelo operador. A parte de
> "visualização forçada da foto ambientada" (modal antes de aprovar
> `4-ambientada`) não foi afetada por essa decisão e segue válida se ainda não
> implementada — checar o código antes de assumir.

## Objetivo

Hoje cada produto gera exatamente 4 imagens (`lib/image-roles.ts`, `ALL_SLOTS`):
`1-fundo-branco` e `4-ambientada` (fotográficas, robô local, grátis) e
`2-especificacoes`/`3-avaliacoes` (cards de texto, worker pago). Dois problemas
relatados: (1) só 4 imagens não é suficiente — precisa de mais cards de texto;
(2) a foto ambientada (`4-ambientada`) é a que mais sai com erro visual da IA, e
o fluxo de aprovação hoje (`components/ProductImagesPanel.tsx`) é um clique
único na miniatura, sem forçar ver a imagem grande — operadores aprovam no
automático e erros passam pro anúncio publicado.

## Escopo confirmado com o usuário

- **+2 cards de texto** (não fotográficos) — total passa de 4 pra 6 imagens por
  produto, mesma role `"text"`/worker pago dos slots 2 e 3.
- **Conteúdo/prompt de cada card novo fica pra depois** — o usuário vai definir
  o que cada um mostra; esta leva só entrega o encaixe técnico (slot registrado,
  passa pelo worker, aparece no painel de revisão) com um conteúdo mínimo
  placeholder, pra não bloquear o resto do pipeline.
- **Trava de visualização só no slot `4-ambientada`** — é o único com problema
  relatado; os outros slots continuam com aprovação em 1 clique.
- Mecanismo: modal in-app que precisa ser aberto **pelo menos uma vez** antes do
  botão Aprovar desse slot destravar — sem zoom interativo (só imagem grande) e
  sem tempo mínimo de permanência.
- Estado de "já vi essa imagem" vive só em memória do componente (React state),
  reseta ao recarregar a página — não precisa persistir no banco.

## Abordagem técnica

### 1. Dois slots novos de card de texto

`lib/image-roles.ts`:

```ts
export const ALL_SLOTS = [
  "1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada",
  "5-extra-1", "6-extra-2",
] as const;

export const IMAGE_ROLES: Record<string, ImageRole> = {
  "1-fundo-branco": "photographic",
  "4-ambientada": "photographic",
  "2-especificacoes": "text",
  "3-avaliacoes": "text",
  "5-extra-1": "text",
  "6-extra-2": "text",
};
```

Como `/api/images/pending`, `/api/images/claim`, `/api/images/upload` e
`components/ProductImagesPanel.tsx` já iteram sobre `ALL_SLOTS`/`IMAGE_ROLES`
em vez de listar slots na mão, os dois novos aparecem automaticamente no
painel de revisão e no fluxo de geração do worker (`scripts/text-image-worker.ts`,
`lib/text-image-eligibility.ts`) sem mudança adicional nesses arquivos.

O que exige código novo (não propaga sozinho):

- `lib/card-model.ts`: `CardModel` é uma união discriminada por slot
  (`"2-especificacoes" | "3-avaliacoes"` hoje) e `buildCardModel` é um switch
  sobre esses dois. Ganha 2 casos novos (`"5-extra-1"`, `"6-extra-2"`) com um
  modelo mínimo — mesmo formato `{ headline, subheadline }` já usado — só pra
  o card compositor (`lib/card-compositor.ts`) ter o que desenhar. **Conteúdo
  final fica placeholder** (ex: reaproveita algo genérico do produto) até o
  usuário definir o prompt de verdade de cada um.
- `lib/ai-copy.ts` (`ArtDirection`): ganha 2 campos novos opcionais
  (`img5_extra1`, `img6_extra2`, mesmo padrão de `img3_avaliacoes`) — o prompt
  de geração de texto por IA não pede esse conteúdo ainda nesta leva (fica um
  `// TODO: prompt definido pelo usuário` explícito no código); enquanto isso,
  `buildCardModel` usa fallback mínimo se o campo vier vazio, pra nunca quebrar
  o pipeline.

**Custo**: cada produto passa a gerar 6 imagens em vez de 4 — 2 a mais no
worker pago (`OPENAI_BILLING_KEY`) por produto, todo produto novo daqui pra
frente. Confirmado como aceito.

### 2. Modal obrigatório antes de aprovar o slot `4-ambientada`

`components/ProductImagesPanel.tsx`:

- Estado novo por produto: `const [viewedUrls, setViewedUrls] = useState<Set<string>>(new Set())`.
- A miniatura do slot `4-ambientada` troca o `<a target="_blank">` atual
  (linha ~276) por um `<button>` que abre um modal novo (`ImageZoomModal`,
  componente novo em `components/`) mostrando a imagem em tamanho grande
  (sem zoom interativo). Ao abrir, `setViewedUrls(prev => new Set(prev).add(url))`.
- O botão "Aprovar" desse slot (linha ~302) ganha `disabled={!viewedUrls.has(currentUrl)}`
  e um texto auxiliar ("Abra a imagem grande antes de aprovar") quando
  desabilitado, pra não parecer bug.
- Como a URL da imagem muda toda vez que o slot é regenerado (upload novo no
  Storage), uma foto nova sempre volta a exigir abrir o modal — sem lógica
  extra de invalidação.
- Os slots `1-fundo-branco`, `2-especificacoes`, `3-avaliacoes`,
  `5-extra-1`, `6-extra-2` continuam exatamente como hoje: miniatura com link
  "abrir em nova aba" + aprovar em 1 clique.

`ImageZoomModal` pode reaproveitar o padrão de acessibilidade já usado em
`ConfirmDialog.tsx`/`useDialogA11y.ts` (foco preso, fecha com Esc) em vez de
criar um padrão de modal novo do zero.

## Testes

- `lib/image-roles.ts`: `ALL_SLOTS`/`IMAGE_ROLES`/`TEXT_SLOTS` incluem os 2
  slots novos com role `"text"`; `requestedSlots` continua funcionando com
  filtro por role/slot explícito incluindo os novos.
- `lib/card-model.ts`: `buildCardModel` retorna um `CardModel` válido (não
  `null`) pros slots `"5-extra-1"`/`"6-extra-2"` mesmo quando o campo
  correspondente de `ArtDirection` vem vazio (fallback).
- Sem teste de componente `.tsx` dedicado pro `ImageZoomModal`/trava do botão
  Aprovar (mesma decisão de specs anteriores deste repo, sem infraestrutura de
  teste de componente React) — cobertura via `tsc --noEmit` e checagem manual
  no navegador (abrir modal, confirmar botão destrava só depois).

## Fora do escopo desta leva

- Definir o conteúdo/prompt final dos 2 cards novos — só o encaixe técnico
  (slot, worker, painel) fica pronto; o conteúdo é uma leva futura quando o
  usuário definir o que cada card deve mostrar.
- Zoom interativo (pinch/scroll) no modal da foto ambientada — só imagem
  grande.
- Tempo mínimo de permanência no modal antes de liberar o Aprovar.
- Persistir "já vi essa imagem" no banco — fica só em memória do componente.
- Aplicar a trava de visualização em qualquer slot além de `4-ambientada`.
