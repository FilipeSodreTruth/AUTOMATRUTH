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
