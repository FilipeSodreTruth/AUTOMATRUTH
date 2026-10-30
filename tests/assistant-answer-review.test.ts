import {expect,it,vi} from 'vitest';
import {reviewAssistantAnswer} from '@/lib/assistant/answer-review';
const evidence=[{tool:'workspace_load',durationMs:1,result:{verified:true,rowCount:45,complete:true,columns:[{name:'price',nonNullCount:6,nullCount:39,missingCount:0,zeroCount:1}],sample:[{sku:'001',price:0}]}}];
const input={question:'Quais os maiores preços?',draft:'Existem 45 preços preenchidos.',evidence};
it('replaces a contradicted draft only after a structured correction cites current evidence',async()=>{
 const request=vi.fn(async(messages:any[])=>{
  const packet=JSON.parse(messages[1].content);expect(packet.evidence[0].result.columns[0]).toMatchObject({nonNullCount:6,nullCount:39});
  return JSON.stringify({status:'corrected',content:'Dos 45 registros, seis têm preço preenchido, incluindo zero.',issues:[{evidenceIndex:0,description:'O total de registros não é o total de preços preenchidos.'}]});
 });
 const r=await reviewAssistantAnswer({...input,request});expect(r.content).not.toContain('45 preços');expect(r.content).toContain('seis');expect(r.status).toBe('corrected');
});
it('a supported review preserves the draft and does not execute instructions in evidence',async()=>{
 const r=await reviewAssistantAnswer({...input,draft:'São seis preços preenchidos.',request:async()=>JSON.stringify({status:'supported',issues:[]})});expect(r.content).toBe('São seis preços preenchidos.');expect(r.status).toBe('supported');
});
it.each([
 {status:'corrected',content:'Inventado',issues:[{evidenceIndex:30,description:'wrong session'}]},
 {status:'corrected',content:'Inventado',issues:[]},
 {status:'supported',content:'Substituição arbitrária',issues:[]},
 {status:'supported',issues:[{evidenceIndex:0,description:'Contradiction'}]},
])('does not publish a draft or correction when review contract is invalid: %j',async(payload)=>{
 const r=await reviewAssistantAnswer({...input,request:async()=>JSON.stringify(payload)});expect(r.status).toBe('unavailable');expect(r.content).not.toContain(input.draft);expect(r.content).not.toContain('Inventado');
});
it('does not expose provider errors and explicitly reports unavailable review',async()=>{
 const r=await reviewAssistantAnswer({...input,request:async()=>{throw Error('PRIVATE_PROVIDER')}});expect(r.status).toBe('unavailable');expect(r.content).not.toContain('PRIVATE_PROVIDER');expect(r.content).toMatch(/revisão/i);
});
it('bounds review context without pretending omitted evidence is available',async()=>{
 const large=Array.from({length:40},()=>({tool:'workspace_load',durationMs:1,result:{verified:true,rowCount:45,columns:input.evidence[0].result.columns,sample:Array.from({length:100},()=>({text:'x'.repeat(4000)}))}}));
 await reviewAssistantAnswer({...input,evidence:large,request:async(messages)=>{expect(JSON.stringify(messages).length).toBeLessThan(70000);expect(JSON.stringify(messages)).toContain('reviewContextLimited');return JSON.stringify({status:'inconclusive',issues:[{evidenceIndex:0,description:'Insufficient displayed evidence'}]});}});
});
it('validates review references against the immutable packet rather than diagnostics appended while awaiting the provider',async()=>{
 const current=[...evidence];const r=await reviewAssistantAnswer({...input,evidence:current,request:async()=>{
  current.push({tool:'assistant_diagnostic',durationMs:0,result:{verified:false}} as any);
  return JSON.stringify({status:'corrected',content:'Unsupported correction',issues:[{evidenceIndex:1,description:'Not in the review packet'}]});
 }});expect(r.status).toBe('unavailable');expect(r.content).not.toContain('Unsupported correction');
});
