# AUTOMATRUTH — 5 ajustes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corrigir 5 pontos no AUTOMATRUTH: SKU vazando no texto gerado, fotos pagas inventando logo/embalagem, tema não persistente, "Detalhes técnicos" fechado, e falta de guia para criar os apps Bling/Olist.

**Architecture:** Mudanças pontuais e independentes num app Next.js (App Router) + worker de imagens (script tsx). Duas correções de prompt (texto puro), uma de UI (1 linha), uma feature de conteúdo (página nova + item de sidebar) e uma feature transversal (preferência de tema atrelada à conta via Prisma + rota API + cookie semeado no login + SSR no layout).

**Tech Stack:** Next.js (App Router, Server Components), TypeScript, Prisma (Neon Postgres), Vitest, Tailwind, lucide-react. Testes em `tests/**/*.test.ts` e `tests/**/*.test.mjs`. Rodar um teste: `npx vitest run tests/<arquivo>`.

## Global Constraints

- Idioma da UI: **pt-BR com acentos corretos** nas strings visíveis (ex.: "Configurações"). Comentários de código seguem o estilo do repositório (geralmente sem acento) — não reescrever comentários existentes.
- Cada task termina com **commit** próprio na branch `feat/ajustes-sku-fotos-tema-guia` (já criada e ativa).
- Não introduzir dependências novas. Ícones vêm de `lucide-react` (já instalado).
- Prompts de IA: preservar o restante do texto; só adicionar/alterar o que o task pede (mudança cirúrgica).
- Fim de mensagem de commit: `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`.

---

## File Structure

- `app/products/[id]/page.tsx` — **modificar** (linha 443): "Detalhes técnicos" sempre aberto.
- `lib/ai-copy.ts` — **modificar**: extrair `sanitizeSheetForPrompt` + `CODE_KEYS`, usar no builder, e nova regra no prompt.
- `tests/ai-copy-sanitize.test.ts` — **criar**: testa a sanitização do dump da planilha.
- `scripts/image-prompt.mjs` — **modificar**: endurecer `FIDELITY`, trocar frases de cabeçalho, reforçar rodapé de referência.
- `tests/image-prompt-fidelity.test.mjs` — **criar**: testa a nova redação anti-logo-falso.
- `lib/app-setup-guide.ts` — **criar**: conteúdo estruturado do guia Bling/Olist.
- `app/criar-apps/page.tsx` — **criar**: página do guia (Server Component), exibe redirect URIs reais.
- `components/AppShell.tsx` — **modificar**: item de sidebar "Criar apps (Bling/Olist)" acima de "Como funciona".
- `tests/app-setup-guide.test.ts` — **criar**: valida a estrutura do conteúdo do guia.
- `prisma/schema.prisma` — **modificar**: `User.theme String?` (+ migração).
- `lib/theme.ts` — **modificar**: `normalizeThemeInput`.
- `tests/theme.test.ts` — **modificar**: casos de `normalizeThemeInput`.
- `app/api/me/theme/route.ts` — **criar**: PUT que grava `user.theme` + re-emite cookie.
- `app/api/auth/login/route.ts` — **modificar**: semear cookie `tc_theme` a partir de `user.theme`.
- `lib/session.ts` — **modificar**: incluir `theme` no select e no tipo.
- `app/layout.tsx` — **modificar**: ler cookie no server e aplicar `data-theme` no `<html>`.
- `components/ThemeProvider.tsx` — **modificar**: ao alternar, sincronizar com a conta (`PUT /api/me/theme`).

---

## Task 1: "Detalhes técnicos" sempre aberto

**Files:**
- Modify: `app/products/[id]/page.tsx:443`

**Interfaces:**
- Consumes: `CollapsibleSection` (prop `defaultOpen?: boolean`, default `false`).
- Produces: nada para tasks seguintes.

Contexto: hoje é `defaultOpen={admin}` — abre só para admin; operador vê fechado. O `admin` (de `isAdmin(user)`, linha 48) segue sendo usado em outros pontos da página, então **não** remover a variável, só parar de usá-la nesta linha.

- [ ] **Step 1: Aplicar a mudança**

Em `app/products/[id]/page.tsx`, linha ~443, trocar:

```tsx
<CollapsibleSection title="Detalhes técnicos" defaultOpen={admin}>
```

por:

```tsx
<CollapsibleSection title="Detalhes técnicos" defaultOpen>
```

- [ ] **Step 2: Verificar que `admin` ainda é usado (evita variável não usada)**

Run: `npx tsc --noEmit`
Expected: sem erros. (Se acusar `admin` não usado, é porque não havia outro uso — nesse caso, manter `defaultOpen={true}` e remover a linha `const admin = isAdmin(user)` só se o tsc reclamar. Confirmar antes com `grep -n "admin" app/products/[id]/page.tsx`.)

- [ ] **Step 3: Commit**

```bash
git add app/products/[id]/page.tsx
git commit -m "fix(produto): Detalhes tecnicos abre por padrao para todos (nao so admin)"
```

**Verificação manual (registrar para o QA):** como operador não-admin, abrir `/products/<id>` → a seção "Detalhes técnicos" já aparece expandida.

---

## Task 2: SKU não pode aparecer no título nem na descrição

**Files:**
- Modify: `lib/ai-copy.ts` (extrair sanitização + nova regra)
- Test: `tests/ai-copy-sanitize.test.ts` (criar)

**Interfaces:**
- Produces: `sanitizeSheetForPrompt(sheet: Record<string, unknown>): Record<string, unknown>` — exportada de `lib/ai-copy.ts`. Remove chaves de link, custo e **código** (SKU) e valores que sejam URL.

Contexto: hoje o filtro do dump está inline em `lib/ai-copy.ts:48-54` e só remove `LINK_KEYS`/`COST_KEYS`/URLs. As chaves de código (`Codigo`, `SKU`, `RowId`, `CodigoPai`, `ParentSku`, etc.) passam. Vamos extrair a lógica para uma função pura e testável e adicionar `CODE_KEYS`, além de uma regra explícita no prompt.

- [ ] **Step 1: Escrever o teste (falha primeiro)**

Criar `tests/ai-copy-sanitize.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { sanitizeSheetForPrompt } from "@/lib/ai-copy";

describe("sanitizeSheetForPrompt", () => {
  it("remove chaves de codigo/SKU do dump enviado a IA", () => {
    const out = sanitizeSheetForPrompt({
      Nome: "Furadeira XPTO",
      Codigo: "SKU-ABC-123",
      SKU: "SKU-ABC-123",
      "Código SKU": "SKU-ABC-123",
      RowId: "row_5_SKU-ABC-123",
      CodigoPai: "PAI-9",
      ParentSku: "PAI-9",
      Referencia: "REF-77",
    });
    expect(out).toEqual({ Nome: "Furadeira XPTO" });
    // Garantia dura: nenhum valor de codigo sobrou
    expect(JSON.stringify(out)).not.toContain("SKU-ABC-123");
    expect(JSON.stringify(out)).not.toContain("PAI-9");
    expect(JSON.stringify(out)).not.toContain("REF-77");
  });

  it("mantem a remocao de link, custo e URLs (regressao)", () => {
    const out = sanitizeSheetForPrompt({
      Nome: "Produto",
      LinkAnuncio: "https://x/y",
      Custo: "10,00",
      Foto: "https://cdn/img.png",
      Marca: "ACME",
    });
    expect(out).toEqual({ Nome: "Produto", Marca: "ACME" });
  });

  it("preserva campos legitimos (nao remove alem do necessario)", () => {
    const out = sanitizeSheetForPrompt({ Nome: "X", Cor: "Azul", Voltagem: "220V" });
    expect(out).toEqual({ Nome: "X", Cor: "Azul", Voltagem: "220V" });
  });
});
```

- [ ] **Step 2: Rodar o teste e ver falhar**

Run: `npx vitest run tests/ai-copy-sanitize.test.ts`
Expected: FAIL — `sanitizeSheetForPrompt` não é exportada.

- [ ] **Step 3: Implementar `sanitizeSheetForPrompt` e `CODE_KEYS`**

Em `lib/ai-copy.ts`, **acima** de `buildProductCopyPrompt` (após os imports/tipos, ~linha 13), adicionar:

```ts
// Chaves que NUNCA vao para a IA no dump da planilha (o valor pode vazar pro
// titulo/descricao). Codigo/SKU/RowId/CodigoPai/ParentSku sao codigos internos.
const LINK_KEYS = new Set(["LinkAnuncio", "product_link", "Link", "Link do Anuncio", "srsltid"]);
const COST_KEYS = new Set([
  "Custo", "custo", "Custo (R$)", "Custo do produto", "Preço de Custo", "Preco de Custo",
  "Margem", "Margem desejada %", "Imposto %", "Custo frete gratis", "Custo Frete Gratis"
]);
const CODE_KEYS = new Set([
  "Codigo", "Código", "SKU", "sku", "Código SKU", "Codigo SKU", "Cod", "Cód",
  "Ref", "Referencia", "Referência", "RowId", "CodigoPai", "Código Pai", "ParentSku"
]);

// Remove do dump da planilha o que nao deve chegar a IA: links (a IA minerava
// slug), custo/margem, codigos internos (SKU) e qualquer valor que seja URL.
export function sanitizeSheetForPrompt(sheet: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(sheet).filter(([key, value]) => {
      if (LINK_KEYS.has(key) || COST_KEYS.has(key) || CODE_KEYS.has(key)) return false;
      if (typeof value === "string" && /https?:\/\//i.test(value)) return false;
      return true;
    })
  );
}
```

- [ ] **Step 4: Usar a função no builder (remover o filtro inline duplicado)**

Em `lib/ai-copy.ts`, dentro de `buildProductCopyPrompt`, **remover** o bloco inline atual (as declarações locais de `LINK_KEYS`, `COST_KEYS` e a construção de `sheetForPrompt`, linhas ~41-54) e substituir por:

```ts
const sheetForPrompt = sanitizeSheetForPrompt(sheet);
```

(Manter a linha `const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});` acima.)

- [ ] **Step 5: Adicionar a regra explícita no prompt**

Em `lib/ai-copy.ts`, no bloco "Regras obrigatorias", logo após a linha que começa com `- NAO trate codigo de modelo, referencia ou SKU` (~linha 101), acrescentar uma nova linha no template:

```
- NUNCA inclua SKU, codigo interno, referencia ou codigo de linha (ex.: Codigo, RowId, ParentSku) no titulo nem na descricao: sao de uso interno e nao podem aparecer no texto do anuncio.
```

- [ ] **Step 6: Rodar o teste e ver passar**

Run: `npx vitest run tests/ai-copy-sanitize.test.ts`
Expected: PASS (3 testes).

- [ ] **Step 7: Rodar a suíte inteira (regressão) e o typecheck**

Run: `npx vitest run` e `npx tsc --noEmit`
Expected: verde nos dois.

- [ ] **Step 8: Commit**

```bash
git add lib/ai-copy.ts tests/ai-copy-sanitize.test.ts
git commit -m "fix(copy): SKU/codigo nunca vai para o titulo/descricao (filtro no dump + regra no prompt)"
```

---

## Task 3: Fotos pagas não podem inventar logo/embalagem

**Files:**
- Modify: `scripts/image-prompt.mjs` (bloco `FIDELITY`, cabeçalhos linhas ~288 e ~331, rodapés linhas ~312 e ~367)
- Test: `tests/image-prompt-fidelity.test.mjs` (criar)

**Interfaces:**
- Consumes: `buildPrompt(img, opts)` e `IMAGE_SET` de `scripts/image-prompt.mjs` (já exportados).
- Produces: `FIDELITY` (string exportada) com redação endurecida.

Contexto: `FIDELITY` (linhas 42-47) é incluído em ambos os modos (com brief `:302`, sem brief `:357`). Os cabeçalhos que dizem *"Use o proprio logo/marca do produto da embalagem; nao inventar marcas de terceiros"* estão em `:288` e `:331`. O rodapé de referência está em `:312` e `:367`.

- [ ] **Step 1: Escrever o teste (falha primeiro)**

Criar `tests/image-prompt-fidelity.test.mjs`:

```mjs
import { describe, it, expect } from "vitest";
import { IMAGE_SET, buildPrompt, FIDELITY } from "../scripts/image-prompt.mjs";

const img2 = IMAGE_SET.find((i) => i.key === "2-especificacoes");
const img3 = IMAGE_SET.find((i) => i.key === "3-avaliacoes");

describe("fidelidade de logo/embalagem", () => {
  it("FIDELITY proibe criar/inventar logotipo e embalagem", () => {
    expect(FIDELITY).toContain("PROIBIDO");
    expect(FIDELITY.toLowerCase()).toContain("nunca invente");
    expect(FIDELITY.toLowerCase()).toContain("logotipo");
    expect(FIDELITY.toLowerCase()).toContain("embalagem");
  });

  for (const [nome, img] of [["card-2", img2], ["card-3", img3]]) {
    for (const sceneOnly of [false, true]) {
      it(`${nome} openai sceneOnly=${sceneOnly}: trava anti-logo presente, frase antiga removida`, () => {
        const p = buildPrompt(img, {
          title: "X", desc: "y", target: "openai", sceneOnly,
          artDirection: { cor_destaque: { nome: "Azul", hex: "#0055FF" } },
        });
        expect(p).toContain("PROIBIDO criar, redesenhar");
        // A frase antiga que "convidava" a desenhar logo nao pode mais existir
        expect(p).not.toContain("Use o proprio logo/marca do produto da embalagem");
      });
    }
  }
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/image-prompt-fidelity.test.mjs`
Expected: FAIL (redação nova ainda não existe; frase antiga ainda presente).

- [ ] **Step 3: Endurecer o `FIDELITY`**

Em `scripts/image-prompt.mjs`, substituir o array `FIDELITY` (linhas 42-47) por:

```mjs
export const FIDELITY = [
  "Fidelidade obrigatoria ao produto (o produto das fotos e a referencia ABSOLUTA):",
  "- Mantenha exatamente o mesmo produto da(s) foto(s): mesma cor, formato, proporcao, material, textura, acabamento, embalagem, rotulo, tampa, acessorios reais e a mesma quantidade de itens.",
  "- Reproduza o LOGOTIPO, a MARCA, o ROTULO e a EMBALAGEM exatamente como aparecem na foto de referencia anexada: mesmas letras, cores, simbolos e formas.",
  "- E PROIBIDO criar, redesenhar, estilizar, completar, traduzir ou inventar qualquer logotipo, marca, rotulo ou embalagem. Nao troque a marca, nao gere uma embalagem diferente da referencia.",
  "- Se algum texto ou logo nao estiver legivel na referencia, mantenha-o neutro ou levemente desfocado; NUNCA invente um novo logotipo, marca ou embalagem.",
  "- Nao inventar informacoes tecnicas, medidas, textos ou funcionalidades que nao estejam na descricao.",
].join("\n");
```

- [ ] **Step 4: Trocar a frase dos cabeçalhos (linhas ~288 e ~331)**

Em `scripts/image-prompt.mjs`, na linha ~288 (modo com brief, `isGraphics` não-sceneOnly), trocar o final do texto:

De: `...APLIQUE o brief fielmente nesta imagem, com layout de infografico nivel agencia. Use o proprio logo/marca do produto da embalagem; nao inventar marcas de terceiros.`

Para: `...APLIQUE o brief fielmente nesta imagem, com layout de infografico nivel agencia. Preserve o logo/marca EXATAMENTE como aparece na foto de referencia; nao crie, nao redesenhe e nao invente logotipos, marcas nem embalagens.`

E na linha ~331 (modo sem brief, base de conhecimento), trocar:

De: `...Use o proprio logo/marca do produto da embalagem; nao inventar marcas de terceiros. Depois gere ESTA imagem aplicando a sua analise.`

Para: `...Preserve o logo/marca EXATAMENTE como aparece na foto de referencia; nao crie, nao redesenhe e nao invente logotipos, marcas nem embalagens. Depois gere ESTA imagem aplicando a sua analise.`

- [ ] **Step 5: Reforçar o rodapé de referência (linhas ~312 e ~367)**

Linha ~312 (com brief), trocar:

De: `` `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto (cor, formato, rotulo, quantidade).` ``

Para: `` `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto (cor, formato, rotulo, logotipo, marca, embalagem, quantidade) - copie o logotipo/marca/embalagem fielmente, nunca invente.` ``

Linha ~367 (sem brief), trocar:

De: `` `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto.` ``

Para: `` `Fotos de referencia anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto (cor, formato, rotulo, logotipo, marca, embalagem) - copie o logotipo/marca/embalagem fielmente, nunca invente.` ``

- [ ] **Step 6: Rodar o teste novo e ver passar**

Run: `npx vitest run tests/image-prompt-fidelity.test.mjs`
Expected: PASS.

- [ ] **Step 7: Rodar os testes de prompt existentes (regressão)**

Run: `npx vitest run tests/image-prompt.test.mjs tests/scene-only-prompt.test.mjs`
Expected: PASS (a frase antiga removida não é asserida por esses testes; se algum falhar por conter a frase antiga, ajustar o teste antigo para a redação nova).

- [ ] **Step 8: Commit**

```bash
git add scripts/image-prompt.mjs tests/image-prompt-fidelity.test.mjs
git commit -m "fix(imagens): trava dura contra inventar logo/marca/embalagem nas fotos pagas"
```

**Verificação manual (registrar para o QA, custo pago):** após redeploy do worker, gerar 2-3 produtos reais e conferir que as imagens 2/3 reproduzem a embalagem/logo da referência, sem inventar.

---

## Task 4: Nova aba "Criar apps (Bling/Olist)"

**Files:**
- Create: `lib/app-setup-guide.ts`
- Create: `app/criar-apps/page.tsx`
- Modify: `components/AppShell.tsx` (import de ícone + item no `footerNav`)
- Test: `tests/app-setup-guide.test.ts` (criar)

**Interfaces:**
- Consumes: `blingRedirectUri()` de `@/lib/bling-client`, `olistRedirectUri()` de `@/lib/olist-client`, `getSessionUser` de `@/lib/session`, `AppShell`, `CollapsibleSection`, `Kicker`.
- Produces: `APP_SETUP_GUIDES: AppSetupGuide[]` de `@/lib/app-setup-guide`.

- [ ] **Step 1: Escrever o teste do conteúdo (falha primeiro)**

Criar `tests/app-setup-guide.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { APP_SETUP_GUIDES } from "@/lib/app-setup-guide";

describe("APP_SETUP_GUIDES", () => {
  it("tem os guias de Bling e Olist com passos", () => {
    const ids = APP_SETUP_GUIDES.map((g) => g.id);
    expect(ids).toContain("bling");
    expect(ids).toContain("olist");
    for (const g of APP_SETUP_GUIDES) {
      expect(g.title.length).toBeGreaterThan(0);
      expect(g.intro.length).toBeGreaterThan(0);
      expect(g.steps.length).toBeGreaterThanOrEqual(5);
    }
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/app-setup-guide.test.ts`
Expected: FAIL — módulo não existe.

- [ ] **Step 3: Criar o conteúdo do guia**

Criar `lib/app-setup-guide.ts`:

```ts
// Guia detalhado (passo a passo) para colaboradores CRIAREM os aplicativos OAuth
// do cliente no Bling e no Olist/Tiny. A URL de redirecionamento real e injetada
// pela pagina (/criar-apps), que a le do servidor - aqui fica so o texto fixo.

export type AppSetupGuide = {
  id: "bling" | "olist";
  title: string;
  intro: string;
  steps: string[];
  redirectLabel: string; // rotulo do quadro que mostra a redirect URI real
  note: string;
};

export const APP_SETUP_GUIDES: AppSetupGuide[] = [
  {
    id: "bling",
    title: "Bling — criar o aplicativo do cliente",
    intro:
      "Cada cliente tem o seu proprio aplicativo no Bling, criado no portal do desenvolvedor com a conta Bling do cliente. No fim voce copia o Client ID e o Client Secret gerados e cola no AutomaTruth, na tela Bling do projeto.",
    steps: [
      "Acesse developer.bling.com.br e entre com o LOGIN DO BLING DO CLIENTE (a mesma conta que vai receber os produtos). Se voce nao tem esse acesso, peca ao cliente.",
      'No menu, abra "Meus aplicativos" (ou "Aplicativos") e clique em "Criar novo aplicativo".',
      'Escolha o tipo "Web" (aplicacao que roda em servidor).',
      "De um nome ao aplicativo (ex.: AutomaTruth) e uma descricao curta - servem so para identificar.",
      "No campo URL de redirecionamento (Redirect URI / URL de callback), cole EXATAMENTE a URL destacada no quadro azul abaixo. Tem que ser identica: sem espaco, sem barra a mais no fim, mesmo http/https.",
      'Em Escopos (permissoes), marque pelo menos "Produtos" (leitura e gravacao) - e o que permite o AutomaTruth criar e atualizar produtos. Se for usar estoque/categorias, marque tambem.',
      "Salve o aplicativo. O Bling gera um Client ID e um Client Secret. A Secret costuma aparecer uma unica vez: copie e guarde antes de fechar.",
      "Volte ao AutomaTruth, abra o projeto do cliente, va na tela Bling, cole o Client ID e o Client Secret nos campos do app e clique em Salvar.",
      'Clique em "Conectar Bling" e autorize na tela do Bling. Pronto: o projeto fica ligado a conta do cliente e a conexao se renova sozinha.',
    ],
    redirectLabel: "URL de redirecionamento do Bling (cole isto no campo do portal):",
    note:
      'A URL de redirecionamento precisa ser IDENTICA nos dois lados (portal do Bling e AutomaTruth). Se aparecer erro de "redirect_uri invalida" ao conectar, quase sempre e uma diferenca nessa URL (http x https, barra no fim, subdominio).',
  },
  {
    id: "olist",
    title: "Olist ERP (Tiny) — criar o aplicativo do cliente",
    intro:
      "No Olist/Tiny o aplicativo e criado DENTRO da conta Tiny do cliente (Configuracoes > Aplicativos). Nao existe app unico da empresa: cada cliente tem o seu. No AutomaTruth, so um administrador ve os campos para colar as credenciais.",
    steps: [
      "Entre na conta Tiny do cliente (erp.tiny.com.br) com o login do cliente.",
      'Va em Configuracoes (engrenagem) > "Aplicativos" (pode aparecer como "Aplicativos OAuth" ou dentro de "Integracoes").',
      'Clique em "Criar aplicativo" / "Novo aplicativo".',
      "De um nome ao aplicativo (ex.: AutomaTruth).",
      "No campo URL de redirecionamento (Redirect URI / Callback), cole EXATAMENTE a URL destacada no quadro azul abaixo. Precisa ser identica.",
      'Se pedir escopo/permissoes, use "openid" (e as permissoes de produtos, se aparecerem na lista).',
      "Salve. O Tiny gera o Client ID e o Client Secret. Copie os dois.",
      "No AutomaTruth, como ADMINISTRADOR, abra o projeto do cliente, va na tela Olist, cole o Client ID e o Client Secret e clique em Salvar.",
      'Clique em "Conectar" e autorize na tela do Tiny.',
    ],
    redirectLabel: "URL de redirecionamento do Olist (cole isto no campo do portal):",
    note:
      "A conexao do Olist expira se ficar mais de ~1 dia sem uso: nesse caso e so clicar em Reconectar e autorizar de novo. A URL de redirecionamento tambem precisa ser identica nos dois lados.",
  },
];
```

- [ ] **Step 4: Rodar o teste do conteúdo e ver passar**

Run: `npx vitest run tests/app-setup-guide.test.ts`
Expected: PASS.

- [ ] **Step 5: Criar a página `/criar-apps`**

Criar `app/criar-apps/page.tsx`:

```tsx
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { Kicker } from "@/components/hud";
import { getSessionUser } from "@/lib/session";
import { APP_SETUP_GUIDES } from "@/lib/app-setup-guide";
import { blingRedirectUri } from "@/lib/bling-client";
import { olistRedirectUri } from "@/lib/olist-client";

export default async function CriarAppsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const redirectByGuide: Record<string, string> = {
    bling: blingRedirectUri(),
    olist: olistRedirectUri(),
  };

  return (
    <AppShell>
      <div className="mb-6">
        <Kicker>INTEGRACOES</Kicker>
        <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>
          Como criar os apps (Bling e Olist)
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Passo a passo para criar o aplicativo OAuth do cliente em cada ERP. Depois de criar,
          voce cola o Client ID e o Client Secret na tela do ERP dentro do projeto.
        </p>
      </div>

      <div className="space-y-3">
        {APP_SETUP_GUIDES.map((g, i) => (
          <div key={g.id} id={g.id} className="scroll-mt-6">
            <CollapsibleSection title={g.title} step={i + 1} defaultOpen={i === 0}>
              <p className="text-sm" style={{ color: "var(--ink)" }}>{g.intro}</p>
              <ol className="list-decimal space-y-1 pl-5 text-sm" style={{ color: "var(--ink)" }}>
                {g.steps.map((st) => (
                  <li key={st}>{st}</li>
                ))}
              </ol>
              <div
                className="rounded-[10px] border px-4 py-3"
                style={{ borderColor: "var(--neon)", background: "color-mix(in srgb, var(--neon) 8%, transparent)" }}
              >
                <p className="mb-1 text-xs font-semibold" style={{ color: "var(--ink)" }}>
                  {g.redirectLabel}
                </p>
                <code className="block break-all font-mono text-sm" style={{ color: "var(--ink)" }}>
                  {redirectByGuide[g.id]}
                </code>
              </div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>{g.note}</p>
            </CollapsibleSection>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
```

- [ ] **Step 6: Adicionar o item na sidebar acima de "Como funciona"**

Em `components/AppShell.tsx`, linha 5, adicionar `KeyRound` à lista de imports do `lucide-react` (manter ordem alfabética aproximada):

```tsx
import { BarChart3, Bot, Boxes, Cable, FileSpreadsheet, FolderKanban, HelpCircle, KeyRound, LayoutDashboard, Link2, LogOut, Rocket, Search, Settings, Tags } from "lucide-react";
```

E no `footerNav` (linhas 37-40), inserir o novo item **antes** de "Como funciona":

```tsx
const footerNav: NavItem[] = [
  { href: "/criar-apps", label: "Criar apps (Bling/Olist)", icon: KeyRound },
  { href: "/ajuda", label: "Como funciona", icon: HelpCircle },
  { href: "/settings", label: "Configurações", icon: Settings }
];
```

- [ ] **Step 7: Typecheck + suíte**

Run: `npx tsc --noEmit` e `npx vitest run tests/app-setup-guide.test.ts`
Expected: verde. (Se `tsc` reclamar de import de `blingRedirectUri`/`olistRedirectUri`, conferir que os nomes batem com `lib/bling-client.ts:27` e `lib/olist-client.ts:30`.)

- [ ] **Step 8: Commit**

```bash
git add lib/app-setup-guide.ts app/criar-apps/page.tsx components/AppShell.tsx tests/app-setup-guide.test.ts
git commit -m "feat(ajuda): aba 'Criar apps (Bling/Olist)' com passo a passo e redirect URI real"
```

**Verificação manual (registrar para o QA):** logar, ver "Criar apps (Bling/Olist)" na sidebar acima de "Como funciona", abrir `/criar-apps`, conferir os dois guias e a URL de redirecionamento real de cada ERP.

---

## Task 5: Tema claro/escuro persistente por conta

**Files:**
- Modify: `prisma/schema.prisma` (+ migração)
- Modify: `lib/theme.ts` (`normalizeThemeInput`)
- Modify: `tests/theme.test.ts`
- Create: `app/api/me/theme/route.ts`
- Modify: `app/api/auth/login/route.ts`
- Modify: `lib/session.ts`
- Modify: `app/layout.tsx`
- Modify: `components/ThemeProvider.tsx`

**Interfaces:**
- Produces: `normalizeThemeInput(value: unknown): Theme | null` em `lib/theme.ts` (usa `Theme = "dark" | "light"`, já definido lá; `THEME_COOKIE` já existe).
- Consumes: `getSessionUser()` (agora com `theme`), `prisma.user`, `THEME_COOKIE`.

- [ ] **Step 1: Teste de `normalizeThemeInput` (falha primeiro)**

Em `tests/theme.test.ts`, adicionar ao final do arquivo:

```ts
import { normalizeThemeInput } from "@/lib/theme";

describe("normalizeThemeInput", () => {
  it("aceita 'dark' e 'light'", () => {
    expect(normalizeThemeInput("dark")).toBe("dark");
    expect(normalizeThemeInput("light")).toBe("light");
  });
  it("rejeita qualquer outra coisa com null", () => {
    expect(normalizeThemeInput("roxo")).toBeNull();
    expect(normalizeThemeInput("")).toBeNull();
    expect(normalizeThemeInput(undefined)).toBeNull();
    expect(normalizeThemeInput(null)).toBeNull();
    expect(normalizeThemeInput(123)).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/theme.test.ts`
Expected: FAIL — `normalizeThemeInput` não existe.

- [ ] **Step 3: Implementar `normalizeThemeInput`**

Em `lib/theme.ts`, adicionar ao final:

```ts
// Valida a entrada de uma escolha explicita de tema (API/login). Retorna o tema
// se for "dark" ou "light"; caso contrario null (entrada invalida).
export function normalizeThemeInput(value: unknown): Theme | null {
  return value === "dark" || value === "light" ? value : null;
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/theme.test.ts`
Expected: PASS.

- [ ] **Step 5: Adicionar `theme` ao schema Prisma**

Em `prisma/schema.prisma`, no `model User` (após `role`, linha ~16), adicionar:

```prisma
  theme         String?       // preferencia de tema: "dark" | "light" | null
```

- [ ] **Step 6: Gerar a migração**

Run: `npx prisma migrate dev --name user_theme`
Expected: cria `prisma/migrations/<ts>_user_theme/migration.sql` com `ALTER TABLE "User" ADD COLUMN "theme" TEXT;` e roda `prisma generate`.

> Se não houver banco de desenvolvimento acessível, usar `npx prisma migrate dev --name user_theme --create-only` para só gerar o arquivo, e registrar que o dono aplica em produção com `npx prisma migrate deploy`.

- [ ] **Step 7: Incluir `theme` em `getSessionUser`**

Em `lib/session.ts`: no tipo `SessionUser` adicionar `theme: string | null;`, e no `select` adicionar `theme: true`:

```ts
export type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  theme: string | null;
};
```

```ts
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, email: true, name: true, role: true, theme: true }
  });
```

- [ ] **Step 8: Criar a rota `PUT /api/me/theme`**

Criar `app/api/me/theme/route.ts`:

```ts
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { THEME_COOKIE, normalizeThemeInput } from "@/lib/theme";

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const theme = normalizeThemeInput(body?.theme);
  if (!theme) return NextResponse.json({ ok: false, error: "Tema invalido." }, { status: 400 });

  await prisma.user.update({ where: { id: user.id }, data: { theme } });

  const response = NextResponse.json({ ok: true, theme });
  response.cookies.set(THEME_COOKIE, theme, {
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365
  });
  return response;
}
```

- [ ] **Step 9: Semear o cookie no login**

Em `app/api/auth/login/route.ts`, adicionar o import no topo:

```ts
import { THEME_COOKIE } from "@/lib/theme";
```

E, logo após criar `const response = NextResponse.json({ ok: true, email: user.email });` (antes do `return response;`), inserir:

```ts
  // Semeia o tema da CONTA no dispositivo/navegador atual (cobre outro PC ou
  // storage limpo): o script anti-flash e o layout leem este cookie.
  if (user.theme === "dark" || user.theme === "light") {
    response.cookies.set(THEME_COOKIE, user.theme, {
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365
    });
  }
```

- [ ] **Step 10: SSR autoritativo no layout**

Em `app/layout.tsx`, tornar o componente async e aplicar o tema do cookie no `<html>`. Adicionar o import:

```tsx
import { cookies } from "next/headers";
import { THEME_COOKIE } from "@/lib/theme";
```

Trocar a assinatura e o `<html>`:

```tsx
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const themeCookie = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = themeCookie === "light" ? "light" : "dark";
  return (
    <html lang="pt-BR" data-theme={theme} className={`${dmSans.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
```

(Manter o `themeScript` como está — ele continua cobrindo o fallback de `localStorage` para usuários sem cookie.)

- [ ] **Step 11: Sincronizar a troca com a conta no `ThemeProvider`**

Em `components/ThemeProvider.tsx`, adicionar uma função de sync e chamá-la em `setTheme` e `toggle`. Após a função `persist`, adicionar:

```tsx
function syncToAccount(theme: Theme) {
  try {
    void fetch("/api/me/theme", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme }),
      keepalive: true
    });
  } catch { /* offline/sem sessao: o cookie+localStorage ja cobrem a sessao atual */ }
}
```

Em `setTheme`, após `persist(t);` adicionar `syncToAccount(t);`. Em `toggle`, após `persist(next);` adicionar `syncToAccount(next);`.

- [ ] **Step 12: Typecheck + suíte inteira**

Run: `npx tsc --noEmit` e `npx vitest run`
Expected: verde.

- [ ] **Step 13: Commit**

```bash
git add prisma/schema.prisma prisma/migrations lib/theme.ts tests/theme.test.ts app/api/me/theme/route.ts app/api/auth/login/route.ts lib/session.ts app/layout.tsx components/ThemeProvider.tsx
git commit -m "feat(tema): preferencia clara/escura atrelada a conta (persiste entre dispositivos)"
```

**Verificação manual (registrar para o QA):** escolher claro; apagar cookie+localStorage e relogar → volta claro; logar de outro navegador → entra claro.

---

## Deploy / handoff (fora do escopo de código)
- **App** (Tasks 1, 2, 4, 5): redeploy do serviço web no EasyPanel.
- **Worker** (Task 3): redeploy do serviço worker no EasyPanel para o novo prompt valer.
- **Banco** (Task 5): aplicar a migração no Neon (produção) com `npx prisma migrate deploy` **antes** do deploy do app.
- **QA pago** (Task 3): gerar 2-3 produtos reais e conferir as imagens 2/3.

---

## Self-Review (resultado)
- **Cobertura do spec:** #1→Task 2; #2→Task 3; #3→Task 5; #4→Task 1; #5→Task 4. Todos os 5 itens têm task.
- **Placeholders:** nenhum "TBD/TODO"; todo passo tem código/comando concreto.
- **Consistência de tipos:** `sanitizeSheetForPrompt`, `normalizeThemeInput`, `APP_SETUP_GUIDES`/`AppSetupGuide`, `SessionUser.theme`, `THEME_COOKIE` usados com os mesmos nomes onde produzidos e consumidos.
