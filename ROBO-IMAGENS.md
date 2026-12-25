# Robô de imagens (Codex) — como funciona e como rodar

Guia para gerar as imagens de marketplace dos produtos usando o Codex (assinatura
ChatGPT), **sem custo por imagem**. Serve para uma pessoa só ou para um time, cada
um no seu PC.

---

## Arquitetura híbrida (a partir de 2026-06)

As 4 imagens saem por **duas rotas**, conforme o papel:

| Slot | Rota | Onde roda | Custo |
|---|---|---|---|
| 1-fundo-branco, 4-ambientada | Codex (`codex exec`) | robô **no seu PC** | R$0 |
| 2-especificacoes, 3-avaliacoes | OpenAI API paga | **no servidor** | ~R$22/100 |
| 5-referencia-1, 6-referencia-2 (extras, opcionais) | Codex (`codex exec`) | robô **no seu PC** | R$0 |

- **Robô local** (este guia): rode com `--roles photographic` para pegar **só as
  fotográficas (1/4)** — os cards 2/3 ficam por conta do servidor.
  `node scripts/codex-image-robot.mjs --base-url <URL> --token <T> --roles photographic --watch`
  Em **projeto marcado como Roupa** o `--roles` não muda nada: quem decide o que é
  do robô e o que é do servidor é o conjunto do projeto, e lá a prova social (3)
  é do robô e a grade de cenas (4) é do servidor. O robô pega o que for dele com
  ou sem `--roles`; para pedir um slot específico use `--slots`.
- **Worker de servidor** (cards 2/3): roda no servidor com a chave paga no env.
  `npm run image-worker -- --watch` (precisa de `OPENAI_BILLING_KEY`).

> **Os extras 5/6 vêm sempre**, mesmo com `--roles photographic`: "referência" não é
> um papel (photographic/text), é um slot opcional que só existe quando alguém
> definiu uma foto de referência de estilo (pela categoria do produto ou pelo modo
> manual). Se respeitassem o filtro de papel, nunca chegariam no robô. Eles **não**
> são obrigatórios — nunca seguram a exportação pro ERP.

> **Por que 1/4 não usa a API paga?** A geração gratuita só existe **dentro do
> `codex exec`** (assinatura). O `image_gen.py` por fora exige chave paga — então as
> fotográficas continuam no `codex exec`, e só os cards de texto (2/3) vão pra API.

---

## 1. A ideia em uma frase

O **app** (na nuvem) diz *quais produtos precisam de imagem*; um **robô** que roda
**no seu PC** (onde o Codex está logado) gera as 4 imagens e devolve pro app, que
guarda no Supabase e mostra numa **galeria de revisão**.

```
Você confirma o anúncio na curadoria
   → o produto entra na fila de imagens (automático)
   → o robô no seu PC pega, gera as 4 no Codex e sobe pro app
   → galeria do produto: "aguardando revisão" → você Aprova/Rejeita
```

A geração **tem que rodar no seu PC** porque o Codex precisa estar logado na sua
conta. Não roda no servidor (login headless é instável e arriscado por ToS).

---

## 2. As 4 imagens geradas por produto

| Slot | O que é |
|---|---|
| `1-fundo-branco` | Foto principal, fundo branco, produto centralizado |
| `2-especificacoes` | Specs/benefícios (só dados reais da descrição) |
| `3-avaliacoes` | Prova social, sem rostos humanos |
| `4-ambientada` | Lifestyle, produto no ambiente de uso |

Além dessas, um produto **pode** ter 2 extras opcionais — `5-referencia-1` e
`6-referencia-2`. Elas copiam a **composição** de uma foto de referência (um anúncio
de outro produto que você achou bonito), aplicada ao produto do cliente.

A foto de referência **não** é anexada ao Codex. Antes de gerar, o robô pede ao app
(`/api/images/style-brief`) uma descrição em texto da composição dela — uma IA de
texto lê a foto no servidor e escreve só o layout, com proibição explícita de citar
marca, logo ou qualquer texto legível. O Codex recebe as fotos do **seu** produto
mais esse texto. Assim a marca da referência nunca chega ao gerador: não há o que
copiar. Essa extração custa alguns centavos por foto (fica em cache por URL, então a
mesma referência de categoria só é lida uma vez).

Os prompts ficam em `scripts/codex-image-lib.mjs` (com travas de fidelidade: não
mudar cor/rótulo/embalagem, não inventar specs, sem preço/selo, 1:1).

---

## 3. Pré-requisitos (cada pessoa, no PC dela)

> **Mac:** existe um caminho sem Terminal no dia a dia — siga o **`LEIA-ME-MAC.txt`** que vem no
> ZIP baixado na tela do robô
> (instalador de uma linha que cria o atalho "Robô de Fotos" na Mesa). Os passos
> manuais abaixo continuam valendo como alternativa/depuração.

1. **Node.js 20+** instalado (`node --version`).
2. **Codex CLI instalado e logado** na própria assinatura ChatGPT/Codex:
   ```bash
   codex login
   codex --version   # use 0.137+ ; flags abaixo são dessa linha
   ```
3. **Os scripts do projeto** no PC (basta clonar o repositório):
   ```bash
   git clone https://github.com/FilipeSodreTruth/AUTOMATRUTH.git
   cd AUTOMATRUTH
   git pull   # sempre que houver atualização dos scripts
   ```
   > Você precisa só do Node + a pasta `scripts/` — não precisa rodar o app inteiro.
4. **Uma conta no app** (a pessoa loga normalmente) e **um projeto** que ela possa
   acessar (dono ou admin).

---

## 4. Passo a passo para rodar

### 4.1. Pegar o token do robô

1. Faça login no app.
2. **Abra o projeto** de onde quer gerar imagens (o seletor de projeto de sempre).
3. No navegador, acesse:
   ```
   https://automatruth-automatruth.wflubn.easypanel.host/api/images/robot-token
   ```
4. Vai aparecer um JSON. **Confira o `projectName`** (pra ter certeza do projeto) e
   **copie o valor do campo `token`**.

> O token vale **30 dias** e é amarrado a **você + aquele projeto**. Para outro
> projeto, abra ele e gere outro token.

### 4.2. Rodar o robô em modo vigia (recomendado)

Deixa rodando; ele pega sozinho tudo que você confirmar:

```bash
node scripts/codex-image-robot.mjs \
  --base-url https://automatruth-automatruth.wflubn.easypanel.host \
  --token COLE_O_TOKEN_AQUI \
  --watch
```

- A cada ~30s ele checa a fila. Quando você confirma um produto na curadoria, ele
  gera as 4 e sobe. Deixe a janela do terminal aberta.
- `--interval 60` muda o intervalo para 60s.
- `Ctrl+C` para parar.

### 4.3. Modos alternativos

```bash
# Só ver o que está pendente, sem gerar:
node scripts/codex-image-robot.mjs --base-url <URL> --token <T> --dry

# Uma rodada só (gera o que está pendente e sai), 1 produto:
node scripts/codex-image-robot.mjs --base-url <URL> --token <T> --limit 1
```

### 4.4. Revisar as imagens

Abra o produto no app → seção **"Imagens geradas (IA)"** → veja as 4 e use
**Aprovar** / **Rejeitar**. Rejeitar devolve aquele slot pra fila, e o robô gera de
novo na próxima passada.

---

## 5. Várias pessoas ao mesmo tempo

Funciona. Cada pessoa roda o robô no PC dela, com a conta Codex dela:

- **Projetos diferentes**: zero conflito. Cada token só enxerga o projeto dele.
- **Mesmo projeto, dois robôs**: tem uma **trava anti-duplicação**. Antes de gerar,
  o robô "reivindica" o slot; se outro já pegou (ou já foi gerado), ele pula. Então
  os dois dividem o trabalho em vez de gerar a mesma imagem duas vezes.
- **Capacidade**: como cada um usa a própria assinatura, mais gente = mais vazão.
- **Robô que morre no meio**: o slot reivindicado é liberado automaticamente após
  ~10 min e volta pra fila.

---

## 6. Acompanhar o uso/custo (Codex)

Na assinatura Codex **não há custo por imagem** — o "gasto" é o **% das janelas de
limite** (uma de 5h e uma semanal). Duas formas de ver:

- **No app**: item **"Uso (Codex)"** na barra lateral (`/usage`). Mostra as barras
  dos seus limites (cada pessoa vê os da própria conta), o total de imagens/tokens e
  o consumo **por projeto** e **por produto**.
- **No terminal** (lê os dados locais do Codex):
  ```bash
  node scripts/codex-usage-report.mjs          # últimos 7 dias
  node scripts/codex-usage-report.mjs --days 30
  ```

---

## 7. Problemas comuns

| Sintoma | Causa provável / solução |
|---|---|
| `0 produto(s) pendente(s)` | Nenhum produto **confirmado** (com anúncio vinculado + foto) no projeto. Confirme um na curadoria. |
| `Token do robo invalido` (401) | Token expirou (30 dias) ou projeto errado. Gere outro em `/api/images/robot-token`. |
| `nenhum PNG novo encontrado` | O `image_gen` não rodou. Confira `codex login` e a versão (`codex --version`). |
| `spawn codex ENOENT` (Windows) | O Node não achou o `codex`. Aponte para o **codex.exe nativo**: `set CODEX_BIN=C:\Users\voce\.codex\bin\codex.exe` (cmd) ou `$env:CODEX_BIN="C:\Users\voce\.codex\bin\codex.exe"` (PowerShell) antes de rodar o robô. |
| Imagem não aparece na galeria | Veja o terminal do robô (`✔ enviada`). Se faltar, rode de novo — ele retoma só os slots que faltam. |
| `/usage` vazio | As imagens precisam ser geradas **depois** do tracking de tokens. Gere novas e atualize a página. |

---

## 8. Resumo dos comandos
```bash
# 1) (uma vez) Codex logado
codex login

# 2) pegar token: abrir no navegador, logado e com projeto aberto:
#    https://automatruth-automatruth.wflubn.easypanel.host/api/images/robot-token

# 3) ligar o vigia (sem --roles: o robô pega os slots que o CONJUNTO do projeto
#    dá pra ele - 1/4 no Padrão, 1/3 no Roupa)
node scripts/codex-image-robot.mjs --base-url https://automatruth-automatruth.wflubn.easypanel.host --token <TOKEN> --watch

# 4) revisar no app (página do produto) e acompanhar uso em "Uso (Codex)"
```


---

## Robô da varredura de mercado (`npm run market-scan`)

Outro robô, mesma ideia: roda no PC do operador porque o Mercado Livre não
atende o servidor. Ele percorre a fila de uma rodada de varredura, abre a busca
de cada produto e devolve os anúncios pro AutomaTruth.

**Por que precisa de navegador de verdade:** o ML redireciona pra
`/gz/account-verification` qualquer requisição que não pareça navegação.
Testado em 2026-08-21 — servidor, `curl` com todos os cabeçalhos de navegação e
`fetch` de extensão levam 302 igual. Só navegação real passa.

**Por que precisa de login:** o ML tolera navegação anônima até um limite e
depois exige conta (a tela de bloqueio vem com `loginType=negative_traffic`).
O robô usa um perfil dedicado do Chrome, onde o login é feito uma vez.

### Uso

```bash
# 1) uma vez por máquina: abre o Chrome, faça login no ML e feche a janela
npm run market-scan -- --login

# 2) a cada rodada (o comando completo, com token, sai da tela /oportunidades)
npm run market-scan -- --base-url http://localhost:3001 --token <t> --batch <id>
```

Opções: `--intervalo <segundos>` (padrão 4), `--perfil <caminho>`.

**Cada rodada usa um perfil de navegador novo, e isso é de propósito.** O ML
serve duas variantes da página de busca: com perfil limpo vem a completa (~1,3 MB,
com quantidade vendida exata e tipo de logística); com perfil já usado à exaustão
vem uma enxuta de 3 KB, sem esses dados. Medido em 2026-08-21 na mesma URL e no
mesmo instante. Um perfil limpo entregou a variante completa em 8 buscas
seguidas.

Se o ML passar a exigir conta, rode `--login` uma vez e depois acrescente
`--perfil ~/.automatruth-chrome` à varredura — aí a sessão persiste, ao custo de
possivelmente cair na variante enxuta.

A janela do Chrome fica visível durante a coleta. Não é escolha: em headless o ML
responde 403 (o próprio User-Agent entrega "HeadlessChrome"), e mascarar o UA só
troca o 403 por uma página de desafio sem conteúdo.

O token é o **mesmo** do robô de imagens (`/api/images/robot-token`) — um só
para os dois.

Se o ML pedir login no meio, o robô **para a rodada inteira** em vez de queimar
os produtos restantes; o que faltou volta pra fila e é só rodar de novo depois
do `--login`.
