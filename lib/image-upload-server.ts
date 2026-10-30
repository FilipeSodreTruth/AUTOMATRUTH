import { MAX_IMAGE_REQUEST_BYTES, MAX_IMAGE_UPLOAD_BYTES } from './image-upload-limits';

export class ImageUploadError extends Error {
  constructor(message: string, public readonly status: 400 | 413) { super(message); }
}

/** Bound the actual bytes before parsing multipart, including chunked requests. */
export async function readImageUpload(request: Request): Promise<File[]> {
  if (Number(request.headers.get('content-length')) > MAX_IMAGE_REQUEST_BYTES) {
    throw new ImageUploadError('Envio acima de 24 MB. Envie uma foto por vez, com até 20 MB por imagem.', 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ImageUploadError('Envie pelo menos uma imagem.', 400);
  const chunks: BlobPart[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMAGE_REQUEST_BYTES) {
        // A cloned body can have another reader: cancellation must not wait for it.
        void reader.cancel().catch(() => {});
        throw new ImageUploadError('Envio acima de 24 MB. Envie uma foto por vez, com até 20 MB por imagem.', 413);
      }
      chunks.push(value as BlobPart);
    }
    const form = await new Response(new Blob(chunks), { headers: { 'content-type': request.headers.get('content-type') || '' } }).formData();
    const files = [...form.getAll('files'), form.get('file')].filter((file): file is File => file instanceof File);
    if (!files.length) throw new ImageUploadError('Envie pelo menos uma imagem.', 400);
    for (const file of files) {
      if (file.size > MAX_IMAGE_UPLOAD_BYTES) throw new ImageUploadError(`A imagem "${file.name}" ultrapassa 20 MB. Reduza o arquivo e tente novamente.`, 413);
      if (!file.size) throw new ImageUploadError('Uma das imagens está vazia. Escolha outro arquivo.', 400);
    }
    return files;
  } catch (error) {
    if (error instanceof ImageUploadError) throw error;
    throw new ImageUploadError('Falha ao receber as fotos: envio interrompido ou incompleto. Tente novamente.', 400);
  } finally {
    reader.releaseLock();
  }
}
