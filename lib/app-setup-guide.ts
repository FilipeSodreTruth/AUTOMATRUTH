// Guia detalhado (passo a passo) para colaboradores CRIAREM os aplicativos OAuth
// do cliente no Bling e no Olist/Tiny. A URL de redirecionamento real e injetada
// pela pagina (/criar-apps), que a le do servidor - aqui fica so o texto fixo.

export type AppSetupGuide = {
  id: "bling" | "olist";
  title: string;
  intro: string;
  steps: string[];
  redirectLabel: string; // rotulo do quadro que mostra a redirect URI real
  note: string;
};

export const APP_SETUP_GUIDES: AppSetupGuide[] = [
  {
    id: "bling",
    title: "Bling — criar o aplicativo do cliente",
    intro:
      "Cada cliente tem o seu proprio aplicativo no Bling, criado no portal do desenvolvedor com a conta Bling do cliente. No fim voce copia o Client ID e o Client Secret gerados e cola no AutomaTruth, na tela Bling do projeto.",
    steps: [
      "Acesse developer.bling.com.br e entre com o LOGIN DO BLING DO CLIENTE (a mesma conta que vai receber os produtos). Se voce nao tem esse acesso, peca ao cliente.",
      'No menu, abra "Meus aplicativos" (ou "Aplicativos") e clique em "Criar novo aplicativo".',
      'Escolha o tipo "Web" (aplicacao que roda em servidor).',
      "De um nome ao aplicativo (ex.: AutomaTruth) e uma descricao curta - servem so para identificar.",
      "No campo URL de redirecionamento (Redirect URI / URL de callback), cole EXATAMENTE a URL destacada no quadro abaixo. Tem que ser identica: sem espaco, sem barra a mais no fim, mesmo http/https.",
      'Em Escopos (permissoes), marque "Produtos" (leitura e gravacao) E TAMBEM "Estoques" (ou "Depositos"). Produtos permite criar/atualizar; Estoques e o que permite gravar o SALDO. Sem o escopo de Estoques o produto sobe certinho mas o estoque fica ZERADO, com o erro insufficient_scope no log de envio.',
      "Salve o aplicativo. O Bling gera um Client ID e um Client Secret. A Secret costuma aparecer uma unica vez: copie e guarde antes de fechar.",
      "Volte ao AutomaTruth, abra o projeto do cliente, va na tela Bling, cole o Client ID e o Client Secret nos campos do app e clique em Salvar.",
      'Clique em "Conectar Bling" e autorize na tela do Bling. Pronto: o projeto fica ligado a conta do cliente e a conexao se renova sozinha.',
    ],
    redirectLabel: "URL de redirecionamento do Bling (cole isto no campo do portal):",
    note:
      'A URL de redirecionamento precisa ser IDENTICA nos dois lados (portal do Bling e AutomaTruth). Se aparecer erro de "redirect_uri invalida" ao conectar, quase sempre e uma diferenca nessa URL (http x https, barra no fim, subdominio). Outro ponto: mudar os escopos do aplicativo NAO vale para quem ja conectou - o token guardado mantem as permissoes antigas. Depois de marcar um escopo novo, volte na tela Bling do projeto e clique em "Conectar Bling" de novo para reautorizar.',
  },
  {
    id: "olist",
    title: "Olist ERP (Tiny) — criar o aplicativo do cliente",
    intro:
      "No Olist/Tiny o aplicativo e criado DENTRO da conta Tiny do cliente (Configuracoes > Aplicativos). Nao existe app unico da empresa: cada cliente tem o seu. No AutomaTruth, so um administrador ve os campos para colar as credenciais.",
    steps: [
      "Entre na conta Tiny do cliente (erp.tiny.com.br) com o login do cliente.",
      'Va em Configuracoes (engrenagem) > "Aplicativos" (pode aparecer como "Aplicativos OAuth" ou dentro de "Integracoes").',
      'Clique em "Criar aplicativo" / "Novo aplicativo".',
      "De um nome ao aplicativo (ex.: AutomaTruth).",
      "No campo URL de redirecionamento (Redirect URI / Callback), cole EXATAMENTE a URL destacada no quadro abaixo. Precisa ser identica.",
      'Se pedir escopo/permissoes, use "openid" (e as permissoes de produtos, se aparecerem na lista).',
      "Salve. O Tiny gera o Client ID e o Client Secret. Copie os dois.",
      "No AutomaTruth, como ADMINISTRADOR, abra o projeto do cliente, va na tela Olist, cole o Client ID e o Client Secret e clique em Salvar.",
      'Clique em "Conectar" e autorize na tela do Tiny.',
    ],
    redirectLabel: "URL de redirecionamento do Olist (cole isto no campo do portal):",
    note:
      "A conexao do Olist expira se ficar mais de ~1 dia sem uso: nesse caso e so clicar em Reconectar e autorizar de novo. A URL de redirecionamento tambem precisa ser identica nos dois lados.",
  },
];
