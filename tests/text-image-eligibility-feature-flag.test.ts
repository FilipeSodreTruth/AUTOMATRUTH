import { describe, it, expect, vi } from "vitest";

// Feature de imagens extras por referencia (slots 5/6) em standby: com a flag
// desligada o worker pago nunca acha trabalho de slot 5/6, nem pra referencia
// antiga que ficou presa em generating/rejected no banco.
vi.mock("@/lib/feature-flags", () => ({ CATEGORY_REFERENCE_PHOTOS_ENABLED: false }));

import { pendingReferenceSlots } from "@/lib/text-image-eligibility";

const now = new Date(1_000_000_000_000);

describe("pendingReferenceSlots com a feature desligada", () => {
  it("ignora slot 5/6 em generating", () => {
    expect(pendingReferenceSlots([{ slot: "5-referencia-1", status: "generating", updatedAt: now }])).toEqual([]);
  });

  it("ignora slot 5/6 rejeitado (nao regera)", () => {
    expect(pendingReferenceSlots([{ slot: "6-referencia-2", status: "rejected", updatedAt: now }])).toEqual([]);
  });
});
