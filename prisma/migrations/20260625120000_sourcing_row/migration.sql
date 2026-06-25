-- Sourcing por planilha: guarda o GTIN, a linha canonica crua (pra re-rodar o
-- match) e o catalogo escolhido manualmente (pick-list de desempate).
ALTER TABLE "SourcingItem" ADD COLUMN "gtin" TEXT;
ALTER TABLE "SourcingItem" ADD COLUMN "rawRow" TEXT;
ALTER TABLE "SourcingItem" ADD COLUMN "chosenCatalogId" TEXT;
ALTER TABLE "SourcingItem" ADD COLUMN "matchVia" TEXT;
ALTER TABLE "SourcingItem" ADD COLUMN "confidence" TEXT;
