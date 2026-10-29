/** Read the OAuth response under a byte budget before decoding or parsing JSON. */
export async function readOAuthJson(response: Response, signal: AbortSignal): Promise<unknown> {
 const limit=32768;
 if(Number(response.headers.get('content-length'))>limit) {
  await response.body?.cancel();
  throw new Error('Resposta OAuth excede o limite.');
 }
 if(!response.body) throw new Error('Resposta OAuth vazia.');
 const reader=response.body.getReader();
 const chunks:Uint8Array[]=[];
 let size=0;
 const abort=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',abort,{once:true});
 try {
  signal.throwIfAborted();
  while(true) {
   const {done,value}=await reader.read();
   signal.throwIfAborted();
   if(done) break;
   size+=value.byteLength;
   if(size>limit) { await reader.cancel(); throw new Error('Resposta OAuth excede o limite.'); }
   chunks.push(value);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks) {bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 } finally {signal.removeEventListener('abort',abort);reader.releaseLock();}
}
