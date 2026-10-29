import {beforeEach,it,expect,vi} from 'vitest';
import {NextResponse} from 'next/server';
const db=vi.hoisted(()=>({image:null as any,product:{id:'p1',projectId:'proj1'},revisions:[] as any[],updates:0}));
vi.mock('@/lib/prisma',()=>{
 const p:any={productReview:{findUnique:async()=>db.product},project:{findUnique:async()=>({id:'proj1',ownerId:'u1'})},productImage:{
  findUnique:async()=>db.image,findMany:async()=>[db.image,{id:'i2',slot:'3-avaliacoes',publicUrl:'https://cdn/approved.png'}],
  updateMany:async({data}:any)=>{db.updates++;db.image={...db.image,...data};return{count:1};}
 },productImageRevision:{upsert:async({create}:any)=>{db.revisions.push(create);return create;},findMany:async()=>db.revisions,findFirst:async()=>null}};
 p.$transaction=async(fn:any)=>fn(p);return{prisma:p};
});
vi.mock('@/lib/session',()=>({getSessionUser:vi.fn()}));
vi.mock('@/lib/project-context',()=>({ensureProjectAccess:vi.fn()}));
vi.mock('@/lib/client-gate',()=>({gateProjectMutation:vi.fn()}));
vi.mock('@/lib/client-consume',()=>({maybeConsumeCredit:vi.fn()}));
import {getSessionUser} from '@/lib/session';
import {ensureProjectAccess} from '@/lib/project-context';
import {gateProjectMutation} from '@/lib/client-gate';
import {PATCH} from '@/app/api/products/[id]/images/route';
import {buildImageEditContext} from '@/scripts/image-edit-context.mjs';
import {GET as history,POST as restore} from '@/app/api/products/[id]/images/history/route';
const params={params:Promise.resolve({id:'p1'})};
const request=(body:any)=>new Request('http://localhost/api',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
beforeEach(()=>{vi.clearAllMocks();vi.mocked(getSessionUser).mockResolvedValue({id:'u1'} as never);vi.mocked(ensureProjectAccess).mockResolvedValue(true);vi.mocked(gateProjectMutation).mockResolvedValue(null);db.image={id:'i1',productReviewId:'p1',slot:'2-especificacoes',status:'pending_review',publicUrl:'https://cdn/base.png',generationId:null,updatedAt:new Date()};db.revisions=[];db.updates=0;});
it('pedido HTTP arquiva a base e vincula a imagem escolhida do produto',async()=>{
 const res=await PATCH(request({slot:'2-especificacoes',status:'rejected',reason:'Costas iguais às avaliações',referenceSlot:'3-avaliacoes',applyToProduct:true}),params);
 expect(res.status).toBe(200);
 expect(JSON.parse(db.image.correctionHistory)[0]).toMatchObject({referenceUrl:'https://cdn/approved.png',scope:'image'});
 expect(db.revisions[0].publicUrl).toBe('https://cdn/base.png');
});
it('pedido não autenticado não muda imagem nem expõe histórico',async()=>{
 vi.mocked(getSessionUser).mockResolvedValue(null);
 expect((await PATCH(request({slot:'2-especificacoes',status:'rejected'}),params)).status).toBe(401);
 expect((await history(new Request('http://localhost/api?slot=2-especificacoes'),params)).status).toBe(401);
 expect(db.updates).toBe(0);
});
it('usuário de outro projeto não lê nem restaura versões',async()=>{
 vi.mocked(ensureProjectAccess).mockResolvedValue(false);
 expect((await history(new Request('http://localhost/api?slot=2-especificacoes'),params)).status).toBe(403);
 expect((await restore(request({slot:'2-especificacoes',revisionId:'other'}),params)).status).toBe(403);
 expect(db.updates).toBe(0);
});
it('conta sem autorização de mutação não pede correção nem restaura',async()=>{
 vi.mocked(gateProjectMutation).mockResolvedValue(NextResponse.json({ok:false,error:'Plano encerrado'},{status:403}));
 expect((await PATCH(request({slot:'2-especificacoes',status:'rejected'}),params)).status).toBe(403);
 expect((await restore(request({slot:'2-especificacoes',revisionId:'r1'}),params)).status).toBe(403);
 expect(db.updates).toBe(0);
});
it('não modifica uma imagem enquanto a geração está em andamento',async()=>{
 db.image.status='generating';db.image.generationId='g1';
 const res=await PATCH(request({slot:'2-especificacoes',status:'approved'}),params);
 expect(res.status).toBe(409);expect(db.updates).toBe(0);
});
it('recusa pedidos longos sem cortar silenciosamente a instrução',async()=>{
 const res=await PATCH(request({slot:'2-especificacoes',status:'rejected',reason:'x'.repeat(2001)}),params);
 expect(res.status).toBe(400);expect(db.updates).toBe(0);
});
it('uma aprovação antiga não aprova por cima de uma correção já solicitada',async()=>{
 db.image.status='rejected';db.image.rejectionReason='Corrigir pernas';
 expect((await PATCH(request({slot:'2-especificacoes',status:'approved'}),params)).status).toBe(409);
 expect(db.updates).toBe(0);
});
it('acumula os pedidos em ordem e preserva os anteriores mesmo se um cliente antigo pedir substituição',async()=>{
 db.image.correctionHistory=JSON.stringify([
  {id:'a',text:'Pernas justas',createdAt:'2026-10-28T10:00:00Z',scope:'image'},
  {id:'b',text:'Remover a faixa',createdAt:'2026-10-28T11:00:00Z',scope:'image'}
 ]);
 const res=await PATCH(request({slot:'2-especificacoes',status:'rejected',reason:'Deixar as pernas largas',replacePrevious:true}),params);
 expect(res.status).toBe(200);
 const context=buildImageEditContext({image:db.image})!;
 expect(context.corrections.map(entry=>entry.text)).toEqual(['Pernas justas','Remover a faixa','Deixar as pernas largas']);
 expect(context.prompt).toMatch(/mais recente.*prevalece/i);
});
