import {beforeEach,it,expect,vi} from 'vitest';
const state=vi.hoisted(()=>({fetch:vi.fn(),legacy:vi.fn(),access:vi.fn(),status:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{}}));
vi.mock('@/lib/bling-client',()=>({blingFetch:state.legacy}));
vi.mock('@/lib/assistant/bling-mcp/auth',()=>({getOfficialBlingStatus:state.legacy}));
vi.mock('@/lib/assistant/bling-mcp/client',()=>({createOfficialBlingMcp:state.legacy}));
vi.mock('@/lib/assistant/bling-readonly/auth',()=>({getReadonlyBlingStatus:state.status,getReadonlyBlingAccess:state.access}));
import {lookupProducts,executeReadTool} from '@/lib/assistant/read-tools';
const context={projectId:'project',userId:'user'};
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal('fetch',state.fetch);state.status.mockResolvedValue({configured:true,connected:true,grantedScopes:['98309']});state.access.mockResolvedValue('own-token');});
it('uses own account for sheet lookup and details',async()=>{state.fetch.mockImplementation(async()=>new Response(JSON.stringify({data:[{id:7,nome:'Produto',codigo:'SKU',gtin:'7891234567895'}]})));expect(await lookupProducts(context,{source:'bling',sku:'SKU'})).toMatchObject({connection:'bling_readonly',complete:true,products:[{id:'7'}]});expect(state.legacy).not.toHaveBeenCalled();});
it('never falls back when configured own account is disconnected',async()=>{state.status.mockResolvedValue({configured:true,connected:false,grantedScopes:[]});expect(await lookupProducts(context,{source:'bling',sku:'SKU'})).toMatchObject({connection:'bling_readonly',complete:false});expect(await executeReadTool(context,'get_product',{source:'bling',id:'7'})).toMatchObject({connection:'bling_readonly',complete:false});expect(state.legacy).not.toHaveBeenCalled();expect(state.fetch).not.toHaveBeenCalled();});
it('preserves measured current 44 excluded 6 and all 50',async()=>{vi.useFakeTimers();try{state.fetch.mockImplementation(async(url:URL)=>{const page=url.searchParams.get('pagina');const criterion=url.searchParams.get('criterio');const ids=criterion==='1'?Array.from({length:44},(_,i)=>i+1):criterion==='4'?Array.from({length:6},(_,i)=>i+45):Array.from({length:50},(_,i)=>i+1);return new Response(JSON.stringify({data:page==='1'?ids.map(id=>({id})):[]}));});const pending=executeReadTool(context,'count_products',{source:'bling'});await vi.runAllTimersAsync();expect(await pending).toMatchObject({connection:'bling_readonly',total:44,complete:true,statusBreakdown:{current:{total:44},excluded:{total:6},all:{total:50}},reconciliation:{consistent:true}});expect(state.legacy).not.toHaveBeenCalled();}finally{vi.useRealTimers();}});
it('carries the all-state search scope even when an exact SKU has no matches',async()=>{
 state.fetch.mockImplementation(async()=>new Response(JSON.stringify({data:[]})));
 const r=await executeReadTool(context,'search_products',{source:'bling',sku:'MISSING-001'});
 expect(r).toMatchObject({complete:true,products:[],scope:expect.stringContaining('incluindo excluídos')});
 const url=new URL(String(state.fetch.mock.calls[0][0]));expect(url.searchParams.get('criterio')).toBe('5');expect(url.searchParams.get('tipo')).toBe('T');
});
