import {prisma} from '@/lib/prisma';
import {getReadonlyBlingAccess,getReadonlyBlingStatus} from './bling-readonly/auth';
import {createReadonlyBlingTools} from './bling-readonly/tools';
import type {AssistantContext} from './access';
type Group='present'|'excludedOnly'|'missing'|'ambiguous'|'unverified';
type Entry={sku:string;name:string;localRecords:number;reason?:string};
const clip=(v:string)=>v.slice(0,80);
/** Exact textual SKU comparison; no remote/catalog payload is returned to the model. */
export async function compareProjectCatalog(context:AssistantContext,options:{signal?:AbortSignal}={}){
 const checkedAt=new Date().toISOString();
 const summary:Record<Group,number>={present:0,excludedOnly:0,missing:0,ambiguous:0,unverified:0};
 const groups:Record<Group,Entry[]>={present:[],excludedOnly:[],missing:[],ambiguous:[],unverified:[]};
 const deadline=new AbortController();
 const deadlineTimer=setTimeout(()=>deadline.abort(),40000);
 const signal=AbortSignal.any([deadline.signal,...(options.signal?[options.signal]:[])]);
 // Race reads that cannot themselves be cancelled (notably Prisma) against the total deadline.
 function bounded<T>(read:()=>PromiseLike<T>):Promise<T>{
  signal.throwIfAborted();
  return new Promise<T>((resolve,reject)=>{
   const abort=()=>{cleanup();reject(new Error('Consulta interrompida.'));};
   const cleanup=()=>signal.removeEventListener('abort',abort);
   signal.addEventListener('abort',abort,{once:true});
   Promise.resolve().then(()=>{signal.throwIfAborted();return read();}).then(value=>{cleanup();if(signal.aborted)reject(new Error('Consulta interrompida.'));else resolve(value);},error=>{cleanup();reject(error);});
  });
 }
 let localReadComplete=false,verificationComplete=false;
 let localTotal=0,uniqueSkus=0,localLimitExceeded=false,invalidLocalRecords=0,duplicateLocalRecords=0,historicalExcludedRemoteRecords=0;
 let session:Awaited<ReturnType<typeof createReadonlyBlingTools>>=null;
 const records=new Map<string,Entry>();const results=new Map<string,Group>();
 const add=(group:Group,entry:Entry)=>{summary[group]++;if(group!=='present'&&groups[group].length<50)groups[group].push(entry);};
 let connectionChanged=false;
 try{
  signal.throwIfAborted();
  const rows=await bounded(()=>prisma.productReview.findMany({where:{projectId:context.projectId},select:{id:true,sku:true,originalName:true},orderBy:{id:'asc'},take:2001}));
  signal.throwIfAborted();localReadComplete=true;localTotal=rows.length;localLimitExceeded=rows.length>2000;
  for(const row of rows.slice(0,2000)){
   const sku=typeof row.sku==='string'?row.sku.trim():'';
   if(!sku||sku.length>200){invalidLocalRecords++;add('unverified',{sku:clip(sku),name:clip(row.originalName),localRecords:1,reason:'SKU vazio ou inválido.'});continue;}
   const prior=records.get(sku);if(prior){prior.localRecords++;duplicateLocalRecords++;}else records.set(sku,{sku:clip(sku),name:clip(row.originalName),localRecords:1});
  }
  uniqueSkus=records.size;
  if(localLimitExceeded)throw new Error('Limite local excedido.');
  const status=await bounded(()=>getReadonlyBlingStatus(context));
  if(!status.configured||!status.connected||!status.grantedScopes.includes('98309'))throw new Error('Conexão indisponível.');
  const initialToken=await bounded(()=>getReadonlyBlingAccess(context,{signal}));if(!initialToken)throw new Error('Conexão indisponível.');
  async function stable(){signal.throwIfAborted();try{const status=await bounded(()=>getReadonlyBlingStatus(context));if(!status.configured||!status.connected)throw new Error('Conexão mudou.');const token=await bounded(()=>getReadonlyBlingAccess(context,{signal}));if(token!==initialToken)throw new Error('Conexão mudou.');}catch(error){connectionChanged=true;throw error;}}
  session=await bounded(async()=>{const created=await createReadonlyBlingTools(context,{signal});if(signal.aborted){void created?.close();signal.throwIfAborted();}return created;});if(!session)throw new Error('Conexão indisponível.');
  const skus=[...records.keys()];let requests=0,lastStart:number|null=null;
  const globalIds=new Set<string>();
  for(let start=0;start<skus.length;start+=100){
   const batch=skus.slice(start,start+100);const wanted=new Set(batch);const matches=new Map<string,{current:number;excluded:number}>();let complete=false;
   try{
    for(let page=1;!complete;page++){
     if(requests>=50)throw new Error('Limite de consultas.');
     if(lastStart!==null){const wait=Math.max(0,400-(Date.now()-lastStart));if(wait)await new Promise<void>((resolve,reject)=>{const done=()=>{signal.removeEventListener('abort',abort);resolve();};const timer=setTimeout(done,wait);const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(new Error('Cancelado.'));};signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});}
     await stable();lastStart=Date.now();requests++;
     const response=await bounded(()=>session!.callRaw('bling_read_list_products',{codigos:batch,tipo:'T',criterio:5,pagina:page,limite:100},{signal}));
     await stable();
     if(response.error||response.errors||response.success===false||response.incomplete===true||response.partial===true||!Array.isArray(response.data)||response.data.length>100||(response.data.length<100&&(response.pagination?.hasMore===true||response.meta?.hasMore===true)))throw new Error('Página inválida.');
     for(const row of response.data){
      if(!row||typeof row!=='object'||Array.isArray(row)||!((typeof row.id==='string'&&/^[1-9]\d{0,29}$/.test(row.id))||(typeof row.id==='number'&&Number.isSafeInteger(row.id)&&row.id>0))||typeof row.codigo!=='string'||!wanted.has(row.codigo.trim())||!['A','I','E'].includes(row.situacao))throw new Error('Linha inválida ou filtro ignorado.');
      const id=String(row.id);if(globalIds.has(id))throw new Error('Identificador repetido.');globalIds.add(id);
      const sku=row.codigo.trim();const count=matches.get(sku)??{current:0,excluded:0};if(row.situacao==='E')count.excluded++;else count.current++;matches.set(sku,count);
     }
     complete=response.data.length<100;
    }
    // No classification, including presence, is committed until this entire batch completes.
    for(const sku of batch){const count=matches.get(sku);const group:Group=!count?'missing':count.current>1?'ambiguous':count.current===1?'present':'excludedOnly';results.set(sku,group);if(group==='present')historicalExcludedRemoteRecords+=count?.excluded??0;}
   }catch{if(connectionChanged)throw new Error('Conexão mudou.');if(signal.aborted)break;}
  }
  await stable();verificationComplete=true;
 }catch{/* Unfinished evidence remains unverified; never infer absence from errors. */}
 finally{clearTimeout(deadlineTimer);void Promise.resolve(session?.close()).catch(()=>{});}
 if(connectionChanged){results.clear();historicalExcludedRemoteRecords=0;}
 for(const [sku,entry] of records)add(results.get(sku)??'unverified',entry);
 // Preserve exact counts while keeping evidence below the agent's 24k tool-result limit.
 const exceptionGroups=['missing','excludedOnly','ambiguous','unverified'] as const;
 while(JSON.stringify(exceptionGroups.map(group=>groups[group])).length>18000){
  const largest=exceptionGroups.reduce((a,b)=>groups[a].length>=groups[b].length?a:b);groups[largest].pop();
 }
 return {source:'bling' as const,connection:'bling_readonly' as const,checkedAt,complete:verificationComplete&&!localLimitExceeded&&summary.unverified===0,scope:'SKUs do catálogo local deste projeto versus Bling; todos os tipos e situações A/I/E.',localReadComplete,localTotal,localTotalExact:localReadComplete&&!localLimitExceeded,uniqueSkus,localLimitExceeded,invalidLocalRecords,duplicateLocalRecords,historicalExcludedRemoteRecords,historicalExcludedInterpretation:'Quantidade de registros REMOTOS em situação E que coexistem com um único cadastro atual A/I do mesmo SKU. Não é quantidade de produtos locais, não indica ausência nem exclusão do cadastro atual; esses históricos não exigem conferência manual.',summary,missing:groups.missing,excludedOnly:groups.excludedOnly,ambiguous:groups.ambiguous,unverified:groups.unverified,listsTruncated:Object.fromEntries((['missing','excludedOnly','ambiguous','unverified'] as const).map(group=>[group,summary[group]>groups[group].length])),method:'SKU textual exato após trim; zeros e caixa preservados. Lotes filtrados até 100, paginação completa, até 2000 locais/50 requisições/40s. Um cadastro A/I é presente mesmo com históricos E; múltiplos A/I são ambíguos. Contagens de grupos por SKU distinto; inválidos por registro. Leitura não atômica.'};
}
