-- Ideia de foto aceita pelo operador nos slots 5/6 (JSON em string, mesmo padrao
-- de ProductReview.imageArtDirection). Terceira fonte do slot, irma da categoria
-- e da foto manual - ver docs/superpowers/specs/2026-09-22-sugestao-de-fotos-por-nicho-design.md
ALTER TABLE "ProductImage" ADD COLUMN "ideaBrief" TEXT;
