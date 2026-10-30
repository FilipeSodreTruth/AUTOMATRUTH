import {getReadonlyBlingAccess} from './auth';
import type {AssistantContext} from '../access';
export class ReadonlyHttpError extends Error {constructor(readonly status:number,readonly retryAfterMs=0){super('Consulta indisponível.');}}
export type ReadonlyOptions={signal?:AbortSignal;fetcher?:typeof fetch;maxBytes?:number;pinnedToken?:string};
// The caller receives only a validated route assembled by the tool registry.
export async function readBlingJson(context:AssistantContext,path:string,query:Record<string,unknown>,options:ReadonlyOptions={}){
 if(!/^(?:\/(?:produtos|produtos\/variacoes|estoques\/saldos|contatos|pedidos\/(?:vendas|compras)|propostas-comerciais|nfe|nfse|contas\/(?:pagar|receber)|categorias\/(?:produtos|receitas-despesas)|contas-contabeis|borderos|caixas)(?:\/[1-9]\d{0,29})?|\/empresas\/me\/dados-basicos)$/.test(path))throw new Error('Rota inválida.');
 const signal=AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(15000)]);signal.throwIfAborted();
 const token=options.pinnedToken??await getReadonlyBlingAccess(context,{signal});signal.throwIfAborted();if(!token)throw new Error('Conexão indisponível.');
 const url=new URL(`https://api.bling.com.br/Api/v3${path}`);
 for(const [key,value] of Object.entries(query))if(value!==undefined){const encodedKey=Array.isArray(value)&&['codigos','gtins','idsProdutos'].includes(key)?`${key}[]`:key;for(const item of Array.isArray(value)?value:[value])url.searchParams.append(encodedKey,String(item));}
 const response=await (options.fetcher??fetch)(url,{method:'GET',headers:{Authorization:`Bearer ${token}`,Accept:'application/json'},redirect:'error',signal});
 const max=options.maxBytes??512000;const length=response.headers.get('content-length');
 if(!response.ok){const retry=response.headers.get('retry-after');await response.body?.cancel();throw new ReadonlyHttpError(response.status,retry&&/^\d+$/.test(retry)?Math.min(Number(retry)*1000,5000):0);}
 if(response.redirected||(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))){await response.body?.cancel();throw new Error('Consulta indisponível.');}
 if(!response.body)throw new Error('Resposta inválida.');
 const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
 const abort=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
 try{while(true){signal.throwIfAborted();const chunk=await reader.read();signal.throwIfAborted();if(chunk.done)break;size+=chunk.value.byteLength;if(size>max)throw new Error('Limite de resposta.');chunks.push(chunk.value);}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}const body=JSON.parse(new TextDecoder().decode(bytes));if(!body||typeof body!=='object'||!Object.hasOwn(body,'data'))throw new Error('Resposta inválida.');return sanitize(body,token);}
 finally{signal.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});}
}
function sanitize(value:unknown,token:string,depth=0):any{if(depth>30)throw new Error('Resposta inválida.');if(typeof value==='string')return value.replaceAll(token,'[redigido]').replace(/\b(?:Bearer|Basic)\s+[^\s;,"']+/gi,'[redigido]');if(Array.isArray(value))return value.map(v=>sanitize(v,token,depth+1));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k])=>!/(?:token|secret|password|senha|authorization|cookie|api[_-]?key)/i.test(k)).map(([k,v])=>[k,sanitize(v,token,depth+1)]));return value;}
