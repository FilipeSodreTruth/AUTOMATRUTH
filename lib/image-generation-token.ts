// A versão da linha identifica uma geração. Trocar a referência ou cancelar
// muda o updatedAt/status e invalida entregas e liberações do robô anterior.
export function imageGenerationToken(image: { id: string; updatedAt: Date }): string {
  return `${image.id}:${image.updatedAt.toISOString()}`;
}
