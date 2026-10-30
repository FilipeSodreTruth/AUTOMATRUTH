import {it,expect,vi} from 'vitest';
import {createBoundedMcpFetch} from '@/lib/assistant/bling-mcp/bounded-fetch';
it('rejects oversized declared bodies and cancels reader',async()=>{
 const cancel=vi.fn(); const fetcher=vi.fn(async()=>new Response(new ReadableStream({cancel}),{headers:{'content-length':'101'}}));
 await expect(createBoundedMcpFetch(fetcher as typeof fetch,{maxBytes:100})('https://mcp.bling.com.br/mcp')).rejects.toThrow();
 expect(cancel).toHaveBeenCalled();
});
it('caps chunked JSON and SSE before SDK buffering',async()=>{
 for(const contentType of ['application/json','text/event-stream']){
  const cancel=vi.fn();const fetcher=vi.fn(async()=>new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array(60));c.enqueue(new Uint8Array(60));},cancel}),{headers:{'content-type':contentType}}));
  const response=await createBoundedMcpFetch(fetcher as typeof fetch,{maxBytes:100})('https://mcp.bling.com.br/mcp');
  await expect(response.text()).rejects.toThrow();expect(cancel).toHaveBeenCalled();
 }
});
it('terminates stalled streams after deadline',async()=>{
 const cancel=vi.fn();const fetcher=vi.fn(async()=>new Response(new ReadableStream({cancel})));
 const response=await createBoundedMcpFetch(fetcher as typeof fetch,{timeoutMs:15})('https://mcp.bling.com.br/mcp');
 await expect(response.text()).rejects.toThrow();expect(cancel).toHaveBeenCalled();
});
it('bounds cancellation of a stalled Request RPC stream before network',async()=>{
 const fetcher=vi.fn();const request=new Request('https://mcp.bling.com.br/mcp',{method:'POST',body:new ReadableStream(),duplex:'half'} as RequestInit);
 await expect(createBoundedMcpFetch(fetcher,{timeoutMs:15})(request)).rejects.toThrow();expect(fetcher).not.toHaveBeenCalled();
});
