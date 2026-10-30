import { assertReadOnlyRequest, type ReadSchema } from './firewall';
// Bound bytes before the SDK parses JSON/SSE; a post-parse truncation is insufficient.
export function createBoundedMcpFetch(fetcher:typeof fetch = fetch, options:{maxBytes?:number;timeoutMs?:number;schemas?:Map<string,ReadSchema>}={}) : typeof fetch {
 const maxBytes=options.maxBytes??512000, timeoutMs=options.timeoutMs??15000;
 return async(input,init)=>{
  const abort=new AbortController();
  const upstream=init?.signal ?? (input instanceof Request ? input.signal : undefined);
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  let controller:ReadableStreamDefaultController<Uint8Array>|undefined;
  let finished=false;
  const cleanup=()=>{clearTimeout(timer);upstream?.removeEventListener('abort',cancel);};
  const cancel=()=>{if(finished)return;finished=true;abort.abort();void reader?.cancel().catch(()=>{});controller?.error(new Error('Resposta MCP cancelada ou excedeu o limite.'));cleanup();};
  const timer=setTimeout(cancel,timeoutMs);
  upstream?.addEventListener('abort',cancel,{once:true});
  if(upstream?.aborted)cancel();
  try {
   await assertReadOnlyRequest(input,init,options.schemas??new Map(),abort.signal);
   if(abort.signal.aborted)throw new Error("cancelled");
   const response=await fetcher(input,{...init,signal:abort.signal,redirect:'error'});
   if(finished){await response.body?.cancel();throw new Error('cancelled');}
   const length=response.headers.get('content-length');
   if(length!==null && (!/^\d+$/.test(length)||Number(length)>maxBytes)){await response.body?.cancel();throw new Error('Resposta MCP excedeu o limite.');}
   if(!response.body){finished=true;cleanup();return response;}
   reader=response.body.getReader();let received=0;
   const body=new ReadableStream<Uint8Array>({
    start(c){controller=c;},
    async pull(c){
     try {const chunk=await reader!.read();if(finished)return;
      if(chunk.done){finished=true;cleanup();c.close();return;}
      received+=chunk.value.byteLength;
      if(received>maxBytes){cancel();return;}
      c.enqueue(chunk.value);
     }catch{cancel();}
    },cancel(){cancel();},
   });
   return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
  }catch {cancel();throw new Error('Resposta MCP indisponível ou excedeu o limite.');}
 };
}
