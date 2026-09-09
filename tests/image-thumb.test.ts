import { describe, expect, it } from "vitest";
import { imageThumb } from "@/lib/image-thumb";

// Producao registrava 403 (pagina do ML entregue ao otimizador), proxy aninhado
// (/_next/image dentro de /_next/image) e timeout de download. A barreira de
// leitura e pura: classifica a URL pelo texto, sem tocar na rede.
describe("imageThumb", () => {
  it.each([
    ["pagina /up/ do ML", "https://www.mercadolivre.com.br/produto/up/MLBU1"],
    ["pagina de anuncio do ML", "https://produto.mercadolivre.com.br/MLB-123-produto-_JM"],
    ["URL temporaria do Bling", "https://orgbling.s3.amazonaws.com/x?AWSAccessKeyId=a&Expires=1&Signature=b"],
    ["proxy Next relativo", "/_next/image?url=https%3A%2F%2Fexample.com%2Fx.jpg&w=384&q=75"],
    ["proxy Next absoluto", "https://automatruth.example/_next/image?url=https%3A%2F%2Fexample.com%2Fx.jpg&w=384&q=75"]
  ])("omite %s", (_label, url) => {
    expect(imageThumb(url, 384)).toBeUndefined();
  });

  it("otimiza imagem persistente do Supabase Storage", () => {
    expect(imageThumb("https://project.supabase.co/storage/v1/object/public/product-images/x.png?v=1", 96)).toBe(
      "/_next/image?url=https%3A%2F%2Fproject.supabase.co%2Fstorage%2Fv1%2Fobject%2Fpublic%2Fproduct-images%2Fx.png%3Fv%3D1&w=96&q=75"
    );
  });

  it("deixa CDN externo fora do otimizador do servidor", () => {
    expect(imageThumb("https://http2.mlstatic.com/D_123.jpg", 96)).toBe("https://http2.mlstatic.com/D_123.jpg");
  });

  it("preview local (data:/blob:) passa direto", () => {
    expect(imageThumb("data:image/png;base64,AAA", 96)).toBe("data:image/png;base64,AAA");
    expect(imageThumb("blob:http://localhost/abc", 96)).toBe("blob:http://localhost/abc");
  });

  it("vazio continua sem miniatura", () => {
    expect(imageThumb(null, 96)).toBeUndefined();
    expect(imageThumb("   ", 96)).toBeUndefined();
  });
});
