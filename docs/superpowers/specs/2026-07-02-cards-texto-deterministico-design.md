# Cards 2/3 com texto determinístico (B2: cena da IA + texto por código) — Design

- **Data:** 2026-07-02
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** corrigir de vez os erros de texto/acento dos cards **2-especificacoes** e **3-avaliacoes** (imagens PAGAS via OpenAI), renderizando o texto por código sobre uma cena gerada pela IA.

## 1. Contexto e problema

Os cards 2/3 (via `gpt-image-1-mini`) saem com **ótima qualidade visual**, mas **erram texto, palavras e acentos** em pt-BR ("aço"→"aco", "Lâmina"→"Làmina", "Bainha"→"Bàiñha", "Fácil"→"Fàcii").

**Isto é limitação de renderização do modelo, não do prompt.** O diretor de arte já entrega a copy exata em pt-BR e o prompt manda "use ESTES textos, não invente" — e o modelo ainda erra. Prompt-tuning tem ganho marginal.

**Restrição do usuário:** manter **`gpt-image-1-mini` / medium** (sem trocar por modelo mais forte — custo). Isso elimina o caminho "modelo melhor" e torna o **texto determinístico por código** a única solução que garante acento correto.

## 2. Decisões (do brainstorming)

- **Abordagem B2:** a IA gera a **cena temática com o produto, SEM texto**; o **código** desenha a camada de informação (headline, itens/cards, ícones, estrelas, selos) por cima, com fonte real → **acento 100% correto**.
- **Modelo/custo da cena:** inalterado (`gpt-image-1-mini` / medium). A camada de texto é grátis (código).
- **Saída: 1200×1200.** A IA gera 1024² (único quadrado suportado); o compositor redimensiona pra 1200² e compõe.
- **Peso: ≤ 2,9 MB.** Export **PNG por padrão**; se passar de 2,9 MB, re-encoda **JPEG** com qualidade em degraus até caber.
- **Dados:** reusa a copy estruturada que o diretor de arte JÁ produz (`ArtDirection.img2_specs` / `img3_avaliacoes` + paleta).
- Slots **1 e 4** (fotográficos) **inalterados** neste escopo.

## 3. Arquitetura

Card 2/3 no worker passa de 1 passo (IA gera o card com texto) para **2 passos**:

1. **IA (`gpt-image-1-mini`/medium)** → gera só a **cena** (produto à direita, fundo temático da paleta/`tema_mundo`, lado esquerdo limpo pro overlay), **sem nenhum texto/ícone/número/selo**.
2. **Compositor (`lib/card-compositor.ts`)** → `renderInfoCard({ scene, artDirection, slot }) → Promise<{ bytes, format:"png"|"jpeg", width:1200, height:1200 } | null>`. Desenha a camada de informação com fonte real e compõe sobre a cena. Retorna **`null` quando deve PULAR** o card (ex.: card 3 sem avaliações — ver §6).
3. **Upload** do composto — **PNG por padrão**, **JPEG** só se estourar 2,9 MB; a extensão/`contentType` do upload seguem o formato final. Se `renderInfoCard` devolver `null`, o worker **não sobe** e libera o slot.

**Stack do compositor:**
- **Satori** — JSX/flexbox → SVG (layout + texto com acento perfeito via fontes TTF reais).
- **@resvg/resvg-js** — SVG → PNG.
- **sharp** — redimensiona a cena pra 1200², compõe o overlay e exporta 1200×1200 no orçamento de tamanho.
- **Fontes TTF embarcadas** no repo: `assets/fonts/Inter-Regular.ttf` + `assets/fonts/Inter-Bold.ttf` (headline em **Bold**). Licença OFL. O compositor usa só essas (a `tipografia` do diretor é dica; v1 não troca de fonte dinamicamente).
- **Deps novas:** `satori`, `@resvg/resvg-js`, `sharp`. Entram no `npm ci` da imagem Docker do worker.

**Isolamento:** o compositor é um módulo **puro** (sem rede/DB) — testável com uma `artDirection` fixa + uma cena de teste.

## 4. Mudança no prompt da cena (IA)

No `scripts/image-prompt.mjs`, o `buildPrompt` já ramifica por `target` (`codex`/`openai`). Adiciona-se, no caminho **`openai`** dos slots **2/3**, um objetivo **"cena-only"** que substitui os `COPY_HINT` de texto:

- Produto fotografado limpo, **à direita** (~45% do quadro), fiel à foto.
- Fundo temático coerente (`tema_mundo` + paleta) — a atmosfera.
- **Lado esquerdo mantido LIMPO e de baixo detalhe** (o código desenha os painéis/texto ali).
- **PROIBIDO:** texto, letra, número, ícone, card, estrela, selo, logo — tudo isso é código.
- Travas de fidelidade do produto mantidas.

O diretor de arte continua entregando paleta/tema (cena na identidade certa) **e** a copy estruturada, que agora vai pro **compositor**, não pro prompt.

## 5. O compositor — layouts e elementos

`renderInfoCard({ scene, artDirection, slot })`. Layouts espelham os cards atuais:

**Card 2 (`2-especificacoes`, dados de `img2_specs`):** coluna de informação à ESQUERDA sobre painel claro translúcido; topo com headline (palavras-chave na `cor_destaque`) + subheadline; lista vertical de 5-7 itens (ícone de linha + título bold + 1 linha de apoio cinza) a partir de `itens`; faixa inferior com até 4 rótulos de `beneficios_rodape`. Produto vem da cena (direita).

**Card 3 (`3-avaliacoes`, dados de `img3_avaliacoes`):** headline "Quem comprou recomenda" (2 cores) + subheadline; 4 cards de avaliação empilhados — cada um com avatar (círculo `cor_destaque` + iniciais), **5 estrelas douradas cheias**, texto da avaliação e selo verde "Compra verificada" — a partir de `cards`; faixa inferior de `beneficios_rodape`. Produto vem da cena (direita).

**Elementos desenhados por código:**
- **Texto:** fontes TTF embarcadas → acento 100%. **Cores:** paleta do diretor (`cor_destaque` em palavras-chave/ícones; `neutro` nos painéis).
- **Painéis:** retângulos arredondados claros ~88% opacos + sombra leve (legibilidade sobre a cena).
- **Ícones de item (semânticos):** o diretor de arte passa a emitir, **por item**, um `icone` — um nome **lucide** escolhido de uma **lista curada** (~30 ícones comuns de benefício: `shield-check`, `zap`, `droplet`, `ruler`, `feather`, `package`, `wrench`, `thermometer`, `battery`, `leaf`, `sparkles`, `timer`, `scissors`, `heart`, `award`, `lock`, `volume-x`, `check-circle`, etc.). O compositor mapeia `nome → SVG lucide embarcado`, desenhado na `cor_destaque`; nome **desconhecido/ausente → fallback `check-circle`**. A faixa de benefícios (rodapé) usa um ícone genérico (`check`) — semântico no rodapé fica pra depois.
- **Mudança no diretor de arte** (`lib/image-art-direction.ts`): o `ArtDirection.img2_specs.itens[]` ganha `icone?: string`; o `SCHEMA_HINT` e o prompt passam a instruir "escolha um `icone` desta lista: [...]; se nada encaixar, use `check-circle`". Assim a IA só emite nomes que o compositor conhece (e o fallback cobre o resto).
- **Estrelas** (5 cheias douradas), **avatar** (círculo + iniciais), **selo** (pílula verde + check) — SVG.

## 6. Fallbacks e tamanho

- **`img2_specs` incompleto:** `itens` vazio → monta a lista de `artDirection.beneficios[]` (benefícios reais); `headline` ausente → usa o 1º benefício. Nunca inventa spec.
- **`img3_avaliacoes` sem `cards`:** não fabrica review → **pula o card 3** (libera o slot, loga) para nova tentativa do diretor no próximo ciclo.
- **Paleta ausente:** paleta neutra padrão (slate).
- **Erro no compositor** (fonte/satori/resvg): não sobe imagem quebrada → libera o slot e retenta no próximo ciclo.
- **Cena da IA falha:** igual hoje (pausa 4xx / retry transiente).
- **Tamanho/formato:** **PNG por padrão**, **1200×1200**; se > 2,9 MB, re-encoda **JPEG** com qualidade em degraus até **≤2,9 MB**.

## 7. Testes (Vitest — compositor é puro)

- `renderInfoCard` com `img2_specs` completo → 1200×1200, ≤2,9 MB, formato **png** (ou jpeg no fallback) — via `sharp.metadata`.
- Idem com `img3_avaliacoes` completo.
- `img2_specs.itens` vazio → cai em `beneficios[]` (renderiza, não lança).
- `img3` sem `cards` → sinaliza **skip** (não fabrica).
- Mapeamento `artDirection → card model` preserva acentos (`ç/ã/á`).
- **Harness de validação** roda o pipeline num produto real → card composto para revisão visual manual.

## 8. Fora de escopo (não-objetivos)

- Normalizar os slots **1 e 4** (fotográficos) para 1200×1200/≤2,9 MB — relacionado (requisito do ML), mas é no pipeline do robô; tratar em change separada (normalizador compartilhado).
- Ícones semânticos na **faixa de benefícios** do rodapé (v1: rodapé usa ícone genérico; os **itens** já são semânticos).
- Trocar de fonte dinamicamente conforme `tipografia` do diretor (v1 usa fontes embarcadas fixas).
- Modelo mais forte / troca de provedor (descartado por custo).

## 9. Integração e rollout

- O worker (`scripts/text-image-worker.ts`) passa a: gerar a cena (prompt "cena-only") → chamar `renderInfoCard` → subir o composto.
- Deploy: a imagem do worker rebuilda com as deps novas (`satori`/`@resvg/resvg-js`/`sharp`) + as fontes embarcadas. Sem mudança de env.
- Zero mudança nos slots 1/4, na fila, no claim, no diretor de arte.
