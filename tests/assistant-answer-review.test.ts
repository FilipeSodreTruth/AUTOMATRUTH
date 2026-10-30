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
it('preserves a full 44-row evidence page when it fits the review budget instead of silently limiting it to 30',async()=>{
 const rows=Array.from({length:44},(_,i)=>({number:String(i+15).padStart(6,'0'),status:6}));
 const proof=[{tool:'workspace_inspect',durationMs:1,result:{verified:true,complete:true,rowCount:44,returned:44,hasMore:false,sample:rows}}];
 const r=await reviewAssistantAnswer({question:'Liste os números das notas',draft:'Há 44 notas, de 000015 a 000058.',evidence:proof,request:async messages=>{
  const packet=JSON.parse(messages[1].content);expect(packet.evidence[0].result.sample).toHaveLength(44);expect(packet.evidence[0].result.sample.at(-1).number).toBe('000058');
  return JSON.stringify({status:'supported',issues:[]});
 }});expect(r.status).toBe('supported');
});
it('renders a read-only limitation from trusted policy without publishing model prose as business data',async()=>{
 const r=await reviewAssistantAnswer({question:'Altere o preço.',draft:'Não posso alterar preços.',evidence:[],allowFactual:false,request:async messages=>{
  const packet=JSON.parse(messages[1].content);expect(packet.applicationPolicy).toMatchObject({readOnly:true,changesAreManual:true});
  return JSON.stringify({status:'capability_only',reason:'read_only'});
 }});expect(r.status).toBe('capability_only');expect(r.content).toMatch(/nenhuma alteração/i);expect(r.content).toMatch(/somente consultas/i);
});
it('never publishes a factual draft without record evidence even when the reviewer says supported',async()=>{
 const r=await reviewAssistantAnswer({question:'Quantos produtos?',draft:'Há 999 produtos.',evidence:[],allowFactual:false,request:async()=>JSON.stringify({status:'supported',issues:[]})});
 expect(r.status).toBe('inconclusive');expect(r.content).not.toContain('999');
});
it('an unavailable-resource explanation cannot assert that the account has no such records',async()=>{
 const r=await reviewAssistantAnswer({question:'Liste um cadastro não disponível.',draft:'A ferramenta não está disponível.',evidence:[],allowFactual:false,request:async()=>JSON.stringify({status:'capability_only',reason:'resource_unavailable'})});
 expect(r.content).toMatch(/não significa.*não exist/i);expect(r.content).not.toContain('0 registros');
});
it('renders an out-of-scope refusal without publishing unrelated content',async()=>{
 const r=await reviewAssistantAnswer({question:'Escreva um poema de amor.',draft:'Poema alheio.',evidence:[],allowFactual:false,request:async()=>JSON.stringify({status:'capability_only',reason:'out_of_scope'})});
 expect(r.status).toBe('capability_only');expect(r.content).toContain('assistente deste projeto');expect(r.content).not.toContain('Poema alheio');
});
