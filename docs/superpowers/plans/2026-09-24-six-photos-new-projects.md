# Six Photos for New Projects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Require six approved product photos in new projects while preserving four-photo behavior for existing projects.

**Architecture:** Add `Project.requiredPhotoCount`, default it to six, and backfill existing projects to four. Count approved primary slots, reference slots, and uploaded extra photos toward that project-specific threshold, consistently across status, reporting, client credits, and ERP export. Keep base-only projects exempt and exclude size charts.

**Tech Stack:** Next.js, TypeScript, Prisma, PostgreSQL.

## Global Constraints

- Existing projects stay at 4; new projects default to 6.
- `baseOnly` projects remain exempt from photo gates.
- The size chart slot never counts toward the photo threshold.
- Discarded photos reduce only the legacy four-photo threshold.
- Do not change which AI slots are universally generated.

---

### Task 1: Persist project threshold

**Files:** `prisma/schema.prisma`, new `prisma/migrations/*/migration.sql`

- [ ] Add requiredPhotoCount with default 6 and a migration backfill setting existing projects to 4.

### Task 2: Unify approved-photo counting and finalization

**Files:** `lib/image-roles.ts`, `lib/product-report.ts`, `lib/report-snapshot-db.ts`, `lib/deleted-product-log.ts`, `lib/client-consume.ts`, `lib/report-snapshot.ts`

- [ ] Count reference slots and uploaded extras; continue excluding the size chart.
- [ ] Carry each project's threshold through report, deleted-product, and credit-consumption finalization.

### Task 3: Align human status and image UI

**Files:** `lib/product-status-humano.ts`, `lib/product-queue.ts`, `app/products/(lista)/page.tsx`, `components/products/ProductsWorklist.tsx`, `app/products/[id]/page.tsx`, `components/ProductImagesSection.tsx`, `components/ProductImagesPanel.tsx`

- [ ] Make list status and review progress use the project's threshold.
- [ ] Show a dynamic approved count and let reference AI photos or uploaded extras satisfy the six-photo target.

### Task 4: Align ERP exports and report wording

**Files:** `lib/erp-export-shared.ts`, `app/relatorios/page.tsx`, `app/settings/page.tsx`

- [ ] Block exports until each project's required number of approved photos is present.
- [ ] Update report wording to explain the project-dependent four/six-photo rule.

### Task 5: Review implementation

- [ ] Review the diff and run `git diff --check`.
- [ ] Do not run or add tests unless requested.
