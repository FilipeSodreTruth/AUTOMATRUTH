import {z} from 'zod';
export const DEFAULT_ASSISTANT_POLICY={dailyMessagesPerUser:100,dailyProjectUsd:5,maxTurnUsd:0.25,minIntervalSeconds:5,maxConcurrentTurns:3,paused:false};
export const policySchema=z.object({
 dailyMessagesPerUser:z.number().int().min(1).max(10000),dailyProjectUsd:z.number().min(0.01).max(10000),
 maxTurnUsd:z.number().min(0.01).max(10),minIntervalSeconds:z.number().int().min(1).max(3600),
 maxConcurrentTurns:z.number().int().min(1).max(20),paused:z.boolean(),
}).strict().refine(v=>v.maxTurnUsd<=v.dailyProjectUsd,{message:'O teto por resposta não pode superar o teto diário.'});
export type AssistantPolicy=z.infer<typeof policySchema>;
export type ModelRequest={stage:'generation'|'review';body:Record<string,unknown>;signal:AbortSignal};
export function billingDay(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}
export function roundUsd(value:number){return Math.ceil(value*1e9-1e-9)/1e9;}
// Luna text-only, no paid server tools/plugins. Conservative reservation, not a bill.
export function reserveForRequest<T extends Record<string,unknown>>(body:T){
 if(body.model!=='openai/gpt-6-luna'||!Number.isInteger(body.max_tokens)||Number(body.max_tokens)<1||Number(body.max_tokens)>6400||body.plugins||body.models||body.route||body.modalities||body.audio||body.web_search_options)throw Error('Solicitação de IA não permitida pela política de custo.');
 if(!Array.isArray(body.messages)||body.messages.some(m=>!m||typeof m!=='object'||(m.content!=null&&typeof m.content!=='string')))throw Error('Somente mensagens textuais são permitidas.');
 const bytes=Buffer.byteLength(JSON.stringify(body),'utf8');
 if(bytes>192000)throw Error('Limite de contexto da consulta atingido.');
 // All JSON bytes (including tool schemas/signatures), doubled, plus protocol margin.
 const reservedUsd=roundUsd(((bytes*2+16384)*0.2+Number(body.max_tokens)*0.75)/1e6);
 return {reservedUsd,body:{...body,provider:{max_price:{prompt:0.2,completion:0.75,request:0}}}};
}
function count(value:unknown){return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=2147483647?value:null;}
function text(value:unknown){return typeof value==='string'&&value.length<=160&&/^[a-zA-Z0-9][a-zA-Z0-9_./: -]*$/.test(value)&&!/(?:sk-|bearer|secret|password)/i.test(value)?value:null;}
export function parseProviderAccounting(value:any){
 const usage=value?.usage;
 return {generationId:text(value?.id),returnedModel:text(value?.model),provider:text(value?.provider),
 costUsd:typeof usage?.cost==='number'&&Number.isFinite(usage.cost)&&usage.cost>=0&&usage.cost<=1000000?usage.cost:null,
 promptTokens:count(usage?.prompt_tokens),completionTokens:count(usage?.completion_tokens),reasoningTokens:count(usage?.completion_tokens_details?.reasoning_tokens),cachedTokens:count(usage?.prompt_tokens_details?.cached_tokens)};
}
