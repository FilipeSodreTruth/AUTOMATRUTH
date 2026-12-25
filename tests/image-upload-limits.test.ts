import { describe, expect, it, vi } from 'vitest';
import { readImageUpload } from '@/lib/image-upload-server';
import { uploadImageFiles } from '@/lib/image-upload-client';
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import { getCloneableBody } from 'next/dist/server/body-streams';
import nextConfig from '../next.config';

const multipart = (size: number) => {
  const form = new FormData();
  form.append('files', new File([new Uint8Array(size)], 'foto.jpg', { type: 'image/jpeg' }));
  return new Request('http://app.test/upload', { method: 'POST', body: form });
};
describe('multipart limitado', () => {
  it('preserva uma foto de 26 MiB atravessando a clonagem real do middleware Next', async () => {
    const source = multipart(26 * 1024 * 1024);
    const bytes = Buffer.from(await source.arrayBuffer());
    const input = Readable.from(Array.from({ length: Math.ceil(bytes.length / 65536) }, (_, i) => bytes.subarray(i * 65536, (i + 1) * 65536))) as IncomingMessage;
    const configured = require('next/dist/compiled/bytes').parse(nextConfig.experimental?.middlewareClientMaxBodySize) ?? undefined;
    expect(configured).toBe(50 * 1024 * 1024);
    const clone = getCloneableBody(input, configured);
    const routeBody = clone.cloneBodyStream();
    const received: Buffer[] = [];
    for await (const chunk of routeBody) received.push(chunk);
    const routeRequest = new Request('http://app.test/upload', { method: 'POST', headers: { 'content-type': source.headers.get('content-type')! }, body: new Uint8Array(Buffer.concat(received)) });
    const files = await readImageUpload(routeRequest);
    expect(files[0].size).toBe(26 * 1024 * 1024);
  });
  it('recebe uma foto de 11 MiB inteira, acima do antigo corte', async () => {
    const files = await readImageUpload(multipart(11 * 1024 * 1024));
    expect(files).toHaveLength(1);
    expect(files[0].size).toBe(11 * 1024 * 1024);
  });
  it('contabiliza o envelope multipart no limite de 50 MiB', async () => {
    // O servidor recebe bytes prontos. Cancelar a serialização do FormData
    // enquanto o Undici ainda escreve o corpo gera ERR_INVALID_STATE no Node 24.
    const form = multipart(50 * 1024 * 1024);
    const request = new Request(form.url, { method: 'POST', headers: form.headers, body: await form.arrayBuffer() });
    await expect(readImageUpload(request)).rejects.toMatchObject({ status: 413 });
  });
  it('mede o stream sem confiar no Content-Length', async () => {
    const request = new Request('http://app.test/upload', {
      method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=abc', 'content-length': '1' },
      body: new ReadableStream({ start(controller) { for (let i = 0; i < 51; i++) controller.enqueue(new Uint8Array(1024 * 1024)); controller.close(); } }),
      duplex: 'half',
    } as RequestInit);
    await expect(readImageUpload(request)).rejects.toMatchObject({ status: 413 });
  });
  it('devolve erro legível para corpo multipart cortado', async () => {
    const request = new Request('http://app.test/upload', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=abc' }, body: '--abc\r\nContent-Disposition: form-data; name="files"; filename="a.jpg"\r\n\r\npartial' });
    await expect(readImageUpload(request)).rejects.toMatchObject({ status: 400 });
  });
});
describe('envio por imagem', () => {
  it('envia uma foto por vez, sem sobrepor requisições ou perder resultados', async () => {
    let active = 0;
    const seen: string[][] = [], saved: string[] = [];
    const transport = async (_url: string, init: RequestInit) => {
      expect(active++).toBe(0);
      const files = (init.body as FormData).getAll('files') as File[];
      seen.push(files.map(file => file.name));
      await Promise.resolve(); active--;
      return Response.json({ ok: true, images: [...saved, files[0].name] });
    };
    await uploadImageFiles('/upload', [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')], data => { saved.splice(0, saved.length, ...(data.images || [])); }, transport);
    expect(seen).toEqual([['a.jpg'], ['b.jpg']]);
    expect(saved).toEqual(['a.jpg', 'b.jpg']);
  });
  it('valida todos os arquivos antes de enviar o primeiro', async () => {
    const transport = vi.fn();
    await expect(uploadImageFiles('/upload', [new File(['a'], 'a.jpg'), new File([new Uint8Array(51 * 1024 * 1024)], 'grande.jpg')], () => {}, transport)).rejects.toThrow(/50 MB/);
    expect(transport).not.toHaveBeenCalled();
  });
  it('interrompe na falha, informa a foto e mantém o sucesso anterior sem repetir', async () => {
    const seen: string[] = [], saved: string[] = [];
    const transport = async (_url: string, init: RequestInit) => {
      const name = ((init.body as FormData).get('files') as File).name; seen.push(name);
      return seen.length === 1 ? Response.json({ ok: true, images: ['saved-a'] }) : Response.json({ ok: false, error: 'Envio interrompido.' }, { status: 400 });
    };
    await expect(uploadImageFiles('/upload', ['a.jpg', 'b.jpg', 'c.jpg'].map(name => new File(['x'], name)), data => { saved.push(...(data.images || [])); }, transport)).rejects.toThrow(/b.jpg.*1.*enviada/);
    expect(seen).toEqual(['a.jpg', 'b.jpg']);
    expect(saved).toEqual(['saved-a']);
  });
});
