import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ image: null as any, siblings: [] as any[], revisions: [] as any[], count: 1 }));
vi.mock('@/lib/prisma', () => {
 const db: any = {
  productReview: {findUnique: async()=>({project:{owner:{clientAccountId:null}}})},
  productImage: {
   findUnique: vi.fn(async () => state.image),
   upsert: vi.fn(async ({update}:any)=>{state.image={...state.image,...update};return state.image;}),
   findMany: vi.fn(async () => state.siblings.length ? state.siblings : [state.image]),
   updateMany: vi.fn(async ({data}: any) => {if (state.count) state.image = {...state.image,...data}; return {count:state.count};})
  },
  productImageRevision: {
   upsert: vi.fn(async ({create}: any) => { const old=state.revisions.find(r=>r.publicUrl===create.publicUrl);if(old)return old;state.revisions.push(create);return create; }),
   findFirst: vi.fn(async ({where}: any) => state.revisions.find(r=>r.id===where.id && r.productImageId===where.productImageId) ?? null)
  }
 };
 return {prisma:{...db,$transaction:async(fn:any)=>fn(db)}};
});
import { upsertIdeaSlot } from '@/lib/product-category-images';
import { buildImageEditContext } from '@/scripts/image-edit-context.mjs';
import { requestImageCorrection, saveGeneratedImage, restoreImageRevision } from '@/lib/image-revisions';

beforeEach(()=>{
 state.image={id:'i1',productReviewId:'p1',slot:'2-especificacoes',status:'pending_review',publicUrl:'https://cdn/old.png',storagePath:'p/old.png',promptUsed:'prompt inicial',correctionHistory:null,generationId:null,updatedAt:new Date('2026-10-28T10:00Z')};
 state.siblings=[];state.revisions=[];state.count=1;
});
describe('revisões de imagem',()=>{
 it('arquiva a imagem anterior e captura referência escolhida no momento do pedido',async()=>{
  state.siblings=[state.image,{id:'i2',slot:'3-avaliacoes',publicUrl:'https://cdn/costas.png'}];
  await requestImageCorrection({productId:'p1',slot:'2-especificacoes',reason:'Costas iguais às avaliações',referenceSlot:'3-avaliacoes'});
  expect(state.revisions[0]).toMatchObject({publicUrl:'https://cdn/old.png',promptUsed:'prompt inicial'});
  expect(state.image.status).toBe('rejected');
  expect(JSON.parse(state.image.correctionHistory)[0]).toMatchObject({text:'Costas iguais às avaliações',referenceUrl:'https://cdn/costas.png',scope:'image'});
 });
 it('não aceita referência ausente ou de outro produto',async()=>{
  await expect(requestImageCorrection({productId:'p1',slot:'2-especificacoes',reason:'Copiar costas',referenceSlot:'4-ambientada'})).rejects.toMatchObject({status:400});
  expect(state.revisions).toHaveLength(0);
 });
 it('só a entrega da reivindicação atual substitui a imagem e registra uma versão',async()=>{
  state.image={...state.image,status:'generating',generationId:'new'};
  await expect(saveGeneratedImage({productId:'p1',slot:'2-especificacoes',generationId:'old',data:{publicUrl:'https://cdn/stale.png'},referenceUrls:[]})).rejects.toMatchObject({status:409});
  expect(state.image.publicUrl).toBe('https://cdn/old.png');
  await saveGeneratedImage({productId:'p1',slot:'2-especificacoes',generationId:'new',data:{publicUrl:'https://cdn/new-uuid.png',promptUsed:'prompt completo'},referenceUrls:['https://cdn/old.png']});
  expect(state.image).toMatchObject({status:'pending_review',publicUrl:'https://cdn/new-uuid.png',generationId:null});
  expect(state.revisions.map(r=>r.publicUrl)).toEqual(['https://cdn/old.png','https://cdn/new-uuid.png']);
 });
 it('restaura uma versão do próprio slot sem aprovar e preserva a atual',async()=>{
  state.revisions=[{id:'r1',productImageId:'i1',publicUrl:'https://cdn/anterior.png',storagePath:'anterior.png',promptUsed:'anterior',correctionHistory:null}];
  await restoreImageRevision({productId:'p1',slot:'2-especificacoes',revisionId:'r1'});
  expect(state.image).toMatchObject({publicUrl:'https://cdn/anterior.png',status:'pending_review',approvedAt:null});
  expect(state.revisions.some(r=>r.publicUrl==='https://cdn/old.png')).toBe(true);
 });
 it('recusa restauração de versão pertencente a outra imagem',async()=>{
  state.revisions=[{id:'r1',productImageId:'i2',publicUrl:'https://cdn/outro.png'}];
  await expect(restoreImageRevision({productId:'p1',slot:'2-especificacoes',revisionId:'r1'})).rejects.toMatchObject({status:404});
 });
});

it('um novo pedido importa a correção legada que ainda estava pendente',async()=>{
 state.image={...state.image,status:'rejected',rejectionReason:'Pernas justas'};
 await requestImageCorrection({productId:'p1',slot:'2-especificacoes',reason:'Remover faixa'});
 expect(JSON.parse(state.image.correctionHistory).map((r:any)=>r.text)).toEqual(['Pernas justas','Remover faixa']);
});
it('primeira geração também exige a identidade da reivindicação',async()=>{
 state.image={...state.image,publicUrl:null,status:'generating',generationId:'new'};
 await expect(saveGeneratedImage({productId:'p1',slot:'2-especificacoes',data:{publicUrl:'https://cdn/stale.png'},referenceUrls:[]})).rejects.toMatchObject({status:409});
 expect(state.image.publicUrl).toBeNull();
});

it('trocar a ideia arquiva a foto anterior e inicia os pedidos da nova foto sem herdar correções antigas',async()=>{
 state.image={...state.image,slot:'5-referencia-1',correctionHistory:JSON.stringify([{id:'old',text:'Remova a faixa',scope:'image',createdAt:'2026-10-28T10:00Z',referenceUrl:'https://cdn/old-detail.png'}])};
 await upsertIdeaSlot('p1','5-referencia-1','{"texto":"Nova cena"}');
 expect(state.revisions[0].publicUrl).toBe('https://cdn/old.png');
 state.image={...state.image,status:'generating',generationId:'generate:new'};
 await saveGeneratedImage({productId:'p1',slot:'5-referencia-1',generationId:'generate:new',data:{publicUrl:'https://cdn/new-idea.png'},referenceUrls:[]});
 await requestImageCorrection({productId:'p1',slot:'5-referencia-1',reason:'Aproxime o produto'});
 const edit=buildImageEditContext({image:state.image})!;
 expect(edit.corrections.map(entry=>entry.text)).toEqual(['Aproxime o produto']);
 expect(edit.referenceUrls).not.toContain('https://cdn/old-detail.png');
 expect(JSON.parse(state.revisions.find(r=>r.publicUrl==='https://cdn/old.png')!.correctionHistory)[0].text).toBe('Remova a faixa');
});
