// Importar como PRIMEIRA linha dos scripts de diagnostico/operacao:
//   import "./_prod-env";
// Permite rodar contra producao com $env:PROD_DATABASE_URL="..." SEM colocar
// a URL de producao em DATABASE_URL/.env - porque foi exatamente um .env local
// apontando para producao que deixou um `prisma migrate dev` APAGAR o banco
// inteiro em 2026-08-18 (restaurado de backup). DATABASE_URL de producao NUNCA
// deve existir em .env de dev; scripts usam PROD_DATABASE_URL.
if (process.env.PROD_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.PROD_DATABASE_URL;
}
