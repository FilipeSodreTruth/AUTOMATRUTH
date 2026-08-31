-- Escada de contorno da recusa por conteudo sensivel (safety_violations=[sexual])
-- em camisola/moda intima: 0 normal, 1 cena neutra, 2 peca sem modelo, 3+ pausa.
-- Default 0: produto existente nao muda de comportamento.
ALTER TABLE "ProductReview" ADD COLUMN "sensitiveSceneLevel" INTEGER NOT NULL DEFAULT 0;
