import { validateReadArguments, type ReadSchema } from './firewall';
import type { AssistantProduct, ProductLookup } from '../read-tools';
type Session={tools:{name:string;inputSchema:ReadSchema}[];callRaw:(name:string,args:Record<string,unknown>,options?:{signal?:AbortSignal})=>Promise<unknown>};
// Only literal fields declared by the actual MCP schema are used. Unknown schemas fail closed.
export function createOfficialProductReader(session:Session,options:{signal?:AbortSignal}={}){
 const list=session.tools.find(t=>t.name==='bling_listProducts'), detail=session.tools.find(t=>t.name==='bling_getProduct');
 const base={pagina:1,limite:100,criterio:'1',tipo:'P',buscar_tudo:false,fields:['id']};
 if(!list||!validateReadArguments(list.inputSchema,base))return null;
 async function data(name:string,args:Record<string,unknown>){
  const tool=session.tools.find(t=>t.name===name);if(!tool||!validateReadArguments(tool.inputSchema,args))throw new Error('Contrato de consulta oficial incompatível.');
  const result=await session.callRaw(name,args,options) as any;
  if(!result||result.isError)throw new Error('Consulta oficial incompleta.');
  let body=result.structuredContent;
  if(!body){
   const blocks=result.content;
   if(!Array.isArray(blocks)||blocks.length!==1||blocks[0]?.type!=='text'||typeof blocks[0].text!=='string')throw new Error('Resposta oficial incompatível.');
   body=JSON.parse(blocks[0].text.split('\n---\n',1)[0]);
  }
  if(!body||typeof body!=='object'||!Object.hasOwn(body,'data')||body.error||body.incomplete===true||body.complete===false)throw new Error('Resposta oficial incompatível.');
  return body;
 }
 async function page(page:number,criterion:number,type:string,filters:Record<string,unknown>={},idsOnly=true):Promise<any[]> {
  const args={pagina:page,limite:100,criterio:String(criterion),tipo:type,buscar_tudo:false,...(idsOnly?{fields:['id']}:{}),...filters};
  const body=await data('bling_listProducts',args);
  const rows=body.data;
  if(body._meta?.pagina_atual!==undefined&&body._meta.pagina_atual!==page)throw new Error('Página oficial inesperada.');
  if(body._meta?.has_more===true&&Array.isArray(rows)&&rows.length<100)throw new Error('Página oficial parcial.');
  if(!Array.isArray(rows)||rows.length>100)throw new Error('Página oficial incompatível.');
  return rows;
 }
 async function get(id:string){
  const numeric=Number(id);
  if(!/^\d{1,16}$/.test(id)||!Number.isSafeInteger(numeric)||numeric<=0||!detail||!validateReadArguments(detail.inputSchema,{idProduto:numeric}))throw new Error('Detalhe oficial incompatível.');
  const product=(await data('bling_getProduct',{idProduto:numeric})).data;
  if(!validProduct(product)||String(product.id)!==id)throw new Error('Detalhe oficial incompleto.');
  return product;
 }
 return {page,detail:get};
}
function validProduct(value:any):value is Record<string,any>{return !!value&&typeof value==='object'&&/^\d{1,30}$/.test(String(value.id))&&typeof value.nome==='string';}
export function projectOfficialProduct(value:any):AssistantProduct {
 if(!validProduct(value))throw new Error('Produto oficial incompatível.');
 return {id:String(value.id),source:'bling',name:value.nome,sku:typeof value.codigo==='string'?value.codigo:null,gtin:typeof value.gtin==='string'?value.gtin:null,...(typeof value.situacao==='string'?{status:value.situacao}:{}),fields:{price:typeof value.preco==='number'?value.preco:null}};
}
export async function lookupOfficialProducts(reader:NonNullable<ReturnType<typeof createOfficialProductReader>>,args:{sku?:string;gtin?:string;name?:string},options:{signal?:AbortSignal}={}):Promise<ProductLookup>{
 const checkedAt=new Date().toISOString();const products:AssistantProduct[]=[];const seen=new Set<string>();let details=0;
 const normalize=(s:string)=>s.replace(/\D/g,'');
 try{
  for(let page=1;page<=5;page++){
   options.signal?.throwIfAborted();
   const rows=await reader.page(page,5,'T',{...(args.sku?{codigos:[args.sku]}:{}),...(args.gtin?{gtins:[normalize(args.gtin)]}:{}),...(args.name?{nome:args.name}:{})},false);
   for(let row of rows){
    if(!validProduct(row)||seen.has(String(row.id)))throw new Error('Página inválida ou repetida.');
    seen.add(String(row.id));
    if(args.gtin&&typeof row.gtin!=='string') {if(details++>=20)throw new Error('Limite de detalhes.');row=await reader.detail(String(row.id));}
    const product=projectOfficialProduct(row);
    if((args.sku&&product.sku===null)||(args.gtin&&product.gtin===null))throw new Error('Identificador não verificado.');
    if(args.sku&&product.sku!==args.sku)continue;
    if(args.gtin&&normalize(product.gtin!)!==normalize(args.gtin))continue;
    if(args.name&&!product.name.toLocaleLowerCase().includes(args.name.toLocaleLowerCase()))continue;
    products.push(product);
   }
   if(rows.length<100)return {products,complete:true,checkedAt,connection:'bling_official'};
  }
 }catch{return {products,complete:false,checkedAt,connection:'bling_official',error:'Não foi possível concluir a consulta na conta MCP oficial. Não é possível confirmar ausência.'};}
 return {products,complete:false,checkedAt,connection:'bling_official'};
}
