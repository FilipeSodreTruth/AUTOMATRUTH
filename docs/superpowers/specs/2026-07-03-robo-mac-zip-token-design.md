# Zip do robô com Mac incluso + token embutido no instalador — Design

- **Data:** 2026-07-03
- **Status:** Aprovado (brainstorming) — pronto para plano de implementação
- **Escopo:** o botão "Baixar robô de fotos (este projeto)" gera um zip dinâmico (`/api/images/robot-launcher`) que hoje só serve Windows — `iniciar.cmd` com **token de 90 dias já embutido** + scripts + LEIA-ME. Incluir o Mac nesse zip com a **mesma paridade zero-token**: um `LEIA-ME-MAC.txt` gerado por projeto cuja linha de instalação já carrega o token. Complementa a feature mergeada hoje (spec `2026-07-03-robo-mac-launcher-design.md`).

## 1. Contexto e problema

A rota `app/api/images/robot-launcher/route.ts` monta o zip na hora com lista fixa: `scripts/` (`ROBOT_RUNTIME_FILES`), `iniciar.cmd` (`buildLauncherCmd` — base-url + token embutidos), `iniciar-com-o-windows.cmd` e `LEIA-ME.txt`. Os artefatos Mac mergeados hoje não entram nesse zip, e o fluxo Mac atual ainda pede o token manualmente na primeira abertura — pior que a experiência Windows do zip, onde o operador nunca vê token.

## 2. Decisões (do brainstorming)

- **Opção B escolhida (paridade total):** o zip ganha um `LEIA-ME-MAC.txt` **gerado por projeto** (builder novo `buildReadmeMac`), cuja linha de instalação embute o token:
  ```
  AUTOMATRUTH_TOKEN="<token-90d>" /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/AUTOMATRUTH/main/scripts/instalar-robo-mac.sh)"
  ```
- **Instalador aprende `AUTOMATRUTH_TOKEN`:** se a env estiver setada (e não vazia após trim), grava em `~/.automatruth-robo/.robot-token` **logo após baixar os scripts** (passo 1) — assim o token sobrevive mesmo se o instalador sair cedo no passo do Node, e re-rodar a linha **sobrescreve** o token antigo (= renovação após expirar). Launcher fica **inalterado** (já lê o arquivo e só pergunta se estiver vazio).
- **Renovação:** token do zip dura ~90 dias (constante da rota). Expirou → baixar o zip de novo no app e repetir a PARTE 1 do guia (colar a linha nova). O guia gerado diz exatamente isso.
- **`LEIA-ME.txt` (Windows) ganha 1 linha** no topo: "Usa Mac? Abra o LEIA-ME-MAC.txt." — mesmo zip serve os dois públicos sem confusão.
- **LF, não CRLF, no readme Mac:** os builders `.cmd` usam CRLF (correto p/ Windows); `buildReadmeMac` usa `\n` puro — a pessoa copia a linha do TextEdit sem risco de `\r` ir junto para o Terminal.
- **O `LEIA-ME-MAC.txt` estático da raiz do repo continua existindo** (fluxo genérico sem zip: token manual de 30 dias via `/api/images/robot-token`). O do zip é a versão personalizada; não há conflito — quem baixa o zip vê só a do zip.
- **Segurança:** nenhuma exposição nova — o MESMO token já vai embutido no `iniciar.cmd` do mesmo zip. A env var na linha do Terminal fica visível em `ps` durante a execução, igual ao `--token` que o robô já usa; mesmo modelo de ameaça (máquina do próprio operador).

## 3. Componentes e mudanças

| Arquivo | Mudança |
|---|---|
| `lib/robot-launcher.ts` | novo `buildReadmeMac(opts: { projectName: string; token: string }): string` (LF; estrutura: o que é → PARTE 1 instalar com a linha com token → PARTE 2 dia a dia SEM passo de token → problemas comuns com "expirou → baixe de novo"); `buildReadme` ganha a linha "Usa Mac?" |
| `app/api/images/robot-launcher/route.ts` | `zip.file("LEIA-ME-MAC.txt", buildReadmeMac({ projectName: project.name, token }))` |
| `scripts/instalar-robo-mac.sh` | após mover `scripts/` (passo 1): se `${AUTOMATRUTH_TOKEN:-}` não-vazio após `tr -d '[:space:]'` → `printf '%s' > "$ROBO_DIR/.robot-token"` + mensagem "Token do projeto gravado — o robô não vai pedir token." |
| `tests/robot-launcher.test.ts` | testes do `buildReadmeMac` (token na linha, projectName, URL raw correta, LF sem `\r\n`, menção a renovar baixando de novo) e da linha "Usa Mac?" no `buildReadme` |
| `scripts/robo-mac.test.sh` | I7a: instalador com `AUTOMATRUTH_TOKEN=" tok-zip "` grava `tok-zip` (com trim) e sai 0; I7b: token pré-existente é sobrescrito pelo da env |

## 4. Deploy

Mudança só vale no botão após **redeploy do app no EasyPanel** (manual, como nos redeploys do worker). A parte do instalador vale assim que o merge chegar ao `main` (o instalador é baixado do GitHub na hora).

## 5. Fora de escopo

- Mudar o launcher (`robo-fotos-launcher.command`) — não precisa.
- Incluir `instalar-robo-mac.sh`/`.command` dentro do zip (cairiam nas travas de quarentena/exec-bit — ver spec anterior).
- Auto-renovação de token.
