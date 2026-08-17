// Persiste selecao de checkboxes (ids marcados) em MEMORIA (modulo JS), nao em
// sessionStorage/localStorage: sobrevive a navegar pra um produto e voltar
// (SPA, o modulo continua carregado), mas ZERA num F5/reload de verdade -
// igual o comportamento padrao esperado (Bling e a maioria dos apps limpam
// selecao no refresh). sessionStorage foi tentado antes mas sobrevivia ao F5
// tambem, o que o dono nao queria. Funcao pura, sem dependencia de React;
// cada tela usa pra inicializar o proprio estado e salvar a cada mudanca.
const memoryStore = new Map<string, string[]>();

export function loadSelectionIds(key: string): string[] {
  return memoryStore.get(key) ?? [];
}

export function saveSelectionIds(key: string, ids: string[]): void {
  if (ids.length) memoryStore.set(key, ids);
  else memoryStore.delete(key);
}
