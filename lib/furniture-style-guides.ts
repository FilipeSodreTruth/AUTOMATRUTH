// A guia visual orienta a apresentação. Produto, medidas e componentes vêm
// exclusivamente das fotos e dos dados do item em geração.
const GUIDE_PATH = "/image-guides/moveis/comercial-v2.png";
const GRAPHIC_SLOTS = [
  "3-moveis-editorial",
  "4-moveis-especificacoes",
  "5-moveis-detalhes",
  "6-moveis-acabamento",
] as const;

export function furnitureStyleReferences(origin: string): Record<string, string> {
  const url = new URL(GUIDE_PATH, origin).toString();
  return Object.fromEntries(GRAPHIC_SLOTS.map(slot => [slot, url]));
}
