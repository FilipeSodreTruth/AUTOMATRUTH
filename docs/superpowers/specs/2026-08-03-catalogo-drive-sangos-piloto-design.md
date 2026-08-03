# Catálogo Sangos por Google Drive — desenho do piloto

## Objetivo

Substituir o catálogo em PDF por fotos individuais de uma pasta pública do Google Drive e produzir uma base completa, auditável e utilizável no piloto de Oportunidades do Mercado Livre. O piloto pode usar valores inventados, mas todo valor inventado deve ser identificado como simulação e nunca pode contaminar a avaliação de demanda e concorrência.

Pasta-fonte aprovada:

`https://drive.google.com/drive/folders/1Z3UC0XJTxPtnb3pzUvHX5QoJCpcT-aNs`

## Inventário confirmado

A listagem pública contém dez subpastas. A pasta `DIVULGAÇÃO` contém capas e material institucional e não participa do catálogo de produtos. As outras nove subpastas contêm:

- 214 arquivos de foto de produto;
- 239 SKUs extraídos dos nomes dos arquivos;
- 235 SKUs presentes na planilha anterior, todos com pelo menos uma foto no Drive;
- quatro SKUs adicionais presentes no Drive e ausentes da planilha anterior: `5631`, `5632`, `9459` e `9461`;
- 23 arquivos que representam mais de um SKU; cada SKU terá sua própria linha e poderá apontar para o mesmo arquivo;
- alguns SKUs com mais de uma foto; uma será principal e as demais serão adicionais.

O arquivo `5608.jpg` foi baixado diretamente da pasta pública e validado como JPEG real, 4160×6240, com 4,9 MB. Logo, o piloto não depende da interface HTML do Drive para servir a imagem durante a análise.

## Alternativas consideradas

### 1. Catálogo completo por Drive, com simulação auditável — escolhido

Uma linha por SKU, associação por ID estável do arquivo, fotos originais copiadas para armazenamento privado, campos comerciais simulados e marcados. Elimina PDF e recorte manual.

### 2. OCR ou visão sobre o PDF

Rejeitado para o piloto. O PDF não possui texto pesquisável; OCR acrescentaria custo e risco de códigos lidos incorretamente, mesmo já existindo fotos individuais nomeadas por SKU.

### 3. Correção apenas da tela atual

Rejeitado. Manteria a origem incompleta, o recorte manual e a ausência de vínculo verificável entre linha e foto.

## Contrato da planilha

Arquivo final:

`Catalogo_Sangos_Drive_Verao27-piloto.csv`

Cada uma das 239 linhas terá exatamente estas colunas, nesta ordem:

1. `sku`
2. `nome`
3. `marca`
4. `segmento_publico`
5. `tipo_peca`
6. `tecido_linha`
7. `composicao`
8. `tamanhos`
9. `cores`
10. `pasta_drive`
11. `foto_principal_arquivo`
12. `foto_principal_id_drive`
13. `fotos_adicionais`
14. `custo`
15. `preco_minimo`
16. `estoque_inicial`
17. `peso_bruto_kg`
18. `altura_embalagem_cm`
19. `largura_embalagem_cm`
20. `comprimento_embalagem_cm`
21. `observacoes`
22. `campos_simulados`

Regras:

- `sku` é obrigatório, único e corresponde a um código de quatro dígitos presente no nome de pelo menos um arquivo do Drive.
- `foto_principal_id_drive` usa somente o ID opaco do Google Drive, nunca uma URL arbitrária.
- `fotos_adicionais` usa pares `arquivo::id`, separados por `|`.
- Quando não houver foto adicional, `fotos_adicionais` contém `nenhuma`; quando não houver observação, `observacoes` contém `sem observacoes adicionais`.
- Arquivos com vários SKUs são referenciados pelas linhas de todos os SKUs exibidos.
- A planilha anterior fornece os fatos já disponíveis dos 235 SKUs.
- Os quatro SKUs novos usam o tipo explícito no nome do arquivo quando existir e completam os demais campos por regras simuladas.
- Os quatro SKUs novos têm estes fatos visuais fixos: `5631` = vestido plus size preto de manga curta; `5632` = vestido plus size bordô sem manga; `9459` = regata plus size verde; `9461` = blusa plus size pink de manga curta. Marca e linha vêm da subpasta (`BELLA SANGO'S` ou `SANGO'S NOBRE`); tecido, composição, tamanhos e valores comerciais permanecem simulados e marcados.
- Nenhuma das 22 colunas pode ficar vazia. Quando um campo não possuir valor real, será preenchido por simulação e citado em `campos_simulados`.
- `campos_simulados` contém os nomes das colunas simuladas separados por `|`; quando não houver simulação, contém `nenhum`.
- Valores monetários usam duas casas decimais e ponto decimal no CSV.

## Regras determinísticas de simulação

Os grupos são determinados por `tipo_peca`, sem aleatoriedade:

| Grupo | Custo | Preço mínimo | Estoque | Peso kg | Embalagem A×L×C cm |
|---|---:|---:|---:|---:|---:|
| Blusa, camiseta, regata ou top | 29,90 | 74,90 | 12 | 0,30 | 4×25×30 |
| Shorts, bermuda, calça, legging ou saia | 39,90 | 99,90 | 12 | 0,45 | 6×28×35 |
| Vestido ou macaquinho | 49,90 | 124,90 | 10 | 0,55 | 7×30×38 |
| Conjunto | 69,90 | 174,90 | 8 | 0,70 | 8×32×40 |
| Outro | 34,90 | 89,90 | 10 | 0,40 | 6×28×34 |

Quando composição, tamanhos, cores, tecido ou outro fato não existir na fonte anterior, o gerador usa um valor de piloto compatível com o grupo e registra a coluna em `campos_simulados`. O gerador não altera fatos existentes para torná-los mais convenientes.

Esses valores servem somente para testar persistência, navegação e promoção para precificação. A decisão de oportunidade do Mercado Livre usa apenas catálogo, foto, anúncios oficiais, preços observados e revisão humana; nunca usa os valores comerciais simulados.

## Importação por Drive

A criação de estudo passa a aceitar:

- o CSV completo;
- o link da pasta pública raiz do Google Drive;
- a amostra fixa de 30 produtos.

O PDF deixa de ser obrigatório no modo Drive. O modo antigo por PDF continua disponível para outros clientes, mas não será usado neste piloto.

Para cada produto sorteado, o servidor:

1. valida o formato do ID do arquivo;
2. constrói internamente a URL `drive.usercontent.google.com`, sem aceitar host fornecido pelo CSV;
3. baixa a foto pública com limite de tamanho e tempo;
4. valida tipo real JPEG, PNG ou WebP, dimensões e quantidade máxima de pixels;
5. normaliza a foto para armazenamento privado;
6. registra hash, proveniência e nome do arquivo;
7. cria o item já com `photoStatus = confirmed`.

Falhas são por produto e aparecem antes da pesquisa: arquivo inacessível, tipo inválido, foto grande demais ou ID ausente. Nenhum item com foto inválida fica silenciosamente “confirmado”.

## Persistência

`SourcingItem` passa a armazenar os campos comerciais necessários para preencher a promoção:

- custo;
- preço mínimo;
- estoque inicial;
- peso bruto;
- altura, largura e comprimento da embalagem;
- indicação de dados comerciais simulados.

O `rawRow` mantém o snapshot integral da linha importada. Uma migração adiciona apenas os campos inexistentes; o campo `cost` atual é reutilizado.

## Correção Foto → Perfil

Toda confirmação de perfil deve ser vinculada ao hash da foto atual, mesmo quando não houver observações visuais. Isso corrige o conflito observado no SKU `5608`:

- substituir a foto invalida perfil e pesquisa anteriores;
- confirmar novamente cria uma confirmação ligada ao novo hash;
- um snapshot histórico não bloqueia uma nova confirmação válida;
- retries realmente idênticos continuam idempotentes;
- perfil, consultas e auditoria permanecem atualizados na mesma transação.

## Fluxo da interface

A tela apresenta um indicador de etapas:

`Foto → Perfil → Pesquisa → Comparáveis → Resultado → Precificação`

Regras visuais e funcionais:

- a foto importada do Drive aparece com selo verde grande `Foto confirmada` e sua origem;
- o recorte por PDF não aparece no estudo Drive;
- cada ação mostra carregamento, sucesso ou erro dentro do próprio painel;
- `Confirmar perfil` exibe `Confirmando…` e, após sucesso, `Perfil confirmado`;
- o erro global distante deixa de ser a única indicação de falha;
- o painel de precificação fica oculto até existir uma decisão concluída;
- quando liberado, o formulário vem preenchido com os dados da planilha;
- dados simulados aparecem com aviso destacado `Dados simulados do piloto — não usar como decisão financeira`;
- a promoção exige confirmação humana mesmo com campos preenchidos.

## Validação e relatório de reconciliação

Antes de gerar o CSV, o processo produz um relatório com:

- quantidade de fotos de produto;
- quantidade de SKUs únicos;
- SKUs reaproveitados da planilha anterior;
- SKUs novos;
- fotos sem SKU;
- SKUs sem foto;
- arquivos compartilhados por vários SKUs;
- SKUs com fotos adicionais;
- campos simulados por produto.

A geração falha se houver SKU duplicado, SKU sem foto, referência de arquivo inexistente, coluna obrigatória vazia ou número fora do intervalo aceito.

## Testes de aceitação

1. A reconciliação encontra 214 fotos e 239 SKUs.
2. Os 235 SKUs antigos possuem foto e os quatro novos são adicionados.
3. O CSV final possui 239 linhas, 239 SKUs únicos, 22 colunas e nenhum campo vazio.
4. Um arquivo com dois SKUs gera duas linhas apontando para o mesmo ID.
5. Fotos adicionais do mesmo SKU são agrupadas sem duplicar a linha.
6. A amostra determinística contém 30 SKUs únicos.
7. Os 30 arquivos selecionados são baixados e validados antes de concluir a criação do estudo.
8. Os itens Drive começam com foto confirmada e não exibem recorte PDF.
9. Confirmar perfil sem observação visual grava o hash da foto atual.
10. Trocar foto e confirmar o mesmo perfil não retorna conflito histórico.
11. Erros aparecem no painel da ação correspondente.
12. A precificação permanece oculta antes da conclusão e aparece preenchida depois dela.
13. Nenhum valor marcado como simulado participa do cálculo de oportunidade.

## Fora do escopo

- escrever ou modificar arquivos dentro do Google Drive;
- pastas privadas que exigem OAuth;
- sincronização contínua com alterações futuras no Drive;
- considerar valores simulados como validação financeira real;
- OCR de catálogos em PDF.

O artefato gerado será salvo localmente no repositório. Escrever a planilha dentro do Drive exigiria autorização Google de escrita e não é necessário para este piloto.
