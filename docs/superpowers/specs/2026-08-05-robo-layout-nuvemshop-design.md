# Tela do Robô de layout (Nuvemshop) — design

Data: 2026-08-05

## Contexto

O time da Truth Commerce tem um segundo repositório, separado do AutomaTruth, com manuais +
scripts para editar layout (CSS/JS/HTML) de temas Nuvemshop usando um agente de IA (Codex ou
Claude Code), sem que a pessoa precise saber programar:
`github.com/FilipeSodreTruth/robo-de-fotos-truthcommerce` (nome não descreve o projeto, mas
não é escopo deste trabalho renomear).

Hoje não existe nenhum ponto de entrada pra esse robô dentro do AutomaTruth — quem quer usar
precisa já saber que o repositório existe. Objetivo: uma tela nova no AutomaTruth que ensine a
instalar e aponte pro guia completo.

**Achado importante durante o design**: o guia do próprio repositório (`COMECE-AQUI.md`)
instrui explicitamente a **não baixar o arquivo pelo navegador** — um arquivo baixado assim
vem bloqueado (Gatekeeper no Mac; falta do `.exe` correto no Windows) e dá erro de permissão
ao rodar. A instalação real funciona colando um comando `curl` no Terminal, que já baixa o
arquivo liberado (`chmod +x` embutido no caso do Mac). A tela precisa refletir esse mecanismo,
não um link de download simples.

## Decisões (confirmadas com o usuário)

1. **Mecanismo de entrega**: botão "copiar comando" (não link de download). Dois blocos, um
   por sistema operacional (Mac / Windows), com o `curl` exato que já existe no
   `COMECE-AQUI.md` do repositório externo.
2. **Local/acesso**: página própria com item novo na sidebar (não uma seção dentro de
   `/ajuda`). Visível para quem não é `cliente` (admin + operador) — mesmo critério do
   `/robo` (Robô de fotos) hoje.
3. **Profundidade do conteúdo**: só os passos de instalação (Parte 1 do guia externo: Node,
   Codex, comando de instalação) + link pro guia completo no GitHub para o resto (uso do
   dia a dia, problemas comuns). Não replicar o guia inteiro, pra não ter duas fontes de
   verdade divergindo — os comandos `curl` apontam pro `raw.githubusercontent.com/.../main/...`,
   então sempre baixam a versão mais nova do script mesmo que o texto desta tela não mude.
4. **Aviso sobre o agente**: destacar que o time deve escolher **Codex** quando o instalador
   perguntar qual agente usar — não Claude. (O guia externo permite os dois; esta é uma
   decisão de padronização do time, não uma limitação técnica do robô.)
5. **Espaço reservado pra vídeo**: um box de demonstração (uso futuro) explicando como usar o
   robô no dia a dia, meramente reservado nesta entrega — sem vídeo real ainda.
6. **Novidade pro usuário**: como é uma tela nova, visível a quem usa o app (não é bugfix
   interno), adicionar entrada no topo de `PATCH_NOTES` (`lib/patch-notes.ts`) no mesmo commit.

## Arquitetura

Sem API nova, sem tabela nova — tudo estático (texto + dois comandos fixos). Segue o padrão
de página existente (`app/robo/page.tsx`) e de bloco copiável (`CommandBlock` dentro de
`components/RobotImagesPanel.tsx`).

### Rota — `app/robo-layout/page.tsx`

Server component:
- `getSessionUser()`; redireciona pra `/login` se não autenticado.
- Redireciona pra `/dashboard` se `isCliente(user)` — ferramenta interna, não é do fluxo do
  cliente.
- Não depende de `getCurrentProject` — é uma ferramenta de time, não do fluxo de curadoria
  por projeto.
- Renderiza `AppShell` + cabeçalho (`Kicker` "FERRAMENTA" + título "Robô de layout
  (Nuvemshop)" + subtítulo curto) + `<LayoutRoboInstallPanel />`.

### Componente — `components/LayoutRoboInstallPanel.tsx`

Client component, sem chamada de API (nada pra buscar em runtime), com:

1. Intro (2-3 frases): o que é o robô de layout, pra que serve, que ele mostra o preview e só
   publica depois de aprovação.
2. Aviso destacado (cor `--warn`): usar sempre Codex, nunca Claude, quando o instalador
   perguntar qual agente usar.
3. Passo 1 — instalar Node: texto + link `https://nodejs.org`.
4. Passo 2 — instalar/logar Codex: texto + link `https://developers.openai.com/codex`.
5. Passo 3 — comando de instalação: dois `CommandBlock` (Mac / Windows) com o `curl` literal
   copiado do `COMECE-AQUI.md` atual do repositório externo, cada um com botão "Copiar"
   (`navigator.clipboard.writeText`, mesmo padrão do `RobotImagesPanel`).
6. Link "Ver o guia completo (uso do dia a dia, problemas comuns)" →
   `https://github.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/blob/main/COMECE-AQUI.md`
   (abre em nova aba).
7. Box reservado pro vídeo: aspect-ratio de vídeo, borda tracejada, texto "Vídeo de uso em
   breve" — só placeholder visual, sem player nem asset ainda.

`CommandBlock` é reimplementado localmente neste componente (mesmo padrão visual do
`RobotImagesPanel.tsx`), já que hoje não é um componente compartilhado e o projeto prefere
duplicação disciplinada a abstração prematura (ver CLAUDE.md, convenções de `lib/`).

### Navegação — `components/AppShell.tsx`

- Novo item no grupo "Conexões", ao lado de "Robô de fotos":
  `{ href: "/robo-layout", label: "Robô de layout (Nuvemshop)", icon: LayoutTemplate }`
  (import novo do `lucide-react`).
- Em `navGroupsForRole`, esconder para `role === "cliente"` — mesma regra já aplicada a
  `/robo`.

### Novidades — `lib/patch-notes.ts`

Nova entrada no topo do array `PATCH_NOTES`, data do commit, título/descrição orientados ao
usuário final (ex.: "Robô de layout Nuvemshop" — "Nova tela com o passo a passo pra instalar
o robô que ajusta o layout das lojas Nuvemshop.").

## Erros e casos de borda

- Falha ao copiar (`navigator.clipboard` indisponível/negado): ignora silenciosamente, mesmo
  comportamento já usado em `RobotImagesPanel.tsx` (sem toast de erro pra uma ação de baixo
  risco).
- Nenhuma chamada de rede nesta tela — nada a tratar em termos de loading/erro de API.

## Testes

Página estática e sem lógica de negócio nova (comandos são strings fixas). Verificação
manual no navegador (nav aparece pra admin/operador, some pra cliente; botões de copiar
funcionam) é suficiente — não é candidata a suíte de teste automatizado dedicada.
