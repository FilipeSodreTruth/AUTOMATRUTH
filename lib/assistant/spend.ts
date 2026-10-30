import {Prisma,PrismaClient} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import {AssistantHttpError} from './http';
import type {AssistantContext} from './access';
import {billingDay,DEFAULT_ASSISTANT_POLICY,parseProviderAccounting,policySchema,reserveForRequest,roundUsd,type AssistantPolicy,type ModelRequest} from './spend-policy';

type Tx=Prisma.TransactionClient;
export class AssistantSpendError extends AssistantHttpError {
 constructor(code:string,message:string){super(429,message,code);}
}
const block=(code:string,message:string):never=>{throw new AssistantSpendError(code,message);};
const decimal=(v:number)=>new Prisma.Decimal(v.toFixed(9));
const money=(v:unknown)=>Number(v??0);
const safeCode=(v:string)=>/^[A-Z_]{1,80}$/.test(v)?v:'EXECUTION_FAILED';
async function locked<T>(db:PrismaClient,action:(tx:Tx)=>Promise<T>){
 return db.$transaction(async tx=>{await tx.$executeRaw`SELECT pg_advisory_xact_lock(7303016)`;return action(tx);},{maxWait:5000,timeout:10000});
}
export async function readAssistantPolicy(tx:Tx,projectId:string){
 const rows=await tx.assistantBudgetPolicy.findMany({where:{id:{in:['default',`project:${projectId}`]}}});
 const plain=(row:typeof rows[number])=>({...row,dailyProjectUsd:money(row.dailyProjectUsd),maxTurnUsd:money(row.maxTurnUsd)});
 const global=rows.find(r=>r.id==='default'),project=rows.find(r=>r.id===`project:${projectId}`);
 const g=global?plain(global):DEFAULT_ASSISTANT_POLICY;
 const p=project?plain(project):g;
 const effective:AssistantPolicy={dailyMessagesPerUser:g.dailyMessagesPerUser,minIntervalSeconds:g.minIntervalSeconds,dailyProjectUsd:p.dailyProjectUsd,maxTurnUsd:p.maxTurnUsd,maxConcurrentTurns:p.maxConcurrentTurns,paused:g.paused||p.paused};
 return policySchema.parse(effective);
}
async function projectSpend(tx:Tx,projectId:string,day:string){
 const sum=await tx.assistantModelCall.aggregate({where:{projectId,day},_sum:{costUsd:true,heldUsd:true}});
 return money(sum._sum.costUsd)+money(sum._sum.heldUsd);
}
export function createAssistantAccounting(db:PrismaClient,options:{fetcher?:typeof fetch;clock?:()=>Date}={}){
 const now=()=>options.clock?.()??new Date();
 return {
 async begin(context:AssistantContext,conversationId:string,requestId:string,model:string){
  // All admission checks and the record creation share the same database lock.
  const turn=await locked(db,async tx=>{
   const at=now(),day=billingDay(at),policy=await readAssistantPolicy(tx,context.projectId);
   if(policy.paused)block('ASSISTANT_PAUSED','O assistente deste projeto está pausado pelo administrador.');
   if(await tx.assistantTurnLog.count({where:{userId:context.userId,day}})>=policy.dailyMessagesPerUser)block('ASSISTANT_DAILY_MESSAGES','Seu limite diário de mensagens foi atingido. Ele renova à meia-noite de Brasília.');
   const recent=await tx.assistantTurnLog.findFirst({where:{userId:context.userId,startedAt:{gt:new Date(at.getTime()-policy.minIntervalSeconds*1000)}},select:{id:true}});
   if(recent)block('ASSISTANT_RATE_LIMIT','Aguarde alguns segundos antes de enviar outra pergunta.');
   const active={state:'running',startedAt:{gt:new Date(at.getTime()-180000)}};
   if(await tx.assistantTurnLog.count({where:{userId:context.userId,...active}}))block('ASSISTANT_BUSY','Você já tem uma consulta em andamento. Aguarde a conclusão.');
   if(await tx.assistantTurnLog.count({where:{projectId:context.projectId,...active}})>=policy.maxConcurrentTurns)block('ASSISTANT_BUSY','Este projeto já tem consultas em andamento. Aguarde alguns instantes.');
   if(await projectSpend(tx,context.projectId,day)>=policy.dailyProjectUsd)block('ASSISTANT_DAILY_COST','O limite diário de custo deste projeto foi atingido. Fale com o administrador.');
   const [project,user]=await Promise.all([tx.project.findUnique({where:{id:context.projectId},select:{name:true}}),tx.user.findUnique({where:{id:context.userId},select:{name:true,email:true}})]);
   if(!project||!user)throw new AssistantHttpError(403,'Acesso ao projeto indisponível.');
   return tx.assistantTurnLog.create({data:{...context,projectName:project.name,userName:user.name,userEmail:user.email,conversationId,requestId,model,day,startedAt:at}});
  });
  let blockedCode:string|undefined;
  return {
   id:turn.id,
   request:async(input:ModelRequest):Promise<Response>=>{
    const key=process.env.AI_API_KEY,endpoint=(process.env.AI_BASE_URL||'https://openrouter.ai/api/v1').replace(/\/$/,'');
    if(!key||endpoint!=='https://openrouter.ai/api/v1'){blockedCode='ASSISTANT_CONFIGURATION';throw new AssistantSpendError(blockedCode,'A IA do assistente está indisponível. Fale com o administrador.');}
    let prepared:ReturnType<typeof reserveForRequest>;
    try{prepared=reserveForRequest(input.body);}catch{blockedCode='ASSISTANT_REQUEST_LIMIT';throw new AssistantSpendError(blockedCode,'A consulta excedeu o limite de contexto ou a política de custo do assistente.');}
    const call=await locked(db,async tx=>{
     const at=now(),day=billingDay(at),current=await tx.assistantTurnLog.findUnique({where:{id:turn.id}});
     if(!current||current.state!=='running'||current.startedAt.getTime()+180000<=at.getTime())block('ASSISTANT_TURN_LIMIT','A consulta expirou. Envie uma nova pergunta.');
     const policy=await readAssistantPolicy(tx,context.projectId);
     if(policy.paused)block('ASSISTANT_PAUSED','O assistente deste projeto está pausado pelo administrador.');
     const prior=await tx.assistantModelCall.aggregate({where:{turnId:turn.id},_count:{id:true},_sum:{costUsd:true,heldUsd:true}});
     if(prior._count.id>=20||money(prior._sum.costUsd)+money(prior._sum.heldUsd)+prepared.reservedUsd>policy.maxTurnUsd+1e-9)block('ASSISTANT_TURN_LIMIT','O limite de custo desta consulta foi atingido. Refine a pergunta para continuar.');
     if(await projectSpend(tx,context.projectId,day)+prepared.reservedUsd>policy.dailyProjectUsd+1e-9)block('ASSISTANT_DAILY_COST','O limite diário de custo deste projeto foi atingido. Fale com o administrador.');
     return tx.assistantModelCall.create({data:{turnId:turn.id,...context,day,stage:input.stage,requestedModel:String(input.body.model),reservedUsd:decimal(prepared.reservedUsd),heldUsd:decimal(prepared.reservedUsd),startedAt:at}});
    }).catch(error=>{if(error instanceof AssistantSpendError)blockedCode=error.code;throw error;});
    let response:Response|undefined;let payloadReceived=false;
    try{
     response=await(options.fetcher??fetch)(`${endpoint}/chat/completions`,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${key}`},body:JSON.stringify(prepared.body),signal:input.signal,redirect:'error'});
     // Read bounded bytes before parsing; no raw response/prompt/error enters the ledger.
     const payload=await boundedResponse(response,input.signal);payloadReceived=true;
     const usage=parseProviderAccounting(payload),cost=usage.costUsd===null?null:roundUsd(usage.costUsd),at=now();
     const exceeded=cost!==null&&cost>prepared.reservedUsd+1e-9;
     await locked(db,async tx=>{
      await tx.assistantModelCall.update({where:{id:call.id},data:{...usage,costUsd:cost===null?null:decimal(cost),heldUsd:decimal(cost===null?prepared.reservedUsd:0),state:exceeded?'overrun':cost===null?'uncertain':'reported',httpStatus:response!.status,failureCode:exceeded?'COST_EXCEEDED_RESERVE':!response!.ok?'PROVIDER_HTTP_ERROR':cost===null?'USAGE_NOT_REPORTED':null,finishedAt:at,durationMs:Math.max(0,at.getTime()-call.startedAt.getTime())}});
      if(exceeded){const policy=await readAssistantPolicy(tx,context.projectId);await tx.assistantBudgetPolicy.upsert({where:{id:`project:${context.projectId}`},create:{id:`project:${context.projectId}`,...policy,paused:true},update:{paused:true}});}
     });
     if(exceeded){blockedCode='ASSISTANT_PAUSED';throw new AssistantSpendError(blockedCode,'O custo retornado pelo provedor excedeu a reserva. O assistente foi pausado para revisão administrativa.');}
     if(cost===null){blockedCode='ASSISTANT_ACCOUNTING_UNCERTAIN';throw new AssistantSpendError(blockedCode,'O provedor não confirmou o custo da consulta. A reserva foi mantida para revisão.');}
     return new Response(JSON.stringify(payload),{status:response.status,headers:{'content-type':'application/json'}});
    }catch(error){
     // Never turn a network/JSON/storage failure into zero spending or free the hold.
     await db.assistantModelCall.updateMany({where:{id:call.id,state:'reserved'},data:{state:'uncertain',httpStatus:response?.status,failureCode:payloadReceived?'ACCOUNTING_PERSIST_FAILED':input.signal.aborted?'PROVIDER_TIMEOUT':'PROVIDER_OR_ACCOUNTING_FAILED',finishedAt:now(),durationMs:Math.max(0,now().getTime()-call.startedAt.getTime())}}).catch(()=>{});
     throw error;
    }
   },
   finish:async(state:'completed'|'failed',failureCode?:string)=>{
    const at=now();await db.assistantTurnLog.updateMany({where:{id:turn.id,state:'running'},data:{state:blockedCode?'limited':state,failureCode:blockedCode??(failureCode?safeCode(failureCode):null),finishedAt:at,durationMs:Math.max(0,at.getTime()-turn.startedAt.getTime())}});
   },
  };
 },
 };
}
async function boundedResponse(response:Response,signal:AbortSignal){
 if(!response.body)throw Error('INVALID_PROVIDER_RESPONSE');const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
 const abort=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
 try{for(;;){signal.throwIfAborted();const chunk=await reader.read();signal.throwIfAborted();if(chunk.done)break;size+=chunk.value.byteLength;if(size>2*1024*1024)throw Error('PROVIDER_RESPONSE_TOO_LARGE');chunks.push(chunk.value);}const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return JSON.parse(new TextDecoder().decode(bytes));}
 finally{signal.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});}
}
export const assistantAccounting=createAssistantAccounting(prisma);
export async function saveAssistantPolicy(projectId:string|null,input:unknown){
 const policy=policySchema.parse(input);
 if(projectId&&!await prisma.project.findUnique({where:{id:projectId},select:{id:true}}))throw new AssistantHttpError(404,'Projeto não encontrado.');
 return locked(prisma,tx=>tx.assistantBudgetPolicy.upsert({where:{id:projectId?`project:${projectId}`:'default'},create:{id:projectId?`project:${projectId}`:'default',...policy},update:policy}));
}
