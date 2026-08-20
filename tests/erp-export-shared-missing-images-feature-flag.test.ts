import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/feature-flags", () => ({ CATEGORY_REFERENCE_PHOTOS_ENABLED: false }));
import { missingRequiredImages } from "@/lib/erp-export-shared";

describe("missingRequiredImages com CATEGORY_REFERENCE_PHOTOS_ENABLED = false", () => {
  it("nunca bloqueia, mesmo sem foto nenhuma num projeto requiresFullImageSet", () => {
    expect(missingRequiredImages(
      { images: [], category: null, ownImages: null },
      { baseOnly: false, requiresFullImageSet: true }
    )).toBeNull();
  });
});
