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

# UM ARQUIVO POR PROJETO. O launcher se identifica pelo PROPRIO NOME: duplique
# este arquivo na Mesa e renomeie ("Robô de Fotos - Pijama.command", "Robô de
# Fotos - Mecânica.command") e cada copia vira um robo independente, com o seu
# token. Antes havia um token unico em $ROBO_DIR/.robot-token, entao abrir o
# segundo projeto sobrescrevia o do primeiro e nao dava pra deixar os dois
# abertos. Os SCRIPTS continuam compartilhados (um download, uma atualizacao).
# O nome padrao ("Robô de Fotos") segue no arquivo antigo: quem ja usa o robo
# nao precisa colar o token de novo.
NOME_ARQ="$(basename "$0")"
NOME_ARQ="${NOME_ARQ%.command}"
PERFIL="$(printf '%s' "$NOME_ARQ" \
  | tr '[:upper:]' '[:lower:]' \
  | sed 's/rob.* de fotos//; s/robo-fotos-launcher//' \
  | tr -cs 'a-z0-9' '-' \
  | sed 's/^-*//; s/-*$//')"
if [ -n "${AUTOMATRUTH_PERFIL:-}" ]; then PERFIL="$AUTOMATRUTH_PERFIL"; fi
if [ -n "$PERFIL" ]; then
  TOKENFILE="$ROBO_DIR/tokens/$PERFIL.token"
  mkdir -p "$ROBO_DIR/tokens"
else
  TOKENFILE="$ROBO_DIR/.robot-token"   # compat: instalacao antiga
fi

# .command aberto por duplo-clique não carrega o PATH do shell interativo
# (brew/nvm) — garante os locais comuns de node/codex.
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"

pausar_e_sair() { # segura a janela aberta para a pessoa ler (menos nos testes)
  if [ -z "${AUTOMATRUTH_NO_PAUSE:-}" ]; then
    read -r -p "Tecle Enter para fechar... " _
  fi
  exit "${1:-0}"
}

echo ""
if [ -n "$PERFIL" ]; then
  echo "=== Robô de Fotos (AUTOMATRUTH) — projeto: $PERFIL ==="
  echo "(este robô tem token próprio; dá para deixar vários abertos ao mesmo tempo)"
else
  echo "=== Robô de Fotos (AUTOMATRUTH) ==="
fi
echo ""

# --- 1. Token ---------------------------------------------------------------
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

# --- 2. Auto-atualização dos scripts (falhar NÃO bloqueia) -----------------
# Baixa do PRÓPRIO app (não do GitHub): o repo é privado e codeload/raw devolvem
# 404, o que fazia esta função falhar sempre e o robô rodar prompt velho em
# silêncio. O app serve os scripts que estão na imagem publicada.
PACK_URL="${AUTOMATRUTH_PACK_URL:-$BASEURL/api/images/robot-scripts?token=$TOKEN}"

atualizar_scripts() {
  local tmp extraido
  tmp="$(mktemp -d)" || return 1
  curl -fsSL --max-time 30 "$PACK_URL" -o "$tmp/pack.zip" || { rm -rf "$tmp"; return 1; }
  unzip -q -o "$tmp/pack.zip" -d "$tmp" || { rm -rf "$tmp"; return 1; }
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
  echo "(Não consegui atualizar agora — usando a versão que já está no seu Mac.)"
  echo " Se as fotos saírem com o padrão antigo, avise o suporte."
fi

if [ ! -f "$ROBO_DIR/scripts/codex-image-robot.mjs" ]; then
  echo ""
  echo "[ERRO] Não encontrei os arquivos do robô em $ROBO_DIR."
  echo "Rode a linha de instalação de novo (está no LEIA-ME-MAC.txt)."
  pausar_e_sair 1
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
echo "  rm \"$TOKENFILE\""
pausar_e_sair 0
