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

## As travas (o que te impede de errar)

| Trava | O que faz |
|---|---|
| `scripts/db-guard.cjs` | Roda antes de `npm run prisma:migrate` / `prisma:reset` e ABORTA se `DATABASE_URL`/`DIRECT_URL` apontar para a ref do banco de producao. |
| Hook `.githooks/pre-push` | Bloqueia `git push` direto na main (instalado sozinho pelo `npm install`). Mudanca entra na main por Pull Request. |
| CI (`.github/workflows/ci.yml`) | Todo PR precisa compilar (`tsc`) e passar nos testes antes de mergear. |
| Ruleset no GitHub | Protecao server-side da main (exige PR + CI verde, bloqueia force-push). Precisa ser ativada pelo dono do repo — ver abaixo. |

**Use sempre os scripts npm** (`npm run prisma:migrate`), nao `npx prisma migrate dev`
direto — o guard so roda nos scripts npm.

## Protecao da main no GitHub (acao do dono do repo)

O dono (admin) ativa a protecao server-side rodando UMA vez, autenticado no `gh`:

```bash
gh api repos/FilipeSodreTruth/AUTOMATRUTH/rulesets -X POST --input - <<'EOF'
{
  "name": "protecao-main",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false
      } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [ { "context": "typecheck-e-testes" } ]
      } }
  ]
}
EOF
```

Ou pelo site: repo -> Settings -> Rules -> Rulesets -> New branch ruleset, alvo `main`,
marcando: Restrict deletions, Block force pushes, Require a pull request before merging
(0 aprovacoes), Require status checks to pass (check `typecheck-e-testes`).

Com isso, mesmo quem tem push nao consegue commitar direto na main nem mergear PR
com build quebrado. Quando o time crescer, suba para 1 aprovacao obrigatoria.

## Migrations em producao

Ninguem roda migration "na mao" em producao. O fluxo e:

1. Dev cria a migration localmente (`npm run prisma:migrate`) contra o banco de dev.
2. A migration entra na main por PR (com CI verde).
3. O deploy no EasyPanel roda `prisma migrate deploy` — o unico comando de migration
   que pode tocar producao, e so aplica migrations ja commitadas (nunca apaga banco).
