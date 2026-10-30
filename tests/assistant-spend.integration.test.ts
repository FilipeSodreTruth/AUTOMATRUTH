import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {createAssistantAccounting} from '@/lib/assistant/spend';
import {DEFAULT_ASSISTANT_POLICY} from '@/lib/assistant/spend-policy';
const url=process.env.ASSISTANT_SPEND_TEST_DB;
describe.skipIf(!url)('assistant spend — real local PostgreSQL',()=>{
 let db:PrismaClient;const users:string[]=[],projects:string[]=[];
 let instant=new Date('2026-10-30T16:00:00Z');
 const context=(i=0,p=0)=>({userId:users[i],projectId:projects[p]});
 const request=()=>({stage:'generation' as const,body:{model:'openai/gpt-6-luna',messages:[{role:'user',content:'Consultar.'}],max_tokens:1600},signal:AbortSignal.timeout(20000)});
 const clock=()=>instant;
 const next=()=>{instant=new Date(instant.getTime()+10000);};
 const policy=async(dailyProjectUsd:number,maxTurnUsd=dailyProjectUsd)=>db.assistantBudgetPolicy.upsert({where:{id:`project:${projects[0]}`},create:{id:`project:${projects[0]}`,...DEFAULT_ASSISTANT_POLICY,dailyProjectUsd,maxTurnUsd},update:{dailyProjectUsd,maxTurnUsd,paused:false}});
 beforeAll(async()=>{
  const target=new URL(url!);if(target.hostname!=='127.0.0.1'||target.port!=='54324'||target.pathname!=='/automatruth_assistant')throw Error('Only the isolated assistant DB is permitted');
  db=new PrismaClient({datasources:{db:{url}}});
  for(let i=0;i<3;i++){const u=await db.user.create({data:{email:`spend-${randomUUID()}@qa.invalid`,passwordHash:'not-a-login',role:'operador'}});users.push(u.id);}
  for(let i=0;i<2;i++){const p=await db.project.create({data:{name:'QA spend '+i,ownerId:users[0]}});projects.push(p.id);}
 });
 async function clean(){if(!db)return;await db.assistantModelCall.deleteMany({where:{userId:{in:users}}});await db.assistantTurnLog.deleteMany({where:{userId:{in:users}}});await db.assistantBudgetPolicy.deleteMany({where:{id:{in:projects.map(p=>`project:${p}`)}}});}
 beforeEach(async()=>{await clean();next();vi.stubEnv('AI_API_KEY','test-key');vi.stubEnv('AI_BASE_URL','https://openrouter.ai/api/v1');});
 afterAll(async()=>{await clean();if(db){await db.user.deleteMany({where:{id:{in:users}}});await db.$disconnect();}vi.unstubAllEnvs();});
 it('settles generation and review with reported costs, including genuine zero',async()=>{
  let calls=0;const billing=createAssistantAccounting(db,{clock,fetcher:async()=>Response.json({id:'gen-test',model:'openai/gpt-6-luna',usage:{cost:calls++?0:0.002,prompt_tokens:8,completion_tokens:2}})});
  const turn=await billing.begin(context(),'c','r','openai/gpt-6-luna');await turn.request(request());await turn.request({...request(),stage:'review'});await turn.finish('completed');
  const logs=await db.assistantModelCall.findMany({where:{turnId:turn.id},orderBy:{startedAt:'asc'}});
  expect(logs.map(r=>Number(r.costUsd))).toEqual([0.002,0]);expect(logs.every(r=>Number(r.heldUsd)===0&&r.state==='reported')).toBe(true);
  expect((await db.assistantTurnLog.findUniqueOrThrow({where:{id:turn.id}})).state).toBe('completed');
 });
 it('counts user daily messages across conversations and projects',async()=>{
  await db.assistantTurnLog.createMany({data:Array.from({length:100},(_,i)=>({...context(0,i%2),projectName:'QA',userEmail:'qa@qa.invalid',conversationId:'c'+i,requestId:'r'+i,model:'openai/gpt-6-luna',day:'2026-10-30',state:'completed',startedAt:new Date(instant.getTime()-60000)}))});
  const billing=createAssistantAccounting(db,{clock});await expect(billing.begin(context(0,1),'new','new','openai/gpt-6-luna')).rejects.toMatchObject({code:'ASSISTANT_DAILY_MESSAGES'});
 });
 it('serializes simultaneous reservations so only funded calls reach the provider',async()=>{
  await policy(0.01);let count=0,release!:()=>void;const gate=new Promise<void>(r=>release=r);
  const billing=createAssistantAccounting(db,{clock,fetcher:async()=>{count++;await gate;return Response.json({usage:{cost:0.001}});}});
  const turns=await Promise.all([0,1,2].map(i=>billing.begin(context(i),'c'+i,'r'+i,'openai/gpt-6-luna')));
  const pending=turns.map(t=>t.request(request()).then(()=>({ok:true}),e=>({ok:false,code:e.code})));
  for(let i=0;i<200&&count<2;i++)await new Promise(r=>setTimeout(r,10));
  expect(count).toBe(2);release();const results=await Promise.all(pending);
  expect(results.filter(r=>r.ok)).toHaveLength(2);expect(results.find(r=>!r.ok)).toMatchObject({code:'ASSISTANT_DAILY_COST'});
  await Promise.all(turns.map(t=>t.finish('completed')));
 });
 it('retains uncertain reservations after network failure and missing usage',async()=>{
  let fail=true;const billing=createAssistantAccounting(db,{clock,fetcher:async()=>{if(fail)throw Error('private upstream body');return Response.json({usage:{prompt_tokens:5}});}});
  const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');await expect(t.request(request())).rejects.toThrow();fail=false;await expect(t.request(request())).rejects.toMatchObject({code:'ASSISTANT_ACCOUNTING_UNCERTAIN'});await t.finish('failed');
  const logs=await db.assistantModelCall.findMany({where:{turnId:t.id}});expect(logs).toHaveLength(2);expect(logs.every(r=>r.state==='uncertain'&&r.costUsd===null&&Number(r.heldUsd)>0)).toBe(true);expect(JSON.stringify(logs)).not.toContain('private upstream body');
 });
 it('pauses the project if reported billing exceeds the reservation',async()=>{
  const billing=createAssistantAccounting(db,{clock,fetcher:async()=>Response.json({usage:{cost:0.5}})});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');await expect(t.request(request())).rejects.toMatchObject({code:'ASSISTANT_PAUSED'});await t.finish('failed');next();
  expect((await db.assistantBudgetPolicy.findUniqueOrThrow({where:{id:`project:${projects[0]}`}})).paused).toBe(true);
  await expect(billing.begin(context(),'next','next','openai/gpt-6-luna')).rejects.toMatchObject({code:'ASSISTANT_PAUSED'});
  const row=await db.assistantModelCall.findFirstOrThrow({where:{turnId:t.id}});expect(Number(row.costUsd)).toBe(0.5);expect(row.state).toBe('overrun');
 });
 it('stops per-turn spending without another network request',async()=>{
  await policy(5,0.01);let calls=0;const billing=createAssistantAccounting(db,{clock,fetcher:async()=>{calls++;return Response.json({usage:{cost:0.004}});}});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');
  await t.request(request());await t.request(request());await expect(t.request(request())).rejects.toMatchObject({code:'ASSISTANT_TURN_LIMIT'});expect(calls).toBe(2);await t.finish('completed');
 });
 it('does not reserve money when configuration guarantees no network call can happen',async()=>{
  vi.stubEnv('AI_BASE_URL','https://unsupported.invalid');let calls=0;
  const billing=createAssistantAccounting(db,{clock,fetcher:async()=>{calls++;return Response.json({});}});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');
  await expect(t.request(request())).rejects.toMatchObject({code:'ASSISTANT_CONFIGURATION'});expect(calls).toBe(0);expect(await db.assistantModelCall.count({where:{turnId:t.id}})).toBe(0);await t.finish('failed');
 });
 it('keeps a conservative hold if persisting known usage fails',async()=>{
  const faulty=db.$extends({query:{assistantModelCall:{async update(){throw Error('simulated database settlement outage');}}}}) as unknown as PrismaClient;
  const billing=createAssistantAccounting(faulty,{clock,fetcher:async()=>Response.json({usage:{cost:0.002}})});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');await expect(t.request(request())).rejects.toThrow('settlement outage');await t.finish('failed');
  const row=await db.assistantModelCall.findFirstOrThrow({where:{turnId:t.id}});expect(row.state).toBe('uncertain');expect(Number(row.heldUsd)).toBeGreaterThan(0);expect(row.costUsd).toBeNull();expect(row.failureCode).toBe('ACCOUNTING_PERSIST_FAILED');
 });
 it('keeps the ledger after deleting its actual conversation and project',async()=>{
  const p=await db.project.create({data:{ownerId:users[0],name:'QA deletion ledger'}});projects.push(p.id);const c=await db.assistantConversation.create({data:{projectId:p.id,userId:users[0]}});
  const billing=createAssistantAccounting(db,{clock,fetcher:async()=>Response.json({usage:{cost:0.001}})});const t=await billing.begin({projectId:p.id,userId:users[0]},c.id,'r','openai/gpt-6-luna');await t.request(request());await t.finish('completed');
  await db.assistantConversation.delete({where:{id:c.id}});await db.project.delete({where:{id:p.id}});
  expect((await db.assistantTurnLog.findUniqueOrThrow({where:{id:t.id}})).projectName).toBe('QA deletion ledger');expect(await db.assistantModelCall.count({where:{turnId:t.id}})).toBe(1);
 });
 it('charges a call after Brasília midnight to the new day while the turn retains its admission day',async()=>{
  instant=new Date('2026-10-30T02:59:59Z');const billing=createAssistantAccounting(db,{clock,fetcher:async()=>Response.json({usage:{cost:0.001}})});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');instant=new Date('2026-10-30T03:00:01Z');await t.request(request());await t.finish('completed');
  expect((await db.assistantTurnLog.findUniqueOrThrow({where:{id:t.id}})).day).toBe('2026-10-29');expect((await db.assistantModelCall.findFirstOrThrow({where:{turnId:t.id}})).day).toBe('2026-10-30');
 });
 it('enforces the model-call count even when all reported calls are free',async()=>{
  let calls=0;const billing=createAssistantAccounting(db,{clock,fetcher:async()=>{calls++;return Response.json({usage:{cost:0}});}});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');for(let i=0;i<20;i++)await t.request(request());await expect(t.request(request())).rejects.toMatchObject({code:'ASSISTANT_TURN_LIMIT'});expect(calls).toBe(20);await t.finish('completed');
 });
 it('rate limits a new conversation after a completed turn',async()=>{
  const billing=createAssistantAccounting(db,{clock});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');await t.finish('completed');await expect(billing.begin(context(),'other','other','openai/gpt-6-luna')).rejects.toMatchObject({code:'ASSISTANT_RATE_LIMIT'});
 });

 it.each([402,429])('retains safe accounting on provider HTTP %i without storing its private error',async(status)=>{
  const billing=createAssistantAccounting(db,{clock,fetcher:async()=>Response.json({error:{message:'PRIVATE_PROVIDER_BILLING_DETAIL'}},{status})});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');await expect(t.request(request())).rejects.toMatchObject({code:'ASSISTANT_ACCOUNTING_UNCERTAIN'});await t.finish('failed');
  const row=await db.assistantModelCall.findFirstOrThrow({where:{turnId:t.id}});expect(row.httpStatus).toBe(status);expect(row.costUsd).toBeNull();expect(Number(row.heldUsd)).toBeGreaterThan(0);expect(row.failureCode).toBe('PROVIDER_HTTP_ERROR');expect(JSON.stringify(row)).not.toContain('PRIVATE_PROVIDER_BILLING_DETAIL');
 });
 it('classifies an aborted provider request as timeout and keeps its reservation',async()=>{
  const abort=new AbortController();const billing=createAssistantAccounting(db,{clock,fetcher:async()=>{abort.abort();throw new DOMException('PRIVATE_TIMEOUT','AbortError');}});const t=await billing.begin(context(),'c','r','openai/gpt-6-luna');await expect(t.request({...request(),signal:abort.signal})).rejects.toThrow();await t.finish('failed');
  const row=await db.assistantModelCall.findFirstOrThrow({where:{turnId:t.id}});expect(row.failureCode).toBe('PROVIDER_TIMEOUT');expect(row.costUsd).toBeNull();expect(Number(row.heldUsd)).toBeGreaterThan(0);
 });

});
