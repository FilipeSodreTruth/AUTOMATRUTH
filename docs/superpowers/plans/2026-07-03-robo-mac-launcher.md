# Robô de Fotos no Mac (instalador 1 linha + launcher .command) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao público Mac o mesmo duplo-clique que o Windows tem no `iniciar-robo-fotos.cmd`: um instalador de uma linha cria o atalho `Robô de Fotos.command` na Mesa, e um `LEIA-ME-MAC.txt` (distribuído no zip de sempre) ensina o passo a passo.

**Architecture:** Três artefatos novos, todos em bash/txt puro: `scripts/robo-fotos-launcher.command` (fonte do atalho; o instalador copia para a Mesa), `scripts/instalar-robo-mac.sh` (rodado via `bash -c "$(curl ...)"`, idempotente) e `LEIA-ME-MAC.txt` (raiz do repo). Testes num harness bash próprio (`scripts/robo-mac.test.sh`) que roda no Git Bash (Windows) e no macOS, usando sandbox com `HOME`/dirs falsos, stubs de `node`/`codex` e tarball fixture servido via `file://`.

**Tech Stack:** bash (compatível com o 3.2 do macOS), curl, tar. Sem dependências novas no projeto.

**Spec:** `docs/superpowers/specs/2026-07-03-robo-mac-launcher-design.md` (aprovada). Leia antes de começar.

**Working dir:** o worktree do branch `feat/robo-mac-launcher`. Rode os testes pelo **Git Bash** (`bash scripts/robo-mac.test.sh`); os comandos abaixo assumem o cwd na raiz do repo.

## Global Constraints

- `BASEURL` (hardcoded como default): `https://automatruth-automatruth.wflubn.easypanel.host`
- Tarball do repo: `https://codeload.github.com/FilipeSodreTruth/AUTOMATRUTH/tar.gz/refs/heads/main`
- URL do instalador (vai no LEIA-ME): `https://raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh`
- Pasta de instalação: `~/.automatruth-robo` (token em `~/.automatruth-robo/.robot-token`)
- Nome do atalho na Mesa: `Robô de Fotos.command` (com acento; o fonte no repo é ASCII: `robo-fotos-launcher.command`)
- Shebang `#!/bin/bash`; **compatível com bash 3.2** (o do macOS): nada de arrays associativos, `${var,,}`, `readarray` etc.
- Mensagens ao usuário em **pt-BR, tom leigo** (mesmo tom do `iniciar-robo-fotos.cmd`)
- Overrides de ambiente (para testes; default = produção): `AUTOMATRUTH_BASE_URL`, `AUTOMATRUTH_ROBO_DIR`, `AUTOMATRUTH_TARBALL_URL`, `AUTOMATRUTH_DESKTOP_DIR`, `AUTOMATRUTH_NO_PAUSE`, `AUTOMATRUTH_PERMITIR_NAO_MAC`
- **NÃO tocar** em `iniciar-robo-fotos.cmd` nem em `scripts/codex-image-robot.mjs`
- shellcheck via `npx --yes shellcheck` (validado nesta máquina, v0.11.0)

---

### Task 1: Launcher `robo-fotos-launcher.command` + harness de testes

**Files:**
- Create: `scripts/robo-mac.test.sh`
- Create: `scripts/robo-fotos-launcher.command`

**Interfaces:**
- Consumes: `scripts/codex-image-robot.mjs` (existente) — chamado como `node <ROBO_DIR>/scripts/codex-image-robot.mjs --base-url <URL> --token <T> --roles photographic --watch`
- Produces: o arquivo `scripts/robo-fotos-launcher.command`, que a Task 2 copia para a Mesa; as funções do harness (`nova_sandbox`, `verifica`, `url_arquivo`, `roda_launcher`, variáveis `$SB`, `$TARBALL_OK`, `$TARBALL_RUIM`, `$RAIZ`) que a Task 2 reutiliza. Contrato de env vars do launcher: `AUTOMATRUTH_BASE_URL`, `AUTOMATRUTH_ROBO_DIR`, `AUTOMATRUTH_TARBALL_URL`, `AUTOMATRUTH_NO_PAUSE`.

- [ ] **Step 1: Escrever o harness + testes do launcher (falhando)**

Criar `scripts/robo-mac.test.sh` com exatamente:

```bash
#!/bin/bash
# Testes dos scripts do robô Mac (launcher + instalador).
# Rodam no Git Bash (Windows), macOS e Linux:
#   bash scripts/robo-mac.test.sh
set -u

cd "$(dirname "$0")/.." || exit 1
RAIZ="$(pwd)"
TESTES=0
FALHAS=0

pass() { TESTES=$((TESTES+1)); echo "  PASS: $1"; }
fail() { TESTES=$((TESTES+1)); FALHAS=$((FALHAS+1)); echo "  FAIL: $1"; }

verifica() { # verifica <descricao> <comando...>  (passa se o comando devolver 0)
  local desc="$1"; shift
  if "$@" >/dev/null 2>&1; then pass "$desc"; else fail "$desc"; fi
}

url_arquivo() { # caminho absoluto -> URL file:// portável (Git Bash usa cygpath)
  if command -v cygpath >/dev/null 2>&1; then
    echo "file:///$(cygpath -m "$1")"
  else
    echo "file://$1"
  fi
}

# Sandbox: HOME falso, stubs de node/codex/open e tarball fixture no formato
# do GitHub (raiz AUTOMATRUTH-main/ contendo scripts/).
nova_sandbox() {
  SB="$(mktemp -d)"
  mkdir -p "$SB/bin" "$SB/home/Desktop" "$SB/robo"

  mkdir -p "$SB/fix/AUTOMATRUTH-main/scripts"
  cp "$RAIZ/scripts/robo-fotos-launcher.command" "$SB/fix/AUTOMATRUTH-main/scripts/"
  echo "// robo fixture v2" > "$SB/fix/AUTOMATRUTH-main/scripts/codex-image-robot.mjs"
  tar -czf "$SB/repo.tgz" -C "$SB/fix" AUTOMATRUTH-main
  TARBALL_OK="$(url_arquivo "$SB/repo.tgz")"
  TARBALL_RUIM="file:///caminho/que/nao/existe.tgz"

  { echo '#!/bin/bash'
    echo 'if [ "${1:-}" = "-p" ]; then echo 22; exit 0; fi'
    echo "echo \"NODE_ARGS:\$*\" >> \"$SB/node.log\""
  } > "$SB/bin/node"
  { echo '#!/bin/bash'
    echo 'exit 0'
  } > "$SB/bin/codex"
  cp "$SB/bin/codex" "$SB/bin/open"
  chmod +x "$SB/bin/node" "$SB/bin/codex" "$SB/bin/open"
}

roda_launcher() { # roda_launcher <tarball-url>   (stdin do chamador é repassado)
  AUTOMATRUTH_NO_PAUSE=1 \
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_TARBALL_URL="$1" \
  PATH="$SB/bin:$PATH" \
    bash "$RAIZ/scripts/robo-fotos-launcher.command" > "$SB/saida.txt" 2>&1
}

echo "== Launcher =="

# L1: sintaxe
verifica "L1 sintaxe do launcher (bash -n)" bash -n "$RAIZ/scripts/robo-fotos-launcher.command"

# L2: primeira execução — pede token via stdin, salva limpo e chama o robô;
#     update falho não bloqueia (usa versão local)
nova_sandbox
mkdir -p "$SB/robo/scripts"
cp "$SB/fix/AUTOMATRUTH-main/scripts/codex-image-robot.mjs" "$SB/robo/scripts/"
echo "  tok-abc  " | roda_launcher "$TARBALL_RUIM"
verifica "L2 token salvo sem espacos"     test "$(cat "$SB/robo/.robot-token")" = "tok-abc"
verifica "L2 robo chamado com o token"    grep -q -- "--token tok-abc" "$SB/node.log"
verifica "L2 so papeis fotograficos"      grep -q -- "--roles photographic" "$SB/node.log"
verifica "L2 modo vigia (--watch)"        grep -q -- "--watch" "$SB/node.log"
verifica "L2 avisa que usou versao local" grep -q "local" "$SB/saida.txt"
rm -rf "$SB"

# L3: token já salvo — não pede de novo
nova_sandbox
mkdir -p "$SB/robo/scripts"
cp "$SB/fix/AUTOMATRUTH-main/scripts/codex-image-robot.mjs" "$SB/robo/scripts/"
printf '%s' "tok-velho" > "$SB/robo/.robot-token"
roda_launcher "$TARBALL_RUIM" < /dev/null
verifica "L3 usa o token salvo" grep -q -- "--token tok-velho" "$SB/node.log"
rm -rf "$SB"

# L4: auto-update substitui os scripts locais pelos do tarball
nova_sandbox
mkdir -p "$SB/robo/scripts"
echo "// robo antigo v1" > "$SB/robo/scripts/codex-image-robot.mjs"
printf '%s' "tok-x" > "$SB/robo/.robot-token"
roda_launcher "$TARBALL_OK" < /dev/null
verifica "L4 script trocado pela v2" grep -q "v2" "$SB/robo/scripts/codex-image-robot.mjs"
verifica "L4 avisa que atualizou"    grep -q "atualizad" "$SB/saida.txt"
rm -rf "$SB"

# L5: sem scripts locais e sem internet — erro claro mandando reinstalar
nova_sandbox
roda_launcher "$TARBALL_RUIM" < /dev/null
RC=$?
verifica "L5 sai com codigo de erro" test "$RC" -ne 0
verifica "L5 manda rodar a instalacao" grep -qi "instala" "$SB/saida.txt"
rm -rf "$SB"

echo ""
echo "$TESTES testes, $FALHAS falhas"
[ "$FALHAS" -eq 0 ]
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `bash scripts/robo-mac.test.sh`
Expected: FAIL/erros (o `robo-fotos-launcher.command` ainda não existe — L1 falha e as sandboxes quebram no `cp`), saída termina com `falhas` > 0, exit ≠ 0.

- [ ] **Step 3: Escrever o launcher**

Criar `scripts/robo-fotos-launcher.command` com exatamente:

```bash
#!/bin/bash
# ===========================================================================
#  Robô de Fotos (AUTOMATRUTH) — macOS
#  Gera as imagens 1 (fundo branco) e 4 (ambientada) no SEU Mac pelo Codex,
#  SEM custo. Os cards 2/3 saem sozinhos no servidor.
#  Este arquivo é copiado para a Mesa pelo instalar-robo-mac.sh — a fonte
#  canônica é scripts/robo-fotos-launcher.command no repositório.
# ===========================================================================
set -u

BASEURL="${AUTOMATRUTH_BASE_URL:-https://automatruth-automatruth.wflubn.easypanel.host}"
ROBO_DIR="${AUTOMATRUTH_ROBO_DIR:-$HOME/.automatruth-robo}"
TARBALL_URL="${AUTOMATRUTH_TARBALL_URL:-https://codeload.github.com/FilipeSodreTruth/AUTOMATRUTH/tar.gz/refs/heads/main}"
TOKENFILE="$ROBO_DIR/.robot-token"

pausar_e_sair() { # segura a janela aberta para a pessoa ler (menos nos testes)
  if [ -z "${AUTOMATRUTH_NO_PAUSE:-}" ]; then
    read -r -p "Tecle Enter para fechar... " _
  fi
  exit "${1:-0}"
}

echo ""
echo "=== Robô de Fotos (AUTOMATRUTH) ==="
echo ""

# --- 1. Auto-atualização dos scripts (falhar NÃO bloqueia) -----------------
atualizar_scripts() {
  local tmp extraido
  tmp="$(mktemp -d)" || return 1
  curl -fsSL --max-time 15 "$TARBALL_URL" -o "$tmp/repo.tgz" || { rm -rf "$tmp"; return 1; }
  tar -xzf "$tmp/repo.tgz" -C "$tmp" || { rm -rf "$tmp"; return 1; }
  extraido="$(find "$tmp" -mindepth 2 -maxdepth 2 -type d -name scripts | head -n 1)"
  [ -n "$extraido" ] || { rm -rf "$tmp"; return 1; }
  mkdir -p "$ROBO_DIR"
  rm -rf "$ROBO_DIR/scripts.nova"
  mv "$extraido" "$ROBO_DIR/scripts.nova" || { rm -rf "$tmp"; return 1; }
  rm -rf "$ROBO_DIR/scripts"
  mv "$ROBO_DIR/scripts.nova" "$ROBO_DIR/scripts"
  rm -rf "$tmp"
}

if atualizar_scripts; then
  echo "Scripts atualizados com a versão mais recente."
else
  echo "(Sem internet ou GitHub indisponível — usando a versão local.)"
fi

if [ ! -f "$ROBO_DIR/scripts/codex-image-robot.mjs" ]; then
  echo ""
  echo "[ERRO] Não encontrei os arquivos do robô em $ROBO_DIR."
  echo "Rode a linha de instalação de novo (está no LEIA-ME-MAC.txt)."
  pausar_e_sair 1
fi

# --- 2. Token ---------------------------------------------------------------
TOKEN=""
[ -f "$TOKENFILE" ] && TOKEN="$(tr -d '[:space:]' < "$TOKENFILE")"
if [ -z "$TOKEN" ]; then
  echo "Pegue o token do robô aqui (logado, com o projeto aberto):"
  echo "  $BASEURL/api/images/robot-token"
  echo ""
  read -r -p "Cole o token e tecle Enter: " TOKEN
  TOKEN="$(printf '%s' "$TOKEN" | tr -d '[:space:]')"
  if [ -z "$TOKEN" ]; then
    echo "[ERRO] Token vazio. Abra o robô de novo e cole o token."
    pausar_e_sair 1
  fi
  printf '%s' "$TOKEN" > "$TOKENFILE"
fi

# --- 3. Node ----------------------------------------------------------------
if ! command -v node >/dev/null 2>&1; then
  echo "[ERRO] Node.js não encontrado. Instale em https://nodejs.org e abra de novo."
  pausar_e_sair 1
fi

# --- 4. Rodar o robô ---------------------------------------------------------
echo ""
echo "Gerando as fotos 1 e 4 no seu Mac (Codex, sem custo). Pode minimizar."
echo "Para parar: feche esta janela."
echo ""
node "$ROBO_DIR/scripts/codex-image-robot.mjs" --base-url "$BASEURL" --token "$TOKEN" --roles photographic --watch

echo ""
echo "(O robô parou. Se deu erro de token, apague o token salvo rodando o"
echo " comando abaixo no Terminal e abra o robô de novo:)"
echo "  rm \"$ROBO_DIR/.robot-token\""
pausar_e_sair 0
```

- [ ] **Step 4: Rodar e ver passar**

Run: `bash scripts/robo-mac.test.sh`
Expected: todas as linhas `PASS` (L1–L5), final `N testes, 0 falhas`, exit 0.

- [ ] **Step 5: shellcheck**

Run: `npx --yes shellcheck scripts/robo-fotos-launcher.command scripts/robo-mac.test.sh`
Expected: sem saída (exit 0). Se apontar algo, corrigir e re-rodar Step 4.

- [ ] **Step 6: Commit**

```bash
git add scripts/robo-fotos-launcher.command scripts/robo-mac.test.sh
git commit -m "feat(robo-mac): launcher .command do robo de fotos + harness de testes bash"
```

---

### Task 2: Instalador `instalar-robo-mac.sh`

**Files:**
- Create: `scripts/instalar-robo-mac.sh`
- Modify: `scripts/robo-mac.test.sh` (acrescentar bloco de testes do instalador ANTES das 3 linhas finais de resumo)

**Interfaces:**
- Consumes: `scripts/robo-fotos-launcher.command` (Task 1) — copiado do tarball extraído para `$DESKTOP_DIR/Robô de Fotos.command`; harness da Task 1 (`nova_sandbox`, `verifica`, `$SB`, `$TARBALL_OK`, `$RAIZ`).
- Produces: `scripts/instalar-robo-mac.sh`, servido via raw.githubusercontent (URL das Global Constraints) — é o que a linha do LEIA-ME (Task 3) executa.

- [ ] **Step 1: Acrescentar testes do instalador (falhando)**

Em `scripts/robo-mac.test.sh`, inserir o bloco abaixo imediatamente ANTES das linhas finais (`echo ""` / `echo "$TESTES testes..."` / `[ "$FALHAS" -eq 0 ]`):

```bash
roda_instalador() { # usa $SB e $TARBALL_OK correntes
  AUTOMATRUTH_PERMITIR_NAO_MAC=1 \
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_DESKTOP_DIR="$SB/home/Desktop" \
  AUTOMATRUTH_TARBALL_URL="$TARBALL_OK" \
  HOME="$SB/home" \
  PATH="$SB/bin:$PATH" \
    bash "$RAIZ/scripts/instalar-robo-mac.sh" > "$SB/saida.txt" 2>&1
}

echo ""
echo "== Instalador =="

# I1: sintaxe
verifica "I1 sintaxe do instalador (bash -n)" bash -n "$RAIZ/scripts/instalar-robo-mac.sh"

# I2: caminho feliz — baixa scripts, cria atalho na Mesa, termina bem
nova_sandbox
roda_instalador
RC=$?
verifica "I2 termina sem erro"     test "$RC" -eq 0
verifica "I2 scripts instalados"   test -f "$SB/robo/scripts/codex-image-robot.mjs"
verifica "I2 atalho na Mesa"       test -f "$SB/home/Desktop/Robô de Fotos.command"
verifica "I2 mensagem final"       grep -q "Pronto" "$SB/saida.txt"
if [ "$(uname -s)" = "Darwin" ] || [ "$(uname -s)" = "Linux" ]; then
  verifica "I2 atalho executavel"  test -x "$SB/home/Desktop/Robô de Fotos.command"
fi

# I3: idempotente — rodar de novo por cima funciona
roda_instalador
RC=$?
verifica "I3 segunda rodada ok"    test "$RC" -eq 0
verifica "I3 scripts continuam la" test -f "$SB/robo/scripts/codex-image-robot.mjs"
rm -rf "$SB"

# I4: guarda de plataforma (este teste só faz sentido FORA de um Mac)
if [ "$(uname -s)" != "Darwin" ]; then
  nova_sandbox
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_DESKTOP_DIR="$SB/home/Desktop" \
  AUTOMATRUTH_TARBALL_URL="$TARBALL_OK" \
  HOME="$SB/home" \
  PATH="$SB/bin:$PATH" \
    bash "$RAIZ/scripts/instalar-robo-mac.sh" > "$SB/saida.txt" 2>&1
  RC=$?
  verifica "I4 recusa fora do Mac"        test "$RC" -ne 0
  verifica "I4 aponta o .cmd do Windows"  grep -q "iniciar-robo-fotos.cmd" "$SB/saida.txt"
  rm -rf "$SB"
else
  echo "  SKIP: I4 (rodando num Mac de verdade)"
fi

# I5: sem node — instrui e aponta nodejs.org (PATH restrito, sem o node real)
nova_sandbox
rm "$SB/bin/node"
PATH_MIN="$SB/bin:/usr/bin:/bin"
if command -v cygpath >/dev/null 2>&1; then PATH_MIN="$PATH_MIN:/mingw64/bin"; fi
if PATH="$PATH_MIN" command -v node >/dev/null 2>&1; then
  echo "  SKIP: I5 (node ainda visivel com PATH restrito neste ambiente)"
else
  AUTOMATRUTH_PERMITIR_NAO_MAC=1 \
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_DESKTOP_DIR="$SB/home/Desktop" \
  AUTOMATRUTH_TARBALL_URL="$TARBALL_OK" \
  HOME="$SB/home" \
  PATH="$PATH_MIN" \
    bash "$RAIZ/scripts/instalar-robo-mac.sh" > "$SB/saida.txt" 2>&1
  RC=$?
  verifica "I5 sai com codigo de erro" test "$RC" -ne 0
  verifica "I5 aponta nodejs.org"      grep -q "nodejs.org" "$SB/saida.txt"
fi
rm -rf "$SB"
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `bash scripts/robo-mac.test.sh`
Expected: L1–L5 seguem PASS; testes `I*` FAIL (instalador não existe); exit ≠ 0.

- [ ] **Step 3: Escrever o instalador**

Criar `scripts/instalar-robo-mac.sh` com exatamente:

```bash
#!/bin/bash
# ===========================================================================
#  Instalador do Robô de Fotos (AUTOMATRUTH) para macOS.
#  Uso (a linha está no LEIA-ME-MAC.txt):
#    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh)"
#  Idempotente: rodar de novo atualiza tudo (também é o jeito de atualizar).
# ===========================================================================
set -euo pipefail

TARBALL_URL="${AUTOMATRUTH_TARBALL_URL:-https://codeload.github.com/FilipeSodreTruth/AUTOMATRUTH/tar.gz/refs/heads/main}"
ROBO_DIR="${AUTOMATRUTH_ROBO_DIR:-$HOME/.automatruth-robo}"
DESKTOP_DIR="${AUTOMATRUTH_DESKTOP_DIR:-$HOME/Desktop}"
LAUNCHER_NOME="Robô de Fotos.command"

PASSO="preparação"
falha() {
  echo ""
  echo "[ERRO] Algo deu errado no passo: $PASSO."
  echo "Tente rodar a linha de instalação de novo. Se o erro continuar,"
  echo "tire uma foto desta tela e mande para o suporte."
}
trap falha ERR

echo ""
echo "=== Instalador do Robô de Fotos (AUTOMATRUTH) para Mac ==="
echo ""

# --- 0. Só macOS -------------------------------------------------------------
if [ "$(uname -s)" != "Darwin" ] && [ -z "${AUTOMATRUTH_PERMITIR_NAO_MAC:-}" ]; then
  echo "[ERRO] Este instalador é só para Mac."
  echo "No Windows, use o iniciar-robo-fotos.cmd (duplo-clique)."
  exit 1
fi

# --- 1. Baixar os scripts do robô ---------------------------------------------
PASSO="baixar os scripts do robô"
echo "[1/5] Baixando os scripts do robô..."
TMP="$(mktemp -d)"
curl -fsSL --max-time 120 "$TARBALL_URL" -o "$TMP/repo.tgz"
tar -xzf "$TMP/repo.tgz" -C "$TMP"
SCRIPTS_DIR="$(find "$TMP" -mindepth 2 -maxdepth 2 -type d -name scripts | head -n 1)"
if [ -z "$SCRIPTS_DIR" ]; then
  echo "[ERRO] O pacote baixado veio sem a pasta scripts/. Avise o suporte."
  exit 1
fi
mkdir -p "$ROBO_DIR"
rm -rf "$ROBO_DIR/scripts"
mv "$SCRIPTS_DIR" "$ROBO_DIR/scripts"
rm -rf "$TMP"
echo "      OK — scripts em $ROBO_DIR/scripts"

# --- 2. Node.js ----------------------------------------------------------------
PASSO="verificar o Node.js"
echo "[2/5] Verificando o Node.js..."
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Falta instalar o Node.js (programa gratuito que o robô usa)."
  echo "  Vou abrir o site oficial: baixe o instalador (botão verde),"
  echo "  instale normalmente (Continuar > Continuar > Instalar) e depois"
  echo "  RODE ESTA MESMA LINHA DE INSTALAÇÃO DE NOVO."
  echo "  Site: https://nodejs.org"
  if command -v open >/dev/null 2>&1; then open "https://nodejs.org"; fi
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "      Aviso: seu Node é antigo (v$NODE_MAJOR). Se algo falhar,"
  echo "      instale o mais novo em https://nodejs.org e rode a linha de novo."
else
  echo "      OK — Node v$NODE_MAJOR"
fi

# --- 3. Codex CLI ----------------------------------------------------------------
PASSO="instalar o Codex"
echo "[3/5] Verificando o Codex..."
if ! command -v codex >/dev/null 2>&1; then
  echo "      Instalando o Codex (via npm)..."
  if ! npm install -g @openai/codex; then
    echo ""
    echo "  A instalação precisa de permissão de administrador."
    echo "  O Mac vai pedir a SUA SENHA (a mesma de ligar o computador)."
    echo "  A senha NÃO APARECE enquanto você digita — é normal. Digite e Enter."
    sudo npm install -g @openai/codex
  fi
fi
echo "      OK — Codex instalado"

# --- 4. Login do Codex --------------------------------------------------------------
PASSO="fazer login no Codex"
echo "[4/5] Verificando o login do Codex..."
LOGADO=""
if codex login status >/dev/null 2>&1; then
  LOGADO="sim"
elif [ -f "$HOME/.codex/auth.json" ]; then
  LOGADO="sim"
fi
if [ -z "$LOGADO" ]; then
  echo "      Vai abrir o navegador — entre com a conta ChatGPT do trabalho."
  codex login
fi
echo "      OK — Codex logado"

# --- 5. Atalho na Mesa -----------------------------------------------------------------
PASSO="criar o atalho na Mesa"
echo "[5/5] Criando o atalho na Mesa..."
mkdir -p "$DESKTOP_DIR"
cp "$ROBO_DIR/scripts/robo-fotos-launcher.command" "$DESKTOP_DIR/$LAUNCHER_NOME"
chmod +x "$DESKTOP_DIR/$LAUNCHER_NOME"
echo "      OK — \"$LAUNCHER_NOME\" criado na Mesa"

echo ""
echo "=== Pronto! ==="
echo "De agora em diante é só dar duplo-clique em \"Robô de Fotos\" na sua Mesa."
echo "Na primeira vez ele pede o token — o LEIA-ME-MAC.txt mostra onde pegar."
echo ""
```

- [ ] **Step 4: Rodar e ver passar**

Run: `bash scripts/robo-mac.test.sh`
Expected: todos PASS (L1–L5, I1–I5; I4/I5 podem sair como SKIP conforme o ambiente), `0 falhas`, exit 0.

- [ ] **Step 5: shellcheck**

Run: `npx --yes shellcheck scripts/instalar-robo-mac.sh scripts/robo-mac.test.sh`
Expected: sem saída (exit 0). Corrigir apontamentos se houver e re-rodar Step 4.

- [ ] **Step 6: Commit**

```bash
git add scripts/instalar-robo-mac.sh scripts/robo-mac.test.sh
git commit -m "feat(robo-mac): instalador de uma linha (curl | bash -c) para macOS"
```

---

### Task 3: `LEIA-ME-MAC.txt` + nota no ROBO-IMAGENS.md + verificação final

**Files:**
- Create: `LEIA-ME-MAC.txt` (raiz do repo, ao lado do `iniciar-robo-fotos.cmd`)
- Modify: `ROBO-IMAGENS.md` (inserir 1 nota logo após o título da seção `## 3. Pré-requisitos (cada pessoa, no PC dela)`)

**Interfaces:**
- Consumes: a URL do instalador (Global Constraints) — é a "linha mágica" dentro do txt.
- Produces: o artefato distribuído no zip para usuários Mac. Nenhum código depende dele.

- [ ] **Step 1: Criar o LEIA-ME-MAC.txt**

Criar `LEIA-ME-MAC.txt` (UTF-8) com exatamente:

```text
================================================================
  ROBÔ DE FOTOS (AUTOMATRUTH) — GUIA PARA MAC
================================================================

Este guia é SÓ para quem usa Mac.
(No Windows: dê duplo-clique no arquivo "iniciar-robo-fotos.cmd".)

O robô gera as fotos 1 (fundo branco) e 4 (ambientada) dos produtos
no seu computador, sem custo, usando o Codex. As imagens 2 e 3 saem
sozinhas no servidor — você não precisa fazer nada para elas.

----------------------------------------------------------------
 PARTE 1 — INSTALAR (só na primeira vez)
----------------------------------------------------------------

1) Abra o Terminal:
   - Aperte Command (⌘) + Espaço, digite: Terminal
   - Aperte Enter. Vai abrir uma janela de texto.

2) Copie a linha abaixo (selecione a linha INTEIRA e aperte ⌘C):

/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh)"

3) Cole no Terminal (⌘V) e aperte Enter.

4) Siga o que aparecer na tela. Situações possíveis:

   - "Falta instalar o Node.js": o site nodejs.org abre sozinho.
     Baixe (botão verde), instale (Continuar > Instalar) e depois
     REPITA os passos 2 e 3 deste guia.

   - O Mac pedir sua SENHA (a mesma de ligar o computador):
     digite e aperte Enter. A senha NÃO aparece enquanto digita —
     é normal, pode digitar.

   - O navegador abrir pedindo login: entre com a conta ChatGPT
     do trabalho e volte para o Terminal.

   - O Mac perguntar se o Terminal pode acessar a pasta Mesa
     (Desktop): clique em "Permitir" / "OK".

5) Quando aparecer "=== Pronto! ===", acabou. Vai existir um ícone
   chamado "Robô de Fotos" na sua Mesa (Desktop).

----------------------------------------------------------------
 PARTE 2 — USAR NO DIA A DIA
----------------------------------------------------------------

1) Dê dois cliques no ícone "Robô de Fotos" da Mesa.
   (Na primeira abertura o Mac pode pedir confirmações — aceite.)

2) SÓ NA PRIMEIRA VEZ ele pede um token:
   - No navegador, faça login no app e ABRA O PROJETO desejado.
   - Acesse:
     https://automatruth-automatruth.wflubn.easypanel.host/api/images/robot-token
   - Confira se o "projectName" é o projeto certo, copie SÓ o
     valor do campo "token", cole na janela do robô e Enter.

3) Deixe a janela aberta (pode minimizar). Cada produto que você
   confirmar na curadoria terá as fotos 1 e 4 geradas sozinhas.

4) Para PARAR o robô: feche a janela.

----------------------------------------------------------------
 PROBLEMAS COMUNS
----------------------------------------------------------------

- "Token do robo invalido": o token venceu (dura 30 dias) ou é de
  outro projeto. No Terminal, rode:
      rm ~/.automatruth-robo/.robot-token
  e abra o robô de novo — ele pede um token novo.

- "nenhum PNG novo encontrado": o Codex deslogou. No Terminal:
      codex login
  e abra o robô de novo.

- "0 produto(s) pendente(s)": nenhum produto confirmado na
  curadoria (com anúncio vinculado + foto). Confirme um e aguarde.

- O ícone sumiu / algo quebrou: repita a PARTE 1 (pode rodar
  quantas vezes quiser — ela conserta e atualiza a instalação).

Dúvidas: mande um print da tela para o suporte.
================================================================
```

- [ ] **Step 2: Nota no ROBO-IMAGENS.md**

Em `ROBO-IMAGENS.md`, logo após a linha `## 3. Pré-requisitos (cada pessoa, no PC dela)`, inserir:

```markdown

> **Mac:** existe um caminho sem Terminal no dia a dia — siga o **`LEIA-ME-MAC.txt`**
> (instalador de uma linha que cria o atalho "Robô de Fotos" na Mesa). Os passos
> manuais abaixo continuam valendo como alternativa/depuração.
```

- [ ] **Step 3: Verificação final completa**

Run: `bash scripts/robo-mac.test.sh && bash -n scripts/instalar-robo-mac.sh && bash -n scripts/robo-fotos-launcher.command && npx --yes shellcheck scripts/instalar-robo-mac.sh scripts/robo-fotos-launcher.command scripts/robo-mac.test.sh`
Expected: suite com `0 falhas`, shellcheck sem saída, exit 0.

Conferir também que a linha do LEIA-ME bate com a URL real: `grep -c "raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh" LEIA-ME-MAC.txt` → Expected: `1`.

- [ ] **Step 4: Commit**

```bash
git add LEIA-ME-MAC.txt ROBO-IMAGENS.md
git commit -m "docs(robo-mac): LEIA-ME-MAC com instalacao de uma linha + nota no guia geral"
```

---

## Pós-implementação (fora dos tasks — humanos no loop)

1. **Merge → main**: o instalador e a auto-atualização apontam para `main`; nada funciona de verdade até o branch ser mergeado (a URL raw devolve 404 antes disso). Testar a linha real só APÓS o merge.
2. **QA manual num Mac real (obrigatório antes de anunciar)** — roteiro = o próprio LEIA-ME-MAC.txt:
   - Mac "zerado": sem Node → instalar pelo aviso → repetir linha → `codex login` → gerar 1 imagem real.
   - Mac de quem já usa o jeito antigo: linha única → duplo-clique → gerar.
   - Token errado/vencido: mensagem e recuperação via `rm ~/.automatruth-robo/.robot-token`.
3. **Atualizar o zip distribuído** incluindo o `LEIA-ME-MAC.txt` e avisar o pessoal de Mac.
