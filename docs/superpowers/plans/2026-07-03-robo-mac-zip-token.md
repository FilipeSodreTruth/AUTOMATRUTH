# Zip com LEIA-ME-MAC gerado + token embutido no instalador — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O zip do botão "Baixar robô de fotos (este projeto)" passa a servir usuários Mac com paridade zero-token: um `LEIA-ME-MAC.txt` gerado por projeto com o token de 90 dias embutido na linha de instalação, que o instalador grava sozinho.

**Architecture:** Builder puro novo `buildReadmeMac` em `lib/robot-launcher.ts` (mesmo padrão dos builders existentes, mas com LF em vez de CRLF), incluído no zip pela rota `/api/images/robot-launcher`. O instalador `scripts/instalar-robo-mac.sh` (já mergeado) aprende a env `AUTOMATRUTH_TOKEN` e grava o token em `~/.automatruth-robo/.robot-token`. Launcher intocado.

**Tech Stack:** TypeScript (builders puros + rota Next.js), vitest, bash (instalador + harness `scripts/robo-mac.test.sh`).

**Spec:** `docs/superpowers/specs/2026-07-03-robo-mac-zip-token-design.md` (aprovada). **Working dir:** `C:\Users\makfo\AUTOMATRUTH`, branch `feat/robo-mac-zip-token`. Testes bash via Git Bash.

## Global Constraints

- Linha de instalação gerada (formato exato): `AUTOMATRUTH_TOKEN="<token>" /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh)"`
- `buildReadmeMac` usa **LF puro** (`\n`), nunca CRLF — os builders `.cmd` existentes continuam CRLF
- Texto dos builders segue a convenção do arquivo: **pt sem acentos** (como `buildReadme` faz: "voce", "nao") — exceção: o símbolo `⌘` é permitido
- Instalador: bash 3.2 compatível; token gravado com trim (`tr -d '[:space:]'`) logo APÓS mover `scripts/` (passo 1); sobrescreve token existente; mensagem "Token do projeto gravado — o robô não vai pedir token."
- NÃO tocar em `scripts/robo-fotos-launcher.command`, `scripts/codex-image-robot.mjs`, `iniciar-robo-fotos.cmd`, `LEIA-ME-MAC.txt` (raiz)
- Testes: vitest `npx vitest run tests/robot-launcher.test.ts`; bash `bash scripts/robo-mac.test.sh` (hoje 28 testes; vira 31); shellcheck `npx --yes shellcheck scripts/instalar-robo-mac.sh scripts/robo-mac.test.sh`

---

### Task 1: `buildReadmeMac` + linha "Usa Mac?" + rota do zip

**Files:**
- Modify: `lib/robot-launcher.ts` (novo builder + 1 linha no `buildReadme`)
- Modify: `app/api/images/robot-launcher/route.ts` (import + 1 `zip.file`)
- Test: `tests/robot-launcher.test.ts`

**Interfaces:**
- Consumes: `lines()` helper CRLF existente em `lib/robot-launcher.ts` (não usar para o Mac); `token` e `project.name` já em escopo na rota.
- Produces: `buildReadmeMac(opts: { projectName: string; token: string }): string` — a Task 2 não depende dela, mas o instalador da Task 2 consome a env `AUTOMATRUTH_TOKEN` que a linha gerada aqui define.

- [ ] **Step 1: Escrever os testes (falhando)**

Acrescentar ao final de `tests/robot-launcher.test.ts` (e adicionar `buildReadmeMac` ao import da linha 2):

```ts
describe("buildReadmeMac", () => {
  const r = buildReadmeMac({ projectName: "Loja X", token: "abc.def" });

  it("embute o token na linha de instalacao de uma linha", () => {
    expect(r).toContain('AUTOMATRUTH_TOKEN="abc.def" /bin/bash -c');
    expect(r).toContain(
      "raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh"
    );
  });

  it("cita o projeto e a renovacao baixando o zip de novo", () => {
    expect(r).toContain("Loja X");
    expect(r).toContain("90 dias");
    expect(r).toContain("PARTE 1");
  });

  it("usa LF puro (sem CRLF) para copia limpa no Terminal", () => {
    expect(r).not.toContain("\r\n");
  });

  it("dia a dia nao pede token (ja vem embutido)", () => {
    expect(r).toContain("JA VEM EMBUTIDO");
  });
});

describe("buildReadme aponta o guia do Mac", () => {
  it("cita o LEIA-ME-MAC.txt do zip", () => {
    const r = buildReadme({ projectName: "Loja X" });
    expect(r).toContain("LEIA-ME-MAC.txt");
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/robot-launcher.test.ts`
Expected: FAIL — `buildReadmeMac` não exportado (erro de import) ou testes vermelhos.

- [ ] **Step 3: Implementar**

Em `lib/robot-launcher.ts`, adicionar após a definição de `lines` (linha ~19):

```ts
const LF = "\n";
const linesLf = (xs: string[]) => xs.join(LF) + LF; // guia do Mac: LF puro
```

Adicionar ao final do arquivo:

```ts
// LEIA-ME-MAC.txt do ZIP: guia leigo para macOS com o token JA embutido na linha
// de instalacao (paridade com o iniciar.cmd do Windows). LF puro: a pessoa copia
// a linha no TextEdit e cola no Terminal sem risco de \r ir junto.
export function buildReadmeMac(opts: { projectName: string; token: string }): string {
  const linha = `AUTOMATRUTH_TOKEN="${opts.token}" /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh)"`;
  return linesLf([
    "ROBO DE FOTOS - AUTOMATRUTH (GUIA PARA MAC)",
    `Projeto: ${opts.projectName}`,
    "",
    "Este guia e SO para quem usa Mac.",
    '(No Windows: use o "iniciar.cmd" deste mesmo zip.)',
    "",
    "O QUE E:",
    "O robo gera no SEU Mac as imagens 1 (fundo branco) e 4 (ambientada), sem",
    "custo, usando o Codex. Os cards 2 e 3 saem sozinhos no servidor.",
    "",
    "PARTE 1 - INSTALAR (so na primeira vez):",
    "1) Abra o Terminal: aperte Command (⌘) + Espaco, digite Terminal, Enter.",
    "2) Copie a linha INTEIRA abaixo (selecione tudo e ⌘C):",
    "",
    linha,
    "",
    "3) Cole no Terminal (⌘V) e aperte Enter. Siga o que aparecer na tela:",
    "   - Pedir para instalar o Node.js: o site abre sozinho; instale (botao",
    "     verde, Continuar > Instalar) e depois REPITA os passos 2 e 3.",
    "   - Pedir sua SENHA do Mac: digite e Enter (ela nao aparece - e normal).",
    "   - Abrir o navegador pedindo login: entre com a conta ChatGPT do trabalho.",
    '   - Perguntar se o Terminal pode acessar a Mesa: clique em "Permitir".',
    '4) Quando aparecer "=== Pronto! ===", vai existir o icone "Robo de Fotos"',
    "   na sua Mesa (Desktop).",
    "",
    "PARTE 2 - USAR (sempre):",
    '1) De DOIS CLIQUES no icone "Robo de Fotos" da Mesa.',
    "   O token do projeto JA VEM EMBUTIDO - voce nao digita nada.",
    "2) Deixe a janela aberta (pode minimizar). Para parar, feche a janela.",
    "",
    "TOKEN EXPIROU (depois de ~90 dias)?",
    'Baixe o robo de novo no app (painel "Robo de imagens") e repita a PARTE 1 -',
    "a linha nova ja vem com o token renovado.",
    "",
    "PROBLEMAS COMUNS:",
    '- "Token do robo invalido": baixe o zip de novo e repita a PARTE 1.',
    '- "nenhum PNG novo encontrado": no Terminal, rode: codex login',
    "- O icone sumiu / algo quebrou: repita a PARTE 1 (pode rodar quantas vezes",
    "  quiser - ela conserta e atualiza tudo).",
  ]);
}
```

Em `buildReadme`, logo após a linha `` `Projeto: ${opts.projectName}`, `` e o `""` seguinte (linhas ~70-71), inserir:

```ts
    'USA MAC? Abra o arquivo "LEIA-ME-MAC.txt" deste mesmo zip.',
    "",
```

Em `app/api/images/robot-launcher/route.ts`:
- linha 8: adicionar `buildReadmeMac` ao import de `@/lib/robot-launcher`
- após a linha 55 (`zip.file("LEIA-ME.txt", ...)`), inserir:

```ts
  zip.file("LEIA-ME-MAC.txt", buildReadmeMac({ projectName: project.name, token }));
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/robot-launcher.test.ts`
Expected: todos PASS (7 existentes + 5 novos = 12).

Run: `npx tsc --noEmit`
Expected: sem erros novos (rota compila com o import).

- [ ] **Step 5: Commit**

```bash
git add lib/robot-launcher.ts app/api/images/robot-launcher/route.ts tests/robot-launcher.test.ts
git commit -m "feat(robo-mac): LEIA-ME-MAC gerado por projeto no zip (token embutido na linha)"
```

---

### Task 2: Instalador grava `AUTOMATRUTH_TOKEN`

**Files:**
- Modify: `scripts/instalar-robo-mac.sh` (bloco novo após o passo 1)
- Test: `scripts/robo-mac.test.sh` (bloco I7 antes das 3 linhas finais de resumo)

**Interfaces:**
- Consumes: env `AUTOMATRUTH_TOKEN` (definida pela linha gerada na Task 1); helpers do harness (`nova_sandbox`, `verifica`, `roda_instalador`, `$SB`).
- Produces: token gravado em `$ROBO_DIR/.robot-token` — o launcher existente já lê esse arquivo e não pergunta nada.

- [ ] **Step 1: Escrever os testes (falhando)**

Em `scripts/robo-mac.test.sh`, inserir imediatamente ANTES das 3 linhas finais (`echo ""` / `echo "$TESTES testes..."` / `[ "$FALHAS" -eq 0 ]`):

```bash
# I7: AUTOMATRUTH_TOKEN embutido (zip do app) — grava com trim e sobrescreve
nova_sandbox
AUTOMATRUTH_TOKEN="  tok-zip  " roda_instalador
RC=$?
verifica "I7a instala sem erro com token na env" test "$RC" -eq 0
verifica "I7a token gravado com trim"            test "$(cat "$SB/robo/.robot-token")" = "tok-zip"
printf '%s' "tok-antigo" > "$SB/robo/.robot-token"
AUTOMATRUTH_TOKEN="tok-novo" roda_instalador
verifica "I7b sobrescreve token antigo"          test "$(cat "$SB/robo/.robot-token")" = "tok-novo"
rm -rf "$SB"
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `bash scripts/robo-mac.test.sh`
Expected: 28 testes antigos PASS; `I7a token gravado com trim` e `I7b sobrescreve token antigo` FAIL (o instalador ignora a env); exit ≠ 0.

- [ ] **Step 3: Implementar**

Em `scripts/instalar-robo-mac.sh`, logo após a linha `echo "      OK — scripts em $ROBO_DIR/scripts"` (final do passo 1), inserir:

```bash
# Token embutido (zip baixado do app): grava direto — o robô não pede token.
TOKEN_EMBUTIDO="$(printf '%s' "${AUTOMATRUTH_TOKEN:-}" | tr -d '[:space:]')"
if [ -n "$TOKEN_EMBUTIDO" ]; then
  printf '%s' "$TOKEN_EMBUTIDO" > "$ROBO_DIR/.robot-token"
  echo "      Token do projeto gravado — o robô não vai pedir token."
fi
```

- [ ] **Step 4: Rodar e ver passar**

Run: `bash scripts/robo-mac.test.sh`
Expected: `31 testes, 0 falhas`, exit 0.

Run: `npx --yes shellcheck scripts/instalar-robo-mac.sh scripts/robo-mac.test.sh`
Expected: sem saída (exit 0).

- [ ] **Step 5: Commit**

```bash
git add scripts/instalar-robo-mac.sh scripts/robo-mac.test.sh
git commit -m "feat(robo-mac): instalador grava AUTOMATRUTH_TOKEN embutido (zip do app)"
```

---

## Pós-implementação (humanos no loop)

1. **Merge → main + push** (a mudança do instalador vale na hora — ele é baixado do GitHub; a do zip, não).
2. **Redeploy do app no EasyPanel** — sem isso o botão continua servindo o zip antigo.
3. Baixar o zip de novo no app e conferir: `LEIA-ME-MAC.txt` presente, linha com token, `LEIA-ME.txt` com a linha "USA MAC?".
4. QA Mac real continua o mesmo da feature anterior (agora sem o passo do token).
