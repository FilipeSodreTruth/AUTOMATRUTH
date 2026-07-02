### Task 6 Report — Worker: cena -> compositor -> upload

**Commit:** `16e2832`
**Branch:** `feat/cards-texto-deterministico`

---

#### Changes applied to `scripts/text-image-worker.ts`

**Import added (after `image-claim`):**
```ts
import { renderInfoCard } from "../lib/card-compositor";
```

**Before (original lines 167-168):**
```ts
        const storagePath = `${product.projectId}/${product.id}/${slot}.png`;
        const { publicUrl } = await uploadImage(storagePath, result.pngBytes, "image/png");
```

**After:**
```ts
        const card = await renderInfoCard({ scene: result.pngBytes, artDirection: artDirection as import("@/lib/image-art-direction").ArtDirection, slot: slot as "2-especificacoes" | "3-avaliacoes" });
        if (!card) {
          // Ex.: card 3 sem avaliacoes -> nao fabrica; libera e segue.
          console.log(`  - ${slot}: sem dados p/ o card (pulado)`);
          await releaseSlotDirect(product.id, slot);
          continue;
        }
        const ext = card.format === "jpeg" ? "jpg" : "png";
        const contentType = card.format === "jpeg" ? "image/jpeg" : "image/png";
        const storagePath = `${product.projectId}/${product.id}/${slot}.${ext}`;
        const { publicUrl } = await uploadImage(storagePath, card.bytes, contentType);
```

Note: needed `slot as "2-especificacoes" | "3-avaliacoes"` cast because `slot` is `string` in the worker loop but `renderInfoCard` expects the literal union. The cast is safe — `pendingTextSlots` only returns those two values.

---

#### tsc / build / test output

- `npx tsc --noEmit`: clean (no output, exit 0)
- `npm run build`: Compiled successfully in 6.7s — 26 static pages, zero type errors
- `npm test`: 18 test files, **79/79 passed** (card-icons, card-model, card-compositor, art-direction-icons, scene-only-prompt, + all existing)

---

#### Concerns

1. **Slot cast upstream**: `slot` in the worker is `string` (from `pendingTextSlots`). The cast is safe today but not compile-enforced. If a third text slot is ever added, `renderInfoCard` will silently receive an unexpected value and return `null` (skip). Consider narrowing `pendingTextSlots`'s return type to the literal union upstream (not blocking).

2. **Cost accounting**: `estimateImageUsd` / `totalUsd` measure the OpenAI scene call only — the compositor is CPU-only. Correct per spec; no change made.

3. **Skip-on-null / retry loop**: When `renderInfoCard` returns `null` (card 3 without reviews), the slot is released and will be re-claimed on the next cycle unless upstream eligibility logic changes. Acceptable per brief; no further action needed here.

---

## Fix pass

**Commit:** `2990dca`
**Issue:** Cost accounting (`const usd` / `totalUsd += usd`) ran AFTER the `renderInfoCard` null-guard, so when `card` was `null` and the loop hit `continue`, the OpenAI scene cost (already billed) was silently dropped from `totalUsd`.

**Before** (lines 179-180, after upload — skipped by `continue`):
```ts
        const { publicUrl } = await uploadImage(storagePath, card.bytes, contentType);
        const usd = estimateImageUsd(model, quality, true);
        totalUsd += usd;
        await prisma.productImage.upsert({ ... });
```

**After** (immediately after `generateOpenAiImage`, before `renderInfoCard`):
```ts
        const result = await generateOpenAiImage({ ... });
        // Conta o custo IMEDIATAMENTE apos a chamada paga, antes de qualquer
        // null-guard, para nao perder a contabilidade se o card for pulado.
        const usd = estimateImageUsd(model, quality, true);
        totalUsd += usd;
        const card = await renderInfoCard({ ... });
        if (!card) {
          // card skipped — usd already counted above
          continue;
        }
        ...
        console.log(`    OK ${slot} em ${...}s (~$${usd.toFixed(3)}): ${publicUrl}`);
```

`usd` remains in scope for the existing `console.log`; no double-declaration.

**tsc / build / test:**
- `npx tsc --noEmit`: clean (exit 0)
- `npm run build`: Compiled successfully in 3.9s — 26 static pages, zero type errors
- `npm test`: 18 test files, **79/79 passed** — no regression
