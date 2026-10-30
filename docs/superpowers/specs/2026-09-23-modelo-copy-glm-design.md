# Troca do modelo de título/descrição (Gemini 3 Flash → GLM 5.3 Flash)

Data: 2026-09-23

## Problema

- O `AI_MODEL` de hoje, `google/gemini-3-flash-preview`, está **descontinuado**
  (Artificial Analysis). Quando for desligado, título, descrição, diretor de arte e
  checagem de fidelidade param juntos. A troca não é opcional, só a data.
- **Trocar só a variável quebra a copy.** No comparativo de 2026-09-23 (10 produtos da
  Ferragem Sandi, só leitura, caminho real de `app/api/n8n/products/[id]/generate-ai`),
  o GLM 5.3 Flash falhou 10/10 e o GPT-6 Luna 9/10 com o código de hoje. Os dois são
  modelos de raciocínio, e o raciocínio consome o mesmo `max_tokens` (900 na copy, 300 na
  visão). Resultado: resposta vazia e erro "não contém JSON válido".

## Dados do comparativo

| | Gemini 3 Flash (hoje) | GLM 5.3 Flash, minimal + provedor rápido |
|---|---|---|
| Sucesso | 10/10 | 10/10 |
| Tempo médio / pior caso | 9,2 s / 12,2 s | 11,0 s / 13,6 s |
| Custo por 1.000 produtos | US$ 5,00 | US$ 1,35 |
| Número inventado na descrição | 0 em 30 gerações | 1 caso em 40 (serra copo) |

- O GLM **não aceita desligar o raciocínio** (400 "Reasoning is mandatory"). O mínimo é
  `effort: "minimal"`. O raciocínio **não é o gargalo**: 26 a 29 tokens em todo esforço.
- O gargalo é o **provedor**. Sem escolher o provedor, a média foi 16,6 s e o pior caso
  38 s, o que estoura o timeout de 35 s da copy (e estourou uma vez na rodada "low").
  Com `provider: { sort: "throughput" }`, pior caso de 13,6 s.
- Títulos do GLM foram os melhores da amostra (mais especificação útil: "6 a 22mm",
  "1800L/h"). Uma troca ruim: "Tinta Acrílica" virou "Tinta Látex". As duas palavras
  estavam nos dados, mas a planilha diz acrílica.
- **Invenção observada:** os dados da serra copo diziam "nove serras de 19mm a 64mm", e
  o GLM listou diâmetros intermediários inventados (22, 29, 32, 38, 44, 51mm), e só 8
  serras. É o pior erro em ferragem: o comprador escolhe pelo tamanho.
- **Só os títulos foram avaliados a fundo.** As descrições passaram só pela checagem
  mecânica de número inventado.

## Decisão

1. **Modelo por tarefa, igual à sugestão de fotos (PR #85).** A copy ganha
   `AI_MODEL_COPY` (se vazio, usa `z-ai/glm-5.3-flash`) e deixa de usar o `AI_MODEL`. As
   outras chamadas (diretor de arte, fidelidade, classificador de categoria,
   enriquecimento, estilo de referência, oportunidades) continuam no `AI_MODEL` por
   enquanto. Cada uma tem `max_tokens` próprio e precisa do próprio teste antes de trocar.
2. **Parâmetros de modelo de raciocínio** nas duas chamadas da copy
   (`observeProductPhotos` e `generateCopyWithAi`):
   - `max_tokens`: visão 300 → 1500, copy 900 → 4000. O limite cobre raciocínio +
     resposta; o tamanho da resposta continua ditado pelo prompt.
   - `reasoning: { effort: "minimal" }`. Um modelo sem raciocínio (o Gemini, se alguém
     voltar a env) ignora o campo.
   - `provider: { sort: "throughput" }`.
   - Timeout sem mudança (25/35 s). O pior caso medido com provedor rápido foi 13,6 s.
3. **Trava de número inventado, por código e pra qualquer modelo.** Mesma lição de
   `clampTitleSeo`/`stripDadoDeFicha`: o prompt proíbe inventar, mas prompt não é
   garantia. Função `numerosSemFonte(descricaoHtml, fonte)` em `lib/ai-copy.ts`: todo
   número com unidade (ml, l, cm, mm, m, kg, g, t, W, V, peças, %) da descrição tem que
   aparecer no prompt ou na observação da foto. **Não bloqueia nem apaga nada:** vira um
   aviso pro operador, igual ao `fidelityWarning` das imagens.
   - Persistência: `AiGeneration.specWarning String?`, migration aditiva (uma coluna nula).
   - Tela: chip "⚠ Confira: a descrição cita 29mm, que não está nos dados do produto" no
     `ProductAiPanel`, no mesmo estilo do aviso de fidelidade.
   - Vale nos quatro pontos que chamam `generateCopyWithAi`: rota individual,
     `generate-all` (produto e variação) e `browser-source`.

## Escopo

- `lib/ai-copy.ts`: `AI_MODEL_COPY`, os parâmetros de raciocínio e provedor nas duas
  chamadas, `numerosSemFonte`.
- As 3 rotas que geram copy: calcular e gravar `specWarning`.
- `prisma/schema.prisma` + migration `AiGeneration.specWarning`.
- `components/ProductAiPanel.tsx`: o chip de aviso.
- `.env.example`: `AI_MODEL_COPY`.
- `lib/patch-notes.ts`: o aviso é visível ao operador.
- Teste pequeno de `numerosSemFonte` (os casos da serra copo e do "3,6 Litros").

## Rollout (sem banco de teste: produção é o único ambiente)

1. Migration aplicada à mão, antes do deploy (só `ADD COLUMN`, nada é apagado).
2. Deploy com `AI_MODEL_COPY` **vazio no EasyPanel**, ou seja, GLM já ativo. Para
   voltar ao Gemini sem deploy, basta pôr `AI_MODEL_COPY="google/gemini-3-flash-preview"`.
3. A trava de número vale pros dois modelos; dá pra medir quantos avisos saem com cada um.

## Fora de escopo

- Trocar as outras chamadas do `AI_MODEL`. O Gemini descontinuado continua lá até cada
  uma ter o seu teste.
- Corrigir o tamanho do título. Os três modelos ficam abaixo de 55 caracteres na maioria
  dos produtos; isso é problema do prompt, não do modelo.
- Avaliação humana das descrições do comparativo.

## Riscos

- **Amostra pequena:** 10 produtos de um projeto só (ferragem). Outros nichos
  (cosmético, roupa, licenciado) podem se comportar diferente. O rollback é por env,
  sem deploy.
- **Qualidade varia por provedor.** Pedir o mais rápido pode cair num provedor que roda
  o modelo quantizado (mais leve e menos preciso). A invenção da serra aconteceu no
  roteamento padrão, não no rápido, mas um caso não prova nada.
- **Falso positivo na trava.** "3,6 Litros" contra "3.6 L" nos dados, ou um número que
  vem do título da planilha. É só um aviso e não bloqueia nada, então o pior caso é um
  aviso desnecessário.
