-- Casa Adriano foi criado antes da meta de seis fotos e recebeu o valor legado
-- de quatro. Atualiza somente esse projeto; demais projetos mantem sua meta.
UPDATE "Project"
SET "requiredPhotoCount" = 6
WHERE id = 'cmu5ukk4w06al13h0pkpwppjd'
  AND name = 'Casa Adriano'
  AND "requiredPhotoCount" = 4;
