-- Preco de venda digitado no "Simular anuncio" da precificacao ML. Sem isso o
-- valor voltava pro recomendado a cada F5.
ALTER TABLE "PricingProductResult" ADD COLUMN "simulatedPrice" DOUBLE PRECISION;
