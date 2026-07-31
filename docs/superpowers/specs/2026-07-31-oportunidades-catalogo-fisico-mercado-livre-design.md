# Oportunidades de catálogo físico no Mercado Livre — Design

- **Data:** 2026-07-31
- **Status:** Aprovado no brainstorming — pronto para plano de implementação
- **Escopo:** piloto com 30 produtos de vestuário sorteados entre 235 itens de um catálogo físico, sem histórico de vendas online, para identificar quais merecem investigação ou teste no Mercado Livre com base em evidências rastreáveis.

## 1. Contexto e problema

O cliente possui produtos próprios vendidos apenas no varejo físico. O objetivo não é
descobrir o que ele já vende mais, mas analisar seu catálogo e priorizar os produtos com
melhores sinais de oportunidade no Mercado Livre.

O material do piloto está em `assets/products/`:

- um CSV com 235 produtos;
- três catálogos em PDF;
- código, nome, tamanhos, tipo, tecido/linha, marca, segmento, página do PDF e referência de foto para cada produto;
- custo, preço e composição ausentes nesta etapa.

Distribuição observada no CSV:

- 94 produtos Sango's Fitness;
- 82 Sango's Malhas;
- 33 Conexão Fatal;
- 26 Bella Sango's;
- 108 produtos Adulto, 81 Plus Size, 21 Masculino, 14 Masculino G1-G4, 9 Juvenil e 2 Infantil.

As referências de foto (`4726.jpg`, por exemplo) não existem como arquivos separados;
as fotos estão incorporadas aos PDFs. A importação deve renderizar/extrair candidatos e
exigir confirmação da associação nos 30 itens do piloto.

Nesta rodada, o CSV é associado ao arquivo `CATÁLOGO VERÃO 2027 (3).pdf`, cujas páginas
constam na coluna `Página do PDF`. Os outros dois PDFs ficam como material suplementar e
não criam novos itens nem substituem fotos sem uma ação explícita do operador.

### 1.1 O que já existe

O projeto já contém uma primeira implementação de sourcing:

- `SourcingBatch` e `SourcingItem` no Prisma;
- `/sourcing` e `SourcingWorkbench`;
- criação e retomada de lotes;
- análise item a item;
- escolha manual de candidato;
- `lib/sourcing-analyze.ts`, que cruza catálogo, concorrentes, highlights e trends.

Essa base reduz o trabalho de infraestrutura, mas o motor atual não serve como decisão
final para este caso. Ele procura casar um produto específico por GTIN/nome e produz um
score heurístico que usa quantidade de concorrentes como proxy de demanda. Roupas próprias
sem GTIN exigem comparação por arquétipo (tipo, público, modelagem, tecido e diferencial),
e não a busca de um produto idêntico. O próprio código atual reconhece que a API não expõe
o volume exato de vendas dos concorrentes.

## 2. Objetivo e princípio de verdade

A nova seção **Oportunidades** deve responder:

> Entre os produtos deste catálogo físico, quais apresentam evidências suficientes para
> serem investigados ou testados no Mercado Livre, e por quê?

O sistema não promete que um produto venderá e não estima unidades mensais sem fonte.
Toda informação exibida pertence a uma das classes abaixo:

1. **Fato do catálogo:** dado fornecido pelo cliente no CSV/PDF.
2. **Mercado Livre — oficial:** resposta de API oficial.
3. **Página pública — observado:** conteúdo efetivamente capturado no site, com URL e data.
4. **Sistema — inferência:** classificação visual, comparabilidade ou cálculo derivado, com confiança e explicação.

Ausência de evidência não vira zero de demanda. O resultado correto é
`evidência insuficiente` ou `análise inconclusiva`.

## 3. Escopo do piloto

### 3.1 Incluído

- Mercado Livre Brasil (`MLB`) apenas.
- Uma rodada com 30 produtos do catálogo recebido.
- Sorteio aleatório estratificado e reproduzível.
- Perfil da roupa construído com dados do catálogo e observações da foto.
- Três a cinco pesquisas por produto.
- APIs oficiais como fonte principal.
- Captura das páginas públicas como fonte complementar.
- Revisão humana de categoria, foto e comparáveis ambíguos.
- Demanda, pressão competitiva, faixa de preço e confiança separadas.
- Lista de decisões e detalhe com todas as provas.
- Custo e lote solicitados somente para os finalistas.
- Cálculo financeiro dos finalistas usando a precificação oficial já existente.

### 3.2 Fora de escopo

- AvantPro ou qualquer outra extensão paga.
- Fornecedor externo de inteligência de mercado.
- Shopee, TikTok Shop, Amazon ou outros marketplaces.
- Previsão de unidades vendidas por mês.
- Histórico de vendas do próprio cliente.
- Compra automática de estoque ou publicação automática de anúncio.
- Analisar os 235 itens nesta primeira rodada.
- Usar avaliações, posição patrocinada ou quantidade de anúncios isoladamente como prova de demanda.

## 4. Amostra dos 30 produtos

O sorteio será aleatório dentro de estratos, não um `shuffle` simples. Um sorteio simples
poderia selecionar muitas regatas semelhantes e não testar a capacidade do método em
diferentes segmentos.

### 4.1 Estratégia

1. Agrupar por `Marca + Segmento`.
2. Distribuir as 30 vagas proporcionalmente ao tamanho dos grupos, garantindo pelo menos
   uma vaga para cada marca e para cada segmento com cinco ou mais itens.
3. Dentro de cada grupo, sortear por `Tipo`, limitando a concentração de um mesmo tipo
   quando existirem alternativas.
4. Usar um gerador determinístico com `sampleSeed` persistido.
5. Salvar um manifesto com os 30 códigos escolhidos, ordem do sorteio, estrato e hash do
   arquivo de origem.

O operador pode refazer o sorteio, mas isso cria uma nova rodada e uma nova semente; não
altera silenciosamente uma rodada iniciada.

## 5. Arquitetura

A feature evolui `SourcingBatch`/`SourcingItem` em vez de criar um sistema paralelo.
A nova entrada do menu se chama **Oportunidades** e usa a rota `/oportunidades`.
`/sourcing` redireciona para `/oportunidades`, preservando links existentes; não haverá
duas interfaces independentes para o mesmo lote.

### 5.1 Componentes

#### A. Importador do catálogo

Responsabilidades:

- ler o CSV preservando código, nome, marca, segmento, tipo, tecido/linha, tamanhos,
  cores, página e observações;
- calcular hash do arquivo;
- localizar o PDF de origem;
- renderizar a página indicada e criar candidatos de recorte/foto;
- permitir que o operador confirme ou corrija a foto dos 30 sorteados;
- nunca declarar a foto confirmada apenas porque o número da página coincide.

O piloto aceita confirmação manual dos 30 recortes. Extração completamente automática
dos 235 itens não é requisito desta entrega.

#### B. Perfilador de roupa

Produz um perfil estruturado por item:

```ts
type ApparelOpportunityProfile = {
  productCode: string;
  garmentType: string | null;
  audience: string | null;
  fabricLine: string | null;
  sizes: string[];
  colors: string[];
  features: Array<{
    value: string;
    source: "catalog" | "photo_observation";
    confidence: "high" | "medium" | "low";
  }>;
};
```

Dados do CSV têm precedência. A análise visual pode sugerir modelagem, comprimento,
decote, cintura, bolso e outros elementos visíveis, mas não composição, proteção UV ou
tecnologia que a foto não comprove. Atributos observados são editáveis e auditados.

#### C. Planejador de pesquisa

Gera de três a cinco consultas com objetivos diferentes:

- tipo + público;
- tipo + segmento;
- tipo + tecido/linha;
- tipo + diferencial verificável;
- versão curta de alta abrangência.

Exemplo para uma legging plus size com bolso em suplex:

- `legging feminina plus size`;
- `legging academia plus size bolso`;
- `calça legging suplex feminina bolso`;
- `legging zero transparência plus size`.

Cada consulta registra texto, motivo, categoria pretendida, estado, tentativa e horários.
Uma consulta ruim pode ser desativada sem apagar suas evidências.

#### D. Coletor oficial Mercado Livre

Usa `meli-client.ts` e a credencial técnica já existente. Esta pesquisa não exige a conta
de vendedor do cliente, pois trabalha com mercado/categorias e páginas públicas.

Fontes do piloto:

- preditor/descoberta e árvore de categorias;
- `/highlights/MLB/category/{categoryId}` para até 20 mais vendidos;
- `/trends/MLB/{categoryId}` para tendências semanais;
- detalhe de produtos/itens e ofertas de catálogo quando disponíveis;
- preços, tipo de anúncio, frete e atributos retornados oficialmente.

Respostas brutas são persistidas como evidência. Se um endpoint não disponibilizar um
campo, não haverá tabela local nem valor de IA como fallback.

#### E. Captura de páginas públicas

Reaproveita a infraestrutura da extensão usada na busca/revisão de concorrentes. A nova
fila abre as consultas preparadas e captura somente dados visíveis e públicos:

- ID/URL do anúncio;
- título e preço exibido;
- posição observada;
- indicação de patrocinado;
- Full/frete grátis quando visível;
- vendedor/reputação quando visível;
- avaliações e outros indicadores exibidos, sem convertê-los automaticamente em vendas.

Cada captura guarda URL, consulta, posição, horário e payload bruto. Quando possível,
guarda também prova visual. A posição é usada para descrever oferta e concorrência, não
como prova isolada de demanda.

#### F. Curador de comparáveis

Consolida resultados das consultas e remove duplicatas por ID/URL. Cada anúncio recebe:

- `included` ou `excluded`;
- motivos de inclusão;
- motivos de exclusão;
- confiança de comparabilidade;
- decisão automática ou humana;
- autor e horário da revisão, quando manual.

Filtros mínimos:

- tipo de peça;
- público/segmento;
- adulto, juvenil e infantil;
- tamanhos comuns e plus size;
- peça avulsa, conjunto e kit;
- varejo e atacado;
- novo e usado;
- tecido/linha quando alterar materialmente a proposta;
- diferencial central, como UV 50+, bolso ou zero transparência.

Itens de baixa confiança não alimentam a conclusão antes da revisão humana.

#### G. Classificador determinístico

Não usa LLM para decidir. Recebe apenas o perfil confirmado, comparáveis aprovados e
evidências persistidas. Produz níveis e motivos, sem score opaco.

#### H. Interface Oportunidades

Visão de lista densa com filtros por decisão:

- Investigar primeiro;
- Testar lote pequeno;
- Pedir mais informações;
- Não priorizar agora;
- Análise inconclusiva.

Colunas principais:

- produto;
- demanda;
- concorrência;
- preço observado;
- confiança;
- decisão;
- progresso/pendência.

O detalhe mostra foto, perfil pesquisado, justificativa, evidências oficiais, capturas,
comparáveis incluídos/excluídos e a próxima ação.

## 6. Persistência

### 6.1 Evolução dos modelos existentes

`SourcingBatch` ganha estes campos lógicos (nomes finais mantidos no schema):

- `marketplace String @default("mercado_livre")`;
- `studyType String @default("legacy")`, usando `catalog_opportunity` nesta feature;
- `sampleSeed String?`;
- `sampleStrategy String?`;
- `sourceFileName String?`;
- `sourceHash String?`;
- `snapshotStartedAt DateTime?`;
- `snapshotCompletedAt DateTime?`;
- estados `draft | sampling | profiling | researching | review | completed | partial_failure`.

`SourcingItem` mantém compatibilidade com o fluxo atual e adiciona campos nullable:

- texto: `sourceCode`, `brand`, `segment`, `garmentType`, `fabricLine`, `sizesJson`,
  `colorsJson`, `sourcePhotoRef`, `photoStatus`, `photoUrl`, `profileJson`, `categoryId`,
  `categoryStatus`, `demandLevel`, `competitionLevel`, `priceEvidenceJson`,
  `evidenceConfidence`, `conclusion`, `conclusionReasons`, `researchStatus`,
  `researchError`;
- inteiro: `sourcePage`.

O campo legado `score` não governa esta feature e será gravado como `null` nos lotes
`catalog_opportunity`. O JSON legado `analysis` não é removido nesta entrega.

### 6.2 Novas entidades de auditoria

#### `SourcingResearchQuery`

Uma linha por consulta planejada: item, texto, finalidade, categoria, estado, tentativa,
erro e horários. Permite retomar a rodada sem repetir o que já foi concluído.

#### `SourcingComparable`

Uma linha por anúncio candidato: item do estudo, ML item/product ID, URL, título, preço,
seller, flags públicas, consulta de origem, `included`, motivos, confiança e revisão.

#### `SourcingEvidence`

Snapshot genérico e imutável: lote/item/consulta, fonte (`ml_official`, `public_page`,
`catalog`, `photo_observation`), endpoint/URL, payload bruto, referência visual, hash,
`capturedAt` e `staleAt`.

Essas entidades evitam enterrar toda a auditoria em um único JSON e permitem explicar
qualquer conclusão sem refazer a pesquisa.

## 7. Regras de decisão

### 7.1 Evidência de demanda

Fonte principal:

- ranking oficial dos 20 mais vendidos da categoria;
- tendências oficiais da categoria, atualizadas semanalmente.

Níveis:

- **Forte:** peça altamente comparável entre os mais vendidos ou termo específico entre
  as principais tendências, com comparabilidade confirmada.
- **Moderada:** peças/termos próximos, mas com diferenças relevantes de proposta,
  público, tecido ou modelagem.
- **Insuficiente:** nenhuma evidência específica encontrada. Não significa demanda zero.

Quantidade de concorrentes, avaliações ou posição patrocinada não elevam demanda por si
sós. O sistema pode exibi-las como contexto, mas não tratá-las como vendas.

### 7.2 Pressão competitiva

Usa comparáveis aprovados para medir:

- quantidade de anúncios e vendedores distintos;
- presença relativa dos três vendedores mais recorrentes;
- anúncios patrocinados na amostra observada;
- concentração em catálogo;
- dispersão dos preços;
- Full, frete grátis e reputação quando visíveis.

Níveis:

- **Baixa:** mercado distribuído, preços não comprimidos e espaço observável para entrada.
- **Média:** concorrência saudável, exigindo preço e anúncio adequados.
- **Alta:** concentração, anúncios fortes ou compressão de preço relevantes.

Os limites iniciais serão configuráveis e marcados como `pilot-v1`. A revisão dos 30
itens calibrará os limiares; eles não serão apresentados como universais.

Para `pilot-v1`, cada indicador só é calculado sobre comparáveis aprovados. São alertas
de pressão:

- os três vendedores mais recorrentes ocupam pelo menos 60% da amostra;
- patrocinados ocupam pelo menos 40% das posições observadas;
- ofertas de catálogo ocupam pelo menos 60% da amostra;
- a faixa central é comprimida: `IQR / mediana <= 15%`, com ao menos 15 preços válidos;
- Full ou frete grátis aparecem em pelo menos 70% dos comparáveis quando o campo estiver disponível.

Concorrência é **alta** com dois ou mais alertas, **média** com um e **baixa** sem alertas.
Se menos de três desses cinco indicadores puderem ser calculados, o nível recebe confiança
baixa e não participa de recomendação automática. Os limiares ficam versionados na
evidência da rodada.

### 7.3 Faixa de preço

Exibe:

- menor preço válido;
- mediana;
- quartis/faixa central de 50%;
- preços dos comparáveis presentes nos destaques;
- recortes por frete grátis, Full e tipo de anúncio quando houver amostra suficiente.

Outliers são marcados com regra explícita e permanecem acessíveis. Sem custo, preço mínimo
e lote do cliente, não existe aprovação financeira.

### 7.4 Confiança

- **Alta:** categoria confirmada, pesquisas consistentes e pelo menos 15 comparáveis válidos.
- **Média:** 8 a 14 comparáveis ou divergência limitada entre consultas.
- **Baixa:** menos de 8 comparáveis, categoria ambígua, foto incerta ou resultados misturados.

Os números 8 e 15 são hipóteses de piloto e serão revisados ao final. Confiança baixa
bloqueia recomendação automática.

### 7.5 Matriz final

| Resultado | Regra |
|---|---|
| Investigar primeiro | Demanda forte + concorrência baixa/média + confiança alta/média |
| Testar lote pequeno | Demanda moderada com espaço competitivo, ou demanda forte com concorrência alta |
| Pedir mais informações | Mercado parece interessante, mas atributos do produto estão ambíguos |
| Não priorizar agora | Evidência insuficiente combinada com concorrência alta |
| Análise inconclusiva | Confiança baixa, fontes indisponíveis ou divergência não resolvida |

`Não priorizar agora` não significa que a peça nunca venderá. Significa apenas que, com
os sinais disponíveis na data da rodada, outros itens merecem atenção primeiro.

## 8. Etapa financeira dos finalistas

Somente itens classificados como `Investigar primeiro` ou escolhidos manualmente avançam.
O operador solicita ao cliente:

- custo unitário;
- preço mínimo aceitável, se houver;
- quantidade disponível ou capacidade inicial de produção/estoque;
- peso e embalagem quando necessários à cotação oficial.

A etapa reutiliza a engine de precificação oficial existente para taxa, frete e margem.
O resultado de mercado e a viabilidade financeira permanecem separados:

- oportunidade de mercado;
- preço competitivo observado;
- margem possível;
- recomendação de lote de teste como decisão humana.

## 9. Falhas, atualização e auditoria

- A rodada usa um snapshot temporal comum para os 30 produtos.
- Trends expiram em sete dias.
- Preços, anúncios e páginas públicas são coletados novamente a cada nova rodada.
- HTTP 429 e 5xx usam retry/backoff e retomada.
- Falha da captura pública não apaga a coleta oficial; marca a análise como incompleta.
- Categoria ambígua exige confirmação.
- Fonte ausente não recebe fallback inventado.
- Produtos incompletos ficam fora da ordenação principal, não entram como nota zero.
- Divergências reduzem confiança e permanecem visíveis.
- Correções humanas registram valor anterior, novo valor, autor, data e motivo.
- Nenhum dado pessoal de compradores é coletado.

Resultados parciais são persistidos. Parar e continuar não refaz consultas concluídas e
não troca silenciosamente o snapshot original.

## 10. Critérios de sucesso do piloto

O piloto valida o método, não a obrigação de encontrar vencedores. Ele passa quando:

1. 30/30 produtos estão ligados à foto correta.
2. Nenhuma recomendação confiante usa categoria errada.
3. Pelo menos 85% dos anúncios classificados como comparáveis são aceitos na revisão humana.
4. Toda conclusão possui fonte e data.
5. Toda exclusão possui motivo.
6. Mesma entrada e mesmo snapshot produzem a mesma classificação.
7. Falhas e ausências aparecem como pendência ou inconclusão.
8. Um operador entende a decisão sem ler código ou aceitar uma nota opaca.

Encontrar zero produtos comprovados é um resultado válido se as evidências sustentarem
essa conclusão.

## 11. Testes

### 11.1 Unitários

- parser do CSV e preservação de campos;
- sorteio estratificado, distribuição e repetibilidade por seed;
- perfil com precedência do catálogo sobre inferência visual;
- gerador de três a cinco consultas sem duplicação;
- deduplicação de anúncios;
- filtros de público, tamanho, peça, kit, condição e atacado;
- mediana, quartis e outliers;
- níveis de demanda, concorrência e confiança;
- bloqueio de conclusão quando confiança for baixa;
- matriz final determinística.

### 11.2 Integração

- fixtures de highlights, trends, categorias, produtos e itens;
- persistência imutável de evidências;
- retry e retomada após 429/5xx;
- captura pública completa e parcial;
- revisão humana de comparável e trilha de alteração;
- expiração de fonte sem apagar o snapshot anterior;
- cálculo financeiro apenas para finalistas com dados mínimos.

### 11.3 Ponta a ponta

- importar o catálogo fornecido;
- sortear os 30 itens;
- confirmar 30 fotos;
- pesquisar, pausar e retomar;
- revisar comparáveis;
- abrir lista e detalhe;
- selecionar finalistas;
- preencher custo/lote e executar viabilidade financeira;
- exportar o relatório final.

## 12. Rollout

1. Rota e ações restritas a admin durante o piloto.
2. Rodada única com os 30 itens e revisão manual de todos os comparáveis sugeridos.
3. Registrar falsos positivos, falsos negativos, consultas ruins e categorias incorretas.
4. Calibrar filtros e limiares `pilot-v1` sem alterar o snapshot original.
5. Decidir, com os resultados, se a análise dos 235 itens é justificável.

Nenhuma expansão para outros marketplaces ou automação total dos PDFs acontece antes da
revisão formal deste piloto.

## 13. Referências oficiais

- Mais vendidos: https://developers.mercadolivre.com.br/pt_br/gerenciamento-perguntas-respostas/mais-vendidos-no-mercado-livre
- Tendências: https://developers.mercadolivre.com.br/pt_br/relatorios-de-faturamento/tendencias
- Busca de itens: https://developers.mercadolivre.com.br/pt_br/convivencia-me1-me2/itens-e-buscas
- Categorização: https://developers.mercadolivre.com.br/pt_br/publicacao-de-produtos/categorizacao-de-produtos
