import {expect,it} from 'vitest';
import {billingDay, reserveForRequest, parseProviderAccounting} from '@/lib/assistant/spend-policy';
it.each([
 ['2026-10-30T02:59:59Z','2026-10-29'],['2026-10-30T03:00:00Z','2026-10-30'],
])('uses the calendar day in Brasília: %s', (iso,want)=>expect(billingDay(new Date(iso))).toBe(want));
it('reserves for the whole textual request and bounded output, not a token average',()=>{
 const request={model:'openai/gpt-6-luna',messages:[{role:'user',content:'á'.repeat(1000)}],max_tokens:1600};
 const result=reserveForRequest(request);
 expect(result.reservedUsd).toBeGreaterThan(0.001);
 expect(result.body.provider.max_price).toEqual({prompt:0.2,completion:0.75,request:0});
 expect(result.body.max_tokens).toBe(1600);
});
it.each([
 {model:'openai/gpt-6-luna',messages:[],max_tokens:6401},
 {model:'openai/gpt-6-luna',messages:[{content:'x'.repeat(200000)}],max_tokens:1600},
 {model:'openai/gpt-6-luna:online',messages:[],max_tokens:1600},
 {model:'openai/gpt-6-luna',messages:[],max_tokens:1600,plugins:[{id:'web'}]},
])('rejects an unbounded or unapproved paid request',request=>expect(()=>reserveForRequest(request)).toThrow());
it('accepts reported zero cost but never invents a cost when usage is absent',()=>{
 expect(parseProviderAccounting({usage:{cost:0,prompt_tokens:4,completion_tokens:2}}).costUsd).toBe(0);
 expect(parseProviderAccounting({usage:{prompt_tokens:4}}).costUsd).toBeNull();
 for(const cost of [-1,NaN,Infinity,'0.1']) expect(parseProviderAccounting({usage:{cost}}).costUsd).toBeNull();
});
it('retains only typed billing metadata, with no prompt or provider error body',()=>{
 const result=parseProviderAccounting({id:'gen-123',model:'openai/gpt-6-luna',provider:'OpenAI',messages:'private',usage:{cost:0.002,prompt_tokens:5,completion_tokens:3,completion_tokens_details:{reasoning_tokens:1},prompt_tokens_details:{cached_tokens:2}},error:{message:'secret'}});
 expect(result).toEqual({generationId:'gen-123',returnedModel:'openai/gpt-6-luna',provider:'OpenAI',costUsd:0.002,promptTokens:5,completionTokens:3,reasoningTokens:1,cachedTokens:2});
});
