import { promises as fs } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Arquivos que compoem a extensao Truth Capture (carregada sem compactacao).
const FILES = ["manifest.json", "background.js", "content.js", "README.md"];
const FOLDER = "truth-capture-extension";

// Empacota a extensao num .zip para o usuario que ainda nao a tem instalada.
// Auth: rota normal (exige sessao via middleware).
export async function GET() {
  try {
    const dir = path.join(process.cwd(), "tools", "ml-pricing-extension");
    const zip = new JSZip();
    const root = zip.folder(FOLDER)!;
    for (const name of FILES) {
      const content = await fs.readFile(path.join(dir, name), "utf8");
      root.file(name, content);
    }
    const bytes = await zip.generateAsync({ type: "uint8array" });
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${FOLDER}.zip"`,
        "cache-control": "no-store"
      }
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Falha ao gerar o pacote da extensao." },
      { status: 500 }
    );
  }
}
