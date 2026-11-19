# Direção comercial de Móveis

> **For agentic workers:** Use superpowers:subagent-driven-development. Execute tasks with tests, preserve unrelated project behavior.

**Goal:** Melhorar todas as seis imagens do modelo Móveis conforme os exemplos do cliente e corrigir o envio de referências.
**Architecture:** Prompts com direção comercial flexível; seis referências reais do produto por padrão, mais referência visual de layout separada dos fatos. API fornece guias fixas por slot; robô anexa e identifica essas guias. Hover usa capa como única referência geométrica, mantendo ângulo/escala/posição, permitindo objetos demonstrativos removíveis sem alterar o móvel.
**Tech Stack:** Next.js, Node, Prisma, Vitest, Codex CLI.

## Constraints
- Sem logo, nome Mundi, avaliações/estrelas, preços, atributos inventados.
- Seis slots, todos Codex. Padrão/Roupa inalterados.
- Capa branca e hover mantêm câmera e geometria; composição comercial com objetos de uso removíveis é permitida.
- Referência de estilo nunca é fonte de componentes, nomes ou medidas.
- Preservar revisões, generationId, locks, estados aprovados/descartados e metadados reais de produto.

## Task 1: Prompts comerciais
Files: scripts/furniture-image-set.mjs, declarations, scripts/image-prompt.mjs/.d.ts, tests/image-prompt-moveis.test.mjs.
- [x] Remover grade rígida e fontes obrigatoriamente leves; hierarquia forte e legível, composição conforme o formato do móvel.
- [x] Ambientada permite demonstração de uso apropriada (roupas/cabides para arara, objetos de escritório para balcão), mantendo câmera/escala/posição.
- [x] Melhorar capa, editorial, ficha, organização e acabamento sem reintroduzir deformações.
- [x] buildFurniturePrompt accepts styleReferenceCount=0; imageCount counts product refs ONLY. Last styleReferenceCount attachments are guides, not products. Hover remains one geometric product ref.
- [x] Tests verify commercial direction, palette/prohibitions, adaptive layout, exact hover angle, distinct ref roles.

## Task 2: Pipeline de referências
Files: scripts/codex-image-robot.mjs, scripts/furniture-image-runtime.mjs, tests/furniture-robot-runtime.test.mjs.
- [x] Móveis defaults to6 product refs (legacy sets stay3; CODEX_REFS explicit override remains).
- [x] API payload furnitureStyleReferences maps slot -> URL. Append guide only for graph slots3-6, after product refs. imageCount remains product count; pass styleReferenceCount to buildPrompt.
- [x] Style download failure releases claim/retries (no silent downgrade); upload/refImageUrl product geometry remains unchanged. Hover only cover, no guide.
- [x] Corrections/history/generationId continue working; actual child-process fakeCodex tests prove six images+guide attachment and legacy3/hover1.

## Task 3: Guias visuais e API
Files: public/image-guides/moveis/*.png, lib/furniture-style-guides.ts, app/api/images/pending/route.ts, tests/furniture-images-api.test.ts.
- [x] Use the user-supplied commercial M196 infographic as the shared style guide for slots3-6; built-in imagegen removed only the brand from this reference. Guide dictates visual hierarchy/palette, not product/facts/slot content., store as style-only guide assets.
- [x] Map slots3-6 to absolute URLs on current server origin; include only Móveis payload, no leakage to product refs or persisted generated photos.
- [x] Tests verify guides are separate, first6 selected refs preserved, legacy payload unchanged.

## Task 4: Release and verify
- [ ] Full tests, typecheck/build, independent review, PR/merge and deploy web/worker via existing pipeline.
- [ ] Update local Mundi bot downloaded scripts from production, restart only when idle.
- [ ] Apply model to all project products; queue existing pending-review images with commercial corrections, preserve explicit human approvals/discards.
- [ ] Check real generation M196 and production metadata: 6 product references + style guide, coherent usage/typography.
