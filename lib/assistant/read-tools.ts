import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { blingFetch } from '@/lib/bling-client';
import type { AssistantContext } from './access';
export type { AssistantContext } from './access';
export type AssistantProduct = { id:string; source:'local'|'bling'; sku:string|null; gtin:string|null; name:string; status?:string; url?:string; fields?:Record<string,unknown> };
export type ProductLookup = { products:AssistantProduct[]; complete:boolean; checkedAt:string; error?:string };
const text=z.string().trim().min(1).max(200);
const lookupSchema=z.object({source:z.enum(['local','bling']),sku:text.optional(),gtin:text.optional(),name:text.optional()}).strict();
const schemas={project_summary:z.object({}).strict(),search_products:lookupSchema,get_product:z.object({id:text,source:z.enum(['local','bling']).default('local')}).strict(),get_product_errors:z.object({id:text}).strict(),get_comparison_result:z.object({runId:text}).strict()};
export const READ_TOOL_DEFINITIONS=Object.entries(schemas).map(([name,schema])=>({name,description:`Consulta interna somente leitura: ${name}`,inputSchema:z.toJSONSchema(schema)}));
const select={id:true,sku:true,gtin:true,originalName:true,status:true,brand:true,ncm:true,price:true,cost:true,stock:true} as const;
// Explicit projection: credential/raw response columns never enter tool results.
function localProduct(p:any):AssistantProduct {return {id:p.id,source:'local',sku:p.sku??null,gtin:p.gtin??null,name:p.originalName,status:p.status,fields:{brand:p.brand??null,ncm:p.ncm??null,price:p.price??null,cost:p.cost??null,stock:p.stock??null}};}
function blingProduct(p:any):AssistantProduct {return {id:String(p.id),source:'bling',sku:typeof p.codigo==='string'?p.codigo:null,gtin:typeof p.gtin==='string'?p.gtin:null,name:typeof p.nome==='string'?p.nome:'',...(typeof p.situacao==='string'?{status:p.situacao}:{}),fields:{price:typeof p.preco==='number'?p.preco:null}};}
export async function lookupProducts(context:AssistantContext,input:z.input<typeof lookupSchema>):Promise<ProductLookup>{
 const args=lookupSchema.parse(input);const checkedAt=new Date().toISOString();
 try {
  if(args.source==='local'){
   const rows=await prisma.productReview.findMany({where:{projectId:context.projectId,...(args.sku?{sku:args.sku}:{}),...(args.gtin?{gtin:args.gtin}:{}),...(args.name?{originalName:{contains:args.name,mode:'insensitive' as const}}:{})},select,orderBy:{id:'asc'},take:101});
   return {products:rows.slice(0,100).map(localProduct),complete:rows.length<=100,checkedAt};
  }
  const products:AssistantProduct[]=[];const seen=new Set<string>();
  for(let page=1;page<=5;page++){
   const res=await blingFetch<{data?:unknown}>('/produtos',{method:'GET',query:{pagina:page,limite:100,...(args.sku?{codigo:args.sku}:{}),...(args.gtin?{gtin:args.gtin}:{}),...(args.name?{nome:args.name}:{})}},context.projectId);
   if(!res.ok || !Array.isArray(res.body?.data))return {products,complete:false,checkedAt,error:'Consulta ao Bling indisponível.'};
   for(const raw of res.body.data){if(!raw || typeof raw!=='object')continue;const product=blingProduct(raw);if((args.sku && product.sku!==args.sku)||(args.gtin&&product.gtin!==args.gtin)||(args.name&&!product.name.toLocaleLowerCase().includes(args.name.toLocaleLowerCase())))continue;if(!seen.has(product.id)){seen.add(product.id);products.push(product);}}
   if(res.body.data.length<100)return {products,complete:true,checkedAt};
  }
  return {products,complete:false,checkedAt};
 }catch{return {products:[],complete:false,checkedAt,error:'Não foi possível concluir a consulta.'};}
}
export async function executeReadTool(context:AssistantContext,name:string,args:unknown):Promise<unknown>{
 if(!Object.hasOwn(schemas,name))throw new Error('Ferramenta não permitida.');
 const parsed=schemas[name as keyof typeof schemas].parse(args);
 switch(name){
 case 'search_products':return lookupProducts(context,parsed as z.input<typeof lookupSchema>);
 case 'project_summary':return {projectId:context.projectId,productCount:await prisma.productReview.count({where:{projectId:context.projectId}}),checkedAt:new Date().toISOString()};
 case 'get_product':{
  const input=parsed as {id:string;source:'local'|'bling'};
  if(input.source==='bling'){
   if(!/^\d{1,30}$/.test(input.id))throw new Error('Identificador inválido.');
   try {const res=await blingFetch<{data?:any}>(`/produtos/${input.id}`,{method:'GET'},context.projectId);if(!res.ok||!res.body?.data)return {product:null,complete:false,error:'Consulta ao Bling indisponível.'};return {product:blingProduct(res.body.data),complete:true};}catch{return {product:null,complete:false,error:'Consulta ao Bling indisponível.'};}
  }
  const product=await prisma.productReview.findFirst({where:{id:input.id,projectId:context.projectId},select});return {product:product?localProduct(product):null,complete:true};
 }
 case 'get_product_errors':{
  const {id}=parsed as {id:string};
  const product=await prisma.productReview.findFirst({where:{id,projectId:context.projectId},select:{id:true}});
  if(!product)return {errors:[],complete:true};
  const rows=await prisma.webhookLog.findMany({where:{productReviewId:id,productReview:{projectId:context.projectId},status:'error'},select:{id:true,productReviewId:true,status:true,type:true,statusCode:true,createdAt:true},orderBy:{createdAt:'desc'},take:51});
  return {errors:rows.filter(row=>row.productReviewId===id).slice(0,50).map(row=>({id:row.id,status:row.status,type:row.type,statusCode:row.statusCode,createdAt:row.createdAt,message:'Falha registrada; detalhes sensíveis omitidos.'})),complete:rows.length<=50};
 }
 default:throw new Error('Resultado de comparação indisponível.');
 }
}
