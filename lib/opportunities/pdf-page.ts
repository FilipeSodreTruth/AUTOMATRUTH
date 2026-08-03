import { downloadPrivateObject } from "@/lib/supabase-storage";

const SOURCE_PDF_MAX_BYTES = 52_428_800;

export type PdfPageSize = { width: number; height: number };

export async function getPrivatePdfPageSize(
  bucket: string,
  path: string,
  pageNumber: number
): Promise<PdfPageSize> {
  const { bytes } = await downloadPrivateObject(bucket, path, SOURCE_PDF_MAX_BYTES);
  const [pdfjs, pdfjsWorker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.mjs")
  ]);
  const serverGlobal = globalThis as typeof globalThis & { pdfjsWorker?: typeof pdfjsWorker };
  serverGlobal.pdfjsWorker = pdfjsWorker;
  const loadingTask = pdfjs.getDocument({ data: bytes });
  try {
    const document = await loadingTask.promise;
    if (!Number.isInteger(pageNumber) || pageNumber <= 0 || pageNumber > document.numPages) {
      throw new RangeError(`Pagina ${pageNumber} nao existe no PDF de origem.`);
    }
    const page = await document.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    return { width: viewport.width, height: viewport.height };
  } finally {
    await loadingTask.destroy();
  }
}
