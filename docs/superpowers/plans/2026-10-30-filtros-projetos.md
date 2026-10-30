# Filtros de projetos — Implementation Plan

> Executar nesta sessão com a skill executing-plans, conforme autorização do usuário.

**Goal:** Buscar projetos e filtrar por dono ou colaborador.

**Architecture:** A página carrega participantes mínimos dentro do escopo existente. Utilitário puro filtra cartões e deduplica pessoas; ProjectsBoard controla busca e pessoa localmente.

**Tech Stack:** Next.js, React, Prisma, TypeScript, Vitest e happy-dom existentes.

## Restrições

Sem dependências ou migrações novas. Preservar alterações locais anteriores. Busca por nome/descrição normalizada; pessoa por ID; filtros combinados com ERP, inclusive lixeira; permissões existentes preservadas.

## Tarefas

- [x] Criar `tests/project-filters.test.ts` com dono, colaborador, homônimos, normalização e combinação ERP; executar `npx vitest run tests/project-filters.test.ts` e confirmar falha pela ausência do módulo.
- [x] Criar `lib/project-filters.ts`: `ProjectPerson` (id/name/email), `FilterableProject` (name/description/erp/participants), `filterProjects<T extends FilterableProject>(projects: T[], erp: string, query: string, personId: string): T[]` e `getProjectPeople(projects: FilterableProject[]): ProjectPerson[]`. Deduplicar por ID; normalizar com NFD, remoção de marcas, lowercase e trim. Reexecutar testes.
- [x] Criar teste DOM em `tests/project-filters-ui.test.ts`, usando o padrão happy-dom existente, para seleção de colaborador, busca combinada, troca de ERP, lixeira e limpeza. Confirmar falha antes da interface.
- [x] Atualizar `app/projects/page.tsx`: incluir ID/nome/e-mail do dono e colaboradores em ambas as consultas; montar `participants` sem alterar `where`.
- [x] Atualizar `components/ProjectsBoard.tsx`: estado query/personId, opções estáveis, controles Input/Select rotulados, resultados derivados do utilitário, contagens anunciadas, estados vazios separados e lixeira filtrada. Manter ordem dos cartões.
- [x] Executar os testes novos e existentes de projetos, `npx tsc --noEmit --incremental false` e revisão do diff. Corrigir problemas introduzidos e relatar limitações preexistentes.

## Resultado da verificação

Os 56 testes direcionados de filtros, cartões, acesso e rotas passaram. Revisão independente sem problemas acionáveis. A checagem global de tipos apontou erros em scripts diagnósticos preexistentes que importam um worktree ausente e usam flags de expressão regular incompatíveis com o target; nenhum erro nos arquivos desta melhoria.

Suíte completa: 278 arquivos passaram e 2 falharam; 2941 testes passaram e 13 falharam. Falhas em `tests/olist-api-export-photo-gate.test.ts` (2) e `tests/pricing-marketplace-ui.test.ts` (11), fora dos arquivos desta melhoria. A suíte global não está verde; não foi realizado merge ou push.

## Validação do PR sobre a main atualizada

Branch de publicação `feat/filtros-projetos-pr`, baseada em `origin/main` (`908019a`), com apenas a melhoria dos filtros e sua documentação. As alterações locais anteriores permanecem no checkout original. Nesta base, a suíte completa passou: 300 arquivos, 3090 testes; 1 arquivo e 4 testes ignorados. Os 56 testes direcionados também passaram.

Após gerar o Prisma Client isoladamente a partir do schema da branch do PR, `tsc --noEmit --incremental false` passou sem erros.
