import {beforeEach,expect,it,vi} from 'vitest';
const s=vi.hoisted(()=>({collect:vi.fn()}));
vi.mock('@/lib/assistant/investigation/sources',()=>({describeSources:async()=>({resources:['products','orders']}),collectRecords:s.collect}));
vi.mock('@/lib/assistant/bling-readonly/auth',()=>({getReadonlyBlingStatus:async()=>({configured:false})}));
vi.mock('@/lib/assistant/bling-mcp/client',()=>({createOfficialBlingMcp:async()=>null}));
vi.mock('@/lib/assistant/access',()=>({requireAssistantAccess:async()=>({context:{userId:'u',projectId:'p'}})}));
vi.mock('@/lib/assistant/read-tools',()=>({READ_TOOL_DEFINITIONS:[],executeReadTool:vi.fn()}));
import {runAssistantTurn} from '@/lib/assistant/agent';
const answer=(message:unknown)=>new Response(JSON.stringify({choices:[{message}]}));
beforeEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();process.env.AI_API_KEY='fake-runner-key'});
it('investigates an unfamiliar median-by-product workflow with discovery, recovery and eleven analysis steps',async()=>{
 s.collect.mockImplementation(async(_context,input)=>({rows:input.resource==='products'?[{sku:' A ',name:'Alpha'},{sku:'B',name:'Beta'}]:[{sku:'A',amount:10},{sku:'A',amount:30},{sku:'B',amount:2}],complete:true,scope:input.resource,sources:[{source:input.source,resource:input.resource,checkedAt:'2026-10-30T00:00:00Z',filters:{}}],warnings:[]}));
 let step=0;const ids:Record<string,string>={};let recovery:any;let finalSample:any;
 const provider=vi.fn(async(_url,init)=>{
  const body=JSON.parse(init.body);const last=body.messages.at(-1);
  if(last.role==='tool'){
   const data=JSON.parse(last.content);
   if(step===2)ids.products=data.datasetId;
   if(step===3)recovery=data;
   if(step===4)ids.normalized=data.datasetId;
   if(step===6)ids.orders=data.datasetId;
   if(step===7)ids.grouped=data.datasetId;
   if(step===9)ids.joined=data.datasetId;
   if(step===10)ids.filtered=data.datasetId;
   if(step===11)finalSample=data.sample;
  }
  const steps:[string,unknown][]=[
   ['workspace_describe',{}],
   ['workspace_load',{source:'local',resource:'products'}],
   ['workspace_transform',{datasetId:ids.products,operations:[{op:'executeSql',sql:'SELECT secret FROM private'}]}],
   ['workspace_transform',{datasetId:ids.products,operations:[{op:'derive',field:'sku',as:'sku',fn:'trim'}]}],
   ['workspace_inspect',{datasetId:ids.normalized}],
   ['workspace_load',{source:'bling',resource:'orders'}],
   ['workspace_transform',{datasetId:ids.orders,operations:[{op:'group',by:['sku'],aggregates:[{as:'median',fn:'median',field:'amount'}]}]}],
   ['workspace_inspect',{datasetId:ids.grouped}],
   ['workspace_transform',{datasetId:ids.normalized,operations:[{op:'join',datasetId:ids.grouped,kind:'inner',left:'sku',right:'sku',prefix:'orders_'}]}],
   ['workspace_transform',{datasetId:ids.joined,operations:[{op:'filter',field:'orders_median',operator:'gt',value:5},{op:'sort',by:[{field:'orders_median',direction:'desc'}]}]}],
   ['workspace_inspect',{datasetId:ids.filtered}],
  ];
  if(step>=steps.length)return answer({content:'Alpha apresenta mediana de 20 no recorte de pedidos consultado.'});
  const [name,args]=steps[step++];return answer({tool_calls:[{id:String(step),function:{name,arguments:JSON.stringify(args)}}]});
 });
 stubProvider(provider);
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Quais itens locais têm mediana de valor em pedidos acima de cinco?'}]);
 expect(result.evidence.filter(e=>e.tool!=="assistant_review")).toHaveLength(11);
 expect(recovery).toMatchObject({code:expect.any(String),hint:expect.any(String)});
 expect(JSON.stringify(recovery)).not.toContain('SELECT secret');
 expect(finalSample).toEqual([{sku:'A',name:'Alpha',orders_sku:'A',orders_median:20}]);
 expect(result.content).toContain('mediana de 20');
 expect(s.collect).toHaveBeenCalledTimes(2);
});
it('discovery alone cannot substantiate product claims',async()=>{
 const provider=vi.fn().mockResolvedValueOnce(answer({tool_calls:[{id:'d',function:{name:'workspace_describe',arguments:'{}'}}]})).mockResolvedValueOnce(answer({content:'Existem 99 produtos.'}));
 stubProvider(provider);
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Quantos produtos?'}]);
 expect(result.content).not.toContain('99');expect(result.content).toMatch(/não foi possível verificar/i);
});
it('recovers by loading a real table with minimal arguments before enriching its returned IDs',async()=>{
 s.collect.mockImplementation(async(_context,input)=>({rows:input.mode==='details'?[{id:'49',total:200}]:[{id:'49',date:'2026-10-30'}],complete:true,scope:'sales_orders',sources:[{source:'bling',resource:'sales_orders',checkedAt:'2026-10-30T00:00:00Z',filters:{}}],warnings:[]}));
 let step=0,datasetId:string|undefined,enrichedId:string|undefined;
 const provider=vi.fn(async(_url,init)=>{
  const body=JSON.parse(init.body),last=body.messages.at(-1);
  if(last.role==='tool'){
   const result=JSON.parse(last.content);
   if(step===2)datasetId=result.datasetId;
   if(step===3)enrichedId=result.datasetId;
  }
  const steps:[string,unknown][]=[
   ['workspace_load',{source:'bling',resource:'sales_orders',mode:'list',idsFrom:{datasetId:'x',field:'id'}}],
   ['workspace_load',{source:'bling',resource:'sales_orders'}],
   ['workspace_enrich',{datasetId,idField:'id',resource:'sales_orders',fields:['id','total']}],
   ['workspace_inspect',{datasetId:enrichedId}],
  ];
  if(step>=steps.length)return answer({content:'O pedido consultado tem total 200.'});
  const [name,args]=steps[step++];return answer({tool_calls:[{id:String(step),function:{name,arguments:JSON.stringify(args)}}]});
 });
 stubProvider(provider);
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Confira valores dos pedidos do recorte'}]);
 expect(result.evidence[0].result).toMatchObject({code:expect.any(String),hint:expect.any(String)});
 expect(result.evidence[1].arguments).toEqual({source:'bling',resource:'sales_orders'});
 expect(result.evidence[2].arguments).toMatchObject({datasetId,idField:'id',resource:'sales_orders',fields:['id','total']});
 expect(datasetId).toBeTruthy();expect(datasetId).not.toBe('x');
 expect(s.collect).toHaveBeenCalledTimes(2);
 expect(s.collect.mock.calls[1][1]).toMatchObject({source:'bling',resource:'sales_orders',mode:'details',ids:['49']});
 expect(result.evidence[3].result).toMatchObject({verified:true,sample:[{id:'49',total:200}]});
 expect(result.content).toContain('total 200');
});

function stubProvider(provider:any){
 vi.stubGlobal('fetch',async(url:any,init:any)=>{
  if(JSON.parse(init.body).response_format)return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({status:'supported',issues:[]})}}]}));
  return provider(url,init);
 });
}
it('reviews final prose against source coverage and publishes a supported correction with an audit record',async()=>{
 s.collect.mockResolvedValue({rows:[{sku:'001',price:0},{sku:'002',price:10},{sku:'003',price:null}],complete:true,scope:'local products',sources:[{source:'local',resource:'products',checkedAt:'2026-10-30T00:00:00Z',filters:{}}],warnings:[]});
 const provider=vi.fn(async(_url,init)=>{const body=JSON.parse(init.body);
  if(body.response_format){const packet=JSON.parse(body.messages[1].content);expect(packet.evidence[0].result.columns.find((c:any)=>c.name==='price')).toMatchObject({nonNullCount:2,nullCount:1,zeroCount:1});return answer({content:JSON.stringify({status:'corrected',content:'Dos três registros, dois têm preço preenchido, incluindo zero.',issues:[{evidenceIndex:0,description:'Confundiu registros com preços preenchidos.'}]})});}
  if(body.messages.at(-1).role==='tool')return answer({content:'Os três registros têm preço preenchido.'});
  return answer({tool_calls:[{id:'load',function:{name:'workspace_load',arguments:JSON.stringify({source:'local',resource:'products'})}}]});
 });vi.stubGlobal('fetch',provider);
 const result=await runAssistantTurn({projectId:'p',userId:'u'},[{role:'user',content:'Quantos preços estão preenchidos?'}]);
 expect(result.content).toContain('dois');expect(result.content).not.toContain('três registros têm');
 expect(result.evidence).toEqual(expect.arrayContaining([expect.objectContaining({tool:'assistant_review',result:expect.objectContaining({verified:false,status:'corrected'})})]));
});
it('retries a truncated review with a bounded larger budget and never publishes its incomplete output',async()=>{
 s.collect.mockResolvedValue({rows:[{sku:'001',price:0}],complete:true,scope:'local products',sources:[{source:'local',resource:'products',checkedAt:'now',filters:{}}],warnings:[]});
 let reviewCalls=0;const budgets:number[]=[];
 vi.stubGlobal('fetch',vi.fn(async(_url,init)=>{
  const body=JSON.parse(init.body);
  if(body.response_format){budgets.push(body.max_tokens);if(++reviewCalls===1)return new Response(JSON.stringify({choices:[{finish_reason:'length',message:{content:'TRUNCATED_REVIEW'}}]}));return answer({content:JSON.stringify({status:'supported',issues:[]})});}
  return body.messages.at(-1).role==='tool'?answer({content:'O SKU 001 tem preço zero.'}):answer({tool_calls:[{id:'load',function:{name:'workspace_load',arguments:JSON.stringify({source:'local',resource:'products'})}}]});
 }));
 const r=await runAssistantTurn({projectId:'p',userId:'u'},[{role:'user',content:'Consulte o preço'}]);
 expect(r.content).toBe('O SKU 001 tem preço zero.');expect(reviewCalls).toBe(2);expect(budgets[1]).toBeGreaterThan(budgets[0]);expect(JSON.stringify(r)).not.toContain('TRUNCATED_REVIEW');
});
it('can explain a read-only restriction without reading product records and without weakening the factual guard',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(_url,init)=>{
  const b=JSON.parse(init.body);
  return answer({content:b.response_format?JSON.stringify({status:'capability_only',reason:'read_only'}):'Não posso alterar produtos.'});
 }));
 const r=await runAssistantTurn({projectId:'p',userId:'u'},[{role:'user',content:'Altere um produto.'}]);
 expect(r.content).toMatch(/nenhuma alteração/i);expect(r.evidence.some(e=>e.tool==='assistant_review'&&(e.result as any).status==='capability_only')).toBe(true);
});
