// Central de ajuda ("Como funciona"). Todo o texto instrucional que antes ficava
// espalhado pelas telas mora aqui, reescrito em linguagem simples (para quem nao e
// tecnico). Cada secao tem um `id` que serve de ancora em /ajuda#<id> e e usado
// pelo componente HelpLink ("?") espalhado pelas telas.

export type HelpSection = {
  id: "fluxo" | "importar" | "revisar" | "textos" | "fotos" | "robo" | "bling" | "olist" | "exportar" | "confianca";
  title: string;
  intro: string; // 1-2 frases
  steps?: string[]; // passo a passo numerado
  note?: string; // observacao final (ex.: validade do token)
};

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: "fluxo",
    title: "Visão geral: as 5 etapas",
    intro:
      "Do começo ao fim, cada produto passa por cinco etapas em sequência. Você faz uma por vez e o sistema mostra em que ponto cada produto está.",
    steps: [
      "Importar: você cola a sua planilha de produtos e o sistema procura o anúncio parecido no Mercado Livre.",
      "Revisar: você confirma qual anúncio encontrado corresponde de verdade ao seu produto.",
      "Textos: a inteligência artificial (IA) escreve o título e a descrição de venda, e você aprova.",
      "Fotos: o sistema gera quatro imagens do produto (algumas no servidor, outras no seu computador).",
      "Exportar: você baixa a planilha pronta ou envia os produtos direto para o Bling.",
    ],
    note: "Você pode voltar a uma etapa anterior a qualquer momento. Nada é enviado para lugar nenhum sem você mandar.",
  },
  {
    id: "importar",
    title: "Importar a planilha",
    intro:
      "A importação é o ponto de partida. Você cola os dados da sua planilha e o sistema monta a fila de produtos para revisar.",
    steps: [
      'Abra a página "Importar".',
      "Copie as linhas da sua planilha (nome do produto, código, preço) e cole na caixa de texto.",
      'Clique em importar. O sistema cria um produto para cada linha.',
      "Para cada produto, ele busca automaticamente no Mercado Livre os anúncios mais parecidos, para você aproveitar título, descrição e fotos.",
    ],
    note: 'GTIN é o código de barras do produto (aquele número embaixo das barrinhas). Quando a planilha tem esse código, a busca fica mais certeira.',
  },
  {
    id: "revisar",
    title: "Revisar e confirmar o anúncio certo",
    intro:
      "O sistema mostra os anúncios que encontrou no Mercado Livre para cada produto. Seu papel é confirmar qual deles é realmente o seu produto — ou dizer que nenhum serve.",
    steps: [
      "Olhe os anúncios sugeridos: compare foto, marca e nome com o seu produto.",
      "Se um deles for o certo, confirme esse anúncio. O sistema passa a usar as informações e fotos dele como base.",
      "Se nenhum anúncio corresponder, tudo bem: você pode seguir sem escolher e depois escrever o texto na mão e usar fotos próprias.",
      "Atalhos do teclado na revisão: setas esquerda/direita vão para o produto anterior/próximo; as teclas 1, 2 e 3 trocam entre as abas Anúncio, Descrição e Imagens; a tecla A aprova o texto na aba Descrição.",
    ],
    note: 'Em produtos com variações (cores, tamanhos), aparece o botão "Clonar dados do pai". Ligado ("Sim"), as variações herdam os dados do produto principal na exportação para o Bling, e não precisam ser revisadas uma a uma. Desligado ("Não"), cada variação vira um item separado para revisar.',
  },
  {
    id: "textos",
    title: "Gerar e aprovar os textos",
    intro:
      "Nesta etapa a inteligência artificial escreve o título e a descrição de venda de cada produto. Você lê, ajusta se quiser e aprova.",
    steps: [
      'Use "Gerar texto" para criar a primeira versão. Dá para gerar de vários produtos de uma vez (em lote).',
      "Leia o título e a descrição. Se estiver bom, aprove.",
      'Se quiser mudar algo, escreva uma instrução curta no campo "Instrução para ajuste com IA" (por exemplo: "deixar mais comercial" ou "encurtar o título") e clique em "Aplicar ajuste". A IA reescreve o texto seguindo o seu pedido.',
      "Você também pode editar o texto na mão a qualquer momento e salvar.",
    ],
    note: 'SEO significa escrever o texto de um jeito que ajuda o produto a aparecer nas buscas. A IA já cuida disso ao montar o título e a descrição.',
  },
  {
    id: "fotos",
    title: "As quatro fotos do produto",
    intro:
      "Cada produto ganha quatro imagens. Elas são geradas em dois lugares diferentes: algumas no servidor, sem você fazer nada, e outras no seu próprio computador.",
    steps: [
      "Cards 2 e 3 (imagens com texto de propaganda): saem sozinhos no servidor. É só aguardar.",
      "Foto 1 (fundo branco) e foto 4 (ambientada, o produto numa cena): são geradas no seu computador por um programa chamado robô, também sem custo.",
      'Para gerar as fotos 1 e 4, baixe e ligue o robô no seu PC (veja a seção "Robô de fotos").',
    ],
    note: "Enquanto o robô não estiver ligado, as fotos 1 e 4 ficam pendentes. Assim que ele roda, elas aparecem prontas na galeria do produto.",
  },
  {
    id: "robo",
    title: "Robô de fotos (instalar no PC)",
    intro:
      "O robô é um programinha que roda no seu computador e gera as fotos 1 (fundo branco) e 4 (ambientada), sem custo. Você só precisa instalar uma vez.",
    steps: [
      "Instale o Node.js (baixe em nodejs.org). Ele é a base que o robô usa para funcionar.",
      'Instale e faça login no Codex, que é a ferramenta que cria as fotos. No programa, o login é feito com o comando "codex login".',
      'No sistema, clique em "Baixar robô de fotos" para baixar o arquivo .zip deste projeto.',
      "Extraia o .zip (clique com o botão direito e escolha extrair) para uma pasta no seu computador.",
      'Dentro da pasta, dê dois cliques no arquivo "iniciar.cmd". O robô abre e fica gerando as fotos sozinho. Pode minimizar a janela.',
    ],
    note: "O robô já vem com um acesso (token) que vale cerca de 90 dias. Quando vencer, é só baixar o robô de novo pelo botão e usar a versão nova. Nas próximas vezes você não precisa reinstalar o Node.js nem o Codex.",
  },
  {
    id: "bling",
    title: "Conectar o Bling",
    intro:
      "Conectar o Bling permite enviar os produtos prontos direto para o seu estoque, sem baixar planilha. Na maioria dos casos é um clique só.",
    steps: [
      'Na tela do Bling, clique em "Conectar Bling".',
      "Você é levado ao site do Bling para autorizar o acesso à sua conta.",
      "Confirme a autorização. Pronto: o projeto fica ligado à sua conta Bling e o acesso se renova sozinho.",
    ],
    note:
      "Na configuração normal, a conexão usa o aplicativo da empresa e você não precisa cadastrar nada. Só para administradores (avançado): dá para usar um app Bling próprio. Nesse caso, acesse developer.bling.com.br, crie um aplicativo do tipo Web, cole a URL de redirecionamento que o sistema mostra no campo do app, copie o Client ID e o Client Secret gerados e cole nos campos correspondentes. Depois clique em Salvar e em Conectar.",
  },
  {
    id: "olist",
    title: "Conectar o Olist ERP (Tiny)",
    intro:
      "O Olist ERP (antigo Tiny) é outro sistema de estoque, como o Bling. Conectando o Olist ao projeto, dá para enviar os produtos prontos direto para lá, sem baixar planilha.",
    steps: [
      "A configuração inicial é feita por um administrador: ele cadastra as credenciais (Client ID e Client Secret) do aplicativo criado na conta Tiny do cliente. Cada projeto tem as suas.",
      'Depois de configurado, é um clique só: na tela do Olist, clique em "Conectar" e autorize o acesso na página do Tiny.',
      'Se aparecer "Conexão expirada", clique em "Reconectar" e autorize de novo. Isso acontece quando a conexão fica mais de um dia sem uso.',
      'Para enviar produtos: na lista de produtos, marque as caixinhas dos itens prontos e clique em "Enviar pro Olist".',
    ],
    note:
      "Se a tela do Olist mostrar que falta configurar, peça a um administrador — só ele vê os campos de credenciais. O envio cria os produtos novos e atualiza os que já existem lá (pelo mesmo SKU).",
  },
  {
    id: "exportar",
    title: "Exportar (planilha, Bling ou Olist)",
    intro:
      "Quando os produtos estão prontos, você escolhe quais exportar e para onde: baixar uma planilha, enviar direto para o Bling ou para o Olist.",
    steps: [
      "Na lista de produtos, marque as caixinhas dos itens que quer exportar.",
      "Os botões de exportação aparecem assim que você seleciona pelo menos um produto.",
      'Escolha "Baixar planilha" para salvar um arquivo no seu computador, ou "Enviar pro Bling" / "Enviar pro Olist" para mandar os produtos direto para a conta conectada.',
    ],
    note: 'A "Tag do Bling" (o grupo em que os produtos entram) só vale na exportação por planilha (CSV). O envio direto para o Bling (pela conexão direta com o Bling) não leva a tag.',
  },
  {
    id: "confianca",
    title: "Nível de confiança (Alta, Média, Baixa)",
    intro:
      "Cada produto recebe um selo de confiança que indica o quanto o sistema tem certeza de que o anúncio encontrado é mesmo o seu produto. Serve para você saber onde prestar mais atenção.",
    steps: [
      "Alta: marca, código e nome batem bem. Pode confiar e seguir com tranquilidade.",
      "Média: há semelhança, mas algum detalhe não bateu 100%. Vale uma conferida.",
      "Baixa: o sistema encontrou diferenças importantes (por exemplo, marca ou código de barras diferentes). Confira o anúncio com atenção antes de aprovar.",
    ],
    note: "Passe o mouse sobre o selo para ver o motivo — o sistema mostra o que combinou e o que não combinou entre a sua planilha e o anúncio.",
  },
];
