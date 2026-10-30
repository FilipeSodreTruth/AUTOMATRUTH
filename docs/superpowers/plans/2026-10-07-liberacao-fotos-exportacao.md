# Liberação de fotos para exportação — plano

**Objetivo:** permitir que administradores liberem a exportação com fotos atuais pelo card do projeto.

**Arquitetura:** reaproveitar `Project.requiresFullImageSet` e a rota PATCH existente. Um componente de botão controla salvamento e estado visual; a página fornece o campo ao card. Next.js, React, TypeScript, Prisma e Vitest/happy-dom.

## Restrições

- A sessão deve ter perfil `admin`; donos, colaboradores e clientes sem esse perfil não podem alterar a exigência.
- O botão deve atuar em um único projeto por clique e funcionar para Bling e Olist.
- Preservar a escolha das fotos e todas as alterações preexistentes no checkout.
- Não modificar banco ou exportar produtos para testar a funcionalidade.

## Etapas

- [x] Criar `tests/projects-route-photo-export.test.ts` com testes do PATCH para liberação, restauração, tipos inválidos, não autenticado, acesso negado, donos e colaboradores não administradores, atualização parcial e auditoria. Rodar e confirmar falha pela ausência do suporte ao campo.
- [x] Atualizar `app/api/projects/[id]/route.ts`: validar `requiresFullImageSet` quando presente, exigir `isAdmin(user)`, incluir o booleano no update e registrar `project.photo-export-requirement` com `requiresFullImageSetBefore` e `requiresFullImageSetAfter`. Fornecer rótulo e detalhe legíveis em `components/AuditLogPanel.tsx`.
- [x] Criar `tests/project-photo-export-button.test.ts` para renderizar o botão real e os cards reais. Cobrir visibilidade administrativa, liberação em um clique, reativação, bloqueio durante request, erros HTTP e de rede e ausência do controle em cadastro base. Confirmar falha antes de implementar.
- [x] Criar `components/ProjectPhotoExportButton.tsx` com props `projectId: string` e `requiresFullImageSet: boolean`. Persistir via PATCH, desabilitar durante salvamento, atualizar o estado apenas após sucesso, chamar `router.refresh()` e mostrar falhas com `role="alert"`.
- [x] Acrescentar `requiresFullImageSet: boolean` a `ProjectCard` em `components/ProjectsBoard.tsx` e à projeção em `app/projects/page.tsx`. Renderizar o botão apenas para `viewerIsAdmin && !viewerIsCliente && !card.baseOnly`, junto das ações existentes.
- [x] Rodar testes novos, testes existentes de projetos, permissões e gate de exportação; executar TypeScript, revisar o diff e registrar o resultado.

## Validação

Comando: `npx vitest run tests/projects-route-photo-export.test.ts tests/project-photo-export-button.test.ts tests/projects-route-base-only.test.ts tests/projects-route-image-set.test.ts tests/project-access.test.ts tests/erp-export-shared-missing-images.test.ts tests/bling-api-export-photo-gate.test.ts tests/olist-api-export-photo-gate.test.ts`.

Tipos: `npx tsc --noEmit --incremental false`. Conferir eventuais erros preexistentes sem ampliar o escopo desta mudança.

Resultado inicial: 70 testes passaram em 8 arquivos. Na branch isolada sobre `origin/main`, a suíte completa passou: 2.730 testes em 256 arquivos. TypeScript, `npm run build` e `git diff --check` passaram. A validação usou URLs de banco fictícias, sem exportar produtos ou alterar o banco. A mudança foi preparada para revisão em Pull Request.
