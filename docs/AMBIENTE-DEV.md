# Ambiente de desenvolvimento — regras e setup

> Criado apos o incidente de 2026-08-18, quando o banco de PRODUCAO foi apagado por um
> `prisma migrate dev` rodado com a URL de producao no `.env` local de um dev.
> As regras abaixo existem para que isso seja IMPOSSIVEL de repetir.

## A regra de ouro

**O `DATABASE_URL` do seu `.env` local aponta SEMPRE para um banco de desenvolvimento.**
A URL de producao NUNCA entra no `.env`. Ela so existe dentro do EasyPanel.

Precisa rodar um script de diagnostico contra producao? Use a variavel separada, que o
`prisma migrate` NAO le:

```powershell
$env:PROD_DATABASE_URL="<url de producao>"; npx tsx scripts/diag-database.ts
```

## Setup do banco de dev (escolha UMA opcao)

### Opcao A — Docker local (recomendada: zero cloud, zero custo)

1. Instale o Docker Desktop.
2. Na raiz do projeto:
   ```bash
   docker compose -f docker-compose.dev.yml up -d
   ```
3. No seu `.env`:
   ```
   DATABASE_URL="postgresql://postgres:postgres@localhost:54322/automatruth_dev"
   DIRECT_URL="postgresql://postgres:postgres@localhost:54322/automatruth_dev"
   ```
4. Crie as tabelas: `npm run prisma:migrate`

Errou tudo e quer recomecar? `docker compose -f docker-compose.dev.yml down -v` e volte ao passo 2.
E um banco de brinquedo: apagar ele nao machuca ninguem.

### Opcao B — Projeto Supabase gratis de dev

1. Crie um projeto no plano Free em supabase.com (ou use o projeto de dev do time).
2. Pegue as connection strings em Project Settings -> Database -> Connection string
   (Transaction pooler porta 6543 -> `DATABASE_URL`; direta porta 5432 -> `DIRECT_URL`).
3. Cole no `.env` e rode `npm run prisma:migrate`.

Atencao: projeto Free pausa apos ~7 dias sem uso — e so clicar em "Restore project".

## Migrations em producao

O container nao roda migration no boot. A migration entra na main por PR e o dono roda
`npx prisma migrate deploy` uma vez, antes de implantar o codigo que depende dela.
