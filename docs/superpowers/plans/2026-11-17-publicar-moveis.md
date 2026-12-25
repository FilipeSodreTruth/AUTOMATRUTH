# Publicação de Móveis e normalização da fila

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Publicar seis slots Codex de Móveis com identidade do padrão 3, fluxo Mac automático e fila normal para produtos confirmados, incluindo M612.
**Architecture:** Integrar somente a funcionalidade de Móveis sobre origin/main fb580ee0 em worktree isolado. Preservar novos recursos de produção existentes, remover os overrides de teste na versão publicada e implantar web + worker antes de liberar a fila pública.
**Tech Stack:** Next.js, Prisma, Node, Vitest, EasyPanel.

## Global Constraints
- Sem nome Mundi Móveis, logotipo, preço ou avaliações nas imagens.
- Seis slots Móveis, todos Codex. Padrão/Roupa e recursos atuais da main preservados.
- Hover mantém câmera, tamanho e posição da capa; ambiente com contexto de uso.
- Nunca publicar .env, .local-moveis, backups, credenciais ou mudanças de outros projetos.
- Aprovação e descarte humanos preservados; não regenerar imagens aprovadas automaticamente.

### Task 1: Integrar motor, API e robô
Files: lib/image-{sets,roles}.ts; app/api/images/{pending,claim,upload,robot-installer,robot-launcher}; app/api/products/[id]/images; scripts/codex-image-{lib,robot}.mjs; scripts/image-prompt.*; lib/robot-launcher.ts.
- [ ] Resolver merge mantendo recursos atuais main e seis slots/hover da implementação local.
- [ ] Usar imageGenApproved do banco sem lib/local-image-test na publicação.
- [ ] Testar cinco tarefas iniciais + sexta hover, claims/uploads e pacote Mac automático.

### Task 2: Integrar UI, contagens e exportação
Files: components/{ProductImagesPanel,ProductImagesSection,ImageLightbox,ProjectsBoard}.tsx; app/products/[id]/page.tsx; lib/{product-report,product-status-humano,product-queue,report-snapshot,report-snapshot-db,client-consume,erp-export-shared}.ts.
- [ ] Resolver merges preservando recursos novos main e sem funcionalidades locais não relacionadas.
- [ ] Propagar imageSet efetivo às contagens e exportações; six slots apenas Móveis.
- [ ] Garantir edição da recusa sem lightbox, download Mac e seletor de Móveis.
- [ ] Testar UI, relatórios e conclusão de seis fotos.

### Task 3: Fixar direção de arte
Files: scripts/furniture-image-set.mjs; tests/image-prompt-moveis.test.mjs.
- [ ] Fixar fonte, margens e estilo de chamadas/cabeçalhos conforme padrão 3, mantendo especificações legíveis.
- [ ] Detalhes com recorte próximo real e acabamento com tampo plano; manter contexto ambientado.
- [ ] Testar instruções compartilhadas e papéis dos seis slots.

### Task 4: Revisar, publicar e verificar
- [ ] Executar suíte completa, typecheck e build isolados; revisão independente antes do merge.
- [ ] Criar/mesclar PR autorizado e implantar web/worker no EasyPanel, confirmando saúde.
- [ ] Migrar liberação de teste para fila normal somente após serviços suportarem Móveis.
- [ ] Liberar M612 autorizado, conferir API e robô atualizado sem gerar slots pagos.
- [ ] Informar causa do bloqueio, resultado da publicação e verificações.
