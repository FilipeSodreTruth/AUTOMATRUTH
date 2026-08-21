# Colunas redimensionáveis na planilha editável de produtos

## Objetivo

Na aba "Planilha" de `/products` (`components/ProductSheetEditor.tsx`), a
tabela tem largura fixa por coluna via classe Tailwind (`w-32`, `w-24`
etc.) — nomes de produto compridos ficam cortados e não dá pra ver o
conteúdo inteiro de nenhuma célula sem editar. Esta feature deixa o
usuário arrastar a borda de cada cabeçalho de coluna pra ajustar a
largura, igual Planilhas Google/Excel.

## Escopo confirmado com o usuário

- **Colunas afetadas**: Título + as 12 colunas editáveis (SKU, GTIN,
  Marca, NCM, Preço, Estoque, Custo, Peso líquido, Peso bruto, Largura,
  Altura, Profundidade). As 2 últimas colunas (chip de Status e
  indicador "salvando.../✓ salvo/erro") ficam com largura fixa — são
  estreitas e não precisam disso.
- **Persistência**: `localStorage`, uma chave por coluna. Cada
  pessoa ajusta do seu jeito no navegador dela e continua assim nas
  próximas visitas — não é compartilhado entre usuários nem sincronizado
  com o servidor.

## Arquitetura

Hoje a tabela usa `table-layout` padrão (`auto`), onde o navegador decide
a largura de cada coluna com base no conteúdo — isso atrapalha um resize
prático (arrastar pra um valor específico não "gruda" de forma confiável
quando o navegador pode ignorar/ajustar por conta do conteúdo). Troca
pra `table-layout: fixed` com um `<colgroup>` explícito: uma `<col
style={{ width }}>` por coluna, largura 100% controlada pelo estado
React — mesmo padrão usado por qualquer editor de planilha web.

**Estado de larguras**: `Record<string, number>` (chave = a mesma `key`
já usada em `EDITABLE`, mais `"title"`), inicializado lendo
`localStorage` (`sheet-col-width:<key>`) e caindo pros valores padrão
atuais quando não houver nada salvo (convertidos das classes Tailwind
pra pixel: `w-32`→128, `w-40`→160, `w-36`→144, `w-28`→112, `w-24`→96,
`w-20`→80; título usa o `min-w-[260px]` atual → 260).

**Handle de resize**: uma faixa vertical fina (`~6px`) na borda direita
de cada `<th>` redimensionável, cursor `col-resize`. `onMouseDown` marca
a coluna ativa + a posição X inicial + a largura inicial; um listener em
`document` (`mousemove`) atualiza a largura em tempo real (`largura
inicial + deltaX`, com piso de 60px); `mouseup` remove os listeners e
grava o valor final no `localStorage`. Atualização de estado acontece a
cada `mousemove` (arrasto ao vivo, não só no soltar) pra dar feedback
visual imediato, igual Sheets.

**Sem alteração de comportamento de edição/paste**: `handlePaste` e a
lógica de commit por célula continuam iguais — só a largura visual da
coluna muda, nada na lógica de dados.

## Fora de escopo

- Redimensionar as colunas de Status/indicador de salvamento.
- Arrastar pra REORDENAR colunas (só largura).
- Reset de largura por botão — pra voltar ao padrão, o usuário limpa o
  `localStorage` do navegador (não há UI dedicada nesta leva).
