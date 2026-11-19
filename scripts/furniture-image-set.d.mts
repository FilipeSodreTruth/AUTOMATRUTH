export type FurnitureImageSetItem = {
  key: string;
  label: string;
  objective: string;
  withGraphics: boolean;
};

export const FURNITURE_IMAGE_SET: FurnitureImageSetItem[];
export function buildFurniturePrompt(
  img: { key: string },
  opts?: { title?: string; desc?: string; correction?: string; imageCount?: number; styleReferenceCount?: number }
): string;
