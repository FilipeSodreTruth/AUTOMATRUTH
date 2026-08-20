import { promises as fs } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Arquivos que compoem a extensao Truth Capture (carregada sem compactacao).
// scan*.js sao da varredura de mercado. Faltar UM deles quebra a extensao
// INTEIRA, nao so a varredura: background.js carrega scan.js por importScripts, e
// o service worker morre na hora se o arquivo nao existir - levando junto o fluxo
// de oportunidades que ja funcionava.
const FILES = [
  "manifest.json",
  "background.js",
  "content.js",
  "scan.js",
  "scan-content.js",
  "scan-bridge.js",
  "README.md"
];
const FOLDER = "truth-capture-extension";
const OPPORTUNITY_ORIGIN_PLACEHOLDER = "__TRUTH_OPPORTUNITY_TRUSTED_ORIGIN__";

// Empacota a extensao num .zip para o usuario que ainda nao a tem instalada.
// Auth: rota normal (exige sessao via middleware).
export async function GET() {
  try {
    const opportunityOrigin = configuredOpportunityOrigin();
    const dir = path.join(process.cwd(), "tools", "ml-pricing-extension");
    const zip = new JSZip();
    const root = zip.folder(FOLDER)!;
    for (const name of FILES) {
      const source = await fs.readFile(path.join(dir, name), "utf8");
      const content = name === "background.js"
        ? injectOpportunityOrigin(source, opportunityOrigin)
        : source;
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
  } catch {
    return NextResponse.json(
      { ok: false, error: "Falha ao configurar o pacote da extensao." },
      { status: 500 }
    );
  }
}

function configuredOpportunityOrigin() {
  const raw = (process.env.APP_BASE_URL || "").trim();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("invalid_app_origin");
  }
  if (url.username || url.password || url.search || url.hash) throw new Error("invalid_app_origin");
  if (process.env.NODE_ENV === "production") {
    if (url.protocol !== "https:") throw new Error("invalid_app_origin");
  } else {
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (!local || (url.protocol !== "http:" && url.protocol !== "https:")) {
      throw new Error("invalid_app_origin");
    }
  }
  return url.origin;
}

function injectOpportunityOrigin(source: string, origin: string) {
  const occurrences = source.split(OPPORTUNITY_ORIGIN_PLACEHOLDER).length - 1;
  if (occurrences !== 1) throw new Error("invalid_extension_template");
  return source.replace(OPPORTUNITY_ORIGIN_PLACEHOLDER, origin);
}
