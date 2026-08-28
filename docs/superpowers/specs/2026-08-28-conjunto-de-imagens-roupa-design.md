# Conjunto de imagens por tipo de projeto — conjunto "roupa"

**Data:** 2026-08-28
**Estado:** desenho aprovado, sem implementação

## Problema

Todo produto do sistema gera as mesmas 4 imagens (`1-fundo-branco`, `2-especificacoes`,
`3-avaliacoes`, `4-ambientada`), com os mesmos prompts e a mesma divisão de motor: as
fotográficas no robô local (Codex, R$0) e os cards de texto no worker pago.

Isso não serve para roupa. Um anúncio de vestuário que converte tem artes que o conjunto
atual não tem — infográfico com setas apontando partes da peça, grade de cenas de uso,
tabela de medidas — e não precisa de outras que o conjunto atual tem. Hoje, para chegar
perto disso, o operador teria que gerar as 4 e completar na mão com fotos extras.

## Decisão

O projeto passa a ter um **tipo de conjunto de imagens**. Nasce o conjunto `roupa`, com 5
artes. O conjunto atual continua sendo o padrão: nenhum projeto existente muda de
comportamento sem alguém escolher o tipo explicitamente.

### As 5 artes do conjunto roupa

| # | arte | motor | condicional |
|---|------|-------|-------------|
| 1 | Fundo branco | robô (grátis) | não |
| 2 | Infográfico de callouts | **pago** | não |
| 3 | Grade de cenas de uso | **pago** | sim — só com 2+ usos sustentados |
| 4 | Prova social | robô (grátis) | não |
| 5 | Tabela de medidas | robô (grátis) | sim — só com imagem de tabela enviada |

- **Fundo branco** — padrão de marketplace. Quando o produto é kit, a arte mostra as peças
  do kit.
- **Infográfico de callouts** — modelo vestindo a peça, setas ancoradas em partes reais
  (gola, abotoamento, barra, caimento), rodapé de ícones.
- **Grade de cenas de uso** — uma cena por uso real, em grid. **O número de cenas vem dos
  usos que a descrição e a ficha técnica sustentam**, não de um layout fixo. O grid se
  adapta a 2, 3, 4 ou 5 cenas. Nenhuma cena é preenchida para fechar o grid.
- **Prova social** — cards de avaliação. **Sem selo de "compra verificada" e sem número de
  clientes**: o texto das avaliações é escrito pela IA, e um selo de verificação ou um
  "mais de 5.000 clientes" transforma copy inventada em afirmação de fato verificável.
- **Tabela de medidas** — **só existe se o cliente enviar a imagem da tabela**. Os números
  são transcritos daquela imagem, nunca gerados. Medida errada de roupa vira devolução.

Um produto de roupa fecha com **3, 4 ou 5 imagens**, conforme as condicionais.

### Tabela de medidas: dado digitado, arte desenhada por código

Decisão do dono em 2026-08-28, depois da primeira geração real. A arte da tabela **não
é gerada por IA** e não lê números de imagem nenhuma:

- **A medida é digitada**, por produto. Quem tem a foto da tabela pronta não usa isso —
  põe a imagem em "Minhas fotos extras" e acabou.
- **O esqueleto vem das variações.** O produto pai já tem as variações com o atributo de
  tamanho no nome (`"Cor:Preto;Tamanho:P"`, lido por `variationAttributes` em
  `lib/variation-display.ts`); as linhas nascem preenchidas com os tamanhos reais e o
  operador só completa os centímetros. Sem variações reconhecíveis, ele monta as linhas
  na mão.
- **O código desenha**, com o `card-compositor` (satori), a partir dos números digitados.
  Consequências: custo **R$ 0** (não é robô nem worker pago), número **sempre exato** por
  construção, sai na hora e o layout é **idêntico entre produtos** — o único ponto do
  conjunto onde o determinismo que o dono queria é alcançável de verdade.
- **Condicional**: sem tabela digitada, o slot não existe. Nada é inventado.

A arte fica **fora de `ALL_SLOTS`**, como os slots de referência: é imagem extra, não conta
para "produto pronto" nem para o portão de exportação — o que mantém a Fase 3 fora do
caminho.

Motor novo no plano de slots: `codigo`, ao lado de `robo` e `pago`.

### Regra de dado (vale para as 5 artes)

Atributo que se **enxerga na foto** (gola, manga, botão, cor, comprimento) o modelo pode
escrever. Atributo que **não se enxerga** (composição do tecido, gramatura, medida em cm,
quantidade de clientes) só entra se vier da ficha técnica. Sem dado, o callout não existe —
não se inventa um para preencher espaço.

Isso repete a correção já feita no prompt da ambientada, onde o modelo inventava o
funcionamento do produto quando não sabia. Na grade de cenas o mesmo risco aparece
multiplicado por cinco.

### Conta cliente não tem esta funcionalidade

Decisão do dono, tomada em 2026-08-28: **nada disto chega a conta cliente**. Não é só
esconder o botão — o leitor único do conjunto (`imageSetOf(project)`) devolve `"padrao"`
sempre que o projeto for de conta cliente, ignorando o que estiver gravado no banco. Marcar
"roupa" num projeto de cliente por engano ou por script não muda nada para ele.

Isso é barato de garantir porque o fluxo do cliente já é separado: em `pendingWorkerSlots`,
projeto de conta cliente gera as 4 imagens no worker pago (`allSlots`), e `/api/images/pending`
recusa esses projetos com 403 — o robô local nunca os atende. A guarda em `imageSetOf` é a
segunda camada da mesma regra.

Relaxar isso depois é uma linha, se algum dia um cliente precisar do conjunto de roupa.

### Sem fotos extras

No conjunto roupa a seção "Minhas fotos extras" não aparece: o conjunto é fechado.

## Custo

| | por produto |
|---|---|
| pago (até 2 artes × US$ 0,0676) | **US$ 0,135 (~R$ 0,74)**; US$ 0,068 quando a grade não existe |
| grátis (3 artes × ~0,5% da cota semanal do Codex) | ~1,5% da cota |

O custo pago por produto é **igual ao de hoje** (hoje já são 2 artes pagas). A conta grátis
é o limite real: ~0,5% da cota semanal por imagem, medido em 2026-08-28 no plano `prolite`
(4% → 5% após duas gerações), o que dá **~66 produtos por semana por conta logada**. No
ritmo de 2026-08-27 (244 produtos em um dia) o robô não acompanha — precisa de mais contas
e PCs (o robô já suporta `--shard`) ou de jogar parte para o pago nos picos.

## Arquitetura

O que muda:

1. **Conjunto por projeto.** Um campo no `Project` escolhe o conjunto (`padrao` | `roupa`),
   com `padrao` como default. A escolha é feita **na tela do projeto**, por quem já configura
   o projeto (admin ou dono) — cliente não vê a opção. É a primeira coisa a existir: sem ela,
   nada do resto é alcançável, e com ela desligada o sistema inteiro continua como hoje.
2. **Slots deixam de ser globais.** Hoje `ALL_SLOTS` e `IMAGE_ROLES` (`lib/image-roles.ts`)
   são constantes: a lista de slots e o motor de cada um valem para todo o sistema. Passam a
   ser derivados do conjunto do projeto.
3. **Motor por slot, por conjunto.** É a inversão que o conjunto roupa exige: a prova social
   (hoje paga) vai para o robô e a cena de uso (hoje grátis) vai para o pago. `/api/images/pending`
   (robô) e `pendingWorkerSlots` (worker) passam a perguntar ao conjunto do projeto, em vez
   de filtrar por `IMAGE_ROLES`.
4. **Prompts por conjunto.** `IMAGE_SET` (`scripts/image-prompt.mjs`) hoje é uma lista única
   de 4 artes. Passa a ter um conjunto por tipo.
5. **Condicionais.** Duas artes só existem sob condição — a grade (2+ usos sustentados) e a
   tabela (imagem de tabela enviada). Quem decide precisa ser o mesmo ponto que monta a lista
   de slots do produto, não cada gerador.
6. **UI.** `ProductImagesPanel` deixa de assumir 4 slots e passa a renderizar os slots do
   conjunto; a seção de fotos extras some no conjunto roupa.

## Riscos conhecidos

- **"Produto pronto = 4 imagens aprovadas".** Essa contagem está espalhada — inclusive no
  débito de crédito de cliente (`maybeConsumeCredit`) e nos relatórios. Com conjunto variável
  (3, 4 ou 5), toda contagem passa a depender do conjunto do projeto. **É o maior risco da
  implementação**: quebra silenciosa em fluxo que funciona hoje, incluindo cobrança.
- **Layout não é determinístico.** Cada geração varia grid, corpo de texto e alinhamento.
  Dois produtos do mesmo projeto não sairão com layout idêntico. Aceito nesta versão.
- **Cota do robô.** Ver Custo. O conjunto roupa consome 3 artes grátis por produto.
- **Textura inventada.** Quando a arte pede detalhe macro do tecido, o modelo desenha uma
  textura plausível, não a do produto. Aceitável em malha lisa; enganoso quando a textura é o
  argumento de venda (ex.: "interior peluciado"). Só usar macro quando houver foto real.

## Fora de escopo

- Capa (hero) e fecho — o conjunto ficou com 5 artes, não 6.
- Layout desenhado por código (templates no `card-compositor`) para as 5 artes. Discutido e
  descartado nesta versão: resolveria o determinismo, mas custa 5 templates e o compositor
  hoje só roda no worker pago. Fica como caminho conhecido caso a variação incomode.
- Extrair estilo de foto de referência por projeto (`lib/image-reference-style.ts`). O teste
  mostrou que prompt específico já entrega o padrão desejado; o extrator continua sendo dos
  slots 5/6.
- Consistência de modelo humana entre as artes. Decidido: pode variar.

## Provas

Duas artes geradas em 2026-08-28 pelo robô local (Codex, R$0), a partir de uma foto de
referência do "Pijama Blogueira Americano", em `~/Documents/fotos-teste-roupa/`:

- `infografico-pijama-blogueira-v1.png` — 5 callouts, todos ancorados na parte certa da peça;
  texto em pt-BR com acentuação correta; peça fiel à referência.
- `capa-pijama-blogueira-v2.png` — fundo quente desfocado, hierarquia tipográfica com pesos
  mistos, coluna de chips alinhada, inset circular, selo e pílula.

O que essas provas estabelecem: **o nível gráfico desejado é alcançável no motor grátis, com
brief específico**. A primeira tentativa saiu sóbria por causa do prompt, não do motor. O que
elas não estabelecem: consistência entre produtos (duas amostras).

## Critérios de aceite

1. Projeto sem tipo escolhido continua gerando exatamente as 4 artes de hoje, nos mesmos
   motores.
2. Projeto com conjunto `roupa` gera as artes 1, 2 e 4 sempre; a 3 só com 2+ usos
   sustentados; a 5 só com imagem de tabela enviada.
3. As artes 2 e 3 saem pelo worker pago; 1, 4 e 5 pelo robô. Custo pago por produto
   permanece em no máximo 2 imagens.
4. Nenhuma arte escreve composição de tecido, medida ou número de clientes que não venha de
   dado do produto.
5. A contagem de "produto pronto" e o débito de crédito respeitam o conjunto do projeto —
   verificado com um produto de cada conjunto, incluindo um de roupa sem tabela.
