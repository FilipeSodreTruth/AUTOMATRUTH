# Plano: login inicial na varredura

- [x] Criar testes de `scripts/market-scan-flow.mjs` cobrindo sessão antes da fila, espera humana, retomada do mesmo item e ritmo de 20 s/2 min.
- [x] Extrair fluxo testável, usar perfil persistente e confirmação interativa no `scripts/market-scan-robot.mjs`; interromper a rodada em 403/429.
- [x] Testar e corrigir recuperação de claim vencido em `app/api/opportunities/scan/[id]/next/route.ts` para permitir retomar após interrupção.
- [x] Testar e atualizar `components/opportunities/MarketScanPanel.tsx` com comando único e instruções corretas.
- [x] Executar testes focados, suíte, TypeScript e sintaxe dos scripts; revisar e registrar resultados. Aplicar os arquivos da função ao checkout local sem alterar outros trabalhos. Sem executar coleta real.

- [x] Proteger captura com geracao do claim e transacao atomica; rejeitar capturas antigas com HTTP 409.

Verificacao: 268 arquivos / 2817 testes na branch isolada, TypeScript sem erros, 32 testes focados no checkout local e smoke no Chrome com paginas simuladas. Revisao independente sem achados restantes. Sem coleta real. PR e merge autorizados pelo usuario apos CI aprovado.

Integracao com main apos PR #119: suite completa passou com 272 arquivos e 2845 testes, TypeScript e sintaxe sem erros. Revisao final sem achados materiais.
