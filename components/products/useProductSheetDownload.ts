"use client";

import { useState } from "react";

export function useProductSheetDownload(
  endpoint: string,
  fallbackFileName: string,
  notify: (text: string, type: "err" | "info") => void,
  allowIncompleteImages = false
) {
  const [downloadingSheet, setDownloadingSheet] = useState(false);

  async function downloadSheet(ids: string[]) {
    if (!ids.length) return;
    setDownloadingSheet(true);
    notify("", "info");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ids, ...(allowIncompleteImages ? { allowIncompleteImages: true } : {}) })
      });
      if (!res.ok) throw new Error((await res.text()) || "Falha ao gerar a planilha.");
      const blob = await res.blob();
      const dispo = res.headers.get("content-disposition") || "";
      const fileName = dispo.match(/filename="?([^"]+)"?/)?.[1] || fallbackFileName;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Falha ao baixar a planilha.", "err");
    } finally {
      setDownloadingSheet(false);
    }
  }


  return { downloadSheet, downloadingSheet };
}
