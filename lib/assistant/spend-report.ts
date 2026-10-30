import { prisma } from '@/lib/prisma';
import { billingDay, DEFAULT_ASSISTANT_POLICY } from './spend-policy';

/** All totals aggregate the complete billing day; recent calls are only a detail sample. */
export async function getAssistantSpendReport(day = billingDay()) {
  const where = { day };
  const sums = { costUsd: true, heldUsd: true } as const;
  const [total, projects, users, models, turns, snapshots, calls, recentTurns, policies, projectOptions, activation] = await Promise.all([
    prisma.assistantModelCall.aggregate({where, _sum:sums, _count:true}),
    prisma.assistantModelCall.groupBy({by:['projectId'],where,_sum:sums,_count:true}),
    prisma.assistantModelCall.groupBy({by:['userId'],where,_sum:sums,_count:true}),
    prisma.assistantModelCall.groupBy({by:['requestedModel'],where,_sum:sums,_count:true}),
    prisma.assistantTurnLog.groupBy({by:['userId','projectId'],where,_count:true}),
    prisma.assistantTurnLog.groupBy({by:['projectId','projectName','userId','userName','userEmail'],where:{OR:[{day},{calls:{some:{day}}}]}}),
    prisma.assistantModelCall.findMany({where,orderBy:{startedAt:'desc'},take:100,select:{id:true,stage:true,requestedModel:true,returnedModel:true,generationId:true,provider:true,state:true,reservedUsd:true,costUsd:true,heldUsd:true,promptTokens:true,completionTokens:true,reasoningTokens:true,cachedTokens:true,httpStatus:true,failureCode:true,startedAt:true,finishedAt:true,durationMs:true,turn:{select:{projectId:true,projectName:true,userId:true,userName:true,userEmail:true,conversationId:true,requestId:true}}}}),
    prisma.assistantTurnLog.findMany({where,orderBy:{startedAt:'desc'},take:100,select:{id:true,projectId:true,projectName:true,userId:true,userName:true,userEmail:true,model:true,state:true,failureCode:true,startedAt:true,finishedAt:true,durationMs:true}}),
    prisma.assistantBudgetPolicy.findMany(),
    prisma.project.findMany({select:{id:true,name:true},orderBy:{name:'asc'}}),
    prisma.assistantTurnLog.aggregate({_min:{startedAt:true}}),
  ]);
  const amounts = (row: { _sum: {costUsd: unknown;heldUsd:unknown};_count:number }) => ({costUsd:Number(row._sum.costUsd??0),heldUsd:Number(row._sum.heldUsd??0),calls:row._count});
  const globalRow=policies.find(p=>p.id==='default');
  const plainPolicy=(p:typeof policies[number])=>({dailyMessagesPerUser:p.dailyMessagesPerUser,dailyProjectUsd:Number(p.dailyProjectUsd),maxTurnUsd:Number(p.maxTurnUsd),minIntervalSeconds:p.minIntervalSeconds,maxConcurrentTurns:p.maxConcurrentTurns,paused:p.paused});
  return {
    day, since:activation._min.startedAt?.toISOString()??null,total:{...amounts(total),turns:turns.reduce((n,r)=>n+r._count,0)},
    projects:[...new Set([...projects.map(r=>r.projectId),...turns.map(r=>r.projectId)])].map(id=>{const row=projects.find(r=>r.projectId===id);return {...(row?amounts(row):{costUsd:0,heldUsd:0,calls:0}),id,name:snapshots.find(s=>s.projectId===id)?.projectName??id,turns:turns.filter(t=>t.projectId===id).reduce((n,t)=>n+t._count,0)};}),
    users:[...new Set([...users.map(r=>r.userId),...turns.map(r=>r.userId)])].map(id=>{const row=users.find(r=>r.userId===id),s=snapshots.find(s=>s.userId===id);return {...(row?amounts(row):{costUsd:0,heldUsd:0,calls:0}),id,name:s?.userName||s?.userEmail||id,turns:turns.filter(t=>t.userId===id).reduce((n,t)=>n+t._count,0)};}),
    recentTurns:recentTurns.map(t=>({...t,startedAt:t.startedAt.toISOString(),finishedAt:t.finishedAt?.toISOString()??null})),
    models:models.map(r=>({...amounts(r),id:r.requestedModel,name:r.requestedModel})),
    calls:calls.map(c=>({...c,costUsd:c.costUsd===null?null:Number(c.costUsd),heldUsd:Number(c.heldUsd),reservedUsd:Number(c.reservedUsd),startedAt:c.startedAt.toISOString(),finishedAt:c.finishedAt?.toISOString()??null})),
    globalPolicy:globalRow?plainPolicy(globalRow):DEFAULT_ASSISTANT_POLICY,
    projectPolicies:policies.filter(p=>p.id.startsWith('project:')).map(p=>({projectId:p.id.slice(8),policy:plainPolicy(p)})),projectOptions,
  };
}
export type AssistantSpendReport = Awaited<ReturnType<typeof getAssistantSpendReport>>;
