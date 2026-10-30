import {BLING_PRODUCT_CRITERIA,BLING_PRODUCT_TYPES} from "../bling-readonly/product-scope";
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {z} from 'zod';
import {prisma} from '@/lib/prisma';
import type {AssistantContext} from '../access';
import {getReadonlyBlingAccess,getReadonlyBlingStatus} from '../bling-readonly/auth';
import {readBlingJson} from '../bling-readonly/client';
import {readonlyBlingRegistry} from '../bling-readonly/tools';
export type DatasetData={rows:Record<string,unknown>[];complete:boolean;scope:string;sources:{source:string;resource:string;checkedAt:string;filters:Record<string,unknown>}[];warnings:string[];binding?:string};
export type CollectInput={source:'local'|'bling';resource:string;filters?:Record<string,unknown>;fields?:string[];mode?:'list'|'details';ids?:string[];limit?:number};
export class CollectionError extends Error {constructor(readonly code:string,readonly hint:string){super(hint);}}
function fail(code:string,hint:string):never{throw new CollectionError(code,hint);}
const safeKey=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/).refine(v=>!['constructor','prototype','__proto__'].includes(v));
const inputSchema=z.object({source:z.enum(['local','bling']),resource:safeKey,filters:z.record(safeKey,z.unknown()).optional(),fields:z.array(safeKey).min(1).max(40).optional(),mode:z.enum(['list','details']).optional(),ids:z.array(z.string().regex(/^[1-9]\d{0,29}$/)).min(1).max(100).optional(),limit:z.number().int().min(1).max(5000).optional()}).strict();
const localSelect={id:true,rowId:true,sku:true,originalName:true,normalizedName:true,gtin:true,brand:true,price:true,cost:true,stock:true,ncm:true,productType:true,categoryId:true,status:true,relationType:true,parentSku:true} as const;
const aliases:Record<string,string>={codigo:'sku',precoCusto:'cost',ncm:'ncm',descricaoCurta:'shortDescription',nome:'name',preco:'price',situacao:'status',numero:'number',data:'date',dataEmissao:'issuedAt',dataVencimento:'dueDate',valor:'value',total:'total',tipo:'type',formato:'format',descricao:'description',unidade:'unit',pesoLiquido:'netWeight',pesoBruto:'grossWeight',gtin:'gtin',marca:'brand',id:'id',saldoVirtualTotal:'stock',saldoFisicoTotal:'physicalStock',numeroLoja:'storeNumber',numeroPedidoCompra:'purchaseNumber',observacoes:'notes'};
const localFields=Object.keys(localSelect).map(k=>k==='originalName'?'name':k);
const listFields=['id','sku','name','price','status','number','date','issuedAt','dueDate','value','total','type','format','gtin','unit','stock','physicalStock','cost','ncm','shortDescription','contactId','contactName','parentId','categoryId'];
const detailFields=[...listFields,'description','netWeight','grossWeight','brand','stock','notes','storeNumber','purchaseNumber','contactId','categoryId','parentId'];
function project(row:Record<string,unknown>,fields:string[],local=false){const out:Record<string,unknown>={};for(const [key,value] of Object.entries(row)){const dest=local?(key==='originalName'?'name':key):aliases[key];if(dest&&fields.includes(dest)&&(value===null||['string','number','boolean'].includes(typeof value)))out[dest]=dest==='id'&&value!==null?String(value):value;}if(!local){const status=row.situacao;if(status&&typeof status==='object'&&fields.includes('status')&&typeof (status as Record<string,unknown>).id==='number')out.status=(status as Record<string,unknown>).id;for(const [key,dest] of [['estoque','stock'],['contato','contactId'],['categoria','categoryId'],['produtoPai','parentId']]){const obj=row[key];if(obj&&typeof obj==='object'){const v=(obj as Record<string,unknown>)[key==='estoque'?'saldoVirtualTotal':'id'];if(fields.includes(dest)&&v!==undefined&&(v===null||typeof v==='number'||typeof v==='string'))out[dest]=dest.endsWith('Id')&&v!==null?String(v):v;}}const contact=row.contato;if(contact&&typeof contact==='object'&&fields.includes('contactName')&&typeof (contact as Record<string,unknown>).nome==='string')out.contactName=(contact as Record<string,unknown>).nome;if(fields.includes('parentId')&&row.idProdutoPai!==undefined&&(typeof row.idProdutoPai==='number'||typeof row.idProdutoPai==='string'))out.parentId=String(row.idProdutoPai);}return out;}
async function bounded<T>(promise:Promise<T>,signal:AbortSignal):Promise<T>{signal.throwIfAborted();return new Promise((resolve,reject)=>{const abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));});}
async function identity(context:AssistantContext,signal:AbortSignal){
 try{return await bounded(getReadonlyBlingAccess(context,{signal}),signal);}
 catch{signal.throwIfAborted();fail('ACCOUNT_CHANGED','A identidade da conexão está indisponível; descarte os dados remotos e conecte novamente.');}
}
function definitions(resource:string){return readonlyBlingRegistry.filter(d=>d.name===`bling_read_list_${resource}`||d.name===`bling_read_get_${resource.replace(/s$/,'')}`||d.name===`bling_read_${resource}`);}
export async function describeSources(context:AssistantContext,options:{signal?:AbortSignal}={}){
 const signal=AbortSignal.any([AbortSignal.timeout(15000),...(options.signal?[options.signal]:[])]);
 const status=await bounded(getReadonlyBlingStatus(context),signal);
 const resources:any[]=[{source:'local',resource:'products',modes:['list'],fields:{list:localFields},filters:{type:'object',additionalProperties:false}}];
 if(status.connected)for(const d of readonlyBlingRegistry.filter(d=>status.grantedScopes.includes(d.scope)&&!d.detail)){
  const resource=d.name.replace(/^bling_read_(?:list_)?/,'');
  const detail=definitions(resource).some(x=>x.detail&&status.grantedScopes.includes(x.scope));
  const schema=z.toJSONSchema(d.schema) as any;
  const filters={...schema,properties:Object.fromEntries(Object.entries(schema.properties??{}).filter(([k])=>!['pagina','limite'].includes(k)))};
  resources.push({source:'bling',resource,modes:detail?['list','details']:['list'],fields:{list:listFields,...(detail?{details:detailFields}:{})},filters,...(resource==='products'?{filterDefaults:{criterio:1,tipo:'T'}}:{}),paginationVerifiable:d.name!=='bling_read_list_financial_categories'&&!!d.schema.shape.limite});
 }
 for(const d of readonlyBlingRegistry.filter(d=>d.detail&&status.grantedScopes.includes(d.scope)&&!readonlyBlingRegistry.some(x=>!x.detail&&x.path===d.path))){resources.push({source:'bling',resource:d.name.replace(/^bling_read_(?:get_)?/,''),modes:['details'],cardinality:d.cardinality??'one',idsMeaning:d.idsMeaning??'IDs dos registros retornados.',fields:{details:detailFields},filters:{type:'object',additionalProperties:false}});}
 return {verified:false,capabilities:true,resources,limits:{rows:5000,pages:50,details:100,milliseconds:60000}};
}
export async function collectRecords(context:AssistantContext,raw:CollectInput,options:{signal?:AbortSignal}={}):Promise<DatasetData>{
 const parsed=inputSchema.safeParse(raw);if(!parsed.success)fail('INVALID_ARGUMENT','Use fonte, recurso, filtros e campos descritos.');const input=parsed.data;if(input.ids&&new Set(input.ids).size!==input.ids.length)fail('INVALID_ARGUMENT','Forneça IDs únicos.');const signal=AbortSignal.any([AbortSignal.timeout(55000),...(options.signal?[options.signal]:[])]);signal.throwIfAborted();const mode=input.mode??'list',limit=input.limit??5000;const fields=input.fields??(input.source==='local'?localFields:mode==='details'?detailFields:listFields);const allowed=input.source==='local'?localFields:mode==='details'?detailFields:listFields;if(fields.some(f=>!allowed.includes(f)))fail('INVALID_ARGUMENT','Campo não disponível nesta modalidade.');
 const result:DatasetData={rows:[],complete:false,scope:mode==='details'?`Somente IDs fornecidos; limite solicitado de ${limit} linhas`:`Recurso no escopo do projeto e filtros informados; limite solicitado de ${limit} linhas`,sources:[{source:input.source,resource:input.resource,checkedAt:new Date().toISOString(),filters:input.filters??{}}],warnings:[]};
 let projectionPartial=false,bytes=0,bytesFull=false;
 function storeRow(row:Record<string,unknown>){
  for(const key of Object.keys(row))if(typeof row[key]==='string'&&(row[key] as string).length>4000){row[key]=(row[key] as string).slice(0,4000);projectionPartial=true;if(!result.warnings.includes('Limite de texto atingido; cobertura dos campos parcial.'))result.warnings.push('Limite de texto atingido; cobertura dos campos parcial.');}
  const size=Buffer.byteLength(JSON.stringify(row),'utf8');
  if(bytes+size>8*1024*1024){bytesFull=true;projectionPartial=true;if(!result.warnings.includes('Limite de bytes atingido; conjunto parcial.'))result.warnings.push('Limite de bytes atingido; conjunto parcial.');return;}
  bytes+=size;result.rows.push(row);
 }
 if(input.source==='local'){if(input.resource!=='products'||mode!=='list'||input.ids||Object.keys(input.filters??{}).length)fail('INVALID_ARGUMENT','Produtos locais aceitam somente listagem sem filtros; filtre no workspace.');const rows=await bounded(prisma.productReview.findMany({where:{projectId:context.projectId},select:localSelect,orderBy:{id:'asc'},take:limit+1}),signal);result.complete=rows.length<=limit;for(const row of rows.slice(0,limit)){storeRow(project(row as unknown as Record<string,unknown>,fields,true));if(bytesFull)break;}result.complete=result.complete&&!projectionPartial;if(!result.complete)result.warnings.push('Limite de linhas atingido.');return result;}
 const resourceDefinitions=definitions(input.resource);
 const definition=resourceDefinitions.find(d=>mode==='details'?d.detail:!d.detail);
 if(!definition){
  const list=resourceDefinitions.find(d=>!d.detail);
  if(mode==='details'&&list){
   const contract=z.toJSONSchema(list.schema) as any;
   const filters=Object.entries(contract.properties??{}).filter(([name])=>!['pagina','limite','id'].includes(name)).map(([name,value]:[string,any])=>`${name} (${value.type}${contract.required?.includes(name)?', obrigatório':''})`).join(', ');
   fail('INVALID_ARGUMENT',`Este recurso não aceita detalhes individuais. Use workspace_load com source=bling e resource=${input.resource}; filtros aceitos: ${filters||'nenhum'}. Se o filtro pede um array de IDs, obtenha os IDs da tabela existente com workspace_inspect (limit até 100) e informe o array no filtro. Não substitua por outro recurso que omita o campo necessário.`);
  }
  fail('INVALID_ARGUMENT','Recurso/modalidade indisponível; consulte describe.');
 }const filterParse=definition.schema.safeParse(mode==='details'?{id:input.ids?.[0]}:input.filters??{});if(!filterParse.success||mode==='details'&&Object.keys(input.filters??{}).length||mode==='list'&&input.ids||Object.keys(input.filters??{}).some(k=>['pagina','limite','id'].includes(k)))fail('INVALID_ARGUMENT','Use somente filtros descritos; páginas são coletadas automaticamente.');
 if(input.resource==='products'&&mode==='list'){
  result.sources[0].filters={criterio:1,tipo:'T',...input.filters};
  const effective=result.sources[0].filters;
  result.scope+=`; recorte: ${BLING_PRODUCT_CRITERIA[effective.criterio as keyof typeof BLING_PRODUCT_CRITERIA]}; ${BLING_PRODUCT_TYPES[effective.tipo as keyof typeof BLING_PRODUCT_TYPES]}; filtros efetivos: criterio=${effective.criterio}, tipo=${effective.tipo}`;
 }
 const status=await bounded(getReadonlyBlingStatus(context),signal);if(status.configured===false||!status.connected)fail('ACCOUNT_CHANGED','A conexão está indisponível; descarte os dados remotos e conecte novamente.');if(!status.grantedScopes.includes(definition.scope))fail('PERMISSION_DENIED','Conecte a fonte e conceda o escopo de consulta.');const token=await identity(context,signal);if(!token)fail('ACCOUNT_CHANGED','A conexão está indisponível; descarte os dados remotos e conecte novamente.');result.binding=createHash('sha256').update(context.projectId+'\0'+token).digest('hex');let lastCall=0;
 async function read(path:string,query:Record<string,unknown>){for(let attempt=0;;attempt++){if(lastCall)await delay(Math.max(0,400-(Date.now()-lastCall)),undefined,{signal});lastCall=Date.now();try{return await bounded(readBlingJson(context,path,query,{signal,pinnedToken:token!}),signal);}catch(error){signal.throwIfAborted();const status=(error as {status?:number})?.status;if(status===401)fail('ACCOUNT_CHANGED','A conexão perdeu autorização; descarte os dados remotos e conecte novamente.');if(status===403){
 let currentStatus;
 try{currentStatus=await bounded(getReadonlyBlingStatus(context),signal);}catch{signal.throwIfAborted();fail('ACCOUNT_CHANGED','Não foi possível confirmar a identidade da conexão; descarte os dados remotos.');}
 if(!currentStatus.configured||!currentStatus.connected)fail('ACCOUNT_CHANGED','A conexão está indisponível; descarte os dados remotos.');
 const currentToken=await identity(context,signal);
 if(!currentToken||currentToken!==token)fail('ACCOUNT_CHANGED','A identidade da conexão mudou; descarte os dados remotos.');
 fail('PERMISSION_DENIED','A fonte recusou este recurso para a conta conectada. Consulte outro recurso de leitura permitido da mesma conta.');
 }if(attempt>=2||!(status===429||status!==undefined&&status>=500||error instanceof TypeError))throw new CollectionError('SOURCE_UNAVAILABLE','Consulta falhou; tente novamente ou refine a carga.');const retry=(error as {retryAfterMs?:number}).retryAfterMs??400;await delay(Math.min(5000,Math.max(400,retry)),undefined,{signal});}}}
 const seen=new Set<string>();function append(data:unknown){if(!data||typeof data!=='object'||Array.isArray(data))fail('INVALID_RESPONSE','Resposta inválida.');if(input.resource==='stock_balances'){const stock=data as Record<string,any>;data={...stock,id:stock.produto?.id};}const id=(data as Record<string,unknown>).id;if(input.resource==='company'&&id===undefined){const row=project(data as Record<string,unknown>,fields);if(!Object.keys(row).length)fail('INVALID_RESPONSE','Resposta sem campos reconhecidos.');storeRow(row);return;}if(!((typeof id==='number'&&Number.isSafeInteger(id)&&id>0)||typeof id==='string'&&(/^[1-9]\d{0,29}$/.test(id)||input.resource==='company'&&/^[a-zA-Z0-9]{1,64}$/.test(id))))fail('INVALID_RESPONSE','ID da resposta inválido.');if(seen.has(String(id)))fail('REPEATED_PAGE','A fonte repetiu IDs; refine os filtros.');seen.add(String(id));storeRow(project(data as Record<string,unknown>,fields));}
 function validateBody(body:any){
  if(!body||typeof body!=='object'||Array.isArray(body)||!Object.hasOwn(body,'data')||body.error||body.errors||body.success===false)fail('INVALID_RESPONSE','Resposta inválida.');
  const partial=body.complete===false||body.incomplete===true||body.partial===true||body.has_more===true||body.meta?.has_more===true||!!body.nextCursor||!!body.meta?.nextCursor||((mode==='details'||definition!.singleton===true)&&(body.pagination?.hasMore===true||body.meta?.hasMore===true));
  if(partial&&!result.warnings.includes('Fonte indicou resposta parcial.'))result.warnings.push('Fonte indicou resposta parcial.');
  return partial;
 }
 try{
  if(mode==='details'){
   let partial=false;
   for(const id of input.ids!){
    const body=await read(`${definition.path}/${id}`,{});
    partial=validateBody(body)||partial;
    if(definition.cardinality==='children'){
     if(!Array.isArray(body.data))fail('INVALID_RESPONSE','Resposta de registros filhos inválida.');
     if(body.data.length>limit-result.rows.length){partial=true;result.warnings.push('Limite de linhas atingido.');}
     for(const child of body.data){if(result.rows.length>=limit||bytesFull)break;append(child);}
    }else{
     if(String(body.data?.id)!==id)fail('INVALID_RESPONSE','Detalhe não corresponde ao ID solicitado.');
     if(result.rows.length>=limit){partial=true;result.warnings.push('Limite de linhas atingido.');break;}
     append(body.data);
    }
    if(bytesFull||partial&&result.rows.length>=limit)break;
   }
   result.complete=!partial;
  }else if(definition.singleton){
   const body=await read(definition.path,filterParse.data!);
   const partial=validateBody(body);
   if(Array.isArray(body.data))body.data.slice(0,limit).forEach(append);else append(body.data);
   const truncated=Array.isArray(body.data)&&body.data.length>limit;
   if(truncated)result.warnings.push('Limite de linhas atingido.');
   result.complete=!partial&&!truncated;
  }else{
   for(let page=1;page<=50;page++){
    const query:Record<string,unknown>={...result.sources[0].filters,...filterParse.data!,pagina:page};
    if(definition.schema.shape.limite)query.limite=100;
    if(definition.name==='bling_read_list_incoming_invoices')query.tipo='0';
    for(const key of ['codigos','gtins','idsProdutos'])if(query[key]!==undefined){query[`${key}[]`]=query[key];delete query[key];}
    const body=await read(definition.path,query);
    const partial=validateBody(body);
    if(!Array.isArray(body.data)||body.data.length>100)fail('INVALID_RESPONSE','Página inválida.');
    const truncated=body.data.length>limit-result.rows.length;
    for(const row of body.data){if(result.rows.length>=limit)break;append(row);}
    if(bytesFull)break;
    if(truncated){result.warnings.push('Limite de linhas atingido.');break;}
    if(partial)break;
    if(definition.name==='bling_read_list_financial_categories'||!definition.schema.shape.limite){result.warnings.push('Paginação desta fonte não é verificável.');break;}
    if(body.data.length<100&&body.pagination?.hasMore!==true&&body.meta?.hasMore!==true){result.complete=true;break;}
    if(result.rows.length>=limit){result.warnings.push('Limite de linhas atingido.');break;}
   }
  }
 }catch(error){
  if(signal.aborted&&result.rows.length){result.warnings.push('Prazo encerrado; dados parciais.');}else throw error;
 }

 const after=await identity(context,AbortSignal.any([AbortSignal.timeout(5000),...(options.signal?[options.signal]:[])]));if(after!==token)fail('ACCOUNT_CHANGED','A conexão mudou; descarte os dados remotos e carregue novamente.');result.complete=result.complete&&!projectionPartial;if(!result.complete&&!result.warnings.length)result.warnings.push('Limite de páginas atingido.');return result;
}
