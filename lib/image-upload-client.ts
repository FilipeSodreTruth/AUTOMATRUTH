import { MAX_IMAGE_REQUEST_BYTES } from './image-upload-limits';

type UploadResult = { ok: boolean; images?: string[]; error?: string };
type Transport = (url: string, init: RequestInit) => Promise<Response>;

/** Sequential saves avoid large batches and competing updates to the image list. */
export async function uploadImageFiles(
  url: string,
  files: File[],
  onUploaded: (result: UploadResult) => void | Promise<void>,
  transport: Transport = fetch,
) {
  for (const file of files) {
    if (file.size >= MAX_IMAGE_REQUEST_BYTES) throw new Error(`A imagem "${file.name}" não cabe no limite de 50 MB por envio. Reduza o arquivo e tente novamente.`);
    if (!file.size) throw new Error(`A imagem "${file.name}" está vazia.`);
  }
  let completed = 0;
  for (const file of files) {
    try {
      const form = new FormData();
      form.append('files', file);
      const response = await transport(url, { method: 'POST', body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) throw new Error(data.error || 'Falha no upload.');
      completed++;
      await onUploaded(data);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Falha no upload.';
      throw new Error(`${file.name}: ${reason}${completed ? ` ${completed} foto(s) já enviada(s). Confira a galeria antes de reenviar.` : ''}`);
    }
  }
}
