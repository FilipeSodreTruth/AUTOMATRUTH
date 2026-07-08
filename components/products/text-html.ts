// Helpers de conversao HTML <-> texto puro usados pelo modal de texto.
// Copiados VERBATIM de components/dashboard/DashboardProductGrid.tsx (linhas 825-842).
// O grid velho mantem a copia dele ate a Task 12 deletar o arquivo.

export function htmlToPlainText(value: string) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<p[^>]*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function plainTextToHtml(value: string) {
  const escaped = String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const withBreaks = escaped.replace(/\n/g, "<br>");
  return `<p>${withBreaks}</p>`;
}
