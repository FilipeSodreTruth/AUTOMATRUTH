-- Custo do produto (ex.: vindo do Bling na importacao). Nullable: seguro em
-- tabela existente, historico fica NULL. Consumido por lib/pricing-engine.ts
-- (via rawSpreadsheetData.Custo, espelhado nesta coluna pela importacao Bling).
ALTER TABLE "ProductReview" ADD COLUMN "cost" DOUBLE PRECISION;
