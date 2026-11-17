#!/bin/bash
# ===========================================================================
#  Instalador do Robô de Fotos (AUTOMATRUTH) para macOS.
#  Uso (a linha está no LEIA-ME-MAC.txt):
#    AUTOMATRUTH_TOKEN="<token>" /bin/bash -c "$(curl -fsSL "<app>/api/images/robot-installer?token=<token>")"
#  Idempotente: rodar de novo atualiza tudo (também é o jeito de atualizar).
# ===========================================================================
set -euo pipefail

BASEURL="${AUTOMATRUTH_BASE_URL:-https://automatruth-automatruth.wflubn.easypanel.host}"
# Pacote dos scripts vem do PRÓPRIO app, não do GitHub: o repo é privado e
# codeload/raw.githubusercontent devolvem 404 (foi o que quebrou a instalação).
PACK_URL="${AUTOMATRUTH_PACK_URL:-$BASEURL/api/images/robot-scripts?token=${AUTOMATRUTH_TOKEN:-}}"
ROBO_DIR="${AUTOMATRUTH_ROBO_DIR:-$HOME/.automatruth-robo}"
DESKTOP_DIR="${AUTOMATRUTH_DESKTOP_DIR:-$HOME/Desktop}"
# AUTOMATRUTH_PERFIL nomeia o atalho por projeto ("Robô de Fotos - Pijama.command")
# e da a ele um token proprio, pra dar pra deixar VARIOS robos abertos ao mesmo
# tempo. Sem perfil, mantem o atalho e o token de sempre (instalacao existente
# nao muda). O launcher deriva o perfil do proprio nome do arquivo, entao
# duplicar e renomear o atalho na Mesa tem o mesmo efeito.
PERFIL_NOME="$(printf '%s' "${AUTOMATRUTH_PERFIL:-}" | sed 's/^ *//; s/ *$//')"
if [ -n "$PERFIL_NOME" ]; then
  LAUNCHER_NOME="Robô de Fotos - $PERFIL_NOME.command"
else
  LAUNCHER_NOME="Robô de Fotos.command"
fi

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
if ! curl -fsSL --max-time 120 "$PACK_URL" -o "$TMP/pack.zip"; then
  echo "[ERRO] Não consegui baixar os scripts do robô."
  echo "Baixe o robô de novo no app (painel \"Robô de imagens\") e use a linha"
  echo "de instalação do LEIA-ME-MAC.txt novo - a antiga tem token vencido."
  exit 1
fi
unzip -q -o "$TMP/pack.zip" -d "$TMP"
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

# Token embutido (zip baixado do app): grava direto — o robô não pede token.
PASSO="gravar o token do projeto"
TOKEN_EMBUTIDO="$(printf '%s' "${AUTOMATRUTH_TOKEN:-}" | tr -d '[:space:]')"
if [ -n "$TOKEN_EMBUTIDO" ]; then
  # Mesma normalizacao do launcher (perfil derivado do nome do atalho).
  PERFIL_SLUG="$(printf '%s' "$PERFIL_NOME" \
    | tr '[:upper:]' '[:lower:]' \
    | tr -cs 'a-z0-9' '-' \
    | sed 's/^-*//; s/-*$//')"
  if [ -n "$PERFIL_SLUG" ]; then
    mkdir -p "$ROBO_DIR/tokens"
    printf '%s' "$TOKEN_EMBUTIDO" > "$ROBO_DIR/tokens/$PERFIL_SLUG.token"
  else
    printf '%s' "$TOKEN_EMBUTIDO" > "$ROBO_DIR/.robot-token"
  fi
  echo "      Token do projeto gravado — o robô não vai pedir token."
fi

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
  NPM_SAIDA=""
  if ! NPM_SAIDA="$(npm install -g @openai/codex 2>&1)"; then
    if echo "$NPM_SAIDA" | grep -qiE "EACCES|permission denied"; then
      echo ""
      echo "  A instalação precisa de permissão de administrador."
      echo "  O Mac vai pedir a SUA SENHA (a mesma de ligar o computador)."
      echo "  A senha NÃO APARECE enquanto você digita — é normal. Digite e Enter."
      sudo npm install -g @openai/codex
    else
      echo ""
      echo "[ERRO] Não consegui instalar o Codex."
      echo "Verifique sua conexão com a internet e rode a linha de instalação de novo."
      echo ""
      echo "Detalhes técnicos (para o suporte):"
      echo "$NPM_SAIDA"
      exit 1
    fi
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

# Projetos Móveis informam a conta exigida; os conjuntos existentes mantêm
# o login escolhido pelo operador.
if [ -n "${AUTOMATRUTH_REQUIRED_CODEX_EMAIL:-}" ]; then
  PASSO="verificar a conta autorizada do Codex"
  CODEX_EMAIL="$(CODEX_AUTH_DIR="${CODEX_HOME:-$HOME/.codex}" node -e 'try { const fs=require("fs"); const auth=JSON.parse(fs.readFileSync(process.env.CODEX_AUTH_DIR+"/auth.json","utf8")); const token=auth?.tokens?.id_token; if (!token) process.exit(0); const claims=JSON.parse(Buffer.from(token.split(".")[1]||"","base64url").toString("utf8")); process.stdout.write(String(claims.email||"").trim().toLowerCase()); } catch {}')"
  if [ "$CODEX_EMAIL" != "$AUTOMATRUTH_REQUIRED_CODEX_EMAIL" ]; then
    echo "[ERRO] Este projeto requer a conta Codex $AUTOMATRUTH_REQUIRED_CODEX_EMAIL."
    echo "      Conta encontrada: ${CODEX_EMAIL:-nenhuma}. Faça login na conta autorizada."
    exit 1
  fi
fi

# --- 5. Atalho na Mesa -----------------------------------------------------------------
PASSO="criar o atalho na Mesa"
echo "[5/5] Criando o atalho na Mesa..."
mkdir -p "$DESKTOP_DIR"
# O duplo-clique não herda o ambiente do instalador. Guarda a origem e a
# pasta escolhidas para não voltar à produção depois de instalar pelo localhost.
{
  head -n 1 "$ROBO_DIR/scripts/robo-fotos-launcher.command"
  printf 'export AUTOMATRUTH_BASE_URL=%q\n' "$BASEURL"
  printf 'export AUTOMATRUTH_ROBO_DIR=%q\n' "$ROBO_DIR"
  tail -n +2 "$ROBO_DIR/scripts/robo-fotos-launcher.command"
} > "$DESKTOP_DIR/$LAUNCHER_NOME"
chmod +x "$DESKTOP_DIR/$LAUNCHER_NOME"
echo "      OK — \"$LAUNCHER_NOME\" criado na Mesa"

echo ""
echo "=== Pronto! ==="
echo "De agora em diante é só dar duplo-clique em \"Robô de Fotos\" na sua Mesa."
if [ -n "$TOKEN_EMBUTIDO" ]; then
  echo "O token já está configurado — não precisa digitar nada."
else
  echo "Na primeira vez ele pede o token — o LEIA-ME-MAC.txt mostra onde pegar."
fi
echo ""
