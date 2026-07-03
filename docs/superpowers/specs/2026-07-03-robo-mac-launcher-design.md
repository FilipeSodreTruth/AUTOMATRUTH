# Robô de fotos no Mac: instalador de uma linha + launcher `.command` — Design

- **Data:** 2026-07-03
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** o robô local que gera as imagens 1/4 (`scripts/codex-image-robot.mjs`) hoje só tem launcher de duplo-clique no Windows (`iniciar-robo-fotos.cmd`). Quem usa Mac precisa do fluxo técnico manual (Terminal + comando `node` completo), difícil para leigos. Criar o equivalente para macOS: **instalador de uma linha** + **atalho `Robô de Fotos.command` na Mesa** + **`LEIA-ME-MAC.txt`** com o passo a passo. Nada muda no fluxo Windows nem no robô em si.

## 1. Contexto e problema

O robô (`scripts/codex-image-robot.mjs`) **já é multiplataforma**: toda a lógica específica de plataforma (procurar `codex.exe`, dica de `CODEX_BIN`) está atrás de `process.platform === "win32"`; no macOS ele usa `codex` do PATH direto. O que falta é só a **porta de entrada para leigos**.

No Windows, o `iniciar-robo-fotos.cmd` resolve isso: duplo-clique, pede o token na primeira vez (guarda em `.robot-token`), checa Node e roda o robô com `--roles photographic --watch`.

No macOS, o equivalente natural (`.command`) esbarra em **duas travas do sistema** quando o arquivo chega "de fora" (zip, WhatsApp, Drive, e-mail, navegador):

1. **Quarentena (Gatekeeper):** apps "de internet" marcam o arquivo com `com.apple.quarantine`; a marca se propaga do zip para o conteúdo extraído. Duplo-clique num `.command` em quarentena → bloqueio ("desenvolvedor não identificado"); no macOS 15+ o desbloqueio exige Ajustes do Sistema → Privacidade e Segurança → "Abrir Mesmo Assim".
2. **Bit de execução:** permissão `+x` não sobrevive a download HTTP nem a zip criado no Windows. Mesmo sem quarentena, o Terminal recusa executar ("appropriate access privileges").

**Consequência central do design:** o `.command` **não pode ser distribuído** (zip, mensagem, download). Ele precisa **nascer no Mac da pessoa**, criado por um script que roda localmente — arquivos criados por `curl`/`bash`/`tar` não recebem quarentena, e o próprio script dá o `chmod +x`.

## 2. Decisões (do brainstorming)

- **Distribuição = o mesmo zip de sempre, para todos.** O zip que já circula (com `iniciar-robo-fotos.cmd` + `scripts/`) ganha um arquivo novo: `LEIA-ME-MAC.txt`. Windows segue idêntico (duplo-clique no `.cmd`); Mac abre o txt e segue o passo a passo. Um `.txt` é imune às duas travas (não é executável) — abre no TextEdit com duplo-clique, sem aviso, não importa por onde chegou.
- **Instalação = uma linha colada no Terminal, uma única vez.** A linha vem escrita dentro do `LEIA-ME-MAC.txt` (a pessoa copia de lá, não precisa receber por WhatsApp). Como a linha sempre baixa a versão mais recente do GitHub, o txt não precisa ser reenviado quando o instalador mudar.
- **Forma da linha: `/bin/bash -c "$(curl -fsSL <url>)"`** (padrão Homebrew), e **não** `curl | bash` — com pipe, o stdin fica ocupado e o script não consegue fazer perguntas interativas (`codex login`, senha do `sudo`).
- **Pré-requisitos: o instalador resolve o que dá sozinho** (opção 1 do brainstorming): Node ausente → instrui e abre `https://nodejs.org` (instalar Node exige admin; melhor o instalador oficial com GUI); Codex CLI ausente → `npm install -g @openai/codex` (com fallback `sudo` explicado); login ausente → roda `codex login`.
- **Instalação em pasta própria e oculta:** `~/.automatruth-robo/`. O instalador baixa o tarball do repo público via `curl` (sem exigir `git`) e extrai **só `scripts/`** para lá. Não usa a pasta do zip extraído: pode estar desatualizada, em local imprevisível (Downloads, Lixeira…) e some em limpezas. Pasta oculta = leigo não apaga sem querer; a única interface dele é o ícone da Mesa.
- **Auto-atualização no launcher:** a cada abertura, o `.command` tenta baixar a versão mais recente de `scripts/` (timeout curto; sem internet → segue com a local). Elimina o "dê `git pull` quando houver atualização" para o público Mac.
- **`BASEURL` hardcoded** no launcher, igual ao `.cmd` (`https://automatruth-automatruth.wflubn.easypanel.host`).
- **Sem app assinado/notarizado** (US$ 99/ano de Apple Developer + infra de assinatura): canhão para 2–4 usuários internos. Fica registrado como opção futura se o público crescer.

## 3. Componentes

Três artefatos novos, todos no repo:

| Artefato | Onde vive | Papel |
|---|---|---|
| `scripts/instalar-robo-mac.sh` | repo (servido via `raw.githubusercontent.com`) | instalador de uma linha, idempotente |
| `scripts/robo-fotos-launcher.command` | repo (dentro de `scripts/`, vem no tarball) | fonte canônica do launcher |
| `Robô de Fotos.command` | **copiado** pelo instalador para a Mesa (`~/Desktop`) | duplo-clique do dia a dia (espelho do `.cmd`) |
| `LEIA-ME-MAC.txt` | repo, na raiz (ao lado do `iniciar-robo-fotos.cmd`); entra no zip distribuído | passo a passo completo para leigos |

### 3.1 Instalador (`scripts/instalar-robo-mac.sh`)

Bash puro (sem dependências além do que todo macOS tem: `bash`, `curl`, `tar`). Fluxo, nesta ordem:

1. **Guarda de plataforma:** se `uname` ≠ `Darwin`, aborta com mensagem ("este instalador é só para Mac").
2. **Baixa os scripts:** `curl` do tarball `https://codeload.github.com/FilipeSodreTruth/AUTOMATRUTH/tar.gz/refs/heads/main`, extrai o tarball inteiro em uma pasta temporária e localiza a pasta `scripts/` dentro dela via `find` (o tarball do GitHub vem com um prefixo `AUTOMATRUTH-main/` cujo nome muda por commit), movendo-a para `~/.automatruth-robo/scripts/`. Sobrescreve o que existir (idempotente).
3. **Node.js:** `command -v node`; ausente → mensagem clara + `open https://nodejs.org` + instrução "instale e rode esta mesma linha de novo" + `exit`. Presente mas major < 20 → aviso (não bloqueia).
4. **Codex CLI:** `command -v codex`; ausente → `npm install -g @openai/codex`; se falhar com erro de permissão (EACCES, comum no Node instalado via .pkg) → re-tenta com `sudo npm install -g @openai/codex`, avisando antes que o Mac vai pedir a senha e que **a senha não aparece enquanto digita**.
5. **Login do Codex:** `codex login status`; não logado (ou subcomando indisponível na versão) → roda `codex login` (abre o navegador para logar na conta ChatGPT). Fallback de detecção: existência de `~/.codex/auth.json`.
6. **Cria o launcher:** copia `scripts/robo-fotos-launcher.command` (já extraído no passo 1) para `~/Desktop/Robô de Fotos.command` e `chmod +x`. Manter o launcher como arquivo-fonte no repo (em vez de heredoc dentro do instalador) evita duplicação e permite testá-lo isolado. Criado/copiado localmente → **sem quarentena**; `chmod` explícito → **com bit de execução**. As duas travas da seção 1 não se aplicam.
7. **Mensagem final:** "Pronto! De agora em diante é só dar duplo-clique em 'Robô de Fotos' na sua Mesa."

Observações:

- **Idempotente:** rodar a linha de novo re-baixa scripts e re-escreve o launcher. É também o mecanismo de atualização do próprio launcher/instalador.
- **Mesa localizada:** o caminho físico é sempre `~/Desktop` (o Finder só traduz o nome exibido), então não há caso especial para macOS em português.
- **Mensagens em pt-BR**, no mesmo tom leigo do `.cmd` do Windows.

### 3.2 Launcher (`Robô de Fotos.command`)

Espelho do `iniciar-robo-fotos.cmd`, em bash. `ROBO_DIR="$HOME/.automatruth-robo"` fixo (o arquivo mora na Mesa; nunca depender de `pwd`). Fluxo:

1. **Auto-atualização:** tenta re-baixar `scripts/` (mesmo tarball do instalador) com `curl --max-time 15`; falhou (sem internet, GitHub fora) → mensagem discreta ("usando a versão local") e segue.
2. **Token:** lê `$ROBO_DIR/.robot-token`; vazio/ausente → mostra a URL `<BASEURL>/api/images/robot-token` (com a mesma orientação do `.cmd`: logado, com o projeto aberto), lê o token via `read`, salva no arquivo.
3. **Node:** `command -v node`; ausente → mensagem "instale em nodejs.org e abra de novo" + `read -p` para a janela não fechar antes de ler.
4. **Roda o robô:** `node "$ROBO_DIR/scripts/codex-image-robot.mjs" --base-url <BASEURL> --token "$TOKEN" --roles photographic --watch`.
5. **Saída:** ao terminar (erro ou Ctrl+C), mesma dica do Windows — "se deu erro de token, apague o arquivo .robot-token e abra de novo" (com o comando pronto para copiar: `rm ~/.automatruth-robo/.robot-token`) — e `read -p` segurando a janela aberta.

### 3.3 `LEIA-ME-MAC.txt`

Texto puro (TextEdit abre com duplo-clique), pt-BR, estrutura:

1. **O que é o robô** — 2 linhas, ecoando o cabeçalho do `.cmd`.
2. **Instalação (uma vez só)** — como abrir o Terminal (Spotlight/`Cmd+Espaço` → digitar "Terminal"); a linha mágica destacada entre réguas, com instrução "selecione a linha, Cmd+C, cole no Terminal com Cmd+V, aperte Enter"; o que a pessoa vai ver em cada etapa do instalador, incluindo: possível diálogo do macOS pedindo acesso do Terminal à pasta Mesa (→ "Permitir"), tela de senha do `sudo` (a senha não aparece ao digitar — é normal), navegador abrindo para o `codex login`.
3. **Uso no dia a dia** — duplo-clique no ícone "Robô de Fotos" da Mesa; na primeira vez, onde pegar o token (URL + "confira o projectName e copie o token"); deixar a janela aberta; fechar a janela para parar.
4. **Problemas comuns** — tabela espelhando a seção 7 do `ROBO-IMAGENS.md`, na versão Mac (token inválido → apagar `.robot-token`; "nenhum PNG novo" → conferir `codex login`; robô não abre → rodar a linha de instalação de novo).

A linha de instalação canônica (única fonte: este txt):

```
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh)"
```

## 4. Tratamento de erros

- **Instalador:** `set -euo pipefail` + `trap ... ERR` que traduz qualquer falha inesperada em mensagem amigável ("algo deu errado no passo X — tente rodar a linha de novo; se persistir, mande esta tela para o suporte"), nunca stack trace seco. Falhas esperadas (sem Node, sem internet) têm mensagens específicas com o próximo passo.
- **Launcher:** falha de atualização **não bloqueia** (segue com versão local); falha do robô cai na mensagem de saída com a dica do token; `read -p` final garante que a janela nunca "pisca e some" sem a pessoa ler o erro.
- **Token com espaços/quebra de linha:** `read` + gravação com `printf '%s'` (sem eco de aspas), e o launcher passa `"$TOKEN"` sempre entre aspas.

## 5. Testes e validação

Limitação honesta: **desenvolvemos num Windows; Gatekeeper, TCC (permissão de pasta) e `open` só se validam num Mac real.** Estratégia em camadas:

1. **Estático (nesta máquina):** `bash -n` (sintaxe) e `shellcheck` nos dois scripts (instalador + launcher gerado); teste do heredoc (o launcher extraído do instalador passa em `bash -n` também).
2. **Lógica portável (nesta máquina, Git Bash):** simular fluxos que não dependem de macOS — token novo/existente, `BASEURL`/args corretos, fallback de atualização sem rede (curl para host inválido) — rodando os scripts com `HOME` apontado para pasta de teste.
3. **QA manual num Mac real (obrigatório antes de anunciar):** roteiro = o próprio `LEIA-ME-MAC.txt`, executado por alguém do time num Mac: (a) máquina sem nada → instalar Node pelo aviso, re-rodar linha, codex login, gerar 1 imagem real; (b) máquina já configurada (usuário do "jeito antigo") → linha única, duplo-clique, gerar; (c) token errado → mensagem e recuperação. Só depois disso o zip atualizado com o `LEIA-ME-MAC.txt` é distribuído.

## 6. Risco conhecido: repo público como canal de distribuição

O instalador e a auto-atualização dependem de o repo estar **público** (`raw.githubusercontent.com` e `codeload.github.com` sem autenticação). A auditoria de 2026-07-02 recomenda tornar o repo privado — se/quando isso acontecer, este canal quebra e será preciso migrar a hospedagem dos artefatos (ex.: rota pública no próprio app do EasyPanel servindo o tarball de `scripts/` + o instalador). O design já isola esse ponto: só as **URLs** do instalador/launcher mudariam, nada da mecânica. Registrado aqui para a decisão de privacidade do repo não quebrar o robô Mac silenciosamente.

## 7. Fora de escopo

- App `.app` assinado/notarizado (Apple Developer) — registrado como evolução futura.
- Suporte a Linux.
- Qualquer mudança no fluxo Windows (`iniciar-robo-fotos.cmd` intocado) ou no robô (`codex-image-robot.mjs` intocado).
- Instalação automática do Node (via Homebrew/.pkg silencioso) — decidido contra: exige admin no meio do script e multiplica os modos de falha.
