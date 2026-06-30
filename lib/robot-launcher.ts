// Builders (puros, testaveis) do pacote "Robo de Fotos" que o app entrega pronto.
// O robo gera no PC do operador as imagens fotograficas 1 (fundo branco) e 4
// (ambientada) via Codex, SEM custo; os cards 2/3 saem no servidor (OpenAI). O zip
// traz os scripts + um .cmd de DUPLO-CLIQUE (sem terminal, sem digitar, sem git).

// Arquivos que o robo precisa em runtime (dentro da pasta scripts/ do repo).
// Os 3 .mjs sao o codigo; os 3 .md sao a base de conhecimento que image-prompt.mjs
// le via readKnowledge (sem eles o prompt degrada — entao vao juntos).
export const ROBOT_RUNTIME_FILES = [
  "codex-image-robot.mjs",
  "codex-image-lib.mjs",
  "image-prompt.mjs",
  "modelos-json.md",
  "base-conhecimento-resumo.md",
  "arquivo-6-copy-visual.md",
] as const;

const CRLF = "\r\n";
const lines = (xs: string[]) => xs.join(CRLF) + CRLF; // .cmd no Windows: CRLF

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
    `node scripts\\codex-image-robot.mjs --base-url ${opts.baseUrl} --token ${opts.token} --roles photographic --watch`,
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
export function buildReadme(opts: { projectName: string }): string {
  return lines([
    "ROBO DE FOTOS - AUTOMATRUTH",
    `Projeto: ${opts.projectName}`,
    "",
    "O QUE E:",
    "Este robo gera no SEU PC as imagens 1 (fundo branco) e 4 (ambientada), SEM custo,",
    "usando o Codex. Os cards 2 (especificacoes) e 3 (avaliacoes) sao gerados",
    "automaticamente no servidor - voce nao precisa fazer nada pra eles.",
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
