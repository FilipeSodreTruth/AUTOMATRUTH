// Catálogo puro: compartilhado pelo servidor e pelo robô, sem leitura de arquivos
// nem dependências do robô. A capa e a ambientada formam o par de hover.
export const FURNITURE_IMAGE_SET = [
  {
    key: "1-moveis-fundo-branco",
    label: "Produto em fundo branco",
    withGraphics: false,
    objective: [
      "Fotografia de catálogo: móvel inteiro, sem decoração, em fundo branco puro #FFFFFF, sombra suave de contato, base e laterais visíveis.",
      "Usar a vista real disponível nas fotos, frontal ou 3/4 quando comprovada; não inventar outro ângulo. Preservar estrutura e proporções originais, sem espelhar.",
      "Produto grande e dominante no quadro, nítido e valorizado por iluminação profissional que revela volume, junções e acabamento real. Ajustar o enquadramento à forma do móvel, com folga natural nas bordas; evitar produto pequeno cercado por espaço vazio excessivo. Este enquadramento será a base exata da imagem ambientada do par de hover.",
      "Sem textos, linhas, ícones, elementos caramelo ou acessórios decorativos.",
    ].join(" "),
  },
  {
    key: "2-moveis-ambientada",
    label: "Mesmo produto no ambiente",
    withGraphics: false,
    objective: [
      "EDITAR o resultado já gerado do slot 1-moveis-fundo-branco: a única referência geométrica é a capa aprovada/gerada deste produto, alvo da edição.",
      "Manter exatamente a mesma câmera, escala e posição do móvel no quadro, orientação, perspectiva, recorte, proporções e silhueta. O par deve coincidir ao alternar no hover.",
      "Não girar, recortar, reenquadrar, aproximar, afastar, mover ou espelhar o móvel. Não mudar estrutura, componentes, cor ou acabamento.",
      "AMBIENTAÇÃO REAL DE USO: substituir o fundo branco por uma cena fotográfica completa, reconhecível e coerente com a função confirmada deste móvel. Para balcão caixa, criar uma loja contemporânea ou área de recepção comercial; para mesa de trabalho, um escritório em uso; para outros móveis, escolher o espaço interno compatível com a descrição. Não usar jardim, piscina ou área externa para MDF destinado a ambientes internos.",
      "Criar profundidade com segundo plano e plano de fundo: piso com textura sutil e perspectiva coerente, iluminação natural lateral, sombras de contato e elementos arquitetônicos que situem o produto no espaço. Permitir plantas, mobiliário secundário, prateleiras, luminárias e objetos decorativos no fundo, escolhendo poucos elementos compatíveis com o uso, em escala realista e sem competir com o produto. Para balcão caixa, por exemplo, mostrar parte da área de atendimento e expositores discretos ao fundo, sem marcas ou textos legíveis.",
      "O resultado deve comunicar onde o móvel é usado, com contexto visível também em miniatura. Não entregar apenas uma parede bege com piso vazio, um cenário de estúdio monocromático ou uma sombra de janela. Usar off-white, madeira natural, caramelo e pequenos contrastes de vegetação ou grafite para dar riqueza ao cenário; preservar o branco e o acabamento originais do produto. Desfoque leve só ao fundo, mantendo o contexto reconhecível, sem bokeh excessivo.",
      "COMPOSIÇÃO DO HOVER: construir o ambiente nas áreas livres e através dos vãos já existentes no móvel, preservando o contorno e o encaixe do produto no mesmo lugar da capa. Não reduzir o móvel para caber mais ambiente. O piso, as paredes e os móveis secundários devem obedecer à câmera e aos pontos de fuga da capa; não adaptar o produto à câmera do cenário.",
      "DEMONSTRAR O USO: permitir poucos objetos de uso sobre ou dentro do móvel, em quantidade moderada e escala realista. Para arara, roupas selecionadas em cabides, em uma boutique reconhecível, sem lotar a barra; para balcão ou mesa, computador e objetos de escritório ou atendimento quando compatíveis com a função real. Esses objetos são removíveis e não são itens inclusos; não apresentá-los como parte da estrutura nem como acessórios fornecidos. A capa continua limpa e o hover pode acrescentar esses objetos sem alterar o móvel. Manter contorno, junções e componentes reconhecíveis e visíveis o suficiente para comparar a mesma geometria com a capa; não esconder o produto com objetos. Não colocar pessoas. Sem textos ou grafismos.",
    ].join(" "),
  },
  {
    key: "3-moveis-editorial",
    label: "Banner editorial",
    withGraphics: true,
    objective: [
      "Banner editorial comercial: produto inteiro como protagonista, grande e em vista comprovada nas fotos, em composição adaptada ao formato real do móvel. Arara alta, balcão largo e mesa baixa pedem distribuições diferentes de imagem e texto; não forçar todos a uma coluna ou ao mesmo alinhamento.",
      "Chamada principal forte e curta, com destaque imediato em miniatura; nome curto real do produto e uma linha de apoio secundária. Escolher uma chamada coerente com a função confirmada, sem inventar benefícios técnicos. Se apropriadas, usar as chamadas 'Design que organiza.' e 'Elegância que acolhe.', sem tornar as duas obrigatórias nem repetir texto desnecessário. Omitir fabricante, marca e título SEO comprido.",
      "Explorar contraste entre título grafite e destaque caramelo, área clara bem definida para texto e uma cena atraente que valorize o móvel. Pode usar objetos demonstrativos removíveis compatíveis com o uso, conforme as regras de fidelidade, sem competir com o produto nem parecer itens inclusos. Evitar banner vazio com produto pequeno, frases minúsculas ou grandes áreas sem função.",
    ].join(" "),
  },
  {
    key: "4-moveis-especificacoes",
    label: "Especificações detalhadas",
    withGraphics: true,
    objective: [
      'Infográfico útil e legível no celular: título "ESPECIFICAÇÕES" em destaque e nome curto real do produto sem marca. Móvel inteiro grande e sem decoração, medidas com unidades claras e blocos informativos largos de leitura imediata. Adaptar a composição à largura, altura e proporções reais do móvel: informações ao lado, acima ou abaixo conforme o espaço disponível, sem impor produto à esquerda e coluna à direita.',
      "Hierarquia clara: rótulo curto, valor de medida destacado e ícone linear caramelo quando útil. Agrupar informações relacionadas com alinhamento preciso e contraste forte; não usar coluna estreita, minitabela, texto minúsculo ou comprimir o móvel para caber uma ficha. Aproveitar o espaço sem inflar vazios, com respiro suficiente para leitura.",
      "Exibir largura, altura total, profundidade total, material/acabamento e componentes SOMENTE quando confirmados nos dados ou na foto técnica deste produto; omitir dados ausentes, nunca estimar. Diferenciar medidas do móvel de medidas da embalagem, que não devem ser exibidas.",
      "Setas externas finas de largura e altura nos eixos corretos, sem cruzar móvel nem texto. Profundidade total apenas no bloco informativo: não apontar a medida total para um tampo menor.",
      "Blocos de apoio com altura da área de trabalho e vão para pernas somente se confirmados na fonte; sem dado, omitir. Posicioná-los na área livre que melhor favoreça leitura e tamanho do produto. Notas de itens não inclusos somente se documentadas. Sem peso, NCM, GTIN, código de barras, promessa de resistência ou garantia.",
    ].join(" "),
  },
  {
    key: "5-moveis-detalhes",
    label: "Detalhes de organização",
    withGraphics: true,
    objective: [
      "Uma única fotografia ampliada da área real de organização, consolidando gaveta, nichos, prateleiras e/ou porta que existem neste produto. Manter contexto do móvel, separação e posição reais dos compartimentos; não montar colagem.",
      "Fazer um recorte próximo de uma única foto real: a área de organização deve dominar a composição, com componentes grandes e fáceis de identificar. Não repetir a foto do móvel inteiro da capa ou do editorial. Adaptar o recorte à disposição real dos componentes, com contexto estrutural suficiente para entender suas posições, cortando partes externas quando necessário e sem inventar novo ângulo.",
      "Sem gaveta, não mencionar gaveta; sem porta, não mencionar porta. Selecionar apenas componentes realmente visíveis e nomeá-los corretamente. Se nenhum existir, ampliar outro detalhe estrutural comprovado, sem prometer organização por componente inexistente.",
      "Manter gaveta e porta fechadas sem foto de referência delas abertas. Não criar corrediças, mecanismo, interior, dobradiças, fechadura, chave ou divisórias não fotografados. Informação de mecanismo confirmada na ficha pode ser texto, sem desenhar ferragem invisível.",
      'Título curto e forte, como "Organização ao seu alcance.", somente quando coerente com os componentes reais. Posicionar a área de texto onde a foto oferece leitura, sem obrigar uma faixa no topo. Até três chamadas legíveis com linhas-guia caramelo identificam componentes confirmados e explicam sua função real, sem cobri-los. Medidas internas só se documentadas, com eixos nomeados. Sem carga suportada inventada.',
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
      'Detalhe real como protagonista: close nítido, comercial e bem iluminado, com título forte "Detalhes que fazem diferença." ou nome curto do acabamento confirmado. Adaptar a posição do título e de uma ou duas chamadas legíveis à foto, com linhas caramelo ancoradas somente nos componentes reais, sem cobrir o detalhe nem reservar uma área vazia desnecessária. Sem afirmação de espessura, impermeabilidade, resistência, vedação, durabilidade ou certificação não documentadas.',
    ].join(" "),
  },
];

const FIXED_IDENTITY = [
  "IDENTIDADE FIXA: off-white quente #F7F3EE e branco #FFFFFF, texto grafite #111111, acentos caramelo #C49A6C, bege #E8DCCB e cinza quente #8A8580.",
  "Nas artes com grafismo: base clara, texto grafite de alto contraste e acentos caramelo que conduzem o olhar. Fonte Mulish, títulos fortes e corpo legível no celular; preservar a cor original do produto. Sem gradientes, saturação excessiva ou poluição visual.",
  "Nas fotografias sem grafismo, as cores editoriais não criam textos nem elementos gráficos; a capa permanece branco puro, e o móvel conserva sua cor real em todas as imagens.",
].join(" ");

const FIXED_EDITORIAL_SYSTEM = [
  "DIREÇÃO COMERCIAL DA COLEÇÃO: família tipográfica Mulish, títulos fortes com semibold ou bold para hierarquia e contraste legível em miniatura, subtítulos e valores claramente secundários. Dimensionar o texto pela leitura no celular, sem impor fonte leve ou um tamanho pequeno fixo. Poucas palavras, com informação útil e fatos confirmados.",
  "COMPOSIÇÃO ADAPTÁVEL: produto dominante e protagonista. Adaptar layout, escala e distribuição das informações à forma e às proporções reais do móvel e ao objetivo desta imagem. Usar área lateral, base, topo ou organização central quando favorecer a leitura; não repetir uma grade fixa em todos os produtos nem sacrificar o tamanho do produto por uma coluna estreita de texto. Preservar margens de segurança e respiro sem excesso de espaço vazio.",
  "Unidade visual por paleta off-white #F7F3EE, grafite #111111 e caramelo #C49A6C, família tipográfica e qualidade fotográfica; a unidade não exige repetir o mesmo layout. Guias visuais anexadas orientam impacto, hierarquia e composição adaptáveis, respeitando esta paleta e as proibições. Produto branco fiel separado do fundo por luz e sombras coerentes.",
  "Chamadas de detalhes: texto grafite sobre área livre e linhas-guia caramelo ancoradas no componente correto, sem cobrir ferragens. Uma ou duas chamadas no acabamento; até três na organização. Usar destaques e blocos de informação somente quando facilitarem a leitura; sem selos promocionais, avaliações ou enfeites que disputem atenção com o móvel.",
].join(" ");

const FURNITURE_FIDELITY = [
  "FIDELIDADE DO MÓVEL: fotos reais são a verdade visual deste produto. Conservar exatamente proporções, cor, estrutura, número e posição de portas, gavetas e prateleiras, ferragens e acabamento visíveis. Nunca espelhar o produto.",
  "Não inventar outro lado, textura, interior, acessório estrutural ou componente do próprio móvel; detalhes ampliados são recortes de partes realmente fotografadas. Não instalar vidro, porta ou equipamento no móvel por dedução da categoria. Objetos demonstrativos removíveis são permitidos apenas nos objetivos que autorizam ambientação ou cena de uso, em quantidade moderada, sem alterar estrutura ou sugerir itens inclusos. Só representar como inclusos os itens documentados e visíveis. Acessórios decorativos não são itens inclusos.",
  "GEOMETRIA REAL: manter planos retos, espessuras uniformes e junções coerentes quando assim fotografados; linhas paralelas no objeto seguem perspectiva e pontos de fuga consistentes. Não curvar, inclinar fisicamente, dobrar ou deformar tampos, laterais, barras e prateleiras para compor a imagem.",
  "Os dados abaixo pertencem exclusivamente ao produto atual. Referências de estilo não são fonte de atributos, medidas ou nomes; sem referência de estilo, seguir as cores e tipografia fixas acima. Não copiar produtos, dados ou marcas de outros modelos.",
].join(" ");

const NO_BRANDING = [
  "PROIBIÇÕES ABSOLUTAS: não escrever Mundi, Mundi Móveis ou qualquer variação; não colocar logotipo, monograma, assinatura de fabricante ou marca d'água em lugar algum, inclusive rodapé, fundo, produto ou acessórios.",
  "A identidade existe apenas por cores, tipografia e layout. Remover marcas e texto legível de objetos decorativos, mantendo os objetos quando permitidos pelo objetivo. Não copiar marcas ou fabricante do título, descrição ou fotos para a arte.",
  "Sem preço, desconto, oferta, selo, estrelas, avaliações, garantia ou certificação; não prometer aprovação por marketplace. Não inventar atributos, medidas, capacidade de carga, espessura ou acessórios inclusos. Só escrever o texto autorizado para esta arte, sem grade de fotografias.",
].join(" ");

export function buildFurniturePrompt(img, { title = "Produto", desc = "", correction = "", imageCount = 1, styleReferenceCount = 0 } = {}) {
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
      : `Fotos de referência do produto anexadas: ${imageCount}. As primeiras ${imageCount} imagens são referências do produto atual, exclusivamente para sua geometria, cor e componentes comprovados; essa contagem inclui apenas fotos do produto, não as guias.`,
    styleReferenceCount > 0
      ? `As últimas ${styleReferenceCount} imagens anexadas são guias visuais de estilo, exclusivamente para paleta, hierarquia e composição; adaptar ao móvel atual, respeitando a identidade fixa. Nunca copiar produto, componentes, nomes, medidas, marca, logotipos, textos, estrelas ou avaliações das guias. As guias não são referências geométricas nem fonte de fatos ou itens inclusos. No hover, a capa continua sendo a única referência geométrica e guias não autorizam reenquadrar o móvel.`
      : "Nenhuma guia visual de estilo anexada; seguir a direção comercial e a identidade fixa descritas acima.",
    ...(correctionText ? [`CORREÇÃO PEDIDA PELO REVISOR (respeitar identidade fixa, fidelidade e proibições acima): ${correctionText}`] : []),
    "Gere a imagem chamando o $imagegen UMA vez e PARE. Não rode comandos de shell, não copie/mova/valide/liste arquivos, não explore o projeto e não escreva código; sua única tarefa é gerar a imagem.",
  ].join("\n\n");
}
