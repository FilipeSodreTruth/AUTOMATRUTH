// Catálogo puro: compartilhado pelo servidor e pelo robô, sem leitura de arquivos
// nem direção de arte variável. A capa e a ambientada formam o par de hover.
export const FURNITURE_IMAGE_SET = [
  {
    key: "1-moveis-fundo-branco",
    label: "Produto em fundo branco",
    withGraphics: false,
    objective: [
      "Fotografia de catálogo: móvel inteiro, sem decoração, em fundo branco puro #FFFFFF, sombra suave de contato, base e laterais visíveis.",
      "Usar a vista real disponível nas fotos, frontal ou 3/4 quando comprovada; não inventar outro ângulo. Preservar estrutura e proporções originais, sem espelhar.",
      "Este enquadramento será a base exata da imagem ambientada do par de hover: deixar todo o móvel visível e folga natural nas bordas.",
      "Sem textos, linhas, ícones, elementos caramelo ou acessórios decorativos.",
    ].join(" "),
  },
  {
    key: "2-moveis-ambientada",
    label: "Mesmo produto no ambiente",
    withGraphics: false,
    objective: [
      "EDITAR o resultado já gerado do slot 1-moveis-fundo-branco: a única imagem anexada é o alvo da edição, a capa aprovada/gerada deste produto.",
      "Manter exatamente a mesma câmera, escala e posição do móvel no quadro, orientação, perspectiva, recorte, proporções e silhueta. O par deve coincidir ao alternar no hover.",
      "Não girar, recortar, reenquadrar, aproximar, afastar, mover ou espelhar o móvel. Não mudar estrutura, componentes, cor ou acabamento.",
      "AMBIENTAÇÃO REAL DE USO: substituir o fundo branco por uma cena fotográfica completa, reconhecível e coerente com a função confirmada deste móvel. Para balcão caixa, criar uma loja contemporânea ou área de recepção comercial; para mesa de trabalho, um escritório em uso; para outros móveis, escolher o espaço interno compatível com a descrição. Não usar jardim, piscina ou área externa para MDF destinado a ambientes internos.",
      "Criar profundidade com segundo plano e plano de fundo: piso com textura sutil e perspectiva coerente, iluminação natural lateral, sombras de contato e elementos arquitetônicos que situem o produto no espaço. Permitir plantas, mobiliário secundário, prateleiras, luminárias e objetos decorativos no fundo, escolhendo poucos elementos compatíveis com o uso, em escala realista e sem competir com o produto. Para balcão caixa, por exemplo, mostrar parte da área de atendimento e expositores discretos ao fundo, sem marcas ou textos legíveis.",
      "O resultado deve comunicar onde o móvel é usado, com contexto visível também em miniatura. Não entregar apenas uma parede bege com piso vazio, um cenário de estúdio monocromático ou uma sombra de janela. Usar off-white, madeira natural, caramelo e pequenos contrastes de vegetação ou grafite para dar riqueza ao cenário; preservar o branco e o acabamento originais do produto. Desfoque leve só ao fundo, mantendo o contexto reconhecível, sem bokeh excessivo.",
      "COMPOSIÇÃO DO HOVER: construir o ambiente nas áreas livres e através dos vãos já existentes no móvel, preservando o contorno e o encaixe do produto no mesmo lugar da capa. Não reduzir o móvel para caber mais ambiente. O piso, as paredes e os móveis secundários devem obedecer à câmera e aos pontos de fuga da capa; não adaptar o produto à câmera do cenário.",
      "Não adicionar decoração ou objetos sobre, dentro ou à frente do móvel principal; manter seu tampo, nichos e prateleiras vazios como na capa. Elementos de ambientação ficam somente no cenário e não representam itens inclusos. Não colocar pessoas nem elementos que cubram o produto. Sem textos ou grafismos.",
    ].join(" "),
  },
  {
    key: "3-moveis-editorial",
    label: "Banner editorial",
    withGraphics: true,
    objective: [
      "Banner editorial na identidade fixa: móvel inteiro nos dois terços inferiores, vista comprovada nas fotos, espaço negativo no topo e linha caramelo muito fina no rodapé sem assinatura.",
      "Usar cabeçalho alinhado à esquerda na grade compartilhada: chamada principal com aproximadamente 4,5% da largura da imagem, secundária com 3,6%, ambas de traço leve. Nome curto do produto em uma ou duas linhas com aproximadamente 2,3% da largura; não reproduzir um título SEO comprido, não centralizar nem comprimir letras para caber.",
      'Texto autorizado: "Design que organiza." em grafite; "Elegância que acolhe." em caramelo. Nome real deste produto em tamanho secundário, omitindo fabricante e marca.',
      "Preservar somente acessórios que já existam na foto decorada, nas mesmas posições; não adicionar acessórios. Não tratar decoração como item incluso.",
    ].join(" "),
  },
  {
    key: "4-moveis-especificacoes",
    label: "Especificações detalhadas",
    withGraphics: true,
    objective: [
      'Infográfico legível no celular. Título "ESPECIFICAÇÕES" e nome curto real do produto sem marca, alinhados à esquerda na margem superior fixa. Na área útil abaixo, móvel inteiro sem decoração à esquerda, aproximadamente 54% da largura útil, blocos informativos verticais à direita, aproximadamente 38%. Texto grafite de peso médio e ícones lineares caramelo; sem minitabela.',
      "Manter todos os blocos no mesmo padrão entre produtos: ícone linear pequeno à esquerda, nome do atributo acima do valor, alinhamento vertical preciso e separadores caramelo finos. Sem cabeçalho em pílula, botão caramelo, caixas arredondadas volumosas ou coluna de cartões de aplicativo. Valores com destaque moderado e unidades claras; priorizar leitura no celular.",
      "Exibir largura, altura total, profundidade total, material/acabamento e componentes SOMENTE quando confirmados nos dados ou na foto técnica deste produto; omitir dados ausentes, nunca estimar. Diferenciar medidas do móvel de medidas da embalagem, que não devem ser exibidas.",
      "Setas externas finas de largura e altura nos eixos corretos, sem cruzar móvel nem texto. Profundidade total apenas no bloco informativo: não apontar a medida total para um tampo menor.",
      "Blocos largos no rodapé com altura da área de trabalho e vão para pernas somente se confirmados na fonte; sem dado, omitir. Notas de itens não inclusos somente se documentadas. Sem peso, NCM, GTIN, código de barras, promessa de resistência ou garantia.",
    ].join(" "),
  },
  {
    key: "5-moveis-detalhes",
    label: "Detalhes de organização",
    withGraphics: true,
    objective: [
      "Uma única fotografia ampliada da área real de organização, consolidando gaveta, nichos, prateleiras e/ou porta que existem neste produto. Manter contexto do móvel, separação e posição reais dos compartimentos; não montar colagem.",
      "Fazer um recorte próximo de uma única foto real, com aproximadamente 70% da composição dedicados à área de organização. Não repetir a foto do móvel inteiro da capa ou do editorial. Mostrar a região dos componentes com contexto estrutural suficiente para entender suas posições, cortando partes externas quando necessário e sem inventar novo ângulo.",
      "Sem gaveta, não mencionar gaveta; sem porta, não mencionar porta. Selecionar apenas componentes realmente visíveis e nomeá-los corretamente. Se nenhum existir, ampliar outro detalhe estrutural comprovado, sem prometer organização por componente inexistente.",
      "Manter gaveta e porta fechadas sem foto de referência delas abertas. Não criar corrediças, mecanismo, interior, dobradiças, fechadura, chave ou divisórias não fotografados. Informação de mecanismo confirmada na ficha pode ser texto, sem desenhar ferragem invisível.",
      'Área editorial clara no topo: título curto, como "Organização ao seu alcance.", somente quando coerente com os componentes reais. Subtítulo e linhas-guia caramelo identificam apenas componentes confirmados, sem cobri-los. Medidas internas só se documentadas, com eixos nomeados. Sem carga suportada inventada.',
    ].join(" "),
  },
  {
    key: "6-moveis-acabamento",
    label: "Detalhes de acabamento",
    withGraphics: true,
    objective: [
      "Uma única fotografia ampliada de detalhe real do tampo, bordas e passa-fio. Mostrar passa-fio somente quando existir e estiver visível na referência; se não existir, selecionar tampo, borda ou outro acabamento real, sem mencionar passa-fio.",
      "Usar recorte de ângulo comprovado, mantendo posição, diâmetro relativo, cor, tampa e desenho dos componentes. Não criar perfuração, cabos ou mecanismos. Textura apenas no nível sustentado pela foto; não transformar MDF liso em madeira com veios.",
      "ENQUADRAMENTO OBRIGATÓRIO: escolher uma única foto original em que o detalhe esteja claramente visível e fazer um recorte ampliado dessa mesma fotografia, sem reconstruir o móvel, girar a câmera ou inventar novo ângulo. Preservar a relação espacial entre o tampo, a borda frontal, as laterais e os painéis presentes nessa referência.",
      "GEOMETRIA PRIORITÁRIA: quando reto na referência, o tampo deve permanecer plano e rígido, com espessura uniforme. A face superior é um único plano contínuo; a borda frontal é apenas a face estreita da espessura original, não uma extensão inclinada da superfície. Proibido produzir borda caída, tampo em cunha, ponta dobrada, aba voltada para baixo, curvatura, barriga, torção ou desnível inexistente no produto.",
      "Conservar a perspectiva da foto escolhida: arestas de uma mesma direção seguem o mesmo ponto de fuga, com convergência natural e sem quebras. Uma aresta diagonal no enquadramento não significa que o tampo está inclinado fisicamente. Não nivelar artificialmente todas as linhas na imagem; manter o plano e os encontros estruturais coerentes com a referência.",
      "Se o close esconder a geometria ou tornar ambígua a borda, ampliar menos e mostrar a junção real do tampo com a lateral ou o painel que já aparece na referência. Preferir um recorte mais aberto e fiel a um macro dramático que deforme o produto. Conferir a continuidade do plano superior e a espessura da borda antes de finalizar a imagem.",
      'Área editorial clara com título "Detalhes que fazem diferença."; subtítulo e uma ou duas chamadas caramelo ancoradas somente nos componentes reais. Sem afirmação de espessura, impermeabilidade, resistência, vedação, durabilidade ou certificação não documentadas.',
    ].join(" "),
  },
];

const FIXED_IDENTITY = [
  "IDENTIDADE FIXA: off-white quente #F7F3EE e branco #FFFFFF, texto grafite #111111, acentos caramelo #C49A6C, bege #E8DCCB e cinza quente #8A8580.",
  "Nas artes com grafismo: aproximadamente 70% claro, 20% grafite e 10% caramelo. Fonte Mulish, títulos regulares e corpo médio legível no celular; linhas finas, alinhamento preciso e espaço negativo. Sem gradientes, saturação excessiva, fontes pesadas ou poluição visual.",
  "Nas fotografias sem grafismo, as cores editoriais não criam textos nem elementos gráficos; a capa permanece branco puro, e o móvel conserva sua cor real em todas as imagens.",
].join(" ");

const FIXED_EDITORIAL_SYSTEM = [
  "SISTEMA EDITORIAL ÚNICO DO PADRÃO 3: todas as artes com texto pertencem à mesma coleção, com família única Mulish e pesos 300 para chamadas editoriais, 400 para títulos e 500 apenas para atributos e valores. Sem bold/negrito pesado, títulos condensados ou alternância de família, peso e estilo entre produtos.",
  "Grade fixa quadrada: margens de segurança de 6% nos quatro lados, título sempre no topo à esquerda e conteúdo abaixo com respiro. Em imagens de 1080 px, títulos de seção com cerca de 40 px e corpo/chamadas de 24–28 px; escalar proporcionalmente em outras resoluções. Manter o mesmo alinhamento, estilo e hierarquia em todos os produtos, sem títulos gigantes dominando a foto.",
  "Fundo editorial off-white #F7F3EE, limpo e uniforme; produto branco fiel separado por sombras suaves. Uma única linha caramelo fina abaixo do cabeçalho. Não usar faixas largas, pílulas, etiquetas preenchidas em caramelo, degradês ou molduras decorativas. Conservar espaço negativo e o caráter leve do modelo aprovado.",
  "Chamadas de detalhes no mesmo padrão: texto grafite sobre área livre, linhas-guia caramelo finas de mesma espessura e pequenos pontos de ancoragem sobre o componente correto, sem cobrir ferragens. Uma ou duas chamadas no acabamento; até três na organização. Não variar para balões, selos ou cabeçalhos arredondados entre produtos.",
].join(" ");

const FURNITURE_FIDELITY = [
  "FIDELIDADE DO MÓVEL: fotos reais são a verdade visual deste produto. Conservar exatamente proporções, cor, estrutura, número e posição de portas, gavetas e prateleiras, ferragens e acabamento visíveis. Nunca espelhar o produto.",
  "Não inventar outro lado, textura, interior, acessório ou componente; detalhes ampliados são recortes de partes realmente fotografadas. Não instalar vidro, porta ou equipamento por dedução da categoria. Só representar itens inclusos quando documentados e visíveis. Acessórios decorativos não são itens inclusos.",
  "Os dados abaixo pertencem exclusivamente ao produto atual. Referências de estilo não são fonte de atributos, medidas ou nomes; sem referência de estilo, seguir as cores e tipografia fixas acima. Não copiar produtos, dados ou marcas de outros modelos.",
].join(" ");

const NO_BRANDING = [
  "PROIBIÇÕES ABSOLUTAS: não escrever Mundi, Mundi Móveis ou qualquer variação; não colocar logotipo, monograma, assinatura de fabricante ou marca d'água em lugar algum, inclusive rodapé, fundo, produto ou acessórios.",
  "A identidade existe apenas por cores, tipografia e layout. Remover marcas e texto legível de objetos decorativos, mantendo os objetos quando permitidos pelo objetivo. Não copiar marcas ou fabricante do título, descrição ou fotos para a arte.",
  "Sem preço, desconto, oferta, selo, estrelas, avaliações, garantia ou certificação; não prometer aprovação por marketplace. Não inventar atributos, medidas, capacidade de carga, espessura ou acessórios inclusos. Só escrever o texto autorizado para esta arte, sem grade de fotografias.",
].join(" ");

export function buildFurniturePrompt(img, { title = "Produto", desc = "", correction = "", imageCount = 1 } = {}) {
  const slot = FURNITURE_IMAGE_SET.find((item) => item.key === img?.key);
  if (!slot) throw new RangeError(`Slot inválido no conjunto Móveis: ${img?.key ?? "ausente"}`);
  const hover = slot.key === "2-moveis-ambientada";
  const correctionText = String(correction || "").trim();
  return [
    "Criar UMA única imagem quadrada 1:1 de alta definição, fotografia profissional fotorrealista, luz suave e sombras naturais discretas. Texto correto em português somente nas artes com grafismo.",
    FIXED_IDENTITY,
    ...(slot.withGraphics ? [FIXED_EDITORIAL_SYSTEM] : []),
    FURNITURE_FIDELITY,
    NO_BRANDING,
    "OBJETIVO FIXO DESTA IMAGEM:",
    slot.objective,
    `Título do produto (identificação, sem autorizar reprodução de marca): ${title}`,
    "DADOS DESTE PRODUTO (usar somente fatos confirmados, nunca completar dados ausentes):",
    desc || "Não informados; não inventar medidas, materiais ou componentes.",
    hover
      ? "Referência anexada: 1 imagem, exclusivamente o resultado do slot 1-moveis-fundo-branco deste produto. Editar esta capa; não substituir pelo original nem por referência de estilo."
      : `Fotos de referência do produto anexadas: ${imageCount}. Usar somente a geometria e os componentes comprovados nelas.`,
    ...(correctionText ? [`CORREÇÃO PEDIDA PELO REVISOR (respeitar identidade fixa, fidelidade e proibições acima): ${correctionText}`] : []),
    "Gere a imagem chamando o $imagegen UMA vez e PARE. Não rode comandos de shell, não copie/mova/valide/liste arquivos, não explore o projeto e não escreva código; sua única tarefa é gerar a imagem.",
  ].join("\n\n");
}
