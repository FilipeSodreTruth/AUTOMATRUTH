export type PatchNote = {
  date: string; // "YYYY-MM-DD"
  title: string;
  description: string;
};

// Painel "Novidades" da equipe interna. Entra o que o operador PERCEBE na tela
// (botao, tela, comportamento), no mesmo commit da mudanca; correcao interna e
// refactor nao entram. Mais recente PRIMEIRO; 1-2 frases, sem termo tecnico.
export const PATCH_NOTES: PatchNote[] = [
  {
    date: "2026-12-26",
    title: "Ícone da Shopee",
    description: "A sacola aparece centralizada, sem o pedaço de letra que sobrava ao lado, nos temas claro e escuro."
  },
  {
    date: "2026-12-26",
    title: "Ajustes do cliente antes de enviar preços",
    description: "Quando o cliente pede ajuste, o envio daquele produto para a loja fica bloqueado. Reveja o preço e aprove uma nova proposta para liberar o envio."
  },
  {
    date: "2026-12-26",
    title: "Conferência de envios interrompidos",
    description: "Em projetos com multiloja habilitado, abra Revisar e escolha Conferir envio para comparar os valores com o Bling. Encerrar a pendência não reenvia preços."
  },
  {
    date: "2026-12-26",
    title: "Retomada da importação de fotos",
    description: "Se uma foto falhar, repita a importação do mesmo produto. As fotos já recebidas nessa tentativa usam o mesmo espaço e as referências salvas no cadastro são preservadas."
  },
  {
    date: "2026-12-25",
    title: "Confirmação de envio na vitrine",
    description: "O cliente vê quais ajustes de cadastro ainda estão em rascunho. Ao enviar um pedido de preço, recebe a confirmação e pode conferir a lista de ajustes que falta enviar."
  },
  {
    date: "2026-12-25",
    title: "Pedidos do cliente no cadastro e na precificação",
    description: "Filtre os ajustes do cliente em Produtos. Abra o cadastro para ver o comentário e o preço que o cliente recebeu em cada loja. Use Rever preço para ir ao cartão da plataforma."
  },
  {
    date: "2026-12-25",
    title: "Ajustes de cadastro pelo link da vitrine",
    description: "O cliente pode indicar correções de título, descrição e fotos mesmo ao conferir os preços. Depois do envio, o cartão do projeto mostra os pedidos e leva a equipe aos produtos que precisam de correção."
  },
  {
    date: "2026-12-25",
    title: "Aprovação de preços na vitrine",
    description: "Ative a aprovação de preços ao compartilhar a vitrine. O cliente pode comparar plataformas por produto, aprovar os valores ou pedir ajustes com comentário. Acompanhe as respostas na prévia do projeto."
  },
  {
    date: "2026-12-25",
    title: "Composição e promoções na Shopee e no TikTok Shop",
    description: "No cartão do produto, confira as despesas e simule o desconto que mantém a margem desejada. A simulação usa as tarifas do preço final e mostra separadamente o resultado com afiliado no TikTok."
  },
  {
    date: "2026-12-25",
    title: "Conferência por produto no Bling",
    description: "O lote reúne as lojas em uma linha por produto. Filtre pendências, busque pelo SKU de uma variação e abra o produto para conferir preços anteriores e vínculos."
  },
  {
    date: "2026-12-25",
    title: "Conferência de preços por loja no Bling",
    description: "Nos projetos habilitados, selecione os produtos e as lojas para conferir vínculos e preços antes de confirmar o envio. A Gestão de Anúncios pode sincronizar alterações com o Mercado Livre automaticamente."
  },
  {
    date: "2026-12-25",
    title: "Composição e promoções no cartão do Mercado Livre",
    description: "Confira o que sobra da venda e simule descontos no próprio cartão. O cálculo de cupom por margem considera o custo atualizado do produto."
  },
  {
    date: "2026-12-25",
    title: "Preços e vínculos no Bling",
    description: "Na prévia do Mercado Livre, confira o código do anúncio. Se faltar o ID do Bling, consulte o SKU e confirme o vínculo antes de gerar outra prévia. A associação não envia preços."
  },
  {
    date: "2026-12-25",
    title: "Confirmação de envio ao ERP",
    description: "Se o Bling ou Olist demorar demais, o lote continua e mostra quais produtos ficaram sem confirmação. Confira esses itens no ERP antes de reenviar."
  },
  {
    date: "2026-12-25",
    title: "Fotos de anúncio em JPEG",
    description: "As novas fotos de anúncio são salvas em JPEG com até 990 KB para facilitar o envio à Shopee pelo Bling. As imagens anteriores e seus links continuam como estavam."
  },
  {
    date: "2026-12-25",
    title: "Truth Vendas na Pré-venda",
    description: "Abra Truth Vendas no simulador para baixar a versão mais recente e instalar no Chrome. A extensão pesquisa concorrentes por produto ou catálogo. Removemos as capturas pela antiga Truth Capture nas outras telas e preservamos os registros salvos."
  },
  {
    date: "2026-12-25",
    title: "Fotos por link",
    description: "Agora o sistema também reconhece fotos JPEG, PNG, GIF e WebP quando o serviço de origem envia o arquivo como binário genérico."
  },
  {
    date: "2026-12-25",
    title: "Centavos no plano comercial",
    description: "O CSV da Pré-venda agora arredonda a sobra por venda da mesma forma que a tela e o PDF."
  },
  {
    date: "2026-12-25",
    title: "Compartilhe uma simulação com sua equipe",
    description: "No Histórico da Pré-venda, escolha Minha equipe para compartilhar uma cópia. Em Arquivo, baixe o plano comercial com margens e próximos passos por produto e canal."
  },
  {
    date: "2026-12-25",
    title: "Simule a margem em quatro marketplaces",
    description: "Informe a empresa uma vez e alterne entre Mercado Livre, Shopee, TikTok Shop e Amazon DBA. Compare o que sobra por venda ao igualar o preço de um concorrente. A apresentação e o PDF focam nos resultados por produto."
  },
  {
    date: "2026-12-25",
    title: "Apresente a margem por produto ou pelo catálogo",
    description: "A Pré-venda destaca a sobra por unidade e a distância até a meta. Explore os custos no gráfico, compare anúncios e abra um produto direto da apresentação do catálogo. O resumo separa preços simulados e informados."
  },
  {
    date: "2026-12-25",
    title: "Compare o catálogo do fornecedor na Pré-venda",
    description: "Importe Excel, CSV, Word, PDF, JPG ou PNG e revise até 100 produtos por reunião. A tabela compara frete, sobra e margem e calcula o preço para atingir a meta quando só há custo. A leitura automática usa IA para imagens, PDFs e conteúdo sem padrão. Se preferir, selecione Somente local."
  },
  {
    date: "2026-12-25",
    title: "Envio de várias fotos em sequência",
    description: "Fotos próprias, referências e extras agora são enviadas uma por vez. Se o envio parar, a tela mostra qual arquivo falhou e quantas fotos já foram salvas."
  },
  {
    date: "2026-12-24",
    title: "Revisão do cadastro com apontamentos",
    description: "O gestor agora revisa os anúncios no formato da vitrine e aponta o que corrigir em cada título, descrição ou foto. Os pedidos aparecem no topo do produto, e o cliente aprova pela própria vitrine depois da aprovação interna."
  },
  {
    date: "2026-12-02",
    title: "Erros do robô de fotos aparecem no app",
    description: "Quando o robô de fotos falha no PC de um operador, o motivo agora chega ao app, na aba Erros do robô em Uso e gasto. Mostra projeto, produto, sistema (Windows/Mac), versão do Codex e a mensagem do erro, sem depender de print do terminal."
  },
  {
    date: "2026-11-05",
    title: "Planilha com seleção de blocos e famílias agrupadas",
    description: "A aba Planilha agora tem uma grade escura única com todas as colunas. Selecione blocos, linhas ou colunas, copie e cole do Excel/Sheets e use Salvar alterações para gravar as edições. Famílias permanecem agrupadas antes dos produtos simples."
  },
  {
    date: "2026-10-21",
    title: "Fotos das variações na exportação Olist",
    description:
      "A exportação para o Olist agora envia as fotos próprias ou aprovadas de cada variação ao SKU correspondente. Para produtos já cadastrados, exporte novamente com a opção de atualizar. Falhas no envio das fotos aparecem como aviso."
  },
  {
    date: "2026-10-21",
    title: "Organize a planilha de produtos com IA",
    description:
      "Em Importar, use Organizar com IA para enviar um CSV ou colar textos de produtos. Confira e edite a prévia com SKU, SKU do pai e custo antes de importar. Dados ausentes ficam vazios com avisos para revisão."
  },
  {
    date: "2026-10-21",
    title: "Baixe a planilha de exemplo para cadastrar produtos",
    description:
      "A tela Importar agora tem o botão Baixar planilha de exemplo. O modelo inclui Custo e SKU do pai, com exemplos de produtos simples, principais e variações para substituir pelos seus dados."
  },
  {
    date: "2026-10-21",
    title: "Atualize SKUs e vínculos das variações pela planilha",
    description:
      "Exporte o CSV de Produtos e preserve a coluna ID. Agora você pode editar Código SKU e SKU do pai para renomear produtos e reassociar variações. Trocar o SKU do principal atualiza seus vínculos automaticamente, mantendo fotos e textos."
  },
  {
    date: "2026-10-21",
    title: "Escolha os anúncios usados na comparação",
    description:
      "Em Oportunidades, marque os anúncios equivalentes ou use “Usar só este”. A escolha é salva e atualiza a comparação, os vereditos e a planilha, mantendo os preços-alvo já calculados."
  },
  {
    date: "2026-10-20",
    title: "Varredura pede login antes de começar",
    description:
      "O comando de oportunidades abre a sessão salva do Mercado Livre e espera você confirmar o login no terminal antes da primeira busca. A coleta tem pausas entre produtos e aguarda sua ação quando o Mercado Livre solicita uma verificação."
  },
  {
    date: "2026-10-20",
    title: "Use sua descrição pronta e gere só o título",
    description:
      "No campo de descrição manual, escolha entre salvar o texto como referência e gerar o anúncio ou usar a descrição como está e gerar apenas o título. A descrição pronta mantém seu conteúdo e suas quebras de linha, inclusive na exportação."
  },
  {
    date: "2026-10-15",
    title: "Custo do cadastro atualizado na precificação",
    description: "Alterou o custo de um produto? A precificação, as simulações e a planilha passam a usar o valor atual para calcular lucro e margem. Tentativas que falharam por falta de custo voltam a aguardar geração. O preço de venda só muda quando você gera ou escolhe outro preço."
  },
  {
    date: "2026-09-24",
    title: "Sugestões de fotos com mais variedade",
    description:
      "A IA agora busca combinar cenas ambientadas, especificações ou diferenciais do produto e outros enquadramentos, evitando sugerir vários closes parecidos. Detalhes visuais e informações precisam continuar sustentados pelas fotos e dados do produto."
  },
  {
    date: "2026-09-23",
    title: "Títulos mais completos, no padrão dos anúncios que mais aparecem no ML",
    description:
      "A IA segue agora a ordem dos anúncios do topo da busca: tipo do produto, pra que serve, a medida que o comprador filtra e a marca. Título com menos de 50 caracteres é refeito na hora. No ajuste, pedir \"poucos caracteres\" não encurta mais o título; pra mudar o tamanho, diga o número (\"até 45 caracteres\")."
  },
  {
    date: "2026-09-23",
    title: "Aviso quando a descrição cita uma medida que não está nos dados",
    description:
      "Se a IA escrever um número com unidade (ex.: 29mm, 500ml) que não aparece nos dados do produto, o painel de texto mostra \"⚠ Confira\" com a medida. Nada é bloqueado: é só pra você revisar antes de aprovar. O título e a descrição também passam a ser gerados por um modelo novo, mais barato e mais preciso."
  },
  {
    date: "2026-09-22",
    title: "Sugestão de fotos por nicho na aba Imagens",
    description:
      "Um botão novo em \"Imagens extras por referência\" pede à IA uma lista de fotos que o anúncio daquele nicho costuma ter — outro ângulo, zoom no material, o kit com as peças separadas. Ela lê as fotos reais do produto e só sugere o que dá pra mostrar sem inventar. Você escolhe até 2 e o robô gera nas Referências 1 e 2."
  },
  {
    date: "2026-09-17",
    title: "Planilha de precificação com aba \"Como preencher\"",
    description:
      "A planilha baixada ganhou uma quarta aba com o passo a passo: o que é cada cor, o que ajustar na linha de parâmetros, o que conferir e o que mudar produto a produto, e como ler margem e ROAS mínimo. E impostos, anúncio e margem desejada vêm vazios nos produtos: vazio segue a linha de parâmetros, e digitar um valor muda só aquele produto."
  },
  {
    date: "2026-09-16",
    title: "Planilha de precificação mais simples para anúncios",
    description:
      "A coluna TACOS virou \"Anúncio (% do preço)\": quanto do preço de venda você separa para anúncio, sem precisar ter faturamento para calcular. As colunas \"% via anúncio\" e \"ROAS objetivo\" saíram de vista; a meta da campanha passa a ser o ROAS mínimo, que já vem pronto. O Desconto/cupom agora é preenchido produto a produto, sem valor único para a aba toda."
  },
  {
    date: "2026-09-14",
    title: "Planilha de precificação com TACOS, ROAS, afiliado e parâmetros por aba",
    description:
      "Cada aba ganhou uma linha de parâmetros (impostos, desconto, TACOS, margem desejada): troque ali e todos os produtos seguem, e o preço de venda refaz sozinho para bater a margem. O custo de anúncio entra como TACOS e, informando quanto do faturamento vem de anúncio, a planilha diz o ROAS objetivo para pôr no Mercado Ads ou no Shopee Ads; na Shopee, a comissão de afiliado entra no preço pela fatia de vendas que vem dos afiliados. Também chegaram Embalagem, Desconto/cupom e Preço mínimo.",
  },
  {
    date: "2026-09-10",
    title: "Precificação ML: escolha Clássico ou Premium antes de gerar",
    description:
      "As regras da rodada ganharam o campo Tipo de anúncio: a margem passa a ser calculada com a comissão do tipo escolhido, em vez de sempre Premium. E o preço de venda digitado em Simular anúncio agora fica salvo ao sair do campo, sem voltar pro recomendado depois de recarregar a página.",
  },
  {
    date: "2026-09-10",
    title: "Planilha da Shopee agora recalcula a taxa sozinha",
    description:
      "Na aba Shopee da planilha de precificação, comissão e taxa fixa seguem a tabela da Shopee por faixa de preço: troque o preço de venda e a conta muda de faixa sozinha (20% + R$4 abaixo de R$80, 14% + R$16/R$20/R$26 acima), e o preço para a margem desejada já cai na faixa certa. A aba também ficou mais enxuta: sem as colunas de cenário, categoria e frete, que só valiam para o Mercado Livre.",
  },
  {
    date: "2026-09-09",
    title: "Aba Layout Nuvemshop em Uso e gasto",
    description:
      "A página de uso ganhou uma aba com o consumo do agente de layout Nuvemshop, por conta do Codex, por máquina e por loja. Como as contas são compartilhadas pelo time, dá para ver quem está drenando a janela semanal em vez de só descobrir que ela estourou.",
  },
  {
    date: "2026-09-09",
    title: "Link que não é foto agora avisa na hora, em vez de salvar quebrado",
    description: "Ao colar um link de foto (referência, foto própria ou referência da IA), o sistema só salva depois de baixar a imagem de verdade. Link de página de anúncio, link privado ou link temporário que já expirou passavam batido e viravam foto quebrada no produto — agora dá uma mensagem explicando na hora e nada é gravado."
  },
  {
    date: "2026-09-09",
    title: "Simular produto: dá pra mexer no preço de venda e ver a margem cair",
    description: "Na simulação de produto do Mercado Livre, o preço sugerido virou campo editável. Digite outro preço de venda e comissão, frete, lucro e margem são recalculados na cotação oficial daquele preço — do mesmo jeito que já dava pra fazer na precificação de um produto avulso."
  },
  {
    date: "2026-09-03",
    title: "Aviso automático quando a foto ambientada pode estar errada",
    description: "A foto ambientada (a 4ª imagem, produto em uso) agora passa por uma checagem automática da IA comparando com a foto de referência real. Quando ela suspeita de algo (pino de conector fora do lugar, peça invertida, produto diferente do real), aparece um aviso amarelo no card — a decisão de aprovar ou rejeitar continua sempre sua."
  },
  {
    date: "2026-09-02",
    title: "Produto importado do Bling agora encontra anúncio no Mercado Livre",
    description: "A busca de candidatos não trazia nada para produto que veio do Bling, e rerodar não adiantava — o nome e o código de barras não iam junto para a linha do produto, então a busca saía sem o que procurar (e sem mensagem de erro). Agora vão. Projetos importados antes do ajuste precisam de um reprocessamento para passar a funcionar."
  },
  {
    date: "2026-09-02",
    title: "O botão de abrir o menu saiu de cima do título",
    description: "Com o menu recolhido, o botão de reabrir ficava flutuando no canto, espremido em cima do rótulo da tela. Agora ele fica ancorado no cabeçalho, do lado do título de cada tela. A faixa vazia que sobrava à esquerda também sumiu: com o menu fechado o conteúdo usa a tela inteira."
  },
  {
    date: "2026-09-02",
    title: "Botão de lixeira: descartar uma foto sem que o robô gere outra",
    description: "Antes, recusar uma foto sempre pedia outra no lugar. Agora cada foto tem também um botão de lixeira: ela sai do anúncio, o robô não refaz e o produto pode ser exportado com as fotos que sobraram (o contador passa a mostrar 3/3, por exemplo). Mudou de ideia? Clicar em Aprovar devolve a foto para o anúncio."
  },
  {
    date: "2026-09-01",
    title: "A tela do produto não faz mais você subir para clicar em Próximo",
    description: "Em telas grandes, a página inteira deixou de rolar: agora rolam as duas colunas, cada uma por dentro. O título, os botões Anterior/Próximo e as etapas (Anúncio, Descrição, Imagens) ficam sempre à vista, mesmo com a revisão rolada até o fim. As etapas subiram para essa barra, e a tela ganhou espaço com o cabeçalho mais compacto e a faixa vazia do topo removida."
  },
  {
    date: "2026-09-01",
    title: "Revisar produtos filtrados virou uma fila só deles",
    description: "Se você filtrava \"Falta revisar\" e apareciam 5 produtos, ao entrar no primeiro os botões Anterior e Próximo andavam pela lista inteira do projeto — do produto 3 você caía no 4, e para chegar no 100 tinha que passar por 97 ou voltar para a lista a cada item. Agora a fila segue o filtro: o contador mostra \"2 de 5 (filtrados)\" e o Próximo vai direto para o seguinte da sua seleção. As setas do teclado seguem a mesma fila."
  },
  {
    date: "2026-09-01",
    title: "Foto do anúncio entra no cadastro já no tamanho certo",
    description: "As fotos que você traz pelo botão \"Usar no cadastro\" vinham cada uma numa proporção diferente, do jeito que estavam no anúncio, e destoavam das 4 imagens da IA. Agora elas entram centralizadas num quadro branco de 1200x1200, o mesmo tamanho das imagens geradas. Foto menor que isso é centralizada em vez de esticada, para não ficar borrada. Fotos que você sobe do seu computador continuam como antes."
  },
  {
    date: "2026-09-01",
    title: "A primeira foto não sai mais com fundo cinza",
    description: "A foto principal às vezes vinha com fundo cinza claro em vez de branco. A instrução dada à IA permitia as duas coisas, e ela escolhia o cinza de vez em quando. Agora só o branco é aceito. Vale para as fotos geradas daqui pra frente — as que já saíram cinza precisam ser geradas de novo."
  },
  {
    date: "2026-09-01",
    title: "Filtros e ações agora ficam nas laterais, sempre à vista",
    description: "A barra de filtros e os botões de ação ficavam em cima da lista de produtos: se você marcasse um produto lá no fim, tinha que subir a tela inteira para excluir ou exportar. Agora os filtros ficam numa coluna à esquerda e os botões (excluir, enviar pro ERP, baixar planilha, mudar categoria) numa coluna à direita, as duas fixas na tela enquanto você rola a lista."
  },
  {
    date: "2026-09-01",
    title: "Passar as fotos ampliadas mostra a foto certa na hora",
    description: "Ao ampliar uma foto do produto e passar para a próxima, o contador já mudava para 3/4 mas a tela continuava mostrando a foto anterior por um tempo, e depois pulava. Agora a foto certa aparece imediatamente e vai ficando nítida quando termina de carregar, com um aviso de \"carregando\" enquanto isso. O sistema também já vai preparando a foto de trás e a da frente, então na maioria das vezes a troca é instantânea."
  },
  {
    date: "2026-09-01",
    title: "Passar de um produto para o outro ficou instantâneo",
    description: "Os botões Anterior e Próximo na tela do produto recarregavam a página inteira a cada clique, o que dava cerca de um segundo e meio de espera olhando a tela parada. Agora o sistema já vai preparando o próximo produto enquanto você revisa o atual, e a troca acontece na hora. As setas do teclado continuam funcionando igual."
  },
  {
    date: "2026-09-01",
    title: "As telas de produto carregam muito mais rápido",
    description: "A lista de produtos baixava a foto inteira de cada item para desenhar miniaturas de poucos pixels — num projeto de 300 produtos isso passava de 2 GB toda vez que a tela abria, e nada ficava guardado, então repetia a cada aba e a cada volta. Agora a lista carrega as miniaturas no tamanho em que elas aparecem e o navegador guarda o que já baixou: abrir de novo é praticamente instantâneo. Clicar numa foto para ampliar continua mostrando a imagem original em tamanho cheio, e a foto enviada para o marketplace não mudou. Entrar num projeto grande também passou a mostrar a tela na hora, em vez de ficar parado sem dar sinal."
  },
  {
    date: "2026-08-31",
    title: "Camisola e moda íntima deixam de travar sem foto",
    description: "A IA recusava gerar camisola, baby doll e peça de dormir adulta por \"conteúdo sensível\", e o produto ficava sem foto nenhuma. Agora o sistema tenta sozinho de novo: primeiro com cena neutra (a modelo continua, mas sem cama, sem pose deitada e sem enquadramento fechado no corpo) e, se ainda assim recusar, com a peça sozinha em manequim invisível. A aba Imagens mostra em que ajuste o produto está, e \"Liberar geração\" volta tudo ao normal."
  },
  {
    date: "2026-08-31",
    title: "Produto de marca licenciada agora sai com foto",
    description: "Peça com personagem de marca (Minnie, Snoopy, Simpsons) ficava sem foto nenhuma, porque a IA se recusa a desenhar essas estampas. Agora ela gera a mesma peça com a área da estampa lisa — modelagem, cor e recortes iguais aos do produto real — para você colocar a arte por cima no Canva. O modo liga sozinho no primeiro bloqueio e também tem uma opção na aba Imagens para ligar antes, num produto que você já sabe que é licenciado. Com ele ligado, a descrição exportada leva um aviso de que as imagens são ilustrativas."
  },
  {
    date: "2026-08-31",
    title: "Foto principal de roupa sai com o modelo inteiro",
    description: "Em projeto de roupa, a foto de fundo branco agora sai com a peça vestida por um modelo de corpo inteiro, com rosto e pés dentro do quadro — antes ela herdava a regra geral de \"sem rosto\" e vinha com a cabeça cortada. A faixa de ícones do infográfico também parou de inventar um rótulo a mais só pra fechar quatro."
  },
  {
    date: "2026-08-31",
    title: "Fotos de referência ampliam e dá pra passar de uma pra outra",
    description: "As fotos de referência agora abrem ampliadas com um clique, igual às geradas pela IA. Dentro da foto ampliada aparecem setas nas laterais (e as setas ← → do teclado funcionam) pra passar pelas fotos daquela galeria, com o contador 1/3 embaixo."
  },
  {
    date: "2026-08-31",
    title: "Editor de texto da lista igual ao da página do produto",
    description: "O botão \"Texto\" na lista de produtos agora abre o mesmo editor da página do produto: contador de caracteres do título, escolha de aplicar o ajuste só no título ou só na descrição, e os botões Aplicar ajuste, Aprovar texto (verde, salva e aprova) e Fechar (vermelho). O modal cabe em tela de notebook sem cortar."
  },
  {
    date: "2026-08-28",
    title: "Tabela de medidas do produto vira imagem na hora",
    description: "Em projeto de roupa, a aba Imagens ganhou a tabela de medidas: as linhas já vêm preenchidas com os tamanhos das variações do produto, dá para digitar direto ou colar do Excel, e a imagem é desenhada na hora, de graça, com os números exatos que você preencheu — sem passar por IA. Ela entra como imagem extra do produto: não conta como uma das 4 fotos obrigatórias e dá para apagar quando quiser."
  },
  {
    date: "2026-08-28",
    title: "Projeto de roupa gera artes de vestuário",
    description: "Projeto marcado como Roupa passa a gerar artes próprias de vestuário: infográfico com setas apontando partes da peça, prova social de moda e uma grade com as cenas de uso que a descrição sustenta. A tabela de medidas ainda não entra."
  },
  {
    date: "2026-08-28",
    title: "Projeto pode ser marcado como de roupa",
    description: "Na tela de Projetos, quem é dono ou admin passa a escolher o conjunto de imagens do projeto: Padrão (as 4 artes de sempre) ou Roupa. Por enquanto a escolha só fica registrada — a geração continua igual para os dois; o conjunto de roupa entra nas próximas atualizações."
  },
  {
    date: "2026-08-27",
    title: "Fotos extras aceitam arrastar e link, e as imagens por referência ganham revisão",
    description: "Em \"Minhas fotos extras\" agora dá para arrastar várias fotos de uma vez ou colar um link do Drive, igual ao painel de fotos de referência — antes só o botão \"Adicionar foto\" abria o seletor. E as imagens extras por referência (slots 5 e 6) passaram a ter Aprovar, Rejeitar e o campo de correção, o mesmo mini-prompt das 4 imagens: o que você escrever ao rejeitar vai como instrução para o robô refazer aquele slot."
  },
  {
    date: "2026-08-27",
    title: "Simular anúncio funciona sem custo cadastrado",
    description: "No card de precificação do Mercado Livre, o \"Simular anúncio\" deixou de exigir custo: dá para testar qualquer preço de venda e ver comissão, frete e quanto você recebe mesmo em produto sem custo na planilha. Só lucro e margem continuam em branco até o custo ser preenchido, porque só eles dependem dele."
  },
  {
    date: "2026-08-27",
    title: "Configurações mostram qual conta recarregar por time",
    description: "A tabela de times em Configurações ganhou a coluna \"Conta a recarregar\": clique nela e anote o email da conta OpenAI que paga por aquele time. Quando o crédito acabar e aparecer o \"sem crédito\", o email de quem precisa ser reposto está na mesma linha, em vez de depender de quem lembra qual chave é de quem."
  },
  {
    date: "2026-08-26",
    title: "Foto de referência do produto agora aceita link",
    description: "Nas imagens extras por referência (5 e 6), o botão \"Escolher do anúncio\" virou \"Colar link\": dá pra apontar qualquer anúncio ou imagem da internet que você achou bonita, além de enviar o arquivo — as mesmas duas opções da foto de referência do produto. Escolher do anúncio saiu porque a referência de estilo é justamente o anúncio de OUTRO produto, que nunca estava naquela lista."
  },
  {
    date: "2026-08-26",
    title: "Planilha de precificação agora calcula sozinha",
    description: "A planilha baixada em Precificação deixou de ser uma foto dos números e virou uma calculadora: cada aba (Mercado Livre, Shopee, TikTok Shop) traz a comissão da categoria, taxa fixa, frete e impostos separados, e basta mudar a coluna amarela \"Preço de venda\" para o total de taxas, o quanto você recebe, o lucro e a margem se recalcularem na hora. A margem fica verde quando bate a margem desejada, amarela quando fica abaixo e vermelha no prejuízo. Uma coluna diz por quanto você precisaria vender para bater a margem, e três colunas mostram o preço dos concorrentes: o preço fica âmbar quando passa do maior deles, e o preço-alvo fica vermelho quando nem a margem que você pediu cabe nesse mercado."
  },
  {
    date: "2026-08-26",
    title: "Imagens extras por referência voltaram — de graça e sem obrigação",
    description: "As fotos 5 e 6, que copiam a composição de um anúncio de referência, voltaram para a aba Imagens e a tela Categorias voltou ao menu. Agora elas são geradas pelo robô do seu PC, sem custo por imagem, e são opcionais: nunca impedem a exportação do produto para o ERP. Enquanto o robô não pega, o slot aparece como \"Na fila, aguardando o robô\" em vez de \"Gerando...\"."
  },
  {
    date: "2026-08-25",
    title: "Baixe a varredura inteira em planilha",
    description: "A varredura passou a calcular os quatro tipos de anúncio de uma vez — Clássico e Premium, com e sem frete grátis — e um botão baixa a rodada inteira em CSV: produto, SKU, custo, o preço-alvo e o veredito de cada modalidade, o preço dos três anúncios que mais vendem e o motivo de quem ficou sem veredito. Abre direto no Excel."
  },
  {
    date: "2026-08-25",
    title: "Veredito da varredura fica salvo para o time todo",
    description: "O resultado de \"Meu preço cabe no mercado?\" agora é gravado na rodada, e não mais na aba de quem clicou: quem abrir a tela depois vê o mesmo veredito, com quem calculou e quando, sem refazer uma cotação por produto. A tabela vai se preenchendo produto a produto enquanto o cálculo roda, com numeração e contador, em vez de ficar em branco até o fim. Produto caro demais para o comprador pagar o frete passou a ser cotado com frete grátis automaticamente, em vez de ficar sem veredito. Operadores com acesso ao projeto passam a ver a varredura."
  },
  {
    date: "2026-08-24",
    title: "Planilha com \"Tipo de Produto\" errado não importa mais",
    description: "A importação agora recusa a planilha quando a coluna \"Tipo de Produto\" está em branco ou tem algo que não seja Produto Simples, Produto Principal ou Variação, e também quando um Produto Principal não tem nenhuma variação no arquivo — o erro diz exatamente quais linhas corrigir. Antes esses produtos entravam errados e ficavam sem poder receber código de barra."
  },
  {
    date: "2026-08-24",
    title: "Acentos não quebram mais ao subir CSV",
    description: "CSV salvo pelo Excel vinha com os acentos corrompidos (\"Variação\" virava \"Varia??o\") em nome, marca e descrição do produto. Agora o arquivo é lido no formato certo automaticamente."
  },
  {
    date: "2026-08-24",
    title: "Relatório de produtos com calendário do mês",
    description: "O Relatório de produtos abre com um calendário: cada quadrado é um dia mostrando as descrições geradas pela IA e as fotos aprovadas na revisão, e a etiqueta da semana à esquerda filtra a página inteira naquela semana. A tabela de projetos ganhou a coluna Dono e passou a mostrar o progresso do projeto no fim da semana escolhida — olhe a semana passada e a barra volta ao que era naquele momento. O trabalho de produtos excluídos voltou a contar, inclusive no ranking de quem fez, e a página abre em cerca de 1 segundo (era ~20)."
  },
  {
    date: "2026-08-24",
    title: "Tela de Uso virou um painel único de gasto",
    description: "A tela Uso foi enxugada: saíram os quadros de tokens do robô local (que não custam nada) e sobraram quatro números no topo — gasto no período, imagens pagas, projetos com foto e custo por produto. Embaixo, o gasto por time, usuário ou projeto ao lado do gasto por dia, semana ou mês, tudo no horário de Brasília. Um indicador mostra se o robô pago está gerando agora ou parado."
  },
  {
    date: "2026-08-23",
    title: "App bem mais rápido e com aviso de carregando",
    description: "A lista de produtos e a página de um produto ficaram de 3 a 5 vezes mais rápidas em projetos grandes (de ~9 s para ~2 s), e Precificação e Configurações também abriram mais rápido. Além disso, ao clicar num item do menu aparece um indicador de carregando naquele item — dá pra saber que o clique pegou."
  },
  {
    date: "2026-08-23",
    title: "Clique na foto para ampliar",
    description: "Qualquer foto do app (anúncio, galeria, referência) agora amplia com um clique em cima dela, por cima da própria página, com X no canto e Esc pra fechar — sem trocar de aba. O botão \"Ver\" das fotos do anúncio saiu, e \"Baixar\" continua igual."
  },
  {
    date: "2026-08-23",
    title: "Editor de texto mais limpo e sem corte em notebook",
    description: "No modal \"Ver/editar texto\": sobraram Aplicar ajuste, Aprovar texto (verde, salva e aprova) e Fechar (vermelho) — o \"Atualizar e salvar\" saiu. Os campos encolheram pra caber em tela de notebook sem rolar, e o aviso de \"descartar alterações\" só aparece quando você realmente mexeu no texto."
  },
  {
    date: "2026-08-23",
    title: "Usar foto do anúncio no cadastro",
    description: "Na aba Anúncios, ao abrir as fotos de um candidato, cada foto agora tem o botão \"Usar no cadastro\": ela entra em \"Minhas fotos extras\" e vai pro anúncio final junto das 4 imagens da IA, sem precisar baixar e subir de novo."
  },
  {
    date: "2026-08-20",
    title: "Colunas redimensionáveis na planilha de produtos",
    description: "Na aba Planilha de Produtos, agora dá pra arrastar a borda de cada cabeçalho de coluna (título, SKU, GTIN, preço, etc.) pra ajustar a largura, igual Planilhas Google/Excel. Cada pessoa ajusta do seu jeito e o navegador lembra nas próximas visitas."
  },
  {
    date: "2026-08-20",
    title: "Devolver código de barra interno pro pool",
    description: "Quando o GTIN do produto veio do nosso pool interno (não é um código real do fornecedor), a página do produto agora mostra um botão \"Remover código\" que libera esse código pra outro produto usar."
  },
  {
    date: "2026-08-19",
    title: "Foto de referência manual por produto",
    description: "Na aba Imagens do produto, além de escolher a categoria (que traz 2 fotos de referência compartilhadas), agora dá pra ativar \"Foto manual\" e definir essas 2 fotos só pra aquele produto — útil quando um produto foge muito do padrão dos outros da mesma categoria."
  },
  {
    date: "2026-08-19",
    title: "Imagens extras por referência saíram da aba de Imagens",
    description: "O bloco de subir 1 ou 2 fotos de referência (slots 5 e 6) foi desativado — todo produto volta ao conjunto padrão de 4 imagens. As fotos de referência que já tinham sido geradas continuam salvas."
  },
  {
    date: "2026-08-19",
    title: "Imagens de specs e avaliações com dados reais do produto",
    description: "Os cards 2 e 3 passam a usar a ficha técnica inteira (bateria, resistência, compatibilidade, peso) em vez de só o texto de apresentação, deixam de inventar o lado do produto que nenhuma foto mostra e não completam mais a faixa de benefícios com promessa que não veio da descrição."
  },
  {
    date: "2026-08-18",
    title: "Categoria visível e editável na aba de Produtos",
    description: "A lista de Produtos agora mostra a categoria de cada item, tem um filtro por categoria, e um botão \"Mudar categoria\" pra reatribuir vários produtos selecionados de uma vez — inclusive criando uma categoria nova ali mesmo, sem precisar ir em Categorias primeiro."
  },
  {
    date: "2026-08-18",
    title: "Categorias de produto com fotos de referência",
    description: "A IA agora agrupa os produtos importados em categorias — cada categoria tem 2 fotos de referência próprias, usadas automaticamente nas imagens extras (antes era upload manual por produto). Categorias ficam numa tela nova, \"Categorias\", pra criar, renomear, ativar/desativar, trocar as fotos e apagar. Na página do produto, a aba Imagens agora mostra um seletor de categoria no lugar do upload manual. Projetos novos também passam a exigir o conjunto completo de fotos para exportar, a não ser que a categoria dispense fotos extra ou o projeto seja \"cadastro base\"."
  },
  {
    date: "2026-08-18",
    title: "Planilha de preço com os 3 marketplaces juntos",
    description: "O botão \"Baixar planilha\" (Mercado Livre, Shopee e TikTok Shop) agora baixa um único Excel com 3 abas — SKU, nome, custo, preço, quanto você recebe e margem de cada marketplace."
  },
  {
    date: "2026-08-17",
    title: "Custo, peso e medidas na planilha de produtos",
    description: "A planilha editável de Produtos e o CSV (exportar/atualizar) agora mostram custo, peso líquido, peso bruto, largura, altura e profundidade — dá pra editar tudo direto, sem precisar abrir cada produto."
  },
  {
    date: "2026-08-17",
    title: "Imagem de referência: arraste ou cole um link",
    description:
      "Além de clicar e escolher o arquivo, agora dá pra arrastar a imagem de referência direto pra caixa ou colar um link — igual já funcionava nas fotos de referência do produto."
  },
  {
    date: "2026-08-17",
    title: "Imagens extras por referência visual",
    description:
      "Agora dá pra subir até 2 fotos de outros produtos que você achou boas — a IA usa só o estilo e a composição delas (nunca a marca) pra criar imagens novas do seu produto, além das 4 de sempre."
  },
  {
    date: "2026-08-14",
    title: "Precificação: uma lista só de produtos, com foto e checkbox",
    description:
      "As duas telas de produto na precificação (custo no topo, decisão embaixo) viraram uma lista única de cards. Selecione os produtos que quer precificar, gere o preço, e o card já mostra o resultado — sem precisar rolar entre duas listas separadas. Vale pra Mercado Livre, Shopee e TikTok Shop."
  },
  {
    date: "2026-08-14",
    title: "Selecionar vários produtos de uma vez com shift+clique",
    description:
      "Em qualquer tela com caixinha de seleção (Produtos, Precificação, revisão de concorrentes, fotos de referência, sourcing, enriquecimento de campos), agora dá pra clicar num item, segurar Shift e clicar em outro mais abaixo/acima pra marcar todo o intervalo de uma vez — igual Bling/Excel/Gmail. Na tela de Produtos, nas de Precificação e na revisão de concorrentes, a seleção também continua marcada se você sair e voltar pra tela — mas some se der um F5, igual o resto do app."
  },
  {
    date: "2026-08-14",
    title: "Corrigido: produto marcado \"pronto para exportar\" sem as 4 fotos",
    description:
      "Um produto podia aparecer como \"Pronto para exportar\" mesmo sem nenhuma foto gerada, ou no modo \"já tenho minhas fotos\" sem nenhuma foto realmente enviada. Agora só fica pronto de verdade depois de texto aprovado + as 4 fotos (aprovadas por IA ou próprias enviadas)."
  },
  {
    date: "2026-08-14",
    title: "Foto e mini preview das 4 imagens na lista de Produtos",
    description:
      "A moldura de foto na lista de Produtos agora mostra a foto de fundo branco assim que ela é gerada, e ao lado aparece um mini preview 2x2 das 4 fotos do anúncio (cor da borda indica o status) — dá pra ver como estão sem abrir o produto. Clicar leva pra página do produto pra aprovar/rejeitar."
  },
  {
    date: "2026-08-14",
    title: "Aviso e botão pra fotos travadas por falta de crédito",
    description:
      "Quando o time do projeto fica sem crédito na OpenAI, a aba Produtos agora mostra um aviso com a quantidade de fotos travadas e um botão \"Tentar gerar de novo\" — sem precisar abrir produto por produto. Em Configurações, o painel de Times mostra quais times estão sem crédito agora."
  },
  {
    date: "2026-08-14",
    title: "Edição de produtos em planilha liberada pra operador",
    description:
      "A aba \"Planilha\" em Produtos (editar/baixar/subir CSV em lote) era só de admin — agora qualquer operador da equipe pode usar, igual já podia editar produto por produto."
  },
  {
    date: "2026-08-14",
    title: "Vídeo tutorial nas abas Código de barra e Bling",
    description:
      "As abas \"Código de barra\" e \"Bling\" agora mostram um vídeo tutorial embutido, explicando como usar cada funcionalidade direto na página."
  },
  {
    date: "2026-08-14",
    title: "Compartilhar projeto com outro operador",
    description:
      "O dono de um projeto (ou um admin) agora pode dar acesso completo a outro operador da equipe direto na tela de Projetos (botão \"Compartilhar\" no card) — sem precisar dividir login nem pedir pro admin entrar. O colaborador tem acesso igual ao dono: produtos, precificação, exportação, tudo."
  },
  {
    date: "2026-08-14",
    title: "Retirar código de barra pra uso externo",
    description:
      "Nova aba \"Código de barra\" permite escolher uma quantidade de códigos do banco interno e liberar pra usar em um projeto fora do AutomaTruth — informando nome do projeto e quantidade antes de retirar, com os códigos prontos pra copiar e colar em outro lugar."
  },
  {
    date: "2026-08-13",
    title: "Atribuir código de barras em massa",
    description:
      "Na tela de Produtos, um botão novo \"Atribuir código (N sem GTIN)\" atribui de uma vez o código de barras interno pra todos os produtos simples e variações do projeto que ainda estão sem GTIN — sem precisar abrir produto por produto, e sem contar o produto pai (que não é vendido diretamente). Se o pool de códigos não tiver pra todos, atribui o quanto der e avisa quantos ficaram de fora."
  },
  {
    date: "2026-08-13",
    title: "Código de barras interno pra produto sem GTIN",
    description:
      "Produto sem código de barras do fornecedor agora pode receber um código interno da empresa direto na tela do produto (botão \"Atribuir código interno\", aparece quando o GTIN está vazio) — resolve a exigência de código de barras na exportação pro Bling sem precisar esperar o fornecedor mandar o GTIN oficial."
  },
  {
    date: "2026-08-07",
    title: "Linha do tempo de novidades",
    description:
      "O painel \"Novidades\" ganhou um link \"Ver todas\" que leva pra uma página nova (/novidades) com o histórico completo em linha do tempo, não só as 5 últimas."
  },
  {
    date: "2026-08-07",
    title: "Categoria mais clara e concorrentes reais no simulador ML",
    description:
      "No simulador de produto de teste do Mercado Livre, a categoria escolhida agora mostra o caminho completo (não só o nome final). E depois de simular, dá pra clicar em \"Abrir ML\" pra capturar concorrentes reais (com a extensão Truth Capture) e ver se o preço simulado está abaixo, dentro ou acima da média do mercado."
  },
  {
    date: "2026-08-07",
    title: "Simular produto antes de cadastrar",
    description:
      "Nos 3 marketplaces (Mercado Livre, TikTok Shop e Shopee), agora dá pra testar o preço de venda de um produto novo direto na tela de precificação — preenche custo, peso, dimensão e categoria (quando o marketplace usa) e vê o resultado na hora, sem precisar importar o produto de verdade."
  },
  {
    date: "2026-08-06",
    title: "Custo editável direto no produto",
    description:
      "A tela de revisão do produto ganhou um campo \"Custo (R$)\" editável junto com os demais dados da planilha. E ao gerar preço por margem (Mercado Livre, TikTok Shop e Shopee), agora aparece a mesma grade de custo por produto que já existia no modo valor desejado, antes de gerar."
  },
  {
    date: "2026-08-06",
    title: "Preço manual agora é \"valor desejado (líquido)\"",
    description:
      "No Mercado Livre, TikTok Shop e Shopee, o campo de preço manual mudou de sentido: agora você digita quanto quer RECEBER líquido por venda, e o sistema calcula o preço de venda que cobre taxas, imposto e frete por cima. A tela de planilha avulsa (/precificacao) também ganhou um novo modo \"Por valor desejado\", alternável com o modo \"Por margem\" que já existia."
  },
  {
    date: "2026-08-05",
    title: "Preço manual sem custo cadastrado",
    description:
      "No modo preço manual (Mercado Livre, TikTok Shop e Shopee), agora dá pra gerar o preço mesmo sem custo cadastrado no produto. A tabela de preço manual também ganhou uma coluna \"Custo\" editável direto na grade, com salvamento automático."
  },
  {
    date: "2026-08-05",
    title: "Robô de layout Nuvemshop",
    description:
      "Nova tela (\"Robô de layout (Nuvemshop)\" na barra lateral) com o passo a passo pra instalar o agente que ajusta CSS/JS/HTML das lojas Nuvemshop dos clientes, incluindo o comando pronto pra copiar no Mac e no Windows."
  },
  {
    date: "2026-08-04",
    title: "Título padronizado entre produtos parecidos",
    description:
      "Ao gerar o título de um produto, o sistema agora olha outros produtos parecidos já gerados no mesmo projeto e reaproveita o mesmo padrão de estrutura (ex.: mesma linha de produto com medidas diferentes saem com o título no mesmo formato)."
  },
  {
    date: "2026-08-03",
    title: "Aprovar todas as fotos de uma vez",
    description:
      "Na galeria de imagens geradas por IA, um botão novo aprova de uma vez todas as fotos prontas, sem precisar clicar produto a produto."
  }
];
