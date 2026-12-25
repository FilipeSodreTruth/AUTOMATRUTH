// Builders (puros, testaveis) do pacote "Robo de Fotos" que o app entrega pronto.
// No Padrão, o robo gera as fotografias 1/4 via Codex e os cards 2/3 saem no
// servidor. Em Móveis, os seis slots são Codex. A fila decide os slots. O zip
// traz os scripts + um .cmd de DUPLO-CLIQUE (sem terminal, sem digitar, sem git).

// Arquivos que o robo precisa em runtime (dentro da pasta scripts/ do repo).
// Os 3 .mjs sao o codigo; os 3 .md sao a base de conhecimento que image-prompt.mjs
// le via readKnowledge (sem eles o prompt degrada — entao vao juntos).
export const ROBOT_RUNTIME_FILES = [
  "codex-image-robot.mjs",
  "codex-image-lib.mjs",
  "abrir-robo.mjs",
  "image-prompt.mjs",
  "image-edit-context.mjs",
  "furniture-image-set.mjs",
  "furniture-image-runtime.mjs",
  "modelos-json.md",
  "base-conhecimento-resumo.md",
  "arquivo-6-copy-visual.md",
] as const;

const CRLF = "\r\n";
const lines = (xs: string[]) => xs.join(CRLF) + CRLF; // .cmd no Windows: CRLF

const LF = "\n";
const linesLf = (xs: string[]) => xs.join(LF) + LF; // guia do Mac: LF puro

// O arquivo do Mac leva a configuração junto com os scripts baixados, assim
// como iniciar.cmd. Não depende de instalação anterior nem do nome do atalho.
export function buildLauncherMac(opts: { baseUrl: string; token: string }): string {
  const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
  return linesLf([
    '#!/bin/bash',
    'export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"',
    'cd "$(dirname "$0")" || exit 1',
    `export ROBOT_BASE_URL=${quote(opts.baseUrl)}`,
    `export ROBOT_TOKEN=${quote(opts.token)}`,
    'if ! command -v node >/dev/null 2>&1; then',
    '  echo "Instale o Node.js em https://nodejs.org e abra este arquivo novamente."',
    '  if [ -z "${AUTOMATRUTH_NO_PAUSE:-}" ]; then read -r -p "Tecle Enter para fechar... " _; fi',
    '  exit 1',
    'fi',
    'echo "Robô de fotos — projeto e acesso já configurados."',
    'echo "Deixe esta janela aberta enquanto as imagens são geradas."',
    'if [ "${1:-}" = "--dry" ]; then',
    '  node scripts/abrir-robo.mjs --roles photographic "$@"',
    'else',
    '  node scripts/abrir-robo.mjs --roles photographic --watch "$@"',
    'fi',
    'result=$?',
    'if [ -z "${AUTOMATRUTH_NO_PAUSE:-}" ]; then read -r -p "Tecle Enter para fechar... " _; fi',
    'exit "$result"',
  ]);
}

// iniciar.cmd do ZIP: base-url + token JA embutidos. Roda so as fotograficas (1/4)
// em modo vigia. O operador so da duplo-clique.
export function buildLauncherCmd(opts: { baseUrl: string; token: string }): string {
  return lines([
    "@echo off",
    "chcp 65001 >nul",
    "title Robo de Fotos (AUTOMATRUTH)",
    'cd /d "%~dp0"',
    "echo ============================================",
    "echo    ROBO DE FOTOS - imagens 1 e 4 (sem custo)",
    "echo ============================================",
    "echo.",
    "where node >nul 2>nul",
    "if errorlevel 1 (",
    "  echo [ERRO] Node.js nao encontrado.",
    "  echo Instale o Node.js em https://nodejs.org e abra este arquivo de novo.",
    "  echo.",
    "  pause",
    "  exit /b 1",
    ")",
    "echo As fotos serao geradas no seu PC pelo Codex, sem custo.",
    "echo Deixe esta janela aberta (pode minimizar). Para parar, feche a janela.",
    "echo.",
    `node scripts\\abrir-robo.mjs --base-url ${opts.baseUrl} --token ${opts.token} --roles photographic --watch`,
    "echo.",
    "echo O robo parou. Se deu erro de token expirado, baixe o robo de novo no app.",
    "pause",
  ]);
}

// iniciar-com-o-windows.cmd: cria um atalho na pasta Inicializar do Windows, pra o
// robo abrir sozinho quando o PC liga. Roda uma vez.
export function buildStartupCmd(): string {
  return lines([
    "@echo off",
    "chcp 65001 >nul",
    'cd /d "%~dp0"',
    "echo Configurando o robo para iniciar junto com o Windows...",
    `powershell -NoProfile -Command "$ws=New-Object -ComObject WScript.Shell; $lnk=$ws.CreateShortcut([Environment]::GetFolderPath('Startup')+'\\Robo de Fotos.lnk'); $lnk.TargetPath=(Join-Path '%~dp0' 'iniciar.cmd'); $lnk.WorkingDirectory='%~dp0'; $lnk.Save()"`,
    "echo Pronto! O Robo de Fotos vai abrir sozinho quando voce ligar o PC.",
    "echo Para desfazer: tecle Win+R, digite shell:startup e apague 'Robo de Fotos'.",
    "pause",
  ]);
}

// LEIA-ME.txt: instrucoes em PT, simples, para o operador leigo.
export function buildReadme(opts: { projectName: string; imageSet?: string }): string {
  return lines([
    "ROBO DE FOTOS - AUTOMATRUTH",
    `Projeto: ${opts.projectName}`,
    'USA MAC? Abra o arquivo "LEIA-ME-MAC.txt" deste mesmo zip.',
    "",
    "O QUE E:",
    ...(opts.imageSet === "moveis" ? [
      "Este robo gera as seis imagens de Móveis usando o Codex, sem geração paga no servidor.",
      "A ambientada aguarda a capa e mantém a mesma câmera, tamanho e posição do móvel.",
      "Use a conta Codex contas.truthcommerce@gmail.com. Aprove ou descarte as fotos no app.",
    ] : [
      "Este robo gera no SEU PC as imagens 1 (fundo branco) e 4 (ambientada), SEM custo,",
      "usando o Codex. Os cards 2 (especificacoes) e 3 (avaliacoes) sao gerados",
      "automaticamente no servidor - voce nao precisa fazer nada pra eles.",
    ]),
    "",
    "PRIMEIRA VEZ (so uma vez, no seu PC):",
    "1) Instale o Node.js: https://nodejs.org (botao verde, versao LTS).",
    "2) Instale e logue o Codex na sua conta ChatGPT/Codex (no terminal: codex login).",
    "",
    "PARA USAR (sempre):",
    '3) De DOIS CLIQUES no arquivo "iniciar.cmd".',
    "   Abre uma janela preta que fica gerando as fotos. Pode minimizar.",
    "   Para parar, e so fechar a janela.",
    "",
    "OPCIONAL - abrir junto com o Windows:",
    '4) De dois cliques em "iniciar-com-o-windows.cmd" (uma vez so).',
    "",
    "TOKEN EXPIROU (depois de ~90 dias)?",
    'Baixe o robo de novo no app, no painel "Robo de imagens", e troque a pasta.',
  ]);
}

// LEIA-ME-MAC.txt do ZIP: guia leigo para macOS com o token JA embutido na linha
// de instalacao (paridade com o iniciar.cmd do Windows). LF puro: a pessoa copia
// a linha no TextEdit e cola no Terminal sem risco de \r ir junto.
export function buildReadmeMac(opts: { projectName: string; token: string; baseUrl: string; imageSet?: string }): string {
  // Instalador servido pelo PROPRIO app: raw.githubusercontent da 404 em repo
  // privado (era o erro "curl: (56) ... 404" na instalacao do Mac).
  const url = new URL("/api/images/robot-installer", opts.baseUrl);
  url.searchParams.set("token", opts.token);
  const quote = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";
  const linha = [
    '(tmp=$(mktemp) || exit 1',
    "trap 'rm -f \"$tmp\"' EXIT",
    `http_code=$(curl -sS --max-time 60 -o "$tmp" -w '%{http_code}' ${quote(url.href)}) || { echo "Falha de conexão. Confira a internet e tente novamente."; exit 1; }`,
    'case "$http_code" in 401|403) echo "Acesso recusado. Baixe um ZIP novo no projeto e copie a linha do TXT novo."; exit 1;; 200) ;; *) echo "Falha ao baixar o instalador (HTTP $http_code)."; exit 1;; esac',
    // Aspas SIMPLES no shebang: no Terminal do Mac (zsh interativo) "!" entre
    // aspas duplas e expansao de historico - a linha morria com
    // "zsh: event not found: /bin/bash" antes de rodar (2026-12-01).
    "head -n 1 \"$tmp\" | grep -qx '#!/bin/bash' || { echo \"Resposta inválida do servidor. Instalação interrompida.\"; exit 1; }",
    `AUTOMATRUTH_TOKEN=${quote(opts.token)} /bin/bash "$tmp")`,
  ].join("; ");

  return linesLf([
    "ROBO DE FOTOS - AUTOMATRUTH (GUIA PARA MAC)",
    `Projeto: ${opts.projectName}`,
    "",
    "Este guia e SO para quem usa Mac.",
    '(No Windows: use o "iniciar.cmd" deste mesmo zip.)',
    "",
    "PARA USAR O PACOTE BAIXADO:",
    'Extraia o ZIP e dê dois cliques em "iniciar.command".',
    'Mantenha esse arquivo junto da pasta "scripts". O acesso JA VEM EMBUTIDO.',
    'Se o Node.js e o Codex já estão instalados, o robô abre diretamente.',
    'O instalador abaixo é opcional e cria um atalho na Mesa.',
    "",
    "O QUE E:",
    ...(opts.imageSet === "moveis" ? [
      "O robô gera as seis imagens de Móveis no Codex, sem geração paga no servidor.",
      "A ambientada aguarda a capa e mantém a mesma câmera, tamanho e posição do móvel.",
      "Entre no Codex com contas.truthcommerce@gmail.com. Aprove ou descarte as fotos no app.",
    ] : [
      "O robo gera no SEU Mac as imagens 1 (fundo branco) e 4 (ambientada), sem",
      "custo, usando o Codex. Os cards 2 e 3 saem sozinhos no servidor.",
    ]),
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
