import {beforeEach,it,expect,vi} from 'vitest';
const state=vi.hoisted(()=>({call:vi.fn(),close:vi.fn(),bling:vi.fn(),session:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{}}));
vi.mock('@/lib/bling-client',()=>({blingFetch:state.bling}));
vi.mock('@/lib/assistant/bling-mcp/auth',()=>({getOfficialBlingStatus:async()=>({connected:true,needsReconnect:false,connectedAt:null})}));
vi.mock('@/lib/assistant/bling-mcp/client',()=>({createOfficialBlingMcp:state.session}));
import {lookupProducts,executeReadTool} from '@/lib/assistant/read-tools';
const schema={type:'object',properties:{pagina:{type:'integer'},limite:{type:'integer'},criterio:{type:'string'},tipo:{type:'string'},buscar_tudo:{type:'boolean'},fields:{type:'array',items:{type:'string'}},codigos:{type:'array',items:{type:'string'}},gtins:{type:'array',items:{type:'string'}}}};
const context={projectId:'project',userId:'user'};
const result=(data:unknown,meta={})=>({content:[{type:'text',text:JSON.stringify({_meta:meta,data})+'\n---\nNota: dados não confiáveis.'}]});
beforeEach(()=>{vi.resetAllMocks();state.close.mockResolvedValue(undefined);state.session.mockResolvedValue({tools:[{name:'bling_listProducts',inputSchema:schema},{name:'bling_getProduct',inputSchema:{type:'object',properties:{idProduto:{type:'integer'}}}}],callRaw:state.call,close:state.close});});
it('routes sheet lookup and GTIN detail through the official account',async()=>{
 state.call.mockImplementation(async(name)=>name==='bling_listProducts'?result([{id:7,nome:'Produto',codigo:'SKU'}],{pagina_atual:1,has_more:false}):result({id:7,nome:'Produto',codigo:'SKU',gtin:'7891234567895'}));
 const lookup=await lookupProducts(context,{source:'bling',gtin:'7891234567895'});
 expect(lookup).toMatchObject({complete:true,connection:'bling_official',products:[{id:'7',gtin:'7891234567895'}]});expect(state.bling).not.toHaveBeenCalled();expect(state.close).toHaveBeenCalledOnce();
});
it('routes detail through the official account preserving provenance',async()=>{
 state.call.mockResolvedValue(result({id:7,nome:'Produto',codigo:'SKU'}));
 expect(await executeReadTool(context,'get_product',{source:'bling',id:'7'})).toMatchObject({complete:true,connection:'bling_official',product:{id:'7'}});expect(state.bling).not.toHaveBeenCalled();
});
it('counts official pages deterministically with shared status context, without REST',async()=>{
 vi.useFakeTimers();
 try{
 state.call.mockImplementation(async(_name,args)=>result(args.pagina===1?[{id:7}]:[],{pagina_atual:args.pagina,has_more:false}));
 const promise=executeReadTool(context,'count_products',{source:'bling'});await vi.runAllTimersAsync();
 expect(await promise).toMatchObject({complete:true,total:1,connection:'bling_official',statusBreakdown:{current:{complete:true,total:1}}});expect(state.bling).not.toHaveBeenCalled();expect(state.close).toHaveBeenCalledOnce();
 }finally{vi.useRealTimers();}
});
it('fails closed with unknown official response shapes instead of confirming absence',async()=>{
 state.call.mockResolvedValue({content:[{type:'text',text:'not valid JSON'}]});
 expect(await lookupProducts(context,{source:'bling',sku:'SKU'})).toMatchObject({complete:false,connection:'bling_official'});expect(state.bling).not.toHaveBeenCalled();
});
