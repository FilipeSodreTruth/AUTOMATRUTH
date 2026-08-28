// Conjunto de imagens de um projeto. "padrao" e o de sempre (4 artes); "roupa" e
// o conjunto de vestuario (ver docs/superpowers/specs/2026-08-28-conjunto-de-imagens-roupa-design.md).
// Ponto UNICO de validacao: rota e UI perguntam aqui, ninguem compara string solta.
export type ImageSetId = "padrao" | "roupa";

export const IMAGE_SETS: Array<{ id: ImageSetId; label: string }> = [
  { id: "padrao", label: "Padrão" },
  { id: "roupa", label: "Roupa" }
];

export function parseImageSet(value: unknown): ImageSetId | null {
  const found = IMAGE_SETS.find((set) => set.id === value);
  return found ? found.id : null;
}

export function imageSetLabel(value: unknown): string {
  return IMAGE_SETS.find((set) => set.id === value)?.label ?? "Padrão";
}
