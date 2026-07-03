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
    echo "if [ \"\${1:-}\" = \"-p\" ]; then echo 22; exit 0; fi"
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

echo ""
echo "$TESTES testes, $FALHAS falhas"
[ "$FALHAS" -eq 0 ]
