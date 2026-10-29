import { validateReadArguments, type ReadSchema } from './firewall';
import type { AssistantProduct, ProductLookup } from '../read-tools';
type Session={tools:{name:string;inputSchema:ReadSchema}[];callRaw:(name:string,args:Record<string,unknown>,options?:{signal?:AbortSignal})=>Promise<unknown>};
// Only literal fields declared by the actual MCP schema are used. Unknown schemas fail closed.
export function createOfficialProductReader(session:Session,options:{signal?:AbortSignal}={}){
 const omissions=new Set<string>();
 const observed=new Map<string,Set<string>>();
 const omittedRecords=Symbol('recordOmission');
 const list=session.tools.find(t=>t.name==='bling_listProducts'), detail=session.tools.find(t=>t.name==='bling_getProduct');
 const base={pagina:1,limite:100,criterio:'1',tipo:'P',buscar_tudo:false,fields:['id']};
 if(!list||!validateReadArguments(list.inputSchema,base))return null;
 async function data(name:string,args:Record<string,unknown>,callOptions:{signal?:AbortSignal}={}){
  const signal=options.signal&&callOptions.signal?AbortSignal.any([options.signal,callOptions.signal]):callOptions.signal??options.signal;
  signal?.throwIfAborted();
  const tool=session.tools.find(t=>t.name===name);if(!tool||!validateReadArguments(tool.inputSchema,args))throw new Error('Contrato de consulta oficial incompatível.');
  const result=await abortable(()=>session.callRaw(name,args,{signal}),signal) as any;
  signal?.throwIfAborted();
  if(!result||result.isError)throw new Error('Consulta oficial incompleta.');
  let body=result.structuredContent;
  const textBlocks=Array.isArray(result.content)?result.content.filter((block:any)=>block?.type==='text'&&typeof block.text==='string'):[];
  const noteText=textBlocks.map((block:any)=>{
   const sections=block.text.split('\n---\n');return sections.length>1?sections.slice(1).join('\n'):body?block.text:'';
  }).join('\n');
  const warnings=noteText.matchAll(/\b(\d+)\s+registro(?:\(s\)|s)?\s+foram omitidos desta listagem\b/gi);
  const recordOmission=[...warnings].some(warning=>Number(warning[1])>0);
  if(!body){
   const blocks=result.content;
   if(!Array.isArray(blocks)||blocks.length!==1||blocks[0]?.type!=='text'||typeof blocks[0].text!=='string')throw new Error('Resposta oficial incompatível.');
   const [prefix]=blocks[0].text.split('\n---\n');
   body=JSON.parse(prefix);

  }
  if(!body||typeof body!=='object'||!Object.hasOwn(body,'data')||body.error||body.incomplete===true||body.complete===false)throw new Error('Resposta oficial incompatível.');
  return {...body,[omittedRecords]:recordOmission};
 }
 async function page(page:number,criterion:number,type:string,filters:Record<string,unknown>={},idsOnly=true,callOptions:{signal?:AbortSignal}={}):Promise<any[]> {
  const args={pagina:page,limite:100,criterio:String(criterion),tipo:type,buscar_tudo:false,...(idsOnly?{fields:['id']}:{}),...filters};
  const body=await data('bling_listProducts',args,callOptions);
  if(body[omittedRecords]){omissions.add(`${criterion}:${type}`);throw new Error("O MCP oficial informou omissão de registros desta listagem.");}
  const rows=body.data;
  if(body._meta?.pagina_atual!==undefined&&body._meta.pagina_atual!==page)throw new Error('Página oficial inesperada.');
  if(body._meta?.has_more===true&&Array.isArray(rows)&&rows.length<100)throw new Error('Página oficial parcial.');
  if(!Array.isArray(rows)||rows.length>100)throw new Error('Página oficial incompatível.');
  const key=`${criterion}:${type}`,ids=observed.get(key)??new Set<string>();
  for(const row of rows)if(row&&typeof row==='object'&&Object.hasOwn(row,'id'))ids.add(String(row.id));
  observed.set(key,ids);
  return rows;
 }
 async function get(id:string,callOptions:{signal?:AbortSignal}={}){
  const numeric=Number(id);
  if(!/^\d{1,16}$/.test(id)||!Number.isSafeInteger(numeric)||numeric<=0||!detail||!validateReadArguments(detail.inputSchema,{idProduto:numeric}))throw new Error('Detalhe oficial incompatível.');
  const product=(await data('bling_getProduct',{idProduto:numeric},callOptions)).data;
  if(!validProduct(product)||String(product.id)!==id)throw new Error('Detalhe oficial incompleto.');
  return product;
 }
 return {page,detail:get,hasOmission:(criterion:number,type:string)=>omissions.has(`${criterion}:${type}`),hasStatusOverlap:(type:string)=>{
  const seen=new Set<string>();for(const criterion of [2,3,4])for(const id of observed.get(`${criterion}:${type}`)??[]){if(seen.has(id))return true;seen.add(id);}return false;
 }};
}
function validProduct(value:any):value is Record<string,any>{return !!value&&typeof value==='object'&&/^\d{1,30}$/.test(String(value.id))&&typeof value.nome==='string';}
export function projectOfficialProduct(value:any):AssistantProduct {
 if(!validProduct(value))throw new Error('Produto oficial incompatível.');
 return {id:String(value.id),source:'bling',name:value.nome,sku:typeof value.codigo==='string'?value.codigo:null,gtin:typeof value.gtin==='string'?value.gtin:null,...(typeof value.situacao==='string'?{status:value.situacao}:{}),fields:{price:typeof value.preco==='number'?value.preco:null}};
}
export async function lookupOfficialProducts(reader:NonNullable<ReturnType<typeof createOfficialProductReader>>,args:{sku?:string;gtin?:string;name?:string},options:{signal?:AbortSignal}={}):Promise<ProductLookup>{
 const checkedAt=new Date().toISOString();const products:AssistantProduct[]=[];const seen=new Set<string>();let details=0,pages=0;
 const signal=AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(40000)]);
 const normalize=(s:string)=>s.replace(/\D/g,'');
 const filters={...(args.sku?{codigos:[args.sku]}:{}),...(args.gtin?{gtins:[normalize(args.gtin)]}:{}),...(args.name?{nome:args.name}:{})};
 async function scan(criterion:number){
  for(let page=1;page<=5;page++){
   signal.throwIfAborted();if(pages++>=5)throw new Error('Limite de páginas.');
   const rows=await reader.page(page,criterion,'T',filters,false,{signal});
   signal.throwIfAborted();
   for(let row of rows){
    signal.throwIfAborted();
    if(!validProduct(row)||seen.has(String(row.id)))throw new Error('Página inválida ou repetida.');
    seen.add(String(row.id));
    const expected=({2:'A',3:'I',4:'E'} as Record<number,string>)[criterion];
    if(expected&&typeof row.situacao==='string'&&row.situacao!==expected)throw new Error('Situação divergente do filtro.');
    if(args.gtin&&typeof row.gtin!=='string') {if(details++>=20)throw new Error('Limite de detalhes.');row=await reader.detail(String(row.id),{signal});signal.throwIfAborted();}
    const product=projectOfficialProduct(row);
    if((args.sku&&product.sku===null)||(args.gtin&&product.gtin===null))throw new Error('Identificador não verificado.');
    if(args.sku&&product.sku!==args.sku)continue;
    if(args.gtin&&normalize(product.gtin!)!==normalize(args.gtin))continue;
    if(args.name&&!product.name.toLocaleLowerCase().includes(args.name.toLocaleLowerCase()))continue;
    products.push(product);
   }
   signal.throwIfAborted();
   if(rows.length<100)return;
  }
  throw new Error('Limite de páginas.');
 }
 try{
  try{await scan(5);}catch(error){
   if(!reader.hasOmission(5,'T')||signal.aborted)throw error;
   // Discard any partial all-state page before measuring the explicit partition.
   products.length=0;seen.clear();
   for(const criterion of [2,3,4])await scan(criterion);
  }
  signal.throwIfAborted();
  return {products,complete:true,checkedAt,connection:'bling_official'};
 }catch{return {products,complete:false,checkedAt,connection:'bling_official',error:'Não foi possível concluir a consulta na conta MCP oficial. Não é possível confirmar ausência.'};}
}

async function abortable<T>(request:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
 signal?.throwIfAborted();
 if(!signal)return request();
 let onAbort:(()=>void)|undefined;
 try{return await new Promise<T>((resolve,reject)=>{
  onAbort=()=>reject(new Error('Consulta oficial cancelada.'));
  signal.addEventListener('abort',onAbort,{once:true});
  if(signal.aborted){onAbort();return;}
  Promise.resolve().then(request).then(resolve,reject);
 });}finally{if(onAbort)signal.removeEventListener('abort',onAbort);}
}
