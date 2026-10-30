import {it,expect,vi} from 'vitest';
import {createBoundedMcpFetch} from '@/lib/assistant/bling-mcp/bounded-fetch';
const endpoint='https://mcp.bling.com.br/mcp';
const schemas=new Map([['listProducts',{type:'object',properties:{pagina:{type:'integer'},nome:{type:'string'}},additionalProperties:true}]]);
it('blocks writes, batches, unknown RPCs and undeclared routing arguments before fetch',async()=>{
 const fetcher=vi.fn();const guarded=createBoundedMcpFetch(fetcher,{schemas});
 for(const body of [
 {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'deleteProduct',arguments:{}}},
 {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'listProducts',arguments:{method:'DELETE'}}},
 {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'listProducts',arguments:{pagina:'1'}}},
 {jsonrpc:'2.0',id:1,method:'resources/read',params:{}},[],
 ]) {
 const init={method:'POST',body:JSON.stringify(body)};
 await expect(guarded(endpoint,init)).rejects.toThrow();
 await expect(guarded(new Request(endpoint,init))).rejects.toThrow();
 }
 expect(fetcher).not.toHaveBeenCalled();
});
it('only permits fixed endpoint and GET/POST',async()=>{
 const fetcher=vi.fn();const guarded=createBoundedMcpFetch(fetcher,{schemas});
 for(const url of ['https://evil.test/mcp',endpoint+'?method=delete',endpoint+'/delete']) await expect(guarded(url)).rejects.toThrow();
 await expect(guarded(endpoint,{method:'DELETE'})).rejects.toThrow();expect(fetcher).not.toHaveBeenCalled();
});
it('permits schema validated known read operations',async()=>{
 const fetcher=vi.fn(async()=>new Response('{}'));const guarded=createBoundedMcpFetch(fetcher as typeof fetch,{schemas});
 const response=await guarded(endpoint,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'listProducts',arguments:{pagina:1}}})});
 await response.text();expect(fetcher).toHaveBeenCalledOnce();
});
