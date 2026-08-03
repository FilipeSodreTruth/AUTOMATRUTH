import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { downloadPrivateObject } = vi.hoisted(() => ({ downloadPrivateObject: vi.fn() }));

vi.mock("@/lib/supabase-storage", () => ({ downloadPrivateObject }));

import { getPrivatePdfPageSize } from "@/lib/opportunities/pdf-page";

function onePagePdf(width: number, height: number): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources <<>> /Contents 4 0 R >>`,
    "<< /Length 0 >>\nstream\n\nendstream"
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body));
}

beforeEach(() => {
  vi.clearAllMocks();
  downloadPrivateObject.mockResolvedValue({ bytes: onePagePdf(400, 300), contentType: "application/pdf" });
});

describe("private PDF page metadata", () => {
  it("carrega o worker PDF pelo pacote mesmo quando o bundle aponta para um chunk inexistente", async () => {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const originalWorkerSrc = pdfjs.GlobalWorkerOptions.workerSrc;
    pdfjs.GlobalWorkerOptions.workerSrc = "file:///bundle-sem-worker/pdf.worker.mjs";

    try {
      await expect(getPrivatePdfPageSize(
        "opportunity-catalogs",
        "opportunities/project-1/batch-1/source.pdf",
        1
      )).resolves.toEqual({ width: 400, height: 300 });
    } finally {
      pdfjs.GlobalWorkerOptions.workerSrc = originalWorkerSrc;
    }
  });

  it("extrai dimensoes autoritativas da pagina privada no servidor", async () => {
    await expect(getPrivatePdfPageSize(
      "opportunity-catalogs",
      "opportunities/project-1/batch-1/source.pdf",
      1
    )).resolves.toEqual({ width: 400, height: 300 });
    expect(downloadPrivateObject).toHaveBeenCalledWith(
      "opportunity-catalogs",
      "opportunities/project-1/batch-1/source.pdf",
      52_428_800
    );
  });

  it("rejeita pagina fora do documento", async () => {
    await expect(getPrivatePdfPageSize("opportunity-catalogs", "source.pdf", 2))
      .rejects.toThrow("Pagina 2 nao existe no PDF de origem.");
  });

  it("usa uma versao PDF.js cujo engine aceita a producao Node 20", () => {
    const metadata = JSON.parse(readFileSync("node_modules/pdfjs-dist/package.json", "utf8"));

    expect(metadata.version).toBe("4.10.38");
    expect(metadata.engines.node).toBe(">=20");
  });
});
