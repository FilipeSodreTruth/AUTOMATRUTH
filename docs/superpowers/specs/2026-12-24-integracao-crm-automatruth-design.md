# Integração CRM × AutomaTruth: cadastro, aprovação interna e aprovação do cliente

Decisões do dono em 2026-12-24. Análise que deu origem: `docs/integracao-crm-automatruth.md`.

## Fluxo

1. Do cartão do CRM, a equipe cria um projeto no AutomaTruth ou vincula um que já existe. Vincular um projeto existente só mostra o andamento: a etapa não muda e ninguém é avisado até a próxima mudança de fase.
   Cada projeto do AutomaTruth pertence a **um** cartão; um cartão pode ter vários projetos.
2. Os produtos que o cliente preencheu no portal entram no AutomaTruth sem planilha, com as fotos.
3. Entrou o primeiro produto: o cartão vai para **Em execução (Cadastros)** e mostra "12 de 30 prontos".
4. Todos os produtos finalizados: o cartão vai para **Aprovação de Cadastros** e os gestores são avisados.
5. O gestor abre a revisão pelo cartão (sem login do AutomaTruth), no formato da vitrine, e aponta
   o que está errado por produto: título, descrição, uma foto específica ou geral.
   - **Devolver**: o analista é avisado e vê os apontamentos na tela do produto. Tudo corrigido, o
     gestor é avisado de novo.
   - **Aprovar**: o analista é avisado de que está liberado.
6. Aprovado internamente, a vitrine do cliente ganha "Aprovar cadastro" e "Pedir ajustes".
   Ajuste pedido volta para a equipe e passa de novo pelo gestor.

Fora do escopo: conexão do Bling pelo cliente (continua com a equipe), certificados digitais, pontos do ranking.

## Como funciona

- **O vínculo mora no CRM**, na tabela `project_automatruth` (chave = id do projeto AutomaTruth, o que
  garante um cartão só). O AutomaTruth não conhece o cartão.
- **Uma direção só**: o CRM chama `POST /api/crm` do AutomaTruth com `CRM_API_SECRET`, pela edge
  function `automatruth`. Sem o segredo, a rota recusa tudo. O segredo nunca vai ao navegador.
- A função roda a cada 5 min (pg_cron) e quando alguém abre o cartão. Ela grava o andamento na
  tabela, e a tela lê da tabela: com o AutomaTruth fora do ar, o cartão mostra o último andamento.
- **A fase é calculada, não digitada** (`reviewPhase`, em `lib/review.ts`), a partir da regra que já
  existe para "produto finalizado" (`finalizeProduct`). Só a decisão humana é gravada
  (`Project.reviewStage`). Mexeu em texto ou foto depois de aprovado, volta para revisão.
- **Etapa e aviso só na mudança de fase.** Se alguém mover o cartão à mão, o sistema não desfaz.
  Pendência aberta na etapa ou bloqueio escrito por alguém impede o movimento automático, como já
  acontece no movimento manual.
- Produto proibido em marketplace e variação não contam no total (mesma regra do relatório).

| Fase | Cartão vai para | Aviso |
|---|---|---|
| `cadastro` | Em execução (Cadastros) | — |
| `revisao` | Aprovação de Cadastros | gestores e coordenadores |
| `ajustes` | continua | responsáveis |
| `aprovado` | Aguardando cliente, com motivo preenchido | responsáveis |
| `cliente_ajustes` | Aprovação de Cadastros | responsáveis e gestores |
| `cliente_aprovado` | Em execução (Plataformas) | responsáveis e gestores |

"Aprovação do cliente" (`reuniao_marcada`) não é usada: no CRM ela vem **depois** das plataformas,
e mandar o cartão para lá pularia a montagem das lojas.

## Pronto quando

- [x] AT: migration, `lib/review.ts`, rota `/api/crm`, tela `/revisao/[id]`, vitrine do cliente, apontamentos no produto
- [x] AT: teste da regra de fase e da rota; fluxo completo em banco local; suíte e `tsc`
- [x] CRM: migration, função `automatruth`, painel no cartão
- [x] CRM: teste da regra de etapa; `deno check`; suíte e build
- [ ] Teste do dono em ambiente local antes de qualquer merge
- [ ] Produção (com ok do dono): migrations dos dois lados, `CRM_API_SECRET` nos dois lados
