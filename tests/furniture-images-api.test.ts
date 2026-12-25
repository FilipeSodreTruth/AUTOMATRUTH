import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  project: vi.fn(), product: vi.fn(), products: vi.fn(), image: vi.fn(), images: vi.fn(),
  create: vi.fn(), updateMany: vi.fn(), revision: vi.fn(), revisionFind: vi.fn(), lock: vi.fn(), upload: vi.fn(), del: vi.fn(),
  rows: new Map<string, any>(),
}));
vi.mock('@/lib/prisma', () => {
  const db = { project: { findUnique: h.project }, productReview: { findUnique: h.product, findMany: h.products, updateMany: vi.fn().mockResolvedValue({count:0}) },
    productImage: { findUnique: h.image, findMany: h.images, create: h.create, updateMany: h.updateMany },
    productImageRevision: { upsert: h.revision, findFirst: h.revisionFind }, $executeRaw: h.lock,
  };
  return { prisma: { ...db, $transaction: (fn: any) => fn(db) } };
});
vi.mock('@/lib/auth-token', () => ({ verifyToken: vi.fn().mockResolvedValue({ scope: 'robot', projectId: 'project', sub: 'user' }) }));
vi.mock('@/lib/supabase-storage', () => ({ uploadImage: h.upload, deleteImage: h.del }));
vi.mock('@/lib/image-budget', () => ({ imageBudget: () => ({}), normalizeUploadedImage: vi.fn().mockResolvedValue({ format: 'png', bytes: new Uint8Array([1, 2]) }), imageFormatMeta: () => ({ ext: 'png', contentType: 'image/png' }) }));
vi.mock('@/lib/image-fidelity-check', () => ({ checkImageFidelity: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock('@/lib/session', () => ({ getSessionUser: vi.fn().mockResolvedValue({ id: 'user', email: 'admin@example.com', role: 'admin' }) }));
vi.mock('@/lib/project-context', () => ({ ensureProjectAccess: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/client-gate', () => ({ gateProjectMutation: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/client-consume', () => ({ maybeConsumeCredit: vi.fn() }));
import { GET as pending } from '@/app/api/images/pending/route';
import { POST as claim } from '@/app/api/images/claim/route';
import { POST as upload } from '@/app/api/images/upload/route';
import { restoreImageRevision } from '@/lib/image-revisions';
import { PATCH as review } from '@/app/api/products/[id]/images/route';

const slots = ['1-moveis-fundo-branco', '2-moveis-ambientada', '3-moveis-editorial', '4-moveis-especificacoes', '5-moveis-detalhes', '6-moveis-acabamento'];
const project = { id: 'project', erp: 'bling', imageSet: 'moveis', owner: { clientAccountId: null } };
const product = { id: 'p', projectId: 'project', project, sku: 'M108', originalName: 'Balcão M108', brand: 'Fabricante', imageGenApproved: true,
  useOwnImages: false, ownImages: null, aiReferenceSource: 'own', aiReferenceImages: '["https://cdn/original.jpg"]',
  decisions: [], aiGenerations: [{ titleSeo: 'Balcão', descriptionHtml: '<p>Descrição aprovada</p>' }], images: [],
  rawSpreadsheetData: JSON.stringify({ DescricaoCliente: 'Especificações originais confirmadas pelo fabricante.' }),
};
const request = (body: object) => new NextRequest('http://localhost/api/images/claim?token=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ imageEditVersion: 2, ...body }) });
function seed(slot: string, data: object = {}) {
  const row = { id: slot, productReviewId: 'p', slot, status: 'generating', generationId: 'generate:test', updatedAt: new Date(), publicUrl: null, correctionHistory: null, rejectionReason: null, ...data };
  h.rows.set(slot, row); return row;
}
function matches(row: any, where: any): boolean {
  return Object.entries(where).every(([key, value]: [string, any]) => {
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('not' in value) return row[key] !== value.not;
      if ('in' in value) return value.in.includes(row[key]);
    }
    return value instanceof Date ? row[key]?.getTime() === value.getTime() : row[key] === value;
  });
}
const deliver = (slot: string, body = {}) => upload(request({ productId: 'p', slot, generationId: 'generate:test', imageBase64: 'AQI=', ...body }));
const reviewSlot = (slot: string, status: string, body = {}) => review(request({slot,status,...body}), {params: Promise.resolve({id:'p'})});
beforeEach(() => {
  vi.clearAllMocks(); h.rows.clear();
  h.project.mockResolvedValue(project); h.product.mockResolvedValue(product); h.products.mockResolvedValue([product]);
  h.image.mockImplementation(({where}) => Promise.resolve(h.rows.get(where.productReviewId_slot.slot) ?? null));
  h.images.mockImplementation(() => Promise.resolve([...h.rows.values()]));
  h.create.mockImplementation(({data}) => Promise.resolve(seed(data.slot, data)));
  h.updateMany.mockImplementation(({where,data}) => {let count=0; for(const [slot,row] of h.rows) if(matches(row,where)){h.rows.set(slot,{...row,...data});count++;} return Promise.resolve({count});});
  h.revisionFind.mockResolvedValue({id:"old",publicUrl:"https://cdn/old.png",refImageUrl:null});
  h.revision.mockResolvedValue({}); h.lock.mockResolvedValue(1);
  h.upload.mockResolvedValue({ publicUrl: 'https://cdn/output.png' }); h.del.mockResolvedValue(undefined);
});

describe('API pública de imagens do conjunto Móveis', () => {
  it('entrega seis fotos reais e guias comerciais separadas somente para as quatro artes', async () => {
    const references = Array.from({ length: 6 }, (_, i) => `https://cdn/original-${i}.jpg`);
    h.products.mockResolvedValue([{ ...product, aiReferenceImages: JSON.stringify(references) }]);
    const res = await pending(new NextRequest('https://app.example.com/api/images/pending?token=x'));
    const data = await res.json();
    const item = data.products[0];
    expect(item.refImageUrls).toEqual(references);
    expect(Object.keys(item.furnitureStyleReferences)).toEqual(slots.slice(2));
    for (const url of Object.values(item.furnitureStyleReferences)) expect(url).toMatch(/^https:\/\/app\.example\.com\/image-guides\/moveis\/comercial-v2\.png$/);
    expect(Object.values(item.furnitureStyleReferences).some(url => item.refImageUrls.includes(url))).toBe(false);
  });
  it('qualquer produto confirmado, incluindo M612, usa a fila normal sem lista privada', async () => {
    h.products.mockResolvedValue([{...product,id:'m612',sku:'M612'}, {...product,id:'another'}]);
    const data = await (await pending(new NextRequest('http://localhost/api/images/pending?token=x'))).json();
    expect(data.products.map((p: any) => p.id)).toEqual(['m612','another']);
    expect(h.products.mock.calls[0][0].where).toEqual({projectId:'project',imageGenApproved:true,useOwnImages:false});
  });
  it('fila entrega cinco tarefas iniciais ao Codex e segura hover; ignora extras de categoria', async () => {
    h.products.mockResolvedValue([{ ...product, images: [{ slot: '5-referencia-1', status: 'queued', styleReferenceUrl: 'https://cdn/style.jpg', updatedAt: new Date() }] }]);
    const data = await (await pending(new NextRequest('http://localhost/api/images/pending?token=x&roles=photographic'))).json();
    expect(data.imageSet).toBe('moveis'); expect(data.imageEditVersion).toBe(2);
    expect(data.products[0].slots).toEqual([slots[0], ...slots.slice(2)]);
    expect(data.products[0].desc).toContain('Especificações originais confirmadas');
  });
  it('fila transmite a capa gerada como base do slot ambientado', async () => {
    h.products.mockResolvedValue([{ ...product, images: [{ slot: slots[0], status: 'pending_review', publicUrl: 'https://cdn/cover-v1.png', updatedAt: new Date() }] }]);
    const data = await (await pending(new NextRequest('http://localhost/api/images/pending?token=x'))).json();
    expect(data.products[0].slots).toEqual(slots.slice(1));
    expect(data.products[0].hoverBaseUrl).toBe('https://cdn/cover-v1.png');
  });
  it('reivindica o sexto slot automático mantendo identificador de geração', async () => {
    const res = await claim(request({ productId: 'p', slot: slots[5] }));
    const data=await res.json(); expect(res.status).toBe(200); expect(data.claimed).toBe(true);
    expect(data.generationId).toMatch(/^generate:/); expect(data.claimToken).toBeTruthy();
    expect(h.rows.get(slots[5]).generationId).toBe(data.generationId);
  });
  it('claim da ambientada fixa a URL exata da capa e informa ao robô', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/cover-v1.png'});
    const data=await (await claim(request({productId:'p',slot:slots[1]}))).json();
    expect(data.claimed).toBe(true); expect(data.refImageUrl).toBe('https://cdn/cover-v1.png');
    expect(h.rows.get(slots[1]).refImageUrl).toBe('https://cdn/cover-v1.png'); expect(h.lock).toHaveBeenCalled();
  });
  it('claim corrige dependência legada de hover antigo, sem mexer em descartados', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/new-cover.png'});
    seed(slots[1],{status:'approved',publicUrl:'https://cdn/old-hover.png',refImageUrl:'https://cdn/old-cover.png'});
    const data=await (await claim(request({productId:'p',slot:slots[1]}))).json();
    expect(data.claimed).toBe(true);expect(data.refImageUrl).toBe('https://cdn/new-cover.png');
    expect(h.rows.get(slots[1]).status).toBe('generating');expect(h.revision).toHaveBeenCalled();
    seed(slots[1],{status:'discarded',publicUrl:'https://cdn/discarded.png',refImageUrl:'https://cdn/old-cover.png'});
    expect((await (await claim(request({productId:'p',slot:slots[1]}))).json()).claimed).toBe(false);
    expect(h.rows.get(slots[1]).publicUrl).toBe('https://cdn/discarded.png');
  });
  it('não reivindica foto aprovada ou dispensada automaticamente', async () => {
    for(const status of ['approved','discarded']) {
      seed(slots[5],{status,publicUrl:'https://cdn/ready.png'});
      expect((await (await claim(request({productId:'p',slot:slots[5]}))).json()).claimed).toBe(false);
    }
  });
  it('recusa slot de outro conjunto e o sétimo sem escrever', async () => {
    for (const slot of ['5-referencia-1', '1-fundo-branco', '7-moveis-extra']) expect((await claim(request({ productId: 'p', slot }))).status).toBe(400);
    expect(h.rows.size).toBe(0);
  });
  it('não reivindica ambientada sem capa nem produto sem geração liberada', async () => {
    expect((await (await claim(request({ productId: 'p', slot: slots[1] }))).json()).claimed).toBe(false);
    h.product.mockResolvedValue({ ...product, imageGenApproved: false });
    expect((await (await claim(request({ productId: 'p', slot: slots[0] }))).json()).claimed).toBe(false);
    expect(h.rows.size).toBe(0);
  });
  it('aceita upload da sexta foto e preserva revisão/histórico com URL imutável', async () => {
    seed(slots[5]);
    const res = await deliver(slots[5]); expect(res.status).toBe(200);
    expect(h.rows.get(slots[5])).toMatchObject({status:'pending_review', publicUrl:'https://cdn/output.png',generationId:null});
    expect(h.revision).toHaveBeenCalled();
    expect(h.upload.mock.calls[0][0]).toMatch(/^project\/p\/6-moveis-acabamento-[a-f0-9-]+\.png$/);
  });
  it('rejeita entrega de geração antiga sem subir arquivo', async () => {
    seed(slots[5],{generationId:'generate:new'}); expect((await deliver(slots[5])).status).toBe(409); expect(h.upload).not.toHaveBeenCalled();
  });
  it('rejeita ambientada produzida a partir de capa antiga', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/new-cover.png'}); seed(slots[1],{refImageUrl:'https://cdn/old-cover.png'});
    expect((await deliver(slots[1],{refImageUrl:'https://cdn/old-cover.png'})).status).toBe(409);
    expect(h.rows.get(slots[1]).status).toBe('generating'); expect(h.upload).not.toHaveBeenCalled();
  });
  it('uma nova capa invalida a ambientada anterior e a geração em andamento', async () => {
    seed(slots[0]); seed(slots[1],{publicUrl:'https://cdn/ambient.png',generationId:'generate:old',refImageUrl:'https://cdn/old.png'});
    expect((await deliver(slots[0])).status).toBe(200);
    expect(h.rows.get(slots[1])).toMatchObject({status:'rejected',publicUrl:null,generationId:null}); expect(h.lock).toHaveBeenCalled();
    expect((await deliver(slots[1],{generationId:'generate:old',refImageUrl:'https://cdn/old.png'})).status).toBe(409);
  });
  it('recusa a entrega se a capa mudar após a validação e remove o arquivo enviado', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/v1.png'}); seed(slots[1],{refImageUrl:'https://cdn/v1.png'});
    h.upload.mockImplementation(async () => {seed(slots[0],{status:'approved',publicUrl:'https://cdn/v2.png'});return {publicUrl:'https://cdn/output.png'};});
    expect((await deliver(slots[1],{refImageUrl:'https://cdn/v1.png'})).status).toBe(409);
    expect(h.del).toHaveBeenCalled(); expect(h.rows.get(slots[1]).status).toBe('generating');
  });
  it('pedir correção da capa guarda o histórico e retira a ambientada de aprovação', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/old.png'}); seed(slots[1],{status:'approved',publicUrl:'https://cdn/ambient.png'});
    expect((await reviewSlot(slots[0],'rejected',{reason:'Corrigir o tampo'})).status).toBe(200);
    expect(h.rows.get(slots[0]).correctionHistory).toContain('Corrigir o tampo');
    expect(h.rows.get(slots[1])).toMatchObject({status:'rejected',publicUrl:null}); expect(h.lock).toHaveBeenCalled();
  });
  it('não aprova uma ambientada que perdeu a relação com a capa atual', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/new.png'}); seed(slots[1],{status:'pending_review',refImageUrl:'https://cdn/old.png'});
    expect((await reviewSlot(slots[1],'approved')).status).toBe(409); expect(h.rows.get(slots[1]).status).toBe('pending_review');
  });
  it('restaurar capa histórica também invalida hover e preserva histórico', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/current.png'});
    seed(slots[1],{status:'approved',refImageUrl:'https://cdn/current.png',publicUrl:'https://cdn/ambient.png'});
    await restoreImageRevision({productId:'p',slot:slots[0],revisionId:'old'});
    expect(h.rows.get(slots[0]).publicUrl).toBe('https://cdn/old.png');
    expect(h.rows.get(slots[1])).toMatchObject({status:'rejected',publicUrl:null}); expect(h.lock).toHaveBeenCalled();
  });
  it('não restaura hover histórico que usava outra capa', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/current.png'});
    seed(slots[1],{status:'pending_review',publicUrl:'https://cdn/ambient.png'});
    h.revisionFind.mockResolvedValue({id:'old',publicUrl:'https://cdn/old-ambient.png',refImageUrl:'https://cdn/old-cover.png'});
    await expect(restoreImageRevision({productId:'p',slot:slots[1],revisionId:'old'})).rejects.toMatchObject({status:409});
    expect(h.rows.get(slots[1]).publicUrl).toBe('https://cdn/ambient.png');
  });
  it('dispensar a capa preserva a ambientada e permite aprovar o par restante', async () => {
    seed(slots[0],{status:'approved',publicUrl:'https://cdn/cover.png'}); seed(slots[1],{status:'pending_review',refImageUrl:'https://cdn/cover.png'});
    expect((await reviewSlot(slots[0],'discarded')).status).toBe(200); expect(h.rows.get(slots[1]).status).toBe('pending_review');
    expect((await reviewSlot(slots[1],'approved')).status).toBe(200); expect(h.rows.get(slots[1]).status).toBe('approved');
  });
});

it("reconhece reenvio após timeout sem substituir foto já aprovada", async () => {
  seed(slots[5], {});
  expect((await deliver(slots[5])).status).toBe(200);
  h.rows.get(slots[5]).status = "approved";
  expect((await deliver(slots[5])).status).toBe(200);
  expect(h.upload).toHaveBeenCalledTimes(1);
  expect(h.rows.get(slots[5]).status).toBe("approved");
  expect((await deliver(slots[5], { generationId: "generate:another" })).status).toBe(409);
});
