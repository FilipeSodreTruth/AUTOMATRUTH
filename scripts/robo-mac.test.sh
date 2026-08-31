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

# Sandbox: HOME falso, stubs de node/codex/open e zip fixture no formato que
# /api/images/robot-scripts serve (uma raiz qualquer contendo scripts/).
nova_sandbox() {
  SB="$(mktemp -d)"
  mkdir -p "$SB/bin" "$SB/home/Desktop" "$SB/robo"

  mkdir -p "$SB/fix/AUTOMATRUTH-main/scripts"
  cp "$RAIZ/scripts/robo-fotos-launcher.command" "$SB/fix/AUTOMATRUTH-main/scripts/"
  echo "// robo fixture v2" > "$SB/fix/AUTOMATRUTH-main/scripts/codex-image-robot.mjs"
  (cd "$SB/fix" && zip -q -r "$SB/pack.zip" AUTOMATRUTH-main)
  TARBALL_OK="$(url_arquivo "$SB/pack.zip")"
  TARBALL_RUIM="file:///caminho/que/nao/existe.zip"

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

roda_launcher() { # roda_launcher <pack-url>   (stdin do chamador é repassado)
  AUTOMATRUTH_NO_PAUSE=1 \
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_PACK_URL="$1" \
  PATH="$SB/bin:$PATH" \
    bash "$RAIZ/scripts/robo-fotos-launcher.command" > "$SB/saida.txt" 2>&1
}

roda_launcher_nomeado() { # roda_launcher_nomeado <nome-do-arquivo> <pack-url>
  cp "$RAIZ/scripts/robo-fotos-launcher.command" "$SB/home/Desktop/$1"
  chmod +x "$SB/home/Desktop/$1"
  AUTOMATRUTH_NO_PAUSE=1 \
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_PACK_URL="$2" \
  PATH="$SB/bin:$PATH" \
    bash "$SB/home/Desktop/$1" > "$SB/saida.txt" 2>&1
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
verifica "L2 avisa que usou versao local" grep -q "usando a vers" "$SB/saida.txt"
rm -rf "$SB"

# L3: token já salvo — não pede de novo
nova_sandbox
mkdir -p "$SB/robo/scripts"
cp "$SB/fix/AUTOMATRUTH-main/scripts/codex-image-robot.mjs" "$SB/robo/scripts/"
printf '%s' "tok-velho" > "$SB/robo/.robot-token"
roda_launcher "$TARBALL_RUIM" < /dev/null
verifica "L3 usa o token salvo" grep -q -- "--token tok-velho" "$SB/node.log"

# L3b: UM ARQUIVO POR PROJETO. Antes havia um token unico, entao abrir o segundo
# projeto sobrescrevia o do primeiro e nao dava pra deixar os dois abertos.
nova_sandbox
mkdir -p "$SB/robo/scripts"
cp "$SB/fix/AUTOMATRUTH-main/scripts/codex-image-robot.mjs" "$SB/robo/scripts/"
echo "  tok-pijama " | roda_launcher_nomeado "Robô de Fotos - Pijama.command" "$TARBALL_RUIM"
verifica "L3b token do perfil em tokens/<perfil>.token" test "$(cat "$SB/robo/tokens/pijama.token")" = "tok-pijama"
verifica "L3b nao escreve no token compartilhado"       test ! -f "$SB/robo/.robot-token"
verifica "L3b mostra o projeto no cabecalho"            grep -q "projeto: pijama" "$SB/saida.txt"

# L3c: dois atalhos com nomes diferentes = dois tokens, nenhum sobrescreve o outro.
echo " tok-mecanica " | roda_launcher_nomeado "Robô de Fotos - Mecanica Forte.command" "$TARBALL_RUIM"
verifica "L3c segundo projeto tem token proprio" test "$(cat "$SB/robo/tokens/mecanica-forte.token")" = "tok-mecanica"
verifica "L3c token do primeiro segue intacto"   test "$(cat "$SB/robo/tokens/pijama.token")" = "tok-pijama"
verifica "L3c robo subiu com o token do segundo" grep -q -- "--token tok-mecanica" "$SB/node.log"

# L3d: cada atalho reusa o SEU token, sem pedir de novo (stdin vazio de proposito).
roda_launcher_nomeado "Robô de Fotos - Pijama.command" "$TARBALL_RUIM" < /dev/null
verifica "L3d reusa o token daquele projeto" grep -q -- "--token tok-pijama" "$SB/node.log"

# L3e: o nome padrao continua no arquivo de token antigo - quem ja usa o robo
# nao precisa colar o token de novo depois de atualizar.
nova_sandbox
mkdir -p "$SB/robo/scripts"
cp "$SB/fix/AUTOMATRUTH-main/scripts/codex-image-robot.mjs" "$SB/robo/scripts/"
echo "tok-antigo" > "$SB/robo/.robot-token"
roda_launcher_nomeado "Robô de Fotos.command" "$TARBALL_RUIM" < /dev/null
verifica "L3e nome padrao usa o token de sempre" grep -q -- "--token tok-antigo" "$SB/node.log"
verifica "L3e nao cria pasta de perfis a toa"    test ! -d "$SB/robo/tokens"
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
# (com token ja gravado: o token e lido ANTES do download, que agora vai no app)
nova_sandbox
printf 'tok-abc' > "$SB/robo/.robot-token"
roda_launcher "$TARBALL_RUIM" < /dev/null
RC=$?
verifica "L5 sai com codigo de erro" test "$RC" -ne 0
verifica "L5 manda rodar a instalacao" grep -qi "instala" "$SB/saida.txt"
rm -rf "$SB"

roda_instalador() { # usa $SB e $TARBALL_OK correntes
  AUTOMATRUTH_PERMITIR_NAO_MAC=1 \
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_DESKTOP_DIR="$SB/home/Desktop" \
  AUTOMATRUTH_PACK_URL="$TARBALL_OK" \
  HOME="$SB/home" \
  PATH="$SB/bin:$PATH" \
    bash "$RAIZ/scripts/instalar-robo-mac.sh" > "$SB/saida.txt" 2>&1
}

echo ""
echo "== Instalador =="

# I0: o atalho JA VEM NOMEADO pelo projeto. A rota robot-installer injeta
# AUTOMATRUTH_PERFIL a partir do token (que diz qual projeto e), entao o usuario
# nao precisa duplicar e renomear o atalho na mao.
nova_sandbox
INSTALADOR_INJETADO="$SB/instalar-injetado.sh"
{ head -n 1 "$RAIZ/scripts/instalar-robo-mac.sh"
  printf 'if [ -z "${AUTOMATRUTH_PERFIL:-}" ]; then AUTOMATRUTH_PERFIL=%s; fi\n' "'Shop do Pijama'"
  tail -n +2 "$RAIZ/scripts/instalar-robo-mac.sh"
} > "$INSTALADOR_INJETADO"
verifica "I0 script injetado tem sintaxe valida" bash -n "$INSTALADOR_INJETADO"
AUTOMATRUTH_TOKEN="tok-pijama" \
AUTOMATRUTH_PERMITIR_NAO_MAC=1 \
AUTOMATRUTH_ROBO_DIR="$SB/robo" \
AUTOMATRUTH_DESKTOP_DIR="$SB/home/Desktop" \
AUTOMATRUTH_PACK_URL="$TARBALL_OK" \
PATH="$SB/bin:$PATH" \
  bash "$INSTALADOR_INJETADO" > "$SB/saida.txt" 2>&1
verifica "I0 atalho na Mesa ja vem com o nome do projeto" test -f "$SB/home/Desktop/Robô de Fotos - Shop do Pijama.command"
verifica "I0 token gravado no arquivo do perfil"          test "$(cat "$SB/robo/tokens/shop-do-pijama.token")" = "tok-pijama"
verifica "I0 nao cria o atalho generico"                  test ! -f "$SB/home/Desktop/Robô de Fotos.command"
rm -rf "$SB"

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
verifica "I2 sem env orienta pegar token"        grep -q "LEIA-ME-MAC" "$SB/saida.txt"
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
  AUTOMATRUTH_PACK_URL="$TARBALL_OK" \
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
  AUTOMATRUTH_PACK_URL="$TARBALL_OK" \
  HOME="$SB/home" \
  PATH="$PATH_MIN" \
    bash "$RAIZ/scripts/instalar-robo-mac.sh" > "$SB/saida.txt" 2>&1
  RC=$?
  verifica "I5 sai com codigo de erro" test "$RC" -ne 0
  verifica "I5 aponta nodejs.org"      grep -q "nodejs.org" "$SB/saida.txt"
fi
rm -rf "$SB"

# I6a/I6b precisam que "codex" NÃO exista no PATH restrito (para cair no
# ramo de instalação via npm). Em máquinas de dev com o Codex real instalado
# globalmente isso pode não ser possível — nesse caso os testes são pulados,
# igual ao padrão já usado em I5 para o node.

# I6a: npm falha por erro de rede (nao EACCES) — nao tenta sudo, mensagem
#      amigavel e sai com erro
nova_sandbox
rm "$SB/bin/codex"
mkdir -p "$SB/home/.codex"
printf '{}' > "$SB/home/.codex/auth.json"
{ echo '#!/bin/bash'
  echo 'echo "npm ERR! network request failed" >&2'
  echo 'exit 1'
} > "$SB/bin/npm"
{ echo '#!/bin/bash'
  echo "echo \"sudo chamado: \$*\" >> \"$SB/sudo.log\""
  echo 'exit 0'
} > "$SB/bin/sudo"
chmod +x "$SB/bin/npm" "$SB/bin/sudo"
PATH_MIN="$SB/bin:/usr/bin:/bin"
if command -v cygpath >/dev/null 2>&1; then PATH_MIN="$PATH_MIN:/mingw64/bin"; fi
if PATH="$PATH_MIN" command -v codex >/dev/null 2>&1; then
  echo "  SKIP: I6a (codex ainda visivel com PATH restrito neste ambiente)"
else
  AUTOMATRUTH_PERMITIR_NAO_MAC=1 \
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_DESKTOP_DIR="$SB/home/Desktop" \
  AUTOMATRUTH_PACK_URL="$TARBALL_OK" \
  HOME="$SB/home" \
  PATH="$PATH_MIN" \
    bash "$RAIZ/scripts/instalar-robo-mac.sh" > "$SB/saida.txt" 2>&1
  RC=$?
  verifica "I6a sai com codigo de erro"         test "$RC" -ne 0
  verifica "I6a nao tenta sudo em erro de rede" test ! -f "$SB/sudo.log"
  verifica "I6a avisa sobre internet"           grep -qi "internet" "$SB/saida.txt"
fi
rm -rf "$SB"

# I6b: npm falha com EACCES — tenta de novo com sudo e conclui bem
nova_sandbox
rm "$SB/bin/codex"
mkdir -p "$SB/home/.codex"
printf '{}' > "$SB/home/.codex/auth.json"
{ echo '#!/bin/bash'
  echo 'echo "npm ERR! Error: EACCES: permission denied" >&2'
  echo 'exit 1'
} > "$SB/bin/npm"
{ echo '#!/bin/bash'
  echo "echo \"\$*\" >> \"$SB/sudo.log\""
  echo 'exit 0'
} > "$SB/bin/sudo"
chmod +x "$SB/bin/npm" "$SB/bin/sudo"
PATH_MIN="$SB/bin:/usr/bin:/bin"
if command -v cygpath >/dev/null 2>&1; then PATH_MIN="$PATH_MIN:/mingw64/bin"; fi
if PATH="$PATH_MIN" command -v codex >/dev/null 2>&1; then
  echo "  SKIP: I6b (codex ainda visivel com PATH restrito neste ambiente)"
else
  AUTOMATRUTH_PERMITIR_NAO_MAC=1 \
  AUTOMATRUTH_ROBO_DIR="$SB/robo" \
  AUTOMATRUTH_DESKTOP_DIR="$SB/home/Desktop" \
  AUTOMATRUTH_PACK_URL="$TARBALL_OK" \
  HOME="$SB/home" \
  PATH="$PATH_MIN" \
    bash "$RAIZ/scripts/instalar-robo-mac.sh" > "$SB/saida.txt" 2>&1
  RC=$?
  verifica "I6b tenta sudo apos EACCES" test -f "$SB/sudo.log"
  verifica "I6b sudo chama o npm"       grep -q "npm" "$SB/sudo.log"
  verifica "I6b termina sem erro"       test "$RC" -eq 0
fi
rm -rf "$SB"

# I7: AUTOMATRUTH_TOKEN embutido (zip do app) — grava com trim e sobrescreve
nova_sandbox
AUTOMATRUTH_TOKEN="  tok-zip  " roda_instalador
RC=$?
verifica "I7a instala sem erro com token na env" test "$RC" -eq 0
verifica "I7a token gravado com trim"            test "$(cat "$SB/robo/.robot-token")" = "tok-zip"
verifica "I7a mensagem final sem pedir token"    grep -q "digitar nada" "$SB/saida.txt"
printf '%s' "tok-antigo" > "$SB/robo/.robot-token"
AUTOMATRUTH_TOKEN="tok-novo" roda_instalador
verifica "I7b sobrescreve token antigo"          test "$(cat "$SB/robo/.robot-token")" = "tok-novo"
rm -rf "$SB"

echo ""
echo "$TESTES testes, $FALHAS falhas"
[ "$FALHAS" -eq 0 ]
