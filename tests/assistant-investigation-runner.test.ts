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
 vi.stubGlobal('fetch',provider);
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Quais itens locais têm mediana de valor em pedidos acima de cinco?'}]);
 expect(result.evidence).toHaveLength(11);
 expect(recovery).toMatchObject({code:expect.any(String),hint:expect.any(String)});
 expect(JSON.stringify(recovery)).not.toContain('SELECT secret');
 expect(finalSample).toEqual([{sku:'A',name:'Alpha',orders_sku:'A',orders_median:20}]);
 expect(result.content).toContain('mediana de 20');
 expect(s.collect).toHaveBeenCalledTimes(2);
});
it('discovery alone cannot substantiate product claims',async()=>{
 const provider=vi.fn().mockResolvedValueOnce(answer({tool_calls:[{id:'d',function:{name:'workspace_describe',arguments:'{}'}}]})).mockResolvedValueOnce(answer({content:'Existem 99 produtos.'}));
 vi.stubGlobal('fetch',provider);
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
 vi.stubGlobal('fetch',provider);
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
