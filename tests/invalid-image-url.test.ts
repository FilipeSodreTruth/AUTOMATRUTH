import { describe, expect, it } from "vitest";
import { extractStoredImageUrls, isSuspiciousPersistedImageUrl } from "@/lib/invalid-image-url";

describe("diagnostico de URLs legadas", () => {
  it.each([
    "https://www.mercadolivre.com.br/produto/up/MLBU1",
    "https://produto.mercadolivre.com.br/MLB-123-produto-_JM",
    "https://orgbling.s3.amazonaws.com/x?Expires=1",
    "https://app.example/_next/image?url=x&w=96&q=75"
  ])("marca fonte suspeita: %s", (url) => {
    expect(isSuspiciousPersistedImageUrl(url)).toBe(true);
  });

  it.each([
    "https://project.supabase.co/storage/v1/object/public/product-images/x.png?v=1",
    "https://http2.mlstatic.com/D_123.jpg"
  ])("nao marca foto valida: %s", (url) => {
    expect(isSuspiciousPersistedImageUrl(url)).toBe(false);
  });

  it("ignora o que nao e string", () => {
    expect(isSuspiciousPersistedImageUrl(null)).toBe(false);
    expect(isSuspiciousPersistedImageUrl(42)).toBe(false);
  });

  it("extrai strings e objetos de pictures sem inventar valores", () => {
    expect(extractStoredImageUrls(JSON.stringify([
      "https://cdn.example.com/a.jpg",
      { secure_url: "https://cdn.example.com/b.jpg" },
      { url: "https://cdn.example.com/c.jpg" }
    ]))).toEqual([
      "https://cdn.example.com/a.jpg",
      "https://cdn.example.com/b.jpg",
      "https://cdn.example.com/c.jpg"
    ]);
  });

  it("campo de URL unica (nao-JSON) volta como esta", () => {
    expect(extractStoredImageUrls("https://cdn.example.com/a.jpg")).toEqual(["https://cdn.example.com/a.jpg"]);
    expect(extractStoredImageUrls(null)).toEqual([]);
  });
});
