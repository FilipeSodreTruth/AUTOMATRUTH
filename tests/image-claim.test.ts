import { describe, it, expect, vi, beforeEach } from 'vitest';
const { findUnique, create, updateMany } = vi.hoisted(() => ({findUnique:vi.fn(),create:vi.fn(),updateMany:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{productImage:{findUnique,create,updateMany}}}));
import { claimSlotDirect, releaseSlotDirect } from '@/lib/image-claim';
beforeEach(()=>{vi.clearAllMocks();updateMany.mockResolvedValue({count:1});});
const row=(fields:any={})=>({id:'i1',slot:'2-especificacoes',publicUrl:'https://cdn/base.png',status:'rejected',updatedAt:new Date(),generationId:null,...fields});
describe('reivindicação da geração',()=>{
 it('cria a primeira geração identificada',async()=>{
  findUnique.mockResolvedValue(null);create.mockImplementation(async({data}:any)=>({id:'new',...data}));
  expect(await claimSlotDirect('p','2-especificacoes')).toMatchObject({claimed:true,generationId:expect.any(String)});
 });
 it.each(['approved','pending_review','discarded'])('não pega uma imagem %s',async(status)=>{
  findUnique.mockResolvedValue(row({status}));expect(await claimSlotDirect('p','2-especificacoes')).toMatchObject({claimed:false});
 });
 it('apenas um concorrente ganha a transição atômica',async()=>{
  findUnique.mockResolvedValue(row());updateMany.mockResolvedValue({count:0});
  expect(await claimSlotDirect('p','2-especificacoes')).toMatchObject({claimed:false});
 });
 it('robô antigo não pega edição que exige foto base e histórico',async()=>{
  findUnique.mockResolvedValue(row());
  expect(await claimSlotDirect('p','2-especificacoes',undefined,false)).toMatchObject({claimed:false});
  expect(updateMany).not.toHaveBeenCalled();
 });
 it('uma falha devolve a imagem à fila mantendo a foto e os pedidos',async()=>{
  findUnique.mockResolvedValue(row({status:'generating',generationId:'g1',rejectionReason:'Pernas justas',correctionHistory:'[{"text":"Pernas justas"}]'}));
  await releaseSlotDirect('p','2-especificacoes','g1');
  expect(updateMany).toHaveBeenCalledWith({where:{id:'i1',status:'generating',generationId:'g1'},data:{status:'rejected',generationId:null}});
 });
 it('uma falha antiga não libera a reivindicação nova',async()=>{
  findUnique.mockResolvedValue(row({status:'generating',generationId:'new'}));
  await releaseSlotDirect('p','2-especificacoes','old');expect(updateMany).not.toHaveBeenCalled();
 });
 it('primeira geração com erro também mantém a linha',async()=>{
  findUnique.mockResolvedValue(row({status:'generating',generationId:'g1',publicUrl:null}));
  await releaseSlotDirect('p','2-especificacoes','g1');
  expect(updateMany.mock.calls[0][0].data.status).toBe('queued');
 });
});
it('nova ideia queued com foto antiga continua sendo geração nova, inclusive após claim abandonado',async()=>{
 findUnique.mockResolvedValue(row({status:'queued',correctionHistory:'[{"text":"pedido antigo"}]'}));
 const first=await claimSlotDirect('p','5-referencia-1');
 expect(first).toMatchObject({claimed:true,image:{correctionRequested:false}});
 if(!first.claimed)throw new Error('claim ausente');
 findUnique.mockResolvedValue(row({status:'generating',generationId:first.generationId,publicUrl:'https://cdn/old-style.png'}));
 await releaseSlotDirect('p','5-referencia-1',first.generationId);
 expect(updateMany.mock.calls.at(-1)![0].data.status).toBe('queued');
 findUnique.mockResolvedValue(row({status:'generating',generationId:first.generationId,updatedAt:new Date(Date.now()-11*60*1000),correctionHistory:'[{"text":"pedido antigo"}]'}));
 expect(await claimSlotDirect('p','5-referencia-1')).toMatchObject({claimed:true,image:{correctionRequested:false}});
});
