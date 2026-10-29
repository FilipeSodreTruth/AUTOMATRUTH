export type ImageCorrection = { id: string; text: string; createdAt: string; scope?: 'image' | 'product'; referenceSlot?: string; referenceUrl?: string; replacePrevious?: boolean; sourceSlot?: string };
export type EditableImage = { correctionRequested?: boolean; slot?: string; publicUrl?: string | null; correctionHistory?: string | null; rejectionReason?: string | null; promptUsed?: string | null };
export type ImageEditContext = { baseUrl: string; referenceUrls: string[]; prompt: string; corrections: ImageCorrection[] };
export function correctionHistoryOf(image?: EditableImage): ImageCorrection[];
export function appendCorrection(history: string | null | undefined, entry: ImageCorrection): ImageCorrection[];
export function imageCorrectionText(image?: EditableImage): string;
export function buildImageEditContext(input?: {image?: EditableImage; referenceUrls?: string[]}): ImageEditContext | null;

export function buildImageGenerationContext(input?: {image?: EditableImage; referenceUrls?: string[]}): {referenceUrls:string[];prompt:string;corrections:ImageCorrection[]}|null;
