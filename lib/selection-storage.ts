// Persiste selecao de checkboxes (ids marcados) no sessionStorage do
// navegador - sobrevive a navegacao e F5 dentro da mesma aba, some ao
// fechar a aba/navegador. Funcao pura, sem dependencia de React; cada tela
// usa pra inicializar o proprio estado e salvar a cada mudanca.
export function loadSelectionIds(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function saveSelectionIds(key: string, ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    if (ids.length) window.sessionStorage.setItem(key, JSON.stringify(ids));
    else window.sessionStorage.removeItem(key);
  } catch {
    // sessionStorage pode falhar (aba anonima, quota) - selecao so nao
    // persiste, nao quebra a tela.
  }
}
