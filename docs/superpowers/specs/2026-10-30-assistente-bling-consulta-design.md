# Aplicativo próprio Bling para consultas do assistente

Substituição autorizada na conversa em 30/10/2026: abandonar a autorização ampla do MCP oficial e criar aplicativo próprio na Mega10, separado do Automatruth existente. O usuário aprovou cobertura das áreas de consulta da API, respeitando escopos exclusivamente de visualização. Continuar na branch isolada atual, sem produção.

## Arquitetura

Aplicativo API privado `Automatruth Assistente — Consulta`, callback local `http://localhost:3002/api/assistant/bling-readonly/callback`. OAuth direto da API v3; segredo e tokens cifrados por projeto em tabela própria. Nunca reutilizar credenciais da integração Automatruth ou do MCP oficial. State de uso único, iniciador e projeto ativo verificados, prazo de dez minutos, refresh serializado e desconexão protegida contra callbacks antigos. O endpoint de OAuth é a única chamada POST externa permitida nessa conexão; dados de negócio somente GET em rotas explícitas.

Escopos observados no cadastro oficial: 1563512 Borderos; 98315 Caixas e Bancos; 363953167 Categoria de Produtos; 875116881 Categorias Receitas e Despesas; 98308 Clientes e Fornecedores; 875116885 Contas Contábeis; 104142 Contas a Pagar; 104163 Contas a Receber; 98314 Controle de Estoque; 101584 Nota de Serviço; 98313 Notas Fiscais; 107041 Notas de Entrada; 575904 Pedidos de Compra; 98310 Pedidos de Venda; 98309 Produtos; 393720 Propostas Comerciais; 13645013013 dados básicos da empresa. Todos têm descrição explícita de visualização. Token com escopo ausente, desconhecido ou de escrita deve ser rejeitado. Validar IDs de escopo retornados na autorização e em cada refresh.

NFC-e, depósitos, campos customizados, transições e integrações não serão autorizados: o cadastro mistura leitura com escrita ou não oferece descrição suficiente de exclusividade de consulta. Não prometer paridade integral com MCP nessas áreas.

## Ferramentas

Adaptador de API com lista explícita de consultas e esquemas, sem URL/método/caminho arbitrários. Produtos, detalhe e variações; saldos; contatos; pedidos de venda e compra; propostas; NF-e; contas a pagar e receber; categorias; dados da empresa. Acrescentar demais leituras dos escopos selecionados quando o contrato oficial estiver confirmado. Somente ferramentas cujo escopo foi concedido são anunciadas. API passa pelas mesmas restrições de tamanho, tempo e sanitização do assistente. Credenciais nunca aparecem em respostas ou contexto do modelo.

Conferência de planilhas, buscas e contagens devem usar exclusivamente a nova conta quando configurada, sem fallback silencioso para REST/MCP antigos. Reutilizar contagem determinística e reconciliação por situação; não confundir ativos, inativos, excluídos, pais e variações. Preservar consultas locais e erros registrados no projeto. O MCP interno pode continuar como protocolo de ferramentas, sem conectar ao servidor oficial.

## Interface e validação

Trocar a conexão visível para o aplicativo próprio, mostrando configuração e escopos verificados sem expor segredo. Configuração via endpoint autenticado limitado, conexão, callback e desconexão por projeto. Desabilitar início/callback do MCP oficial para impedir reinstalação acidental. Guardar o aplicativo existente intacto.

Testes de OAuth, escopos ausentes/escrita, isolamento, concorrência, métodos/caminhos/argumentos proibidos sem rede, contagem, busca, conferência e UI. Rodar suíte do assistente e TypeScript. Aplicar migration somente no Postgres local. Conferir os 17 escopos salvos e a tela de consentimento antes de autorizar; testar somente consultas reais na Mega10. Nenhum teste de escrita real.

## Aceite local em 30/10/2026

Aplicativo criado e autorizado na Mega10. O token confirmou exatamente os 17 IDs selecionados, sem escopo adicional. Segredo/tokens permanecem cifrados no ambiente local; armazenamento temporário do navegador foi removido. A integração Automatruth existente não foi editada. Migration executada apenas no Postgres local, porta 54324.

Consultas pelo chat com o modelo real confirmaram 44 atuais, 44 ativos, zero inativos, 6 excluídos e 50 incluindo excluídos; SKU 259 retornou nome, R$ 53,69 e NCM 6114.30.00. Planilha de três linhas encontrou duas correspondências e um código ausente, preservou indicação de duplicado e exportou CSV com cabeçalho e três linhas. Consultas diretas verificaram empresa, produtos, contatos, pedidos, propostas, notas, contas, categorias, caixas e saldo de estoque. Algumas áreas vazias retornaram listas vazias; isso valida acesso, não comprova detalhes de registros inexistentes. Borderô por ID não foi testado sem um ID real.

A API de categorias financeiras ignorou `limite=1` e devolveu 97 registros. O adaptador limita a saída e sinaliza paginação não verificada, total desconhecido e resultado parcial; não aplica essa exceção aos produtos. Tela em 390×844 sem transbordamento horizontal. Revisão independente sem achados críticos ou importantes pendentes. Nenhuma escrita em dados de negócio foi realizada. Branch e servidor local preservados; sem deploy/merge.

Verificação final: `npx vitest run tests/assistant` passou 248 testes; sete avaliações pagas opcionais ficaram desabilitadas. `npx tsc --noEmit --incremental false` e `git diff --check` terminaram sem erros.
