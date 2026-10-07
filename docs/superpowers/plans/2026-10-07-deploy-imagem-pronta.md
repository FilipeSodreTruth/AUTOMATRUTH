# Deploy com imagem pronta — Implementation Plan

> **For agentic workers:** Use executing-plans to implement inline, with requesting-code-review before merge.

**Goal:** Compilar a imagem privada no GitHub e servir pelo EasyPanel sem build no VPS.

**Architecture:** Job Docker após validações existentes, smoke da imagem antes de publicar no GHCR, fonte Docker Image no EasyPanel.

**Tech Stack:** Next 15.5.18 standalone, Node 20 Debian, Docker Buildx, GitHub Actions, GHCR, EasyPanel.

## Global Constraints

- Não alterar banco, migrations, worker, domínio, ambiente ou volumes.
- Registro privado; build com URLs fictícias, sem secrets de produção.
- Auto Deploy GitHub desativado antes do merge.
- Publicar apenas a imagem exata que passou no smoke.

### Task 1: Imagem web reduzida

**Files:** Dockerfile, next.config.ts, scripts/smoke-web-image.mjs.

- [ ] Escrever smoke executável Node que verifica server.js, Prisma, sharp/resvg/satori, fontes, ícones, scripts de download, login, health e estáticos.
- [ ] Executar antes de standalone: falha por ausência de server.js.
- [ ] Configurar `output: "standalone"`; copiar standalone, .next/static, public, assets, scripts e extensão no runner; iniciar `node server.js` em 0.0.0.0:3000.
- [ ] Compilar com DATABASE_URL e DIRECT_URL fictícias; montar cópia isolada do runtime e executar smoke.
- [ ] Executar testes e verificar types.

### Task 2: CI, registro e transição

**Files:** .github/workflows/ci.yml, docs/deploy-imagem-pronta.md.

- [ ] Acrescentar job Docker com `needs: build`, timeout, cache GHA e permissões contents:read/packages:write restritas a esse job.
- [ ] Compilar com `load: true`, executar container e smoke; publicar com docker push somente em main após smoke; gravar tags e digest no resumo.
- [ ] Documentar fonte, autenticação privada, trigger opcional e rollback por SHA.
- [ ] Revisão independente; corrigir achados importantes.
- [ ] PR, CI Docker real verde, desativar Auto Deploy no painel, merge autorizado.
- [ ] Confirmar publicação, configurar fonte Docker Image, executar deploy e confirmar produção.
