import { describe, it, expect } from "vitest";
import { buildImageGenEditCommand } from "../scripts/codex-image-lib.mjs";

describe("buildImageGenEditCommand", () => {
  it("monta o subcomando edit com 1 imagem, modelo, quality e out", () => {
    const { args } = buildImageGenEditCommand({
      images: ["/tmp/ref.jpg"], prompt: "uma foto", model: "gpt-image-2",
      quality: "medium", size: "1024x1024", outPath: "/tmp/out.png", script: "/h/image_gen.py",
    });
    expect(args.slice(0, 2)).toEqual(["/h/image_gen.py", "edit"]);
    expect(args).toContain("--model"); expect(args).toContain("gpt-image-2");
    expect(args).toContain("--quality"); expect(args).toContain("medium");
    expect(args).toContain("--image"); expect(args).toContain("/tmp/ref.jpg");
    expect(args).toContain("--prompt"); expect(args).toContain("uma foto");
    expect(args).toContain("--out"); expect(args).toContain("/tmp/out.png");
    // exatamente 1 referencia
    expect(args.filter((a) => a === "--image")).toHaveLength(1);
  });

  it("envia varias referencias quando passadas (lado Codex pode ate 3)", () => {
    const { args } = buildImageGenEditCommand({
      images: ["/a.jpg", "/b.jpg", "/c.jpg"], prompt: "p", model: "gpt-image-2",
      quality: "medium", size: "1024x1024", outPath: "/o.png", script: "/s.py",
    });
    expect(args.filter((a) => a === "--image")).toHaveLength(3);
  });
});
