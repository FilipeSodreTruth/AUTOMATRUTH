import {beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
vi.mock('@/lib/prisma',async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const url=process.env.IMAGE_EDIT_TEST_DATABASE_URL;
 if(url && !/^postgresql:\/\/[^@]+@127\.0\.0\.1:55438\/mega10_image_revision_tests(?:\?|$)/.test(url))throw new Error('Teste exige o PostgreSQL temporário local dedicado.');
 return{prisma:url?new PrismaClient({datasources:{db:{url}}}):null};
});
import {prisma} from '@/lib/prisma';
import {upsertIdeaSlot} from '@/lib/product-category-images';
import {imageGenerationToken} from '@/lib/image-generation-token';
import {claimSlotDirect,releaseSlotDirect} from '@/lib/image-claim';
import {requestImageCorrection,saveGeneratedImage,restoreImageRevision} from '@/lib/image-revisions';
describe.skipIf(!process.env.IMAGE_EDIT_TEST_DATABASE_URL)('correção com transações PostgreSQL reais',()=>{
 beforeEach(async()=>{
  await prisma.productReview.deleteMany();
  await prisma.productReview.create({data:{id:'edit-product',rowId:'edit-row',originalName:'Macacão 269',normalizedName:'macacao269'}});
  await prisma.productImage.create({data:{id:'edit-image',productReviewId:'edit-product',slot:'2-especificacoes',status:'pending_review',publicUrl:'https://cdn/initial.png',promptUsed:'inicial'}});
 });
 afterAll(()=>prisma.$disconnect());
 it('dois claims concorrentes produzem um único vencedor',async()=>{
  await requestImageCorrection({productId:'edit-product',slot:'2-especificacoes',reason:'Pernas justas'});
  const results=await Promise.all([claimSlotDirect('edit-product','2-especificacoes'),claimSlotDirect('edit-product','2-especificacoes')]);
  expect(results.filter(r=>r.claimed)).toHaveLength(1);
  const winner=results.find(r=>r.claimed)!;if(!winner.claimed)throw new Error('claim ausente');
  const current=await prisma.productImage.findUniqueOrThrow({where:{id:'edit-image'}});
  expect(imageGenerationToken(winner.image)).toBe(imageGenerationToken(current));
 });
 it('corrige, mantém pedidos após falha, registra referências e restaura uma versão',async()=>{
  await requestImageCorrection({productId:'edit-product',slot:'2-especificacoes',reason:'Pernas justas'});
  const claim=await claimSlotDirect('edit-product','2-especificacoes');if(!claim.claimed)throw new Error('claim ausente');
  await saveGeneratedImage({productId:'edit-product',slot:'2-especificacoes',generationId:claim.generationId,referenceUrls:['https://cdn/initial.png','https://cdn/original.jpg'],data:{publicUrl:'https://cdn/revision-uuid.png',promptUsed:'prompt completo da correção'}});
  await requestImageCorrection({productId:'edit-product',slot:'2-especificacoes',reason:'Remover faixa'});
  const second=await claimSlotDirect('edit-product','2-especificacoes');if(!second.claimed)throw new Error('claim ausente');
  await releaseSlotDirect('edit-product','2-especificacoes',second.generationId);
  const image=await prisma.productImage.findUniqueOrThrow({where:{id:'edit-image'}});
  expect(image.status).toBe('rejected');expect(image.publicUrl).toBe('https://cdn/revision-uuid.png');
  expect(JSON.parse(image.correctionHistory!).map((r:any)=>r.text)).toEqual(['Pernas justas','Remover faixa']);
  const versions=await prisma.productImageRevision.findMany({where:{productImageId:'edit-image'},orderBy:{createdAt:'asc'}});
  expect(versions).toHaveLength(2);expect(JSON.parse(versions[1].referenceUrls!)).toEqual(['https://cdn/initial.png','https://cdn/original.jpg']);
  await restoreImageRevision({productId:'edit-product',slot:'2-especificacoes',revisionId:versions[0].id});
  expect(await prisma.productImage.findUnique({where:{id:'edit-image'}})).toMatchObject({status:'pending_review',publicUrl:'https://cdn/initial.png',approvedAt:null});
 });
 it('nova ideia preserva a revisão antiga e não herda suas correções na próxima edição',async()=>{
  await prisma.productImage.create({data:{id:'edit-reference',productReviewId:'edit-product',slot:'5-referencia-1',status:'pending_review',publicUrl:'https://cdn/old-idea.png',correctionHistory:JSON.stringify([{id:'old',text:'Remova a faixa',scope:'image',createdAt:'2026-10-28T10:00Z'}])}});
  await upsertIdeaSlot('edit-product','5-referencia-1','{"texto":"Nova cena"}');
  const claim=await claimSlotDirect('edit-product','5-referencia-1');if(!claim.claimed)throw new Error('claim ausente');
  await saveGeneratedImage({productId:'edit-product',slot:'5-referencia-1',generationId:claim.generationId,referenceUrls:[],data:{publicUrl:'https://cdn/new-idea.png'}});
  await requestImageCorrection({productId:'edit-product',slot:'5-referencia-1',reason:'Aproxime o produto'});
  const image=await prisma.productImage.findUniqueOrThrow({where:{id:'edit-reference'}});
  expect(JSON.parse(image.correctionHistory!).map((r:any)=>r.text)).toEqual(['Aproxime o produto']);
  expect(await prisma.productImageRevision.count({where:{productImageId:image.id}})).toBe(2);
 });
 it('entregas concorrentes da mesma reivindicação só gravam uma versão nova',async()=>{
  await requestImageCorrection({productId:'edit-product',slot:'2-especificacoes',reason:'Costas iguais à referência'});
  const claim=await claimSlotDirect('edit-product','2-especificacoes');if(!claim.claimed)throw new Error('claim ausente');
  const results=await Promise.allSettled(['a','b'].map(key=>saveGeneratedImage({productId:'edit-product',slot:'2-especificacoes',generationId:claim.generationId,referenceUrls:[],data:{publicUrl:`https://cdn/${key}.png`}})));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(await prisma.productImageRevision.count({where:{productImageId:'edit-image'}})).toBe(2);
 });
});
