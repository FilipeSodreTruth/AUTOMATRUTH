# Título profissional: receita a partir dos anúncios do topo do ML

Data: 2026-09-23

## Problema

- Títulos curtos: nas últimas 6h, 4 de 18 gerações do GLM (e 2 de 22 do Gemini) saíram
  abaixo de 50 caracteres. Média 53. Caso real: "Vela Led a Pilha Iluminato 12,5cm Creme" (39).
- Ajuste que piora: a instrução "melhore o título, poucos caracteres" foi lida como
  "use poucos caracteres" — 43 → 48 → **39** → 59 (este com enchimento "Decoração Ambiente").
- Erro de grafia do nome: "Iluminato" no título, "Illuminato" na descrição.
- Causa de fundo: o prompt (`lib/ai-copy.ts`) tem **uma** regra de título — "ideal entre 55 e
  60 caracteres, sem inventar termos". Nada sobre o que entra, em que ordem, nem o que não entra.

## Pesquisa

**Limite:** a API do ML (`/categories/{id}`, `settings.max_title_length`) dá **60** em Velas
Decorativas, Taças, Casa, Ferramentas e Informática. Títulos longos (62–86) que aparecem na
busca são anúncios antigos. O `clampTitleSeo` em 60 está certo.

**Orientação do ML** (citada por terceiros — as páginas do ML bloqueiam acesso automático):
produto + marca + modelo + especificações que identificam; sem condição (novo/usado), sem
promoção, sem símbolo; sem termo genérico ("produto incrível").

**Anúncios do topo da busca** (lista.mercadolivre.com.br, 2026-09-23), comparados com os nossos
títulos do mesmo nicho (Casa Adriano):

| Topo do ML | Nosso |
|---|---|
| Jogo 6 Taças De Vinho Tinto 650ml Cristal Bohemia Original | Jogo 6 Taças Canary Cristal 280ml 14cm Relevo Decorado |
| Jogo 6 Taças De Champanhe Espumante Cristal Gastro ... 180ml | Jogo 6 Taças Orbital Bordeaux Cristal 600ml Altura 23cm |
| Vela De Led Eletrônica Chama Viva + 2 Pilhas Aa | Vela Led a Pilha Iluminato 12,5cm Creme |
| Kit 6 Velas De Led Eletrônica Decorativa Com Pilha | — |

O que o topo faz e nós não:
1. **Uso / intenção de busca** logo depois do tipo ("De Vinho Tinto", "Champanhe", "Decorativa").
2. **Sinônimos de busca** do tipo ("Vela De Led **Eletrônica**", "Vinho Tinto **Branco**") —
   cada um captura outra busca.
3. **Marca que o comprador procura** (Bohemia) — nome de LINHA desconhecida (Canary, Orbital,
   Ardea, Iluminato) não é buscado e gasta caracteres no começo.
4. **A medida que o comprador filtra** (ml na taça) — não a altura em cm.
5. **Quantidade no início** quando é kit/jogo ("Jogo 6", "Kit 3").

## Decisão

**Outros nichos** (busca pública, 8 nichos: ferramenta, roupa, autopeça, cosmético,
eletrônico, brinquedo, papelaria, pet): o ESQUELETO vale pra todos; o que muda é o
"atributo que o comprador usa pra escolher" logo depois do tipo — autopeça: veículo + ano;
roupa: gênero + modelagem + tecido; pet: marca/linha + público + peso; cosmético: função +
linha + volume; eletrônico: marca + modelo no começo; brinquedo: personagem + marca + tamanho;
papelaria: quantidade + matérias/folhas + marca; ferramenta: medida + aplicação.
**Correção da regra de linha:** em pet/cosmético/eletrônico/brinquedo a LINHA é termo de busca
(Golden, Meu Cacho, FreeClip, Barbie). O critério não é "linha fora" — é "a palavra aparece em
algum anúncio concorrente?". Títulos de 176–200 caracteres na busca são anúncios de CATÁLOGO
(título da ficha oficial), não referência pro limite de 60.

### 1. Receita no prompt (ordem de prioridade — o que não couber em 60 sai do FIM)
1. Kit/jogo + quantidade, se houver ("Jogo 6", "Kit 3").
2. Tipo do produto, no termo que o comprador digita.
3. Uso / aplicação / ocasião principal, se os dados disserem.
4. Material ou tecnologia que define o produto (Cristal, Led, Inox).
5. A medida que o comprador filtra no nicho (capacidade, voltagem, tamanho, bitola).
6. Marca/linha — entra se o comprador busca por ela. Critério por CÓDIGO (`termosSemBusca`):
   palavra do nome do fornecedor que não aparece em nenhum título de candidato do ML vai pro
   fim. Só essa informação vai pro prompt — o título do concorrente nunca (candidato não
   confirmado não vira dado do produto).
7. Diferencial concreto, cor, ou sinônimo de busca pra completar até 55–60.

Proibido: adjetivo vazio ("Premium", "Elegante", "Original", "Incrível", "Decoração
Ambiente" como enchimento), condição, promoção, símbolo, CAIXA ALTA (marca em "Full Fit", não
"FULL FIT"), e grafia diferente da que está nos dados (copiar nome/marca/linha letra por letra).

Exemplos BOM/RUIM colados na regra, com os casos reais acima.

### 2. Instrução do operador não mexe no tamanho
Linha no prompt: o tamanho 55–60 vale SEMPRE; a instrução do operador muda conteúdo, não
comprimento — a não ser que ele dê um número ("até 45 caracteres").

### 3. Trava mecânica de tamanho mínimo (mesma lição do `clampTitleSeo`)
Título com menos de 50 caracteres → pede de novo UMA vez, dizendo o tamanho atual e a receita
("tem 39; complete com uso, sinônimo de busca ou medida, dos dados — nunca adjetivo"). Se a
segunda vier curta também, fica a MAIOR das duas. Instrução do operador com número explícito
desliga a trava.

## Validação (feita, 2026-09-23)
Mesmos 23 produtos (Casa Adriano, Ferragem Sandi, Papel Art, Mecânica Forte), GLM, só leitura:

| | prompt anterior | receita nova |
|---|---|---|
| 55–60 caracteres | 12/23 | 19/23 |
| abaixo de 50 | 4 | 0 (mínimo 52) |
| "FULL FIT" em caixa alta | 3 | 0 |
| tempo médio / pior | 7,9 s / 18,7 s | 10,5 s / 17,3 s |

Termos novos conferidos contra os dados (24cm, VW, Antiderrapante, Lançador): todos existem.
Ainda fraco: nome de linha às vezes no 3º lugar (Canary, Sheffield); fusível sem "Automotivo".

## Validação planejada (original)
Rodar, só leitura, os ~15 produtos gerados hoje na Casa Adriano (taças, vela, xícaras, jarra)
com o prompt atual x o novo, no GLM: tamanho, presença de uso/sinônimo, nome copiado certo,
enchimento. Comparar com os títulos do topo do ML do mesmo nicho.

## Fora de escopo
- Puxar títulos do topo do ML automaticamente por produto: a API de busca e a de tendências
  dão 403/404 mesmo com a credencial do app. Caminho futuro: a extensão Chrome captura a busca
  pública.

## Riscos
- A receita é uma só para todos os nichos; nicho com regra própria (roupa: tamanho/gênero;
  autopeça: compatibilidade) pode pedir ajuste. A validação usa só casa/decoração e ferragem.
- Sinônimo de busca pode virar keyword stuffing. Limite: no máximo um sinônimo do tipo.
